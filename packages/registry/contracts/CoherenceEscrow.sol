// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// QoreChain's ML-DSA-87 verification precompile (FIPS 204: 2592-byte key, 4627-byte signature).
interface IQorePQCVerifyEscrow {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool valid);
}

/// @title CoherenceEscrow
/// @notice A job's price and the provider's bond, released by the evidence itself.
///
/// On the qledger rollup the escrow key belongs to the watchtower: it could pay the wrong party and
/// the system would only show it afterwards (docs/threat-model.md, limits 4 and 9). Here nobody holds
/// that power. The payouts go to the two addresses fixed when the job opens, and the contract decides
/// which one by redoing the whole check the watchtower and the browser's Re-check do:
///   1. the revealed traps match the lab's commitment     keccak256("coherence/v2/traps|...")
///   2. each trap's hits are in the provider's result     Merkle-sum proof (packages/verdict/src/v2.ts)
///   3. the root was signed by the provider's key         ML-DSA-87, QoreChain's pqcVerify precompile
///   4. total <= shots, every trap's rate >= threshold     =>  pay, else slash
/// A trap costs `width` + log2(circuits) keccak256 calls whatever the provider returned, so a lazy
/// provider cannot make its own slashing too expensive to fit in a block.
/// Anyone who knows the traps (the lab, a watchtower) can call settle(); a forged reveal is refused
/// before any money moves. If nobody reveals, the provider is paid at the reveal deadline (a lab that
/// withholds its traps loses); if the provider never answers, the lab gets price and bond back.
///
/// What it does not check: that a trap's answer is the right answer for its circuit. A lab could commit
/// to a wrong answer and slash an honest provider; the provider can show it publicly after the reveal
/// (the trap circuits are 12-qubit Bernstein-Vazirani, checkable by anyone), but this contract does not
/// adjudicate it. Payout addresses are ordinary EVM accounts.
contract CoherenceEscrow {
    IQorePQCVerifyEscrow internal constant PQC = IQorePQCVerifyEscrow(0x0000000000000000000000000000000000000a01);

    enum State { None, Open, Bonded, Answered, Settled }

    struct Job {
        State state;
        address lab;
        address provider;
        uint128 price;
        uint128 bond;
        bytes32 trapCommitment; // SHA3-256 digest
        bytes32 providerKeyHash; // keccak256 of the provider's ML-DSA-87 public key
        bytes32 resultRoot;
        uint32 shots;
        uint32 thresholdBps;
        uint8 circuitCount;
        uint8 trapCount;
        uint8 width; // bits per outcome (12 for Coherence's circuits)
        uint32 resultWindow;
        uint32 revealWindow;
        uint64 deadline; // result deadline once bonded, reveal deadline once answered
    }

    struct Sibling {
        bytes32 hash;
        uint256 sum;
    }

    /// The traps and, for each, its hits with a Merkle-sum proof (the circuit's sum tree) and an outer
    /// proof (the circuit's place in the result root). Built by toContractRevealV2.
    struct Reveal {
        uint32[] indices;
        string[] secrets;
        string salt;
        uint256[] hits;
        Sibling[][] sumProofs;
        bytes32[][] outerProofs;
    }

    mapping(bytes16 => Job) public jobs;
    mapping(address => uint256) public credit;

    event Opened(bytes16 indexed jobId, address lab, address provider, uint256 price, uint256 bond);
    event Bonded(bytes16 indexed jobId);
    event Answered(bytes16 indexed jobId, bytes32 resultRoot);
    event Settled(bytes16 indexed jobId, bool pay, uint32 minRateBps, string how);

    error BadState();
    error NotAllowed();
    error BadValue();
    error BadParams(string why);
    error TooLate();
    error TooEarly();
    error NotTheProviderKey();
    error BadSignature();
    error CommitmentMismatch();
    error BadReveal(string why);
    error NotInResult(uint256 trap);

    // ---------------------------------------------------------------- lifecycle

    /// The lab opens a job, pays the price and commits to its traps.
    function open(
        bytes16 jobId,
        address provider,
        uint128 bond,
        bytes32 trapCommitment,
        uint32 shots,
        uint32 thresholdBps,
        uint8 circuitCount,
        uint8 trapCount,
        uint8 width,
        uint32 resultWindow,
        uint32 revealWindow
    ) external payable {
        if (jobs[jobId].state != State.None) revert BadState();
        if (provider == address(0) || provider == msg.sender) revert BadParams("provider");
        if (shots == 0) revert BadParams("shots");
        if (thresholdBps > 10000) revert BadParams("thresholdBps");
        if (circuitCount == 0 || trapCount == 0 || trapCount > circuitCount) revert BadParams("counts");
        if (width == 0 || width > 64) revert BadParams("width");
        if (resultWindow == 0 || revealWindow == 0) revert BadParams("windows");
        if (msg.value == 0 || msg.value > type(uint128).max) revert BadValue();
        jobs[jobId] = Job(State.Open, msg.sender, provider, uint128(msg.value), bond, trapCommitment, bytes32(0),
            bytes32(0), shots, thresholdBps, circuitCount, trapCount, width, resultWindow, revealWindow, 0);
        emit Opened(jobId, msg.sender, provider, msg.value, bond);
    }

    /// The lab takes its price back if the provider never bonded.
    function cancel(bytes16 jobId) external {
        Job storage j = jobs[jobId];
        if (j.state != State.Open) revert BadState();
        if (msg.sender != j.lab) revert NotAllowed();
        j.state = State.Settled;
        credit[j.lab] += j.price;
        emit Settled(jobId, false, 0, "cancelled");
    }

    /// The provider accepts the job: posts its bond and names the ML-DSA-87 key that will sign the result.
    function bond(bytes16 jobId, bytes32 providerKeyHash) external payable {
        Job storage j = jobs[jobId];
        if (j.state != State.Open) revert BadState();
        if (msg.sender != j.provider) revert NotAllowed();
        if (msg.value != j.bond) revert BadValue();
        j.state = State.Bonded;
        j.providerKeyHash = providerKeyHash;
        j.deadline = uint64(block.timestamp) + j.resultWindow;
        emit Bonded(jobId);
    }

    /// The provider's signed result root. Anyone may relay it: what counts is the ML-DSA-87 signature.
    function answer(bytes16 jobId, bytes32 root, bytes calldata pubkey, bytes calldata signature) external {
        Job storage j = jobs[jobId];
        if (j.state != State.Bonded) revert BadState();
        if (block.timestamp > j.deadline) revert TooLate();
        if (keccak256(pubkey) != j.providerKeyHash) revert NotTheProviderKey();
        if (!PQC.pqcVerify(pubkey, signature, resultMessage(jobId, root))) revert BadSignature();
        j.state = State.Answered;
        j.resultRoot = root;
        j.deadline = uint64(block.timestamp) + j.revealWindow;
        emit Answered(jobId, root);
    }

    /// Pay or slash from the evidence. Anyone who knows the traps may call it.
    function settle(bytes16 jobId, Reveal calldata r) external {
        Job storage j = jobs[jobId];
        if (j.state != State.Answered) revert BadState();
        (bool pass, uint32 minRate) = verdictOf(j, r);
        j.state = State.Settled;
        credit[pass ? j.provider : j.lab] += uint256(j.price) + j.bond;
        emit Settled(jobId, pass, minRate, "traps");
    }

    /// Deadlines: no answer in time -> the lab gets price and bond; no reveal in time -> the provider is paid.
    function timeout(bytes16 jobId) external {
        Job storage j = jobs[jobId];
        if (j.state != State.Bonded && j.state != State.Answered) revert BadState();
        if (block.timestamp <= j.deadline) revert TooEarly();
        bool pay = j.state == State.Answered;
        j.state = State.Settled;
        credit[pay ? j.provider : j.lab] += uint256(j.price) + j.bond;
        emit Settled(jobId, pay, 0, pay ? "no reveal before the deadline" : "no answer before the deadline");
    }

    /// Pull payment: a recipient that reverts cannot block a settlement.
    function withdraw() external {
        uint256 amount = credit[msg.sender];
        credit[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
    }

    // ---------------------------------------------------------------- the check

    /// The verdict the evidence supports. Reverts on any evidence that does not match the job.
    function verdictOf(Job storage j, Reveal calldata r) internal view returns (bool pass, uint32 minRate) {
        uint256 n = r.indices.length;
        if (n != j.trapCount || r.secrets.length != n || r.hits.length != n || r.sumProofs.length != n || r.outerProofs.length != n) {
            revert BadReveal("one index, secret, hits and proof per trap");
        }
        for (uint256 k = 0; k < n; k++) {
            if (r.indices[k] >= j.circuitCount || (k > 0 && r.indices[k] <= r.indices[k - 1])) revert BadReveal("indices");
            if (bytes(r.secrets[k]).length != j.width) revert BadReveal("secret width");
        }
        if (keccak256(commitmentPreimage(r)) != j.trapCommitment) revert CommitmentMismatch();

        uint256 depth;
        while ((uint256(1) << depth) < j.circuitCount) depth++;
        pass = true;
        minRate = type(uint32).max;
        for (uint256 k = 0; k < n; k++) {
            if (r.sumProofs[k].length != j.width || r.outerProofs[k].length != depth) revert NotInResult(k);
            (bytes32 circuitHash, uint256 total) = sumRoot(outcomeIndex(bytes(r.secrets[k])), r.hits[k], r.sumProofs[k]);
            if (!inRoot(circuitHash, total, r.indices[k], r.outerProofs[k], j.resultRoot)) revert NotInResult(k);
            // More counts than shots: not a valid measurement (scoreTraps refuses it), the trap scores zero.
            uint32 rate = total > j.shots ? 0 : uint32((r.hits[k] * 10000) / j.shots);
            if (rate < minRate) minRate = rate;
            if (rate < j.thresholdBps) pass = false;
        }
    }

    /// Rebuild a circuit's sum-tree root from the leaf of `outcome` (packages/verdict rootFromProof).
    function sumRoot(uint256 outcome, uint256 count, Sibling[] calldata proof) internal pure returns (bytes32 h, uint256 sum) {
        h = keccak256(abi.encodePacked(uint8(0x00), count));
        sum = count;
        for (uint256 d = 0; d < proof.length; d++) {
            Sibling calldata s = proof[d];
            if ((outcome >> d) & 1 == 1) h = keccak256(abi.encodePacked(uint8(0x01), s.hash, s.sum, h, sum));
            else h = keccak256(abi.encodePacked(uint8(0x01), h, sum, s.hash, s.sum));
            sum += s.sum; // checked: an overflowing sum reverts
        }
    }

    function inRoot(bytes32 circuitHash, uint256 total, uint256 index, bytes32[] calldata proof, bytes32 root) internal pure returns (bool) {
        bytes32 h = keccak256(abi.encodePacked(uint8(0x02), circuitHash, total));
        for (uint256 d = 0; d < proof.length; d++) {
            h = index & 1 == 1 ? keccak256(abi.encodePacked(uint8(0x03), proof[d], h)) : keccak256(abi.encodePacked(uint8(0x03), h, proof[d]));
            index >>= 1;
        }
        return h == root;
    }

    /// "0101..." (Qiskit order, most significant first) -> its integer value.
    function outcomeIndex(bytes calldata bits) internal pure returns (uint256 v) {
        for (uint256 i = 0; i < bits.length; i++) {
            if (bits[i] != "0" && bits[i] != "1") revert BadReveal("secret is not a bitstring");
            v = (v << 1) | (bits[i] == "1" ? 1 : 0);
        }
    }

    // ---------------------------------------------------------------- the signed bytes

    /// "coherence/v2/traps|<i,j,k>|<s1,s2,s3>|<salt>" (packages/verdict trapCommitmentV2).
    function commitmentPreimage(Reveal calldata r) internal pure returns (bytes memory out) {
        out = "coherence/v2/traps|";
        for (uint256 k = 0; k < r.indices.length; k++) out = bytes.concat(out, k == 0 ? bytes("") : bytes(","), dec(r.indices[k]));
        out = bytes.concat(out, "|");
        for (uint256 k = 0; k < r.secrets.length; k++) out = bytes.concat(out, k == 0 ? bytes("") : bytes(","), bytes(r.secrets[k]));
        out = bytes.concat(out, "|", lower(bytes(r.salt)));
    }

    /// "coherence/v2/result|<jobId hex>|<root hex>" (packages/verdict resultMessageV2).
    function resultMessage(bytes16 jobId, bytes32 root) public pure returns (bytes memory) {
        return bytes.concat("coherence/v2/result|", hex16(jobId), "|", hex32(root));
    }

    function hex16(bytes16 x) internal pure returns (bytes memory out) {
        out = new bytes(32);
        for (uint256 i = 0; i < 16; i++) { out[2 * i] = nib(uint8(x[i]) >> 4); out[2 * i + 1] = nib(uint8(x[i]) & 15); }
    }

    function hex32(bytes32 x) internal pure returns (bytes memory out) {
        out = new bytes(64);
        for (uint256 i = 0; i < 32; i++) { out[2 * i] = nib(uint8(x[i]) >> 4); out[2 * i + 1] = nib(uint8(x[i]) & 15); }
    }

    function nib(uint8 v) internal pure returns (bytes1) {
        return bytes1(v < 10 ? 48 + v : 87 + v);
    }

    function lower(bytes calldata s) internal pure returns (bytes memory out) {
        out = new bytes(s.length);
        for (uint256 i = 0; i < s.length; i++) {
            bytes1 b = s[i];
            out[i] = b >= "A" && b <= "Z" ? bytes1(uint8(b) + 32) : b;
        }
    }

    function dec(uint256 x) internal pure returns (bytes memory out) {
        if (x == 0) return "0";
        uint256 n;
        for (uint256 y = x; y != 0; y /= 10) n++;
        out = new bytes(n);
        while (x != 0) {
            out[--n] = bytes1(uint8(48 + (x % 10)));
            x /= 10;
        }
    }
}
