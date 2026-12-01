# Coherence

**Rent a quantum computer without handing over your circuits or taking the results on trust.**

Labs cannot check what a quantum computer returns: they cannot simulate the result classically, and that is the whole point of renting one. So they pay and hope. Coherence hides **trap circuits** with known answers among the real ones, seals everything with **ML-KEM-1024**, has the provider sign its results with **ML-DSA-87**, and settles payment or slashing on a **qledger-v1 rollup on QoreChain**. Anyone can re-check a verdict afterwards, even in a browser.

Built for QoreChain *Build Before Q-Day*, track **Protocol Builders**. Testnet `qorechain-diana` only.

## How it works

```
 Lab                         Provider                     Watchtower                    QoreChain
  │ job.open: circuits sealed   │                             │                             │
  │ (ML-KEM-1024) + SHA3 commit │                             │                             │
  │ to the hidden traps ───────────────────────────────────────────────────────────────────▶│ rollup inbox
  │ pays the price into escrow  │                             │                             │ (qledger tx)
  │ job.traps: sealed to the watchtower ─────────────────────────────────────────────────▶ │
  │                             │ bonds, runs the 8 circuits, │                             │
  │                             │ signs the Merkle root of the│                             │
  │                             │ counts (ML-DSA-87) ─────────────────────────────────────▶ │
  │                             │                             │ opens traps + results,      │
  │                             │                             │ scores the 3 traps,         │
  │                             │                             │ signs pay/slash, reveals ──▶│
  │                             │                             │ escrow → provider or lab ──▶│
  │                             │                             │ re-executes every batch;    │
  │                             │                             │ wrong root → fraud proof ──▶│ batch rejected,
  │                             │                             │                             │ operator slashed
  ▼ anyone: Re-check in the browser (commitment, Merkle proofs, recount)                    │ withdrawals +
                                                                                            │ settlement receipt
```

- **Traps.** Each job has 8 circuits of 12 measured qubits; 3 are Bernstein-Vazirani circuits with a secret answer, disguised (random qubit permutation, cancelling gate pairs). With 1,000 shots, an honest noisy machine (Qiskit Aer, IBM `FakeTorino` noise model) hits the answer **809 / 771 / 761** times; a provider returning random bits hits **1 / 0 / 0**. Threshold: 30 % on every trap.
- **Commitment first.** The lab posts `SHA3-256(indices | secrets | salt)` before the job, so it cannot change its traps to get an honest provider slashed.
- **Verdict.** The watchtower checks, in order: traps match the commitment and can be scored (otherwise the provider is paid); the provider's signature; valid counts; counts match the signed root; the threshold. It publishes a signed verdict and the revealed traps with Merkle proofs.
- **Money.** A qledger-v1 escrow account per job (key held by the watchtower, decision D1). `pay`: price + bond to the provider. `slash`: price + bond to the lab. Withdrawals to QoreChain after the 1 h challenge window, with a Merkle proof and a verifiable settlement receipt.
- **Rollup fraud.** If the operator posts a wrong state root, the watchtower re-executes the inbox and sends a qledger fraud proof; QoreChain rejects the batch and slashes the operator's bond.

## Post-quantum at every layer

| Use | Algorithm |
|---|---|
| Circuits, traps, results (envelopes) | ML-KEM-1024 + AES-GCM (FIPS 203) |
| Provider results, watchtower verdicts | ML-DSA-87 (FIPS 204) |
| Rollup accounts | ML-DSA-44 (FIPS 204) |
| Batch anchors, settlement receipts | ML-DSA-87 |
| QoreChain transactions | hybrid secp256k1 + ML-DSA-87 |
| Commitments, Merkle trees | SHA3-256 |

## Status

| | |
|---|---|
| Full flow on the mock chain (same qledger-v1 engine as QoreChain, real Qiskit runs) | **Works**: `node apps/api/src/cli.ts demo` |
| Web app: Lab, providers, jobs, judge Re-check, receipts | **Works** on mock data |
| On `qorechain-diana` | **Done**, rollup `coherence-diana`: Honest Q paid (traps 682/844/784), Lazy Q slashed (0/0/1), batches finalized, withdrawal paid once (the second attempt refused by the chain), settlement receipt VALID (altered: NOT VALID), a batch with a wrong root challenged and rejected. Hashes in [`docs/PROOF.md`](docs/PROOF.md) |
| Real IBM hardware | Optional (`quantum/coherence_q/ibm.py`), not part of the claims |

Every claim backed by a testnet transaction is listed in [`docs/PROOF.md`](docs/PROOF.md). Nothing in this repository presents mock data as on-chain.

## Run it

Requirements: Node 24, pnpm 12.18 (`corepack enable`), Python ≥ 3.12 with [uv](https://docs.astral.sh/uv/).

```sh
pnpm install --frozen-lockfile
(cd quantum && uv sync)

pnpm test && pnpm typecheck                  # TypeScript tests
uv run --directory quantum pytest           # circuits and providers

node apps/api/src/cli.ts demo               # the whole story on the mock chain, real Qiskit runs
node apps/api/src/server.ts                 # API on :8787 (fixtures; COHERENCE_LIVE=1 for a live mock market)
pnpm --filter @coherence/web dev            # web on :5173
```

On the testnet (`state/` holds the keys and is git-ignored), see [`docs/PROOF.md`](docs/PROOF.md#how-to-reproduce):

```sh
node scripts/init-accounts.mjs
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-<suffix>
node apps/api/src/cli.ts setup
node apps/api/src/cli.ts job honest-q && node apps/api/src/cli.ts job lazy-q && node apps/api/src/cli.ts batch
```

## Repository

| Path | What |
|---|---|
| `packages/types` | The shared contract: inbox posts, read model, API routes, fixtures |
| `packages/verdict` | Pure TS: Merkle root of results, trap commitment, scoring, `recheck` (runs in the browser) |
| `packages/chain` | QoreChain client (RDK 0.9.0) and in-memory mock, escrow transactions, ML-DSA keys, ML-KEM envelopes, chunked posts |
| `apps/api` | Job orchestrator, settlement watchtower, read model and HTTP API, CLI |
| `apps/web` | The web app (Vite, no framework) |
| `quantum` | Qiskit: disguised trap circuits, Honest Q / Lazy Q providers, IBM runner |
| `docs` | [Threat model](docs/threat-model.md), [proof](docs/PROOF.md), [contracts](docs/interfaces.md), [decisions](docs/decisions.md), [demo script](docs/demo-flow.md), [DX notes](docs/dx-notes.md) |

## Limits (what we do not claim)

1. The provider sees the circuits it runs. ML-KEM protects them from everyone else, today and after Q-Day.
2. Trap disguise is heuristic: it makes cheating harder, not impossible.
3. Large circuits are checked statistically, through the traps of the same job.
4. The trap verdict is enforced by the watchtower's escrow key and verifiable by anyone afterwards, **not** by the chain. The chain enforces balances, batches, fraud proofs and withdrawals.
5. Honest Q runs on a noise model of an IBM Heron processor, not on hardware.

Details in [`docs/threat-model.md`](docs/threat-model.md). How AI was used: [`AI_USAGE.md`](AI_USAGE.md).

## License

MIT
