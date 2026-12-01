# Coherence web

Read-only demo interface for the Coherence protocol: Lab, provider registry, job ledger, independent browser Re-check, and settlement receipt.

## Run

From the repository root:

```sh
pnpm --filter @coherence/web dev
```

Vite serves the app on `http://localhost:5173` by default. The hash routes are:

- `#/lab`
- `#/providers`
- `#/jobs`
- `#/jobs/:jobId`
- `#/receipts/:batchIndex`

## Data modes

The default is `VITE_QORE_MODE=mock`. The mock source serves the **same read-model fixtures as the API in mock mode** (`packages/types/fixtures/{providers,jobs,rollup}.json`, built by `scripts/build-fixtures.mjs` from the real Qiskit runs). `test/parity.test.ts` starts the API with `QORE_MODE=mock` and checks that both return identical providers, jobs, rollup and receipt identity. Mock transaction references are never rendered as explorer links, and a mock receipt is never verified.

`VITE_QORE_MODE=diana` reads the API under same-origin `/api`. In development and `vite preview`, Vite proxies `/api` to `http://localhost:8787` (override with `COHERENCE_API_URL`). Two processes:

```sh
# real testnet data (Dev A's API; needs the watchtower config, see the root README)
QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts
# or deterministic fixtures, no funds or network: QORE_MODE=mock node apps/api/src/server.ts
VITE_QORE_MODE=diana pnpm --filter @coherence/web dev
```

In production, serve the built app and the API behind one origin. The web app holds no private key and never sends a transaction: the Lab is **read-only** in every mode and links to jobs created by the CLI (`apps/api/src/cli.ts job`).

## Settlement receipt

On `#/receipts/:batchIndex` in diana mode the browser verifies the receipt itself with the RDK's `verifySettlementReceipt` in **chain** mode (lazy-loaded, public testnet REST API, CORS open). It re-reads the rollup's layer, the batch's state root, the anchor and the creator's ML-DSA-87 key. Only a full match shows **VALID**. **Test with an altered state root** must show **NOT VALID**. A mock receipt, a missing receipt, a receipt for another batch or rollup, or a network failure is shown as unverified or as an error, never as VALID. The real batch 1 receipt is in `test/fixtures/diana-receipt-batch1.json`; `COHERENCE_LIVE_DIANA=1 pnpm --filter @coherence/web test` verifies it against the chain.

The job timeline marks a settlement as finalized only when its batch is final. A transfer without a batch, a batch still in its challenge window, a challenged batch and a rejected batch are each shown differently.

## Re-check

On a finalized job, **Re-check in this browser** calls the real `recheck()` function from `@coherence/verdict`. It checks the trap commitment and Merkle proofs, recounts the shots, and compares the independently computed verdict with the published one. The tamper test changes a Merkle proof in a clone of the input and must report a `merkle` mismatch.

For Lazy Q, **Evidence consistent** and **Independent verdict: FAIL** are compatible: the published evidence is internally consistent, and that evidence proves the provider failed the hidden traps.

## Checks

```sh
pnpm --filter @coherence/web test
pnpm --filter @coherence/web typecheck
pnpm --filter @coherence/web build
```

The UI uses semantic vanilla TypeScript DOM, a single h1 per view, labelled regions, visible focus states, text and icons in addition to status colours, and responsive trap tables. Styles outside `tokens.css` consume design tokens rather than literal pixel or colour values.

## Verdict on the EVM (diana)

In diana mode, the job page reads `recorded(jobId)` from Dev A's `VerdictRegistry` (`0x55a906e5721a3efaf3d215b842b6b94a7523b725`, diana EVM, chain id 9800). This is a plain `eth_call` to `https://evm-testnet.qore.host` (CORS open), with no wallet and no EVM library. Before recording a verdict, the contract recounts the traps and checks the watchtower's ML-DSA-87 signature with the `pqcVerify` precompile. The badge reads **Verified on the EVM** only when the record exists and agrees with the page's verdict (pay or slash, and the lowest trap rate). Otherwise it reads **Mismatch**, **Not recorded** or **Could not read**. Override with `VITE_VERDICT_REGISTRY` and `VITE_EVM_RPC`.

