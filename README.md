# Coherence

**Rent a quantum computer without handing over your circuits or taking the results on trust.**

![Coherence: the sealed machine, its screen showing a VALID settlement receipt](docs/cover.png)

Labs cannot check what a quantum computer returns: they cannot simulate the result classically, and that is the whole point of renting one. So they pay and hope. Coherence takes four steps:
1. It hides **trap circuits** with known answers among the real ones.
2. It seals everything with **ML-KEM-1024**.
3. The provider signs its results with **ML-DSA-87**.
4. Payment or slashing is settled on a **qledger-v1 rollup on QoreChain**.

Anyone can re-check a verdict afterwards, in a browser.

Built for QoreChain *Build Before Q-Day*, track **Protocol Builders**. Testnet `qorechain-diana` only.

## Try it in 3 minutes

**Live site: https://nielslecodeur.github.io/Coherence/**. It shows the real testnet data. Every check below runs in *your* browser against `qorechain-diana`: no wallet, no install.

1. **Watch a cheat get caught.** In *Jobs*, open the **Lazy Q** job: it returned random answers, hit 1 of 3,000 hidden-trap shots, and its bond was slashed. Click **Re-check in this browser** to recount the verdict yourself. Then click **Test with a tampered proof**: the check fails.
2. **Verify the settlement.** Click **Open settlement receipt**. Your browser asks QoreChain, with the official RDK, whether the batch really carries that state root and that ML-DSA-87 anchor: **VALID**. Then click **Test with an altered state root**: **NOT VALID**.
3. **A second opinion on chain.** On each job page, the **Verified on the EVM** badge reads the `VerdictRegistry` contract. The contract recounted the traps and checked the watchtower's signature before recording the verdict.

Every transaction behind these pages is listed, with explorer links, in [`docs/PROOF.md`](docs/PROOF.md).

## Status

