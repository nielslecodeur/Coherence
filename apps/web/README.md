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

The default is `VITE_QORE_MODE=mock`. The mock source derives its jobs from the real simulator run fixtures in `packages/types/fixtures/runs/`, using `@coherence/verdict` for commitments, Merkle proofs, scores, and verdicts. It sends no transaction. Transaction references, signatures, and receipts are explicitly marked as mock; a mock receipt is not chain-verified.

After Dev A exposes the read API, set `VITE_QORE_MODE=diana` in a local, uncommitted `.env`. The views remain unchanged: `ApiDataSource` reads the five same-origin routes under `/api` (`providers`, `jobs`, `jobs/:id`, `receipts/:batchIndex`, and `rollup`). The web app contains no private keys and submits no chain transaction.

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
