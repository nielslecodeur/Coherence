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
- **Verdicts on the EVM.** `VerdictRegistry` ([`packages/registry`](packages/registry)), deployed on QoreChain's EVM, rebuilds the signed bytes of each verdict, re-counts its traps and checks the watchtower's ML-DSA-87 signature with the `pqcVerify` precompile. A verdict its own numbers do not support (Lazy Q paid) is refused.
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
| `VerdictRegistry` on the diana EVM | **Deployed** at `0x55a906e5721a3efaf3d215b842b6b94a7523b725`; both verdicts recorded, forged ones refused (see [`docs/PROOF.md`](docs/PROOF.md)) |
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

## See the real testnet data (any machine)

The API rebuilds everything from QoreChain. It only trusts verdicts signed by the watchtower, so give it the watchtower's **public** address and ML-DSA-87 public key (also in [`docs/diana/watchtower.json`](docs/diana/watchtower.json)). Transaction hashes come from [`docs/diana/txindex-coherence-diana.json`](docs/diana/txindex-coherence-diana.json). No key or `state/` folder is needed.

```sh
export QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana
export WATCHTOWER_ADDRESS=qor17t0tyk2yn8347c9ynqx9y2dm0u6zlntusccaey
export WATCHTOWER_DSA_PUBKEY=95b7350bed87b42efd55e76570841235485888af838f2ad7c8dde1c5d8567aa22855a371a3367eb443b45319a84288dd39a9e96167ca6ed783d2c21768c0649226c22cc81d1ec655316c10523967466e2bd1ab67b2821de691d18181e506730f37b7ac304402a2cdb783a75b1d2f6b987654cc120a05b12d4afb4fbe4b4b189746475a438df3c5cc88d00df54400fc04fb1a955ddceb3e903a6233a7da3db47e951a0710a311e804dd7dbc84926406b969fe7bfdd8bcf3f902d886d73f68f3ee77d298bfdafeb167928a7cc001d615659a656ae9ec1c164abefc46655590668a45e832ec56642e0db94a9ba9f2d37efee74b9613f1cd610d161a31f3deb5960828da8f6248624c17e994ebf98c381c5f12e220f1fe2acdd15b6554b41a0026be89d9614e20232be373350edd85c7cb8602bb44e9e0ced8a1a81ba4bd7f22277de5ad4e3a7ee926952fc0edc7ee5a40c9022cdff3ad65a56a1d388cac0f7acd016e6ac99c610148ff953506f4ff156aa521260a9aae8a1ecccf32e332af9dc7843a46d1b3e1d902131c4bc903994657fab1f6d3f5f13a686e877a910a4ba50c336be17c2008c25611df6b7efad3f7cfcb0733777228f47ba5d7cf1137511508a47112b8112c080f16eb09e35ce76794f878b9c86c49f10df673bdc33bb163afe8b9b70907c7258d9bb9cc1ba5a4acd4433a9072ddf3109ebd0ec2d7cf53f7587e8e9ad23d5aaeee8e02821879b61910917994f31987eab81627f80e0d243dcef44cac1721da68df541caa51124abcbf49d9766be51d01becd5d585f721dae6a87fcc6d904d0c6ae9629d5ae37c3e2b3020452e8f73c05109210c73d07b81afe7b4801afbbd5f9eb52109dd1f3c0e04f48fd5752ad7a2078631dd3f9bd96be24e8c53d28f3c9de7c154b509b66d86a01d5c9dbdb378d5b1a4efad37faeaea27f5bd0ad3a383573bb5565e07d6a99696902f8c5262c8df350ff5244da6374de7f97d867c3777c812af7899112f09dbb0e4fbd87f00a8fd255ad3c566aa9f9d344b53c7ba7d9744f373a0d4aa3cec759126622c7e679acb087535f0d4556e5822370c9d677411c1dc4c530fd1157f4eb2c2007d69e8d3e3872be58ab0513e83c62a81c281ade73eb83ddd562e1248ed5f6527f53520c63b7c27fd50715c2e907c371e8531d5c6ffa75a049ce1eace8e358e5d7af073a4f80a8697ca849b9d895a388927aff18d1fb2428d9cfcb7b68a19b9d7cb7c5203666ddadafa34b2e21feded0c8bdf4330cd33dde6716f10637a28ec130b4f2ad8049f570a1f64e08003d8ae4e0aa39a43616ac6c5680571d0c0d30cf92558551f0f0825592b5e32b6219b531eae49d9fe2ee85ddad4d118abd7781631062ba65719543252379e8d483c85df75843bb3aa8ab89adfae6079036784710eebb65df942227af044ec267382a27557afaf0c32e1684561d21fb792e0f065063eaff2eed56abf2bda9280f36e936d664834e9260c600451911bf3e78755bce01f193b344a0e523c5b13a87856ed702d499396b083521e1ba37e346f7d8724487d6f6857435337f93878afd04cad490e339a8d1df5e68aeb70f41e145bcaa945bacc60f2045c1d06e714d731fe629dbdf30bdb60859f90085c30ff4c07163066096258bda7faac2e2bc12043aefc7524eb1d37179b56f6a3fa6d166db13d3f8ba3cfb0803debb3c9b10813918a70b03d9e8f4e0f3d8cc3d93b3d732949d25d46105f7d62766263636757bc2a82e764db99fdbd89bb988038781a6fe76bac77bac3809c09df55df67046f862beec9a65cb9662a28583fbfc320f8fc1cba55bcc5061ce7b20cf7b68e889bc1d5ef34e41cae7507aa75eef9655388d99745635241c8c7e67939fad289f866302bbb14b88d1cfa8f59706e4fb99f13de61b8269a70eb9898c87f3d6e166a29250491692bb2e58f2270b0e9b3f24a77d3bacfaa173e012bc45d7f00f11fc6585abc7be8509c1f96813bb0177bd7c8f5ca30441c1afa9fe634162189d3c5316f13b83aa28c96bb8dbcc31b17e4f62539b417c36cd5c07e35c1276eca3520eabcf9904f61c2c227448e5e6eac39dbd14d5a53da559e0f39535ddbe223835e28ab671c6ecb0ed09b83313117bf2b827f8b4ccbc628f7810746dd11337ae9d44e71ad03a9c61151313723c7bc3cad24363880145349ca6d7755c3bcd137e8ae4bfbd7e4c9f33c41a37e40a2c829d3a32d8fc8cc97fe42b11771209e9a7d133829c6a51518f4eaa77f3f72356a837f732c7af8e391441a97962e75f5fc27a8eba472418541ee8ebb4be7234940bfe0221a6e3bcbe9511569513fa9f0974ce3e46d0c9ca775672360b68aaadc91bb880306062f51232836354cf8df65f2f997379b2356c5e29af3c3f2f8e8b2b9ae75d2c878830b9e8910b74c4126c0a0884fac744e5996c26b0dd65dd723e7c70912bd40818a25674bbd9536cbf3dd5ca00839e3e692f7aec342357d045b518ce5edb7f49d73500d525cd9018f47a0ad73dcce7e8a3e8743314efc60f1b6ab655466c71ead505bf3a503f675b5f9d7758bf0c218938fd911ca6b53ce52b8f8168f059d9c75a5899b30b7026588dbbef22e9d754581227b4aec572547203f6566fe5a762cd585e85ee10b9c9b213a691d5fd92039a9562cef4f449652cb402e8f6e4951a4ad82d4ed9e521ff2b2f1ddf1047b95402ae8ecda26e57c5ee3939e255552c951cfbcb0b4febaf03ef15b29b676704a16f6df35861187c39be9c7ec9f772856c3ea30c28d4f2458905c1a670ea78c52e5ed9b35c85d842e710f15bf649842b8f90164bc396dd07b909e3d080d9f7dc30ca1e9e82468a535b42ed30037754c416d1a21c0f7d738c6dc823a80597ae41a748277f293907ae7c500f76c5a47a256e67318a4e8f8a4936992c4ab87d35bc354df255e3330d8e7e570dbf78d3cbc90d86f77c6aa13d458bbe01b5b018495ab89e67ac857904e62879c4cf54b34a7d0ead42c8943aeeca3245f0316e409fa57ac0c3e986421b733997732edae935ed3a5e7fb1e8534efe80db7249b2001d8cb61ba83ae88f67df9a4aaf0c589529511c135e5e4637b2fcaa04301dc9b254beda1a93462d9729dc89027e8cbe875474a3f9a7ac796faf456ed96a8dad93a56d00652e185b000367009249efda8d385e2acf0c4ba996079e8c2c9ba1c856ec24a6b1a264a97c99ccfd128be6378caad18ca509b43ba36c9846b12ac9d234fd9d32a1ee520921e539107a9b1a40e5d83f86523a590f696833e8d75dc4580ee783efa7fc73701ec856a3b7d3bdebf52e1180c0d9b71c383d5c0b3537459599a49b903c911c15e2502d60e0d318e47c2bbc1e4ae553ac2ea58610a3b8b6f5762ed5504bcf42d47b3468a8125f83264de0f228a230640d5339aa76e5db755201ba8248af4d4602fb42f9dbe5c981846eebde22aef2274bda085ec5d73d0728f39d0830f4beaac74097ca07f887c146a934d102f32581cc098a6e61e9816b6855b4654b06f1b58f6fbe7e67e43f47b82edd7fa81ee85e507f0858f09cf7ec257148113c8978dd7f2bf5b453ef865205f8bb22548e3a1997287d081041f0fa579ccdaec11821a92d3c542bafbc3390a0a132c49eeda10a2e557594bb37a0b581b63a855c5791ddf82967c0
node apps/api/src/server.ts                                  # API on :8787
VITE_QORE_MODE=diana pnpm --filter @coherence/web dev        # web on :5173, /api proxied to :8787
```

