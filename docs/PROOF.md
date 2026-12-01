# Proof on QoreChain (testnet `qorechain-diana`)

Every claim of the demo, with the transaction that proves it. Explorer: <https://dashboard.qorechain.io/explorer>.
Anyone can re-check a job from public data only: `GET /api/jobs/:id` (or the judge page) → `recheck()` from `@coherence/verdict`.

**Status (1 Dec, 11:10 Paris):** the whole flow runs end to end on the mock chain (same qledger-v1 engine as the chain, see `apps/api/test/`). On diana: the four non-operator accounts are funded and their ML-KEM-1024 keys registered (journal below, every transaction hybrid-signed secp256k1 + ML-DSA-87). The rollup itself waits for the operator's ~12,010 test QOR (10,000 rollup stake, 1,000 slot, 1,000 submitter bond), asked from the organisers.

## The six track requirements

| Requirement | Where it shows | Transaction |
|---|---|---|
| ML-DSA-signed batches | `submitBatch`, anchor signed with the creator's ML-DSA-87 key | _pending testnet run_ |
| Withdrawal | `executeWithdrawal` with a Merkle proof after the 1 h window; the same withdrawal again is refused | _pending_ |
| Verified settlement receipt | `node apps/api/src/cli.ts receipt <batch>` → `verifySettlementReceipt`: VALID; one digit changed: NOT VALID | _pending_ |
| Watchtower | Trap verdict (ML-DSA-87) + `challengeBatch` on a batch with a wrong root: rejected, bond slashed | _pending_ |
| ML-KEM data protection | `registerKemKey` (ML-KEM-1024) for each actor; `job.open` / `job.traps` / `job.result` carry only envelopes | Keys registered on diana: [watchtower](https://dashboard.qorechain.io/explorer/tx/EDB70E5FF459DA73BA22247652AE7CEC654C5854538A0AAB5A9727A917D4D48A), [lab](https://dashboard.qorechain.io/explorer/tx/1E1B68D371161C6DEB201C2C6441A84152F8C8BD3880274766EB9A668553D610), [honest-q](https://dashboard.qorechain.io/explorer/tx/2434DF69F2CA2CCACD8D4C62EA5AD5ECA21506CA8FE79022AA915E3704F25AF9), [lazy-q](https://dashboard.qorechain.io/explorer/tx/B1EE8CBE6D191684A1E4D2B9912C1F7D27A527DC95E35DBD34F3F6AC233665A7). Envelopes on chain: _pending rollup_ |
| Threat model | [`threat-model.md`](threat-model.md) | — |

## How to reproduce

```sh
pnpm install && (cd quantum && uv sync)
node scripts/init-accounts.mjs                      # testnet accounts in state/ (git-ignored)
node scripts/fund.mjs lab watchtower 10             # move faucet QOR between accounts (no argument: balances)
node apps/api/src/cli.ts keys                       # ML-KEM-1024 keys (no rollup needed; setup does it too)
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
| 2026-12-01 10:08 | registerKemKey (ML-KEM-1024) watchtower | 11081625 | [EDB70E5FF459…](https://dashboard.qorechain.io/explorer/tx/EDB70E5FF459DA73BA22247652AE7CEC654C5854538A0AAB5A9727A917D4D48A) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) lab | 11081628 | [1E1B68D37116…](https://dashboard.qorechain.io/explorer/tx/1E1B68D371161C6DEB201C2C6441A84152F8C8BD3880274766EB9A668553D610) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) honest-q | 11081632 | [2434DF69F2CA…](https://dashboard.qorechain.io/explorer/tx/2434DF69F2CA2CCACD8D4C62EA5AD5ECA21506CA8FE79022AA915E3704F25AF9) |
| 2026-12-01 10:09 | registerKemKey (ML-KEM-1024) lazy-q | 11081637 | [B1EE8CBE6D19…](https://dashboard.qorechain.io/explorer/tx/B1EE8CBE6D191684A1E4D2B9912C1F7D27A527DC95E35DBD34F3F6AC233665A7) |