| | |
|---|---|
| Full flow on `qorechain-diana` | **Done**, rollup `coherence-diana`. Details below. Hashes in [`docs/PROOF.md`](docs/PROOF.md) |
| Web app | **Live**, on the Diana data (public site above). The Re-check, the receipt verification (RDK, chain mode) and the EVM badge run in the browser |
| Lab live: send a real job from the web | **Works** as a local demo (it signs with the team's keys). A real "try to cheat" job was caught on Diana: it missed trap 6, so it was slashed in 76 s. See [`docs/PROOF.md`](docs/PROOF.md) |
| `VerdictRegistry` on the diana EVM | **Deployed** at `0x55a906e5721a3efaf3d215b842b6b94a7523b725`. Both verdicts are recorded and forged ones are refused |
| Full flow on the mock chain (same qledger-v1 engine, real Qiskit runs) | **Works**: `node apps/api/src/cli.ts demo` |
| **Real IBM quantum hardware** | **Done.** A job ran on `ibm_kingston` (IBM Heron, 156 qubits): the hidden traps got 769, 893 and 824 right out of 1,000. Its answers were judged on diana (pay) and recorded on the EVM. `node scripts/ibm-proof.ts` ties the published run to the signed job on chain; screenshots of IBM's job page are in [`docs/ibm/`](docs/ibm/README.md) |

What the Diana run shows:
- Honest Q was paid (traps 682/844/784 of 1,000) and Lazy Q was slashed (0/0/1).
- The batches were finalized.
- A withdrawal was paid once; the second attempt was refused by the chain.
- The settlement receipt is VALID, and NOT VALID once altered.
- A batch with a wrong root was challenged and rejected.

Nothing in this repository presents mock data as on-chain.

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

- **Traps.** Each job has 8 circuits of 12 measured qubits. Three of them are Bernstein-Vazirani circuits with a secret answer, disguised by a random qubit permutation and pairs of gates that cancel out. With 1,000 shots, an honest noisy machine (Qiskit Aer, IBM `FakeTorino` noise model) hits the answer about 700 to 850 times per trap; random bits hit it about once. Threshold: 30 % on every trap. Guessing which 3 of the 8 circuits are traps succeeds 1 time in 56.
- **Commitment first.** The lab posts `SHA3-256(indices | secrets | salt)` before the job, so it cannot change its traps later to get an honest provider slashed.
- **Verdict.** The watchtower checks, in order:
  1. the traps match the commitment and can be scored (otherwise the provider is paid);
  2. the provider's signature;
  3. the counts are valid;
  4. the counts match the signed root;
  5. the threshold.

  It publishes a signed verdict and the revealed traps with Merkle proofs.
- **Money.** Each job has a qledger-v1 escrow account, whose key the watchtower holds (decision D1).
  - `pay`: price + bond go to the provider.
  - `slash`: price + bond go to the lab.

  Withdrawals to QoreChain come after the 1 h challenge window, with a Merkle proof and a verifiable settlement receipt.
- **Verdicts on the EVM.** `VerdictRegistry` ([`packages/registry`](packages/registry)) rebuilds the signed bytes of each verdict, recounts its traps and checks the watchtower's ML-DSA-87 signature with the `pqcVerify` precompile. A verdict that its own numbers do not support, such as Lazy Q paid, is refused.
- **Rollup fraud.** If the operator posts a wrong state root, the watchtower re-executes the inbox and sends a qledger fraud proof. QoreChain rejects the batch and slashes the operator's bond.

## Post-quantum at every layer

| Use | Algorithm |
|---|---|
| Circuits, traps, results (envelopes) | ML-KEM-1024 + AES-GCM (FIPS 203) |
| Provider results, watchtower verdicts | ML-DSA-87 (FIPS 204) |
| Rollup accounts | ML-DSA-44 (FIPS 204) |
| Batch anchors, settlement receipts | ML-DSA-87 |
| QoreChain transactions | hybrid secp256k1 + ML-DSA-87 |
| Commitments, Merkle trees | SHA3-256 |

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

### The real testnet data, on any machine

The API rebuilds everything from QoreChain. It only trusts verdicts signed by the watchtower, so give it the watchtower's **public** address and ML-DSA-87 key, both in [`docs/diana/watchtower.json`](docs/diana/watchtower.json). No private key or `state/` folder is needed. Without these two values the API answers `503 misconfigured`: it never shows an unauthenticated verdict.

```sh
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana
export WATCHTOWER_ADDRESS=$(node -p 'require("./docs/diana/watchtower.json").watchtowerAddress')
export WATCHTOWER_DSA_PUBKEY=$(node -p 'require("./docs/diana/watchtower.json").watchtowerDsaPublicKey')
node apps/api/src/server.ts                                  # API on :8787
VITE_QORE_MODE=diana pnpm --filter @coherence/web dev        # web on :5173, /api proxied to :8787
```

The public site is the same web app reading a recorded copy of these answers (`node scripts/snapshot-diana.mjs`). It is rebuilt on every push to `main` by [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

### Run your own rollup

The keys live in `state/`, which is git-ignored. The full procedure is in [`docs/PROOF.md`](docs/PROOF.md#how-to-reproduce):

```sh
node scripts/init-accounts.mjs
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-<suffix>
node apps/api/src/cli.ts setup
node apps/api/src/cli.ts job honest-q && node apps/api/src/cli.ts job lazy-q && node apps/api/src/cli.ts batch
```

### Lab live: send a real job from the web (local demo only)

The Lab can send **real testnet jobs**, signed with the team's keys. It is off by default. The API takes jobs only from its own machine, with a token, one at a time, 6 at most:

```sh
COHERENCE_LAB_LIVE=1 COHERENCE_LAB_TOKEN=<16+ random characters> QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts
VITE_QORE_MODE=diana VITE_LAB_TOKEN=<same token> pnpm --filter @coherence/web dev
```

The Lab then shows **Play the lab. Send a real job.** Choose Honest Q, Lazy Q, or **Try to cheat**: you play Lazy Q and pick the 3 circuits it really runs, and it is paid only if those are exactly the hidden traps. The panel follows every step with its transaction, then reveals where the traps were. It never appears on the public site. See [`apps/api/src/lab.ts`](apps/api/src/lab.ts).

## Repository

| Path | What |
|---|---|
| `packages/types` | The shared contract: inbox posts, read model, API routes, fixtures |
| `packages/verdict` | Pure TS: Merkle root of results, trap commitment, scoring, `recheck` (runs in the browser) |
| `packages/chain` | QoreChain client (RDK 0.9.0) and in-memory mock, escrow transactions, ML-DSA keys, ML-KEM envelopes, chunked posts |
| `packages/registry` | `VerdictRegistry.sol` (EVM): trap re-count + ML-DSA-87 check with `pqcVerify`; compiled with solc-js, tested in an in-process EVM |
| `apps/api` | Job orchestrator, settlement watchtower, read model and HTTP API, CLI, Lab live |
| `apps/web` | The web app (Vite, no framework): Lab, providers, jobs, Re-check, receipts. See [`apps/web/README.md`](apps/web/README.md) |
| `quantum` | Qiskit: disguised trap circuits, Honest Q / Lazy Q providers, IBM runner |
| `docs` | [Threat model](docs/threat-model.md), [proof](docs/PROOF.md), [contracts](docs/interfaces.md), [decisions](docs/decisions.md), [demo script](docs/demo-flow.md), [DX notes](docs/dx-notes.md) |

## Security

- **Two audits, every finding fixed with a hostile test written first** (it fails before the fix, for the stated reason): [#7](https://github.com/nielslecodeur/Coherence/issues/7), for example malformed counts that inflated a score, a gzip bomb, an unauthenticated verdict, and a forged escrow display; and [#27](https://github.com/nielslecodeur/Coherence/issues/27), for example a malformed post that took the read model down, an unchecked reveal, a foreign escrow account, and bps rounding.
- `/security-review` over the whole repository: no high or medium finding. No secret in the repository or its history (keys live in the git-ignored `state/`).
- **Fail closed:** the API refuses to serve without a configured watchtower key (503). Malformed public posts are dropped, never trusted. The live lab listens on 127.0.0.1 only, needs a token, refuses pages not opened on localhost, and has a job budget.
- Threats T1 to T22 and their defences: [`docs/threat-model.md`](docs/threat-model.md).

## Limits (what we do not claim)

1. The provider sees the circuits it runs. ML-KEM protects them from everyone else, today and after Q-Day.
2. Trap disguise is heuristic: it makes cheating harder, not impossible.
3. Large circuits are checked statistically, through the traps of the same job.
4. The trap verdict is enforced by the watchtower's escrow key and verifiable by anyone afterwards, **not** by the chain. The chain enforces balances, batches, fraud proofs and withdrawals. The `VerdictRegistry` adds an on-chain check of each verdict's numbers and signature, but it does not move the escrow.
5. Honest Q runs on a noise model of an IBM Heron processor, except one job whose answers came from the real `ibm_kingston` processor: that run was replayed as Honest Q's answers, not sent by the provider live.

Details in [`docs/threat-model.md`](docs/threat-model.md). How AI was used: [`AI_USAGE.md`](AI_USAGE.md).

## What's next

- **A STARK proof of the verdict**: prove "these signed results pass the committed traps" without revealing the traps, so the watchtower no longer has to be trusted. It has to be a STARK (hash-based): the usual SNARKs rest on elliptic curves, which a quantum computer breaks.
- **More real quantum hardware**: one job already ran on `ibm_kingston`; next, providers that answer straight from the hardware instead of a replayed run.
- **Provider-side escrow check**: the watchtower attests each job's escrow account before the provider bonds.
- **A hosted live lab** with dedicated, capped accounts, and a Content-Security-Policy on the site.

## License

MIT