To show the real diana data locally, the watchtower config is public in `docs/diana/watchtower.json`:

```sh
export WATCHTOWER_ADDRESS=$(node -p 'require("./docs/diana/watchtower.json").watchtowerAddress')
export WATCHTOWER_DSA_PUBKEY=$(node -p 'require("./docs/diana/watchtower.json").watchtowerDsaPublicKey')
QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts &
VITE_QORE_MODE=diana pnpm --filter @coherence/web dev
```

## Theme and art credit

The art is by **Krzysztof Deptula** ([@deptulaaa](https://x.com/deptulaaa/status/2095518773985874223)), used with his permission. The credit appears on the Lab and in the footer.

The page *is* the painting's sky, `#074476`, sampled at the top edge of the original frame. The painting is the backdrop of every page: `src/assets/landscape.jpg` is the same scene without the machine. Its top dissolves into the page sky, the island sits at the bottom of the screen, and a light sky veil keeps cream text legible.

On the Lab, the monolith (`monolith.jpg`, the same painting with the sealed quantum computer) is laid exactly over that backdrop. Scrolling blurs it, fades it and raises the landscape into view, so the machine disappears from the scene (`--stage-progress`, from `stageProgress`, tested).

Its screen shows the real re-check of the jobs: the traps, then PAY or SLASH.

The header floats on the sky. Text on the sky is cream. Cards, panels and the receipt are paper, with the ink palette, because `sky.css` re-scopes the colour tokens instead of rewriting each component.

The palette is sampled from the painting:
- gold for signal and verified results;
- CRT teal for sealed and passing;
- stone for paper;
- brick, added, for slashed and rejected.

Trap meters are dots, the shots.

Source: X only serves the art at 1290×720. `src/assets/monolith.jpg` (2752×1536) is a Gemini upscale of it, and `landscape.jpg` is a Gemini version without the machine, aligned pixel for pixel. Noé made both. Gemini redrew some fine details, so the credit says "upscaled with Gemini". Its sky is lighter than the page's (`#4f7ea5`), so the top 30% of the image fades into the deeper page sky, like a zenith.

The cover `docs/cover.png` (source `docs/cover.html`) uses the same art.

## Public site (GitHub Pages)

**https://nielslecodeur.github.io/Coherence/**: the web app in diana mode, reading `public/snapshot.json`, a recorded copy of the Diana read model. There is no server and no key.

The workflow `.github/workflows/pages.yml` runs on every push to `main`:
1. It refreshes the snapshot from the chain with `node scripts/snapshot-diana.mjs`. This is read-only, and uses the public watchtower config in `docs/diana/watchtower.json`. If the testnet is unreachable, it keeps the committed snapshot.
2. It runs the web tests. They gate the deploy: the snapshot must hold real hashes, and every judged job must re-check.
3. It builds with `VITE_QORE_MODE=diana VITE_QORE_SOURCE=snapshot` and deploys.

Receipt verification, the EVM badge and the Re-check still run live in the visitor's browser against qorechain-diana.

The Lab live (sending a real job) is **not** on the public site: it signs with the team's keys and stays a local demo.

One-time setting: Settings > Pages > Source: **GitHub Actions**.

## Lab live (local demo, real testnet jobs)

When the API runs with the live lab on, the Lab shows a panel: **Play the lab. Send a real job.** It sends Honest Q, Lazy Q, or **Try to cheat**, where you pick the 3 circuits Lazy Q really runs and it is paid only if they are exactly the hidden traps (1 in 56). The panel follows each step with its transaction, then reveals the traps.

```sh
COHERENCE_LAB_LIVE=1 COHERENCE_LAB_TOKEN=<16+ chars> QORE_MODE=diana QORE_ROLLUP_ID=coherence-diana node apps/api/src/server.ts
VITE_QORE_MODE=diana VITE_LAB_TOKEN=<same token> pnpm --filter @coherence/web dev   # or type the token in the panel
```

The panel is hidden when the live lab is off, and never shown on the public snapshot site. The token belongs in a local `.env` only. The API also requires the request to come from its own machine.
