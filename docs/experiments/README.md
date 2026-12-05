# Experiments (post-contest, audit of 5 Dec.)

Branch `post-contest/audit-followups`. Everything here is reproducible from the repo.

## 1. Trap resistance and useful results — [`trap-resistance.md`](trap-resistance.md)
`cd quantum && uv run python -m coherence_q.experiment --jobs 40 --torino-jobs 10 --noise depol:0.005,ideal,depol:0.01,depol:0.02,depol:0.04,depol:0.06,depol:0.08,depol:0.1,fake_torino --out ../docs/experiments` (~30 min on a laptop).
40 held-out jobs per workload (seeds 100000+), 1,000 shots, pay at ≥ 30 % on every trap.

**What the numbers say**
1. **Noise is caught, a provider that looks is not.** Lazy Q: 0 % accepted. Both adaptive providers (Clifford check after cancelling the disguise; ideal simulation) find the traps on every job, run only them and are paid **100 %** of the time while skipping **62 %** of the circuits. Same on the stand-in and on the QAOA workload. The "1 in 56" holds only for a provider that cannot tell the circuits apart; today's generator does not achieve that.
2. **The 30 % threshold pays for useless results.** On QAOA the worst trap's rate tracks the real circuits' signal almost one for one (0.62 ↔ 62 %, 0.48 ↔ 49 %, 0.38 ↔ 38 %). At depolarizing 0.06 the honest provider is never slashed but only **44 %** of its results are useful; at 0.08, **6 %** useful, 2 % slashed. A threshold near **55-60 %** would refuse what the lab cannot use while keeping every job at 0.04 and below (worst trap 56 %) and FakeTorino (worst 67 %) — to confirm on more jobs before changing the parameter.
3. **Honest providers are safe at realistic noise.** 0 % unjust slash up to depolarizing 0.06 and with the IBM Heron noise model (FakeTorino, 10 jobs: signal 0.82, 100 % useful when paid).

**Not measured yet:** traps that look like the workload (same gates and angle distribution, beyond classical simulation) — the fix for point 1, to measure with the same script; real hardware beyond the single `ibm_kingston` run.

## 2. Escrow settlement gas — `packages/registry/test/escrow.test.ts`
In-process EVM (Prague), `pqcVerify` emulated with real ML-DSA-87.

| Settlement format | Honest Q | Lazy Q (~1,000 outcomes per trap) |
|---|---:|---:|
| v1 leaves, SHA3-256 in Solidity (via-IR: ~377 k gas per Keccak-f permutation; legacy pipeline ~110 k) | 6.9 M gas | out of gas at 60 M |
| v2 keccak Merkle-sum proofs (`@coherence/verdict/v2`) | ~114 k gas | ~113 k gas |

Diana's EVM block gas limit: à vérifier (not needed for v2).
