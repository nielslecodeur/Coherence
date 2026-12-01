# Proof on QoreChain (testnet `qorechain-diana`)

Every claim of the demo, with the transaction that proves it. Explorer: <https://dashboard.qorechain.io/explorer>.
Anyone can re-check a job from public data only: `GET /api/jobs/:id` (or the judge page) → `recheck()` from `@coherence/verdict`.

**Status (1 Dec, 01:30 Paris):** the whole flow runs end to end on the mock chain (same qledger-v1 engine as the chain, see `apps/api/test/`). The testnet run starts when the demo accounts are funded (~12,010 test QOR for the operator: 10,000 rollup stake, 1,000 slot, 1,000 submitter bond).

## The six track requirements

| Requirement | Where it shows | Transaction |
|---|---|---|
| ML-DSA-signed batches | `submitBatch`, anchor signed with the creator's ML-DSA-87 key | _pending testnet run_ |
| Withdrawal | `executeWithdrawal` with a Merkle proof after the 1 h window; the same withdrawal again is refused | _pending_ |
| Verified settlement receipt | `node apps/api/src/cli.ts receipt <batch>` → `verifySettlementReceipt`: VALID; one digit changed: NOT VALID | _pending_ |
| Watchtower | Trap verdict (ML-DSA-87) + `challengeBatch` on a batch with a wrong root: rejected, bond slashed | _pending_ |
| ML-KEM data protection | `registerKemKey` (ML-KEM-1024) for each actor; `job.open` / `job.traps` / `job.result` carry only envelopes | _pending_ |
| Threat model | [`threat-model.md`](threat-model.md) | — |

## How to reproduce

```sh
pnpm install && (cd quantum && uv sync)
node scripts/init-accounts.mjs                      # testnet accounts in state/ (git-ignored)
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-<suffix>
node apps/api/src/cli.ts setup                      # rollup, bond, ML-KEM keys, deposits, providers
node apps/api/src/cli.ts job honest-q               # paid
node apps/api/src/cli.ts job lazy-q                 # slashed, bond to the lab
node apps/api/src/cli.ts batch
node apps/api/src/cli.ts withdraw honest-q 10 && node apps/api/src/cli.ts batch
# one hour later
node apps/api/src/cli.ts payout <batch> && node apps/api/src/cli.ts receipt <batch>
node apps/api/src/cli.ts batch --tamper && node apps/api/src/cli.ts watch
```

## Journal

Appended automatically by the CLI on `QORE_MODE=diana` (newest last).

| Time (UTC) | Step | Block | Transaction |
|---|---|---|---|