Without these two values the API answers `503 misconfigured`: it never shows an unauthenticated verdict.

## Lab live: send a real job from the web (local demo only)

The API can let the web Lab send **real testnet jobs**, signed with the team's keys. It is off by default and only accepts jobs from the machine it runs on, with a token, one at a time, 6 at most:

```sh
COHERENCE_LAB_LIVE=1 COHERENCE_LAB_TOKEN=<16+ random characters> QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts
```

Modes: `honest-q`, `lazy-q`, and `cheat`, where the visitor plays Lazy Q, picks the 3 circuits it really runs and makes up the other 5. It is paid only if those are exactly the hidden traps, 1 chance in 56. Progress, with every transaction, comes from `GET /api/lab/runs/:runId`. See `apps/api/src/lab.ts`.

## Repository

| Path | What |
|---|---|
| `packages/types` | The shared contract: inbox posts, read model, API routes, fixtures |
| `packages/verdict` | Pure TS: Merkle root of results, trap commitment, scoring, `recheck` (runs in the browser) |
| `packages/chain` | QoreChain client (RDK 0.9.0) and in-memory mock, escrow transactions, ML-DSA keys, ML-KEM envelopes, chunked posts |
| `packages/registry` | `VerdictRegistry.sol` (EVM): trap re-count + ML-DSA-87 check with `pqcVerify`; compiled with solc-js, tested in an in-process EVM |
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
