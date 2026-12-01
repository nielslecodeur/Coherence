// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// QoreChain's ML-DSA-87 verification precompile (FIPS 204: 2592-byte key, 4627-byte signature).
interface IQorePQCVerify {
    function pqcVerify(bytes calldata pubkey, bytes calldata signature, bytes calldata message)
        external view returns (bool valid);
}

/// @title VerdictRegistry
/// @notice Coherence's trap verdicts, checked on chain.
///
/// The watchtower signs each verdict with ML-DSA-87 over
///   "coherence/v1/verdict|" + canonical JSON of the job.verdict post (keys sorted, no spaces).
/// This contract rebuilds those exact bytes from the verdict's numbers, so it can only accept a
/// verdict whose published numbers are the ones signed. On the way it re-counts the traps:
///   rateBps = floor(hits * 10000 / shots), a trap passes at rateBps >= thresholdBps,
///   the job passes only if every trap passes, and "pay" goes with a pass, "slash" with a fail.
/// A watchtower that signs "pay" for a provider that missed its traps (or the other way round)
/// is refused here, by the EVM, with the signature checked by QoreChain's pqcVerify precompile.
///
/// What it does not check (done by anyone in the browser with `recheck`, see docs/threat-model.md):
/// the trap commitment and the Merkle proofs, which use SHA3-256 (the EVM only has keccak256).
contract VerdictRegistry {
    IQorePQCVerify internal constant PQC = IQorePQCVerify(0x0000000000000000000000000000000000000a01);

    struct TrapScore {
        uint32 index;
        uint32 hits;
        uint32 shots;
    }

    /// The numbers of a job.verdict post. rateBps and each trap's pass are derived, not given.
    struct Verdict {
        string jobId; // 32 lowercase hex characters
        string resultRoot; // 64 lowercase hex characters
        uint32 thresholdBps;
        TrapScore[] traps; // empty when the watchtower decided without scoring (bad signature, bad root...)
        bool pass;
        bool pay; // settlement: true = "pay", false = "slash"
    }

    struct Recorded {
        bool exists;
        bool pay;
        bool scored;
        uint32 minRateBps;
        uint64 blockNumber;
        bytes32 messageHash;
    }

    /// keccak256 of the watchtower's 2592-byte ML-DSA-87 public key.
    bytes32 public immutable watchtowerKeyHash;
    mapping(bytes32 => Recorded) internal records;

    event VerdictRecorded(string jobId, bool pay, bool scored, uint32 minRateBps, bytes32 messageHash);

    error NotTheWatchtowerKey();
    error MalformedVerdict(string why);
    error InconsistentVerdict(string why);
    error BadSignature();
    error AlreadyRecorded();

    constructor(bytes32 watchtowerKeyHash_) {
        watchtowerKeyHash = watchtowerKeyHash_;
    }

    /// Record a signed verdict. Anyone may submit it: what counts is the watchtower's signature.
    function record(Verdict calldata v, bytes calldata pubkey, bytes calldata signature) external {
        if (keccak256(pubkey) != watchtowerKeyHash) revert NotTheWatchtowerKey();
        bytes32 key = keccak256(bytes(v.jobId));
        if (records[key].exists) revert AlreadyRecorded();

        (, uint32 minRate) = check(v);
        bytes memory message = verdictMessage(v);
        if (!PQC.pqcVerify(pubkey, signature, message)) revert BadSignature();

        bool scored = v.traps.length > 0;
        records[key] = Recorded(true, v.pay, scored, minRate, uint64(block.number), keccak256(message));
        emit VerdictRecorded(v.jobId, v.pay, scored, minRate, keccak256(message));
    }

    function recorded(string calldata jobId) external view returns (Recorded memory) {
        return records[keccak256(bytes(jobId))];
    }

    /// Shape and consistency: the re-count must agree with the verdict.
    function check(Verdict calldata v) public pure returns (bool recountPass, uint32 minRateBps) {
        if (!isHex(v.jobId, 32)) revert MalformedVerdict("jobId");
        if (!isHex(v.resultRoot, 64)) revert MalformedVerdict("resultRoot");
        if (v.thresholdBps > 10000) revert MalformedVerdict("thresholdBps");
        if (v.pay != v.pass) revert InconsistentVerdict("pay must go with pass, slash with fail");
        recountPass = true;
        minRateBps = type(uint32).max;
        for (uint256 i = 0; i < v.traps.length; i++) {
            TrapScore calldata t = v.traps[i];
            if (t.shots == 0 || t.hits > t.shots) revert MalformedVerdict("hits/shots");
            uint32 rate = uint32((uint256(t.hits) * 10000) / t.shots);
            if (rate < minRateBps) minRateBps = rate;
            if (rate < v.thresholdBps) recountPass = false;
        }
        if (v.traps.length == 0) minRateBps = 0;
        else if (recountPass != v.pass) revert InconsistentVerdict("the traps do not support this verdict");
    }

    /// The exact bytes the watchtower signed (packages/verdict verdictMessage).
    function verdictMessage(Verdict calldata v) public pure returns (bytes memory) {
        bytes memory traps = "[";
        for (uint256 i = 0; i < v.traps.length; i++) {
            TrapScore calldata t = v.traps[i];
            uint256 rate = (uint256(t.hits) * 10000) / t.shots;
            traps = bytes.concat(
                traps,
                i == 0 ? bytes("") : bytes(","),
                '{"hits":', dec(t.hits),
                ',"index":', dec(t.index),
                ',"pass":', rate >= v.thresholdBps ? bytes("true") : bytes("false"),
                ',"rateBps":', dec(rate),
                ',"shots":', dec(t.shots),
                "}"
            );
        }
        traps = bytes.concat(traps, "]");
        return bytes.concat(
            'coherence/v1/verdict|{"jobId":"', bytes(v.jobId),
            '","p":"coherence/v1","pass":', v.pass ? bytes("true") : bytes("false"),
            ',"resultRoot":"', bytes(v.resultRoot),
            '","settlement":"', v.pay ? bytes("pay") : bytes("slash"),
            '","thresholdBps":', dec(v.thresholdBps),
            ',"traps":', traps,
            ',"type":"job.verdict"}'
        );
    }

    function isHex(string calldata s, uint256 len) internal pure returns (bool) {
        bytes calldata b = bytes(s);
        if (b.length != len) return false;
        for (uint256 i = 0; i < len; i++) {
            bytes1 c = b[i];
            if (!((c >= "0" && c <= "9") || (c >= "a" && c <= "f"))) return false;
        }
        return true;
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
