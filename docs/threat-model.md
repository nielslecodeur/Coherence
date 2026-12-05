# Coherence: threat model

Coherence lets a lab rent a quantum computer without handing its circuits to the world or
taking the results on trust. This page says what is protected, against whom, by what, and
what is **not** protected. Decisions referenced (D1 to D5) are in [`decisions.md`](decisions.md).

## Assets

| Asset | Why it matters |
|---|---|
| The lab's circuits (OpenQASM 3) | Intellectual property (a molecule, a portfolio, an algorithm) |
| The results (measurement counts) | Same: they reveal what the circuit computes |
| Which circuits are traps, and their answers | If a provider learns them, it can answer only the traps and skip the real work |
| The price in escrow, the provider's bond | Money that moves on the verdict |
| The rollup's state and withdrawals | Everyone's balances, paid out on QoreChain |

## Actors and what we assume

| Actor | Assumed | Can do |
|---|---|---|
| Lab | Wants correct results; may try to get a provider slashed to get its money back | Choose circuits and traps, post, pay |
| Provider | Wants to be paid; may skip the work (Lazy Q) or return anything | See the circuits it runs, post results |
| Watchtower | Holds the escrow keys (D1) and judges the traps; its verdict is checked after the fact | Open traps and results, sign verdicts, move escrow funds, challenge batches |
| Rollup operator | Submits batches; may publish a wrong state root to steal | Choose when to batch, not what is in the inbox (based sequencing) |
| Anyone (incl. a "harvest now, decrypt later" collector) | Reads every post on QoreChain, forever | Store ciphertexts today, run a quantum computer later |
| QoreChain | Honest majority of validators; enforces qledger-v1 and fraud proofs | |

## Threats and defences

