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
| 2026-12-01 09:23 | fund: lab -> honest-q 15 QOR | 11079771 | [6FCFC0EA449B…](https://dashboard.qorechain.io/explorer/tx/6FCFC0EA449BD2A648D335C625D8DB427393F06B0B10A5715BFD7AA37E955890) |
| 2026-12-01 09:23 | fund: lab -> lazy-q 15 QOR | 11079778 | [D284E94BB705…](https://dashboard.qorechain.io/explorer/tx/D284E94BB705789C1C37948C304FB0E8B2F541AC236BA493824531F8112BC93C) |
| 2026-12-01 09:23 | fund: lab -> watchtower 10 QOR | 11079782 | [62E514B0F731…](https://dashboard.qorechain.io/explorer/tx/62E514B0F73161A181B6C49F0C26EE1C2AA8502964D13C77F06185562BDBC3BF) |
| 2026-12-01 09:42 | fund: lab -> qor1ja7vvhdn980egjff8rga3zqrhc42l0s7xyn25l 5 QOR | 11080526 | [FDD009B0B629…](https://dashboard.qorechain.io/explorer/tx/FDD009B0B6297F691C5CE0AD5EDDC2920EBCABCFCE6BCA484C01FA40D443E9BB) |