| # | Threat | Defence | Enforced by |
|---|---|---|---|
| T1 | Someone reads the circuits or results from the chain, today or after Q-Day | Circuits, traps and results travel in **ML-KEM-1024** envelopes (QoreSeal format) to the recipients' keys registered on QoreChain. No classical key exchange anywhere, so nothing to break with Shor | Cryptography (FIPS 203) |
| T2 | A provider never runs the job and returns noise (Lazy Q) | 3 of the 8 circuits are Bernstein-Vazirani **traps** with a known 12-bit answer. An honest noisy machine (FakeTorino noise model) hits it ~80 % of the time, random bits 0.02 %. Below 30 % on any trap: slash | Watchtower verdict, re-checkable by anyone (T6) |
| T3 | A provider recognises the traps and answers only them | Traps are disguised: random qubit permutation, cancelling gate pairs, same width, gate set and depth range as real circuits. The lab commits to the trap positions **before** the job (`trapCommitment`, SHA3-256 with a 32-byte salt) | Disguise is heuristic, and **measured as broken** against a provider that looks: after cancelling the disguise a trap is a Clifford circuit, every real circuit is not; a 12-qubit trap is also trivial to simulate. Accepted fraud 100 % for both adaptive providers ([`experiments/`](experiments/README.md)) |
| T4 | A provider changes its results after the verdict, or denies them | The provider signs `resultRoot` (Merkle root over every circuit's counts) with **ML-DSA-87**; the watchtower refuses results whose sealed counts do not hash to the signed root, or whose signature does not verify against the key in `provider.register` | Watchtower; signatures are public |
| T5 | A lab lies about its traps to get a provider slashed | The watchtower checks the revealed traps against the commitment posted in `job.open` **first**; on a mismatch the provider is paid. The lab cannot change the commitment after the job | Watchtower; commitment is public |
| T6 | The watchtower lies in its verdict | The verdict is signed (ML-DSA-87) and published with the revealed traps, their counts and **Merkle proofs** against the provider's signed root. Anyone re-computes the commitment, the proofs and the score (`recheck`, also in the browser). A lying watchtower is caught publicly. On top, **`VerdictRegistry`** on QoreChain's EVM re-counts the traps and checks the ML-DSA-87 signature with the `pqcVerify` precompile: a verdict its own numbers do not support (Lazy Q paid, Honest Q slashed) cannot be recorded | Public re-check + EVM contract (consistency and signature; commitment and Merkle proofs stay off-chain, see Limits) |
| T7 | The watchtower steals an escrow | It holds the escrow keys (D1), so it **can**. The escrow's settlement transfer is public and must match the signed verdict; any mismatch is visible in the read model and in the re-check. `VerdictRegistry` (deployed) holds the signed verdict of each job, so a settlement that contradicts it is provably wrong | Detection only on the qledger rollup. **`CoherenceEscrow`** (EVM, post-contest) removes the power: payouts go to the two addresses fixed at open, chosen by the contract from the evidence; a forged reveal reverts before anything moves (`packages/registry/test/escrow.test.ts`) |
| T8 | The operator publishes a wrong state root (steals balances) | Any watchtower re-executes the batch from the inbox and sends a **qledger fraud proof**; QoreChain re-executes it, rejects the batch and slashes the operator's bond (half burned, half to the challenger). Withdrawals are paid only after the challenge window (1 h on testnet) | **QoreChain** |
| T9 | The operator censors or reorders posts | Based sequencing: the order is the inbox on QoreChain; a batch must consume it in order | **QoreChain** |
| T10 | A withdrawal is paid twice or to the wrong address | Merkle proof against the batch's withdrawals root, one payment per index; the recipient is inside the ML-DSA-44-signed qledger transaction | **QoreChain** |
| T11 | Replay of a signed message on another rollup or chain | qledger transactions are bound to chain id and rollup id; envelopes too; result and verdict messages carry the job id (16 random bytes) | Cryptography |
| T12 | A forged settlement receipt | `verifySettlementReceipt` re-reads the batch and the anchor from QoreChain and checks the creator's **ML-DSA-87** anchor signature; one changed digit makes it invalid | **QoreChain** + RDK |
| T13 | A big post makes a batch impossible to challenge | Every inbox entry is kept ≤ 6 KiB (the qledger-v1 limit a fraud proof accepts); bigger posts are gzipped and chunked | Our code (`encodePost`) |
| T14 | Keys leak from the repo | Account mnemonics and application seeds live in `state/` (git-ignored, mode 600); the repo history is checked before it goes public | Process |
| T15 | A provider inflates its trap hits with malformed counts (e.g. the secret at 1,000,000 offset by another outcome at −999,000) | Counts must be non-negative integers on 12-bit outcomes adding up to at most `shots`; anything else is refused by `scoreTraps` and `resultRoot` and slashed by the watchtower (`counts`). Browser Re-check reports `malformed` instead of throwing. A lab whose committed traps cannot be scored cannot get a provider slashed (`lab-traps`: pay) | `packages/verdict` (audit #7) |
| T16 | Someone posts in another actor's name: traps before the lab's, a result for the provider, a `provider.register` with its own key, a verdict for the watchtower | Every post is bound to its author's address before it is used (lab, registered provider, configured watchtower with a valid ML-DSA-87 signature). Conflicting posts from the same author are refused, not resolved by inbox order. The read model refuses to build without a configured watchtower (API: 503) | Watchtower and read model (audit #7) |
| T17 | The read model shows money that did not move (a 1 uqor bond, an unfunded job, a "settlement" to an attacker) | Escrow is rebuilt by replaying the inbox through the qledger engine; a transfer counts only if applied and if it matches the job's terms (exact price from the lab's address, exact bond from the provider's registered account, price + bond to the right party after the verdict). Final only in a finalized batch | Read model (audit #7) |
| T18 | A gzip bomb in public chunks exhausts a reader's memory | Inflating stops while streaming at 1 MiB (8× the largest real post); chunks over 6 KiB or with bad metadata are skipped | Our code (`gunzip`, `readPosts`) |
| T19 | A malformed public post (a non-numeric price, missing params...) takes the read model, the API and the site down for good (the inbox is immutable) | Every post is validated at ingestion and dropped if malformed; each post and each inbox entry is processed in isolation, so none can throw past it | Read model (audit #8 F1) |
| T20 | A wrong reveal (watchtower bug or compromise) freezes "Mismatch" on an honest job | A reveal is kept only if it replays: commitment, Merkle proofs against the signed root, the signed verdict's scores, pay with pass and slash with fail | Read model + `recheck` (audit #8 F2, F3) |
| T21 | A lab announces its own account as the escrow and keeps the provider's bond | The watchtower refuses to judge a job whose escrow is not the account it derives for that job id | Watchtower (audit #8 F6). Providers must bond only to that account (see Limits) |
| T22 | Someone else sends live jobs with the team's testnet keys | Live lab off by default; on, the API listens on 127.0.0.1 only, needs a token (compared in constant time), refuses pages not opened on localhost (a browser on the same Wi-Fi through the web's proxy), runs one job at a time within a budget kept across restarts | API (audit #8 F8) |

## Post-contest: the escrow decided by the evidence (`CoherenceEscrow`)

Audit of 5 Dec., point 2: "a compromised watchtower tries a transfer that contradicts the verdict and the
system refuses it before the money leaves; and the case where it disappears". Branch `post-contest/audit-followups`,
not deployed.

| # | Threat | Defence | Enforced by |
|---|---|---|---|
| T23 | A compromised watchtower pays the wrong party | No key holds the escrow. The lab funds the job in the contract, the provider bonds to it. `settle(reveal)` recomputes everything: keccak trap commitment, Merkle-sum proof of each trap's hits and of the circuit's total (≤ shots), provider's ML-DSA-87 signature over the root (checked at `answer` with `pqcVerify`). It credits price + bond to the provider (every trap ≥ threshold) or to the lab. No function takes a recipient. Tested: fake hits, other circuits passed off as traps, another salt, a dropped trap, a proof for another position: all revert, nothing moves | **EVM contract** |
| T24 | The watchtower disappears | The lab knows its own traps and calls `settle` itself. If nobody reveals before the reveal deadline, `timeout` pays the provider: a lab that withholds its traps loses. If the provider never answers, `timeout` returns price and bond to the lab | **EVM contract** (deadlines) |
| T25 | A provider makes its own slashing too expensive to settle (1,000 random outcomes per trap) | v1 leaves would have to be hashed whole with SHA3-256, which the EVM lacks: measured 6.9 M gas for Honest Q, out of gas (60 M) for Lazy Q. Results v2 (`@coherence/verdict/v2`) commit each circuit as a keccak Merkle-sum tree indexed by outcome: a trap costs 12 + 3 hashes whatever was returned. Settlement measured at ~113 k gas for both | Data format + contract |

Still not covered by the contract: that a trap's answer is right for its circuit (a lab could commit to a wrong
answer; the provider can show it publicly after the reveal, the contract does not adjudicate), and payout
addresses are ordinary EVM accounts (secp256k1).

## Post-quantum summary

| Use | Algorithm | Standard |
|---|---|---|
| Sealing circuits, traps, results | ML-KEM-1024 + AES-GCM (QoreSeal envelopes) | FIPS 203 |
| Provider results, watchtower verdicts | ML-DSA-87 | FIPS 204 |
| Rollup accounts (qledger-v1) | ML-DSA-44 | FIPS 204 |
| Batch anchors, settlement receipts | ML-DSA-87 (creator's registered key) | FIPS 204 |
| QoreChain transactions | Hybrid: secp256k1 + ML-DSA-87 | FIPS 204 |
| Commitments, Merkle trees | SHA3-256 (ours), SHAKE-256 (qledger withdrawals) | FIPS 202 |

Grover halves the security of hashes and symmetric keys: SHA3-256 and AES-256 keep 128-bit security.

## Limits (what we do not claim)

1. **The provider sees the circuits.** It has to run them. ML-KEM protects against everyone else, not against the provider. Blind quantum computing would remove this; it is out of scope.
2. **Trap disguise does not resist a provider that looks (measured).** Cancelling the disguise leaves a Clifford circuit for every trap and a non-Clifford one for every real circuit; simulation finds them too. On held-out jobs both adaptive providers are paid every time while skipping the real circuits ([`experiments/`](experiments/README.md)). What the traps do prove: a provider that returns noise is caught (0 % accepted). The same run shows the 30 % threshold pays for results that are no longer useful (depolarizing 0.06-0.08: traps pass, 44 % then 6 % of QAOA results useful). Fix to build and measure next: traps drawn from the lab's own circuit family (same gates, same angles distribution), at a size that cannot be simulated.
3. **Large circuits are only checked statistically,** through the traps sent in the same job.
4. **The trap verdict is not enforced by the chain on the shipped version** (D1; post-contest: `CoherenceEscrow`, T23-T25). `VerdictRegistry` on the EVM refuses a verdict that is unsigned or that its own trap numbers do not support, but it cannot check the trap commitment and Merkle proofs (SHA3-256; the EVM has keccak256) and cannot move the escrow (qledger rollup). The chain enforces balances, batches, fraud proofs and withdrawals; the verdict is enforced by the watchtower's key and made verifiable after the fact. A single honest watchtower is assumed for settlement of escrows.
5. **Inbox data is not kept forever by every node:** `fetchQledgerEntries` needs a node with transaction indexing, and old rollup history is pruned (see `dx-notes.md`). Re-checking an old job needs an archive node or a saved copy of the posts.
6. **Mostly a noise model, one real-hardware job:** one job ran on the real `ibm_kingston` processor (traps 769, 893 and 824 of 1,000, judged pay on diana); its answers were replayed as Honest Q's, not produced live by a provider. Otherwise, Honest Q runs on Qiskit Aer with the FakeTorino noise model of an IBM Heron processor. A run on real IBM hardware is a bonus (cut order).
7. **Testnet only.** No real value, no mainnet deployment.
8. **Provider ids are first come, first served.** A `provider.register` counts only when posted by the address it registers, and the first one for an id keeps it. On a brand-new rollup, someone could claim `honest-q` under its own address before the real provider does; labs would then see that provider's own key and address, not a forged Honest Q. On `coherence-diana` both ids are already registered by their real addresses.
9. **Providers cannot check the escrow account themselves** (shipped version; with `CoherenceEscrow` there is no escrow key: the provider bonds to the contract and reads the job's terms on chain): it is derived from the watchtower's secret seed. The watchtower refuses a job with a foreign escrow, but a bond already sent there is the provider's loss; a provider should bond only after the watchtower confirms the account (in the demo, the provider takes it from the watchtower's derivation).
10. **The public site is a static snapshot**, not signed: a cache of the read model. The live checks in the visitor's browser (Re-check, settlement receipt against the chain, EVM badge) are the reference.
11. **The EVM badge trusts one RPC** (`VITE_EVM_RPC`): a lying RPC could invent a record. Checking against a second RPC would remove this.
12. **No Content-Security-Policy** on the site yet (external fonts and the RDK's chain calls make it delicate); a report-only CSP is the next step.
