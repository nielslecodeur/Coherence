# AI usage

Required for the Best AI-Native Build award.

## Human decisions

Noé and Niels chose Coherence, the demo path and its Lazy Q “wow” moment, the protocol architecture and contracts, the mock/Diana boundary, the file ownership split, and the cut order. Both validated that they could walk through the demo without a screen before the web build started. Noé assigned the implementation and review roles below.

## Agent workflow

- `kimi-k3.1-pro` piloted the `apps/web` build, integrated the views and components, ran the browser paths, and applied the responsive and accessibility fixes.
- `claude-haiku-5-5` implemented the small, isolated hash-router and formatting modules with their unit tests.
- `deepseek-v4.1-flash` implemented the bounded Providers view and its stylesheet.
- `deepseek-v4-pro` was reserved for architecture and planning, not view implementation.
- `glm-5.3` completed an independent read-only review of the web branch. Its findings on Diana-specific copy, pre-settlement payment wording, hard-coded provider naming, and open/running statuses were corrected and covered by new tests.
- `gemini-4-argon` completed the final bounded visual pass after functional review. It reviewed the six stylesheets and rendered DOM; session permissions did not allow it to read the screenshots outside the repository. Its four proposals for proof metrics, verdict hierarchy, meter status colours, and threshold styling were applied and checked in the browser at desktop, 390 px, and 320 px widths.

Agents worked against the frozen `@coherence/types` contracts and the real `@coherence/verdict` engine. The web mock derives evidence from the real simulator run fixtures; it does not invent roots, verdicts, Diana transactions, signatures, or chain verification. DOM rendering uses `textContent` and `createElement`, not HTML injection.

## Verification

- `pnpm test`: 17 verdict tests and 47 web tests passed on 1 December 2026.
- `pnpm typecheck`: passed for the TypeScript workspace.
- `uv run pytest` in `quantum/`: 3 circuit tests passed.
- `pnpm --filter @coherence/web build`: production build passed.
- Real browser checks covered Lab selection, Providers, all Jobs filters, Honest Q PASS, Lazy Q FAIL, tampered Merkle proof rejection, pending jobs, receipts, unknown routes, and desktop/390 px/320 px layouts. These checks caught and led to fixes for a mobile table overflow, hidden mobile job outcomes, redundant meter announcements, and a hash-router/skip-link conflict.

The chain, key, signature, and transaction security review remains a separate pre-freeze requirement for Dev A’s code; the web-only mock checks are not a substitute for it.

## Dev A: chain, quantum, watchtower, API (Niels)

**Agent:** Claude Code (`claude-opus-5-5`), working in the repository under `CLAUDE.md` and `docs/team-rules.md` (Dev A files only, `dev-a/*` branches, pull requests, no secrets in git, testnet only).

**Human decisions (Niels):** delegated tasks A1 to A8 in order with TDD on the escrow transactions (A2) and the watchtower decision (A4); kept merges, the faucet, the Discord request for the operator's testnet stake and the final submission as human steps; asked for the audit's Dev A findings to be fixed; decided which test QOR went to which account.

**What the agent did:**
- A1 to A7: read-model fixtures from the real Qiskit runs; `packages/chain` (mock and diana clients over the RDK, escrow transactions, ML-DSA-87 keys, ML-KEM-1024 envelopes); the job orchestrator and settlement watchtower with qledger fraud proofs; the read model and HTTP API; `threat-model.md` and the self-filling `PROOF.md` journal; the IBM runner (A8, optional).
- Found by testing against the RDK, not from the docs: a qledger-v1 inbox entry is at most 6 KiB (a fraud proof carrying a bigger one is malformed), so large posts are chunked; recorded in `docs/dx-notes.md` and the shared contract.
- Audit #7 (written by Noé): fixed findings 1 to 6 (lockfile and CI, counts validation, fail-closed watchtower authentication, escrow rebuilt from the job's terms, role-bound posts, bounded gzip). For each security fix it wrote hostile tests first and checked that they failed for the stated reason. It also found and fixed a related hole (a `provider.register` accepted from any poster) and a bug that would have stopped the first diana run (the proof-recording proxy broke account loading).
- On diana: moved faucet QOR between the demo accounts, registered the four ML-KEM-1024 keys, rehearsed its code read-only on four other teams' rollups (46 batches re-executed, no false alarm), then ran the whole flow on rollup `coherence-diana`; every transaction is logged in `docs/PROOF.md`. The run started when the agent meant to test the balance preflight, the operator's grant having just arrived: a human go-ahead had been planned first.

- `VerdictRegistry` (the first item of the cut order, picked up once the core was done): checked live that `pqcVerify` accepts our ML-DSA-87 verdicts before writing the contract; 12 tests in an in-process EVM with the real ML-DSA verification; a mutation check (removing the re-count or the signature check fails the tests); deployed on the diana EVM and both real verdicts recorded.
- Lab live API (asked by Niels, who preferred real testnet transactions to a simulation): a job sent from the web Lab runs the same `runJob` as the CLI, including "try to cheat" (the visitor picks the 3 circuits really run). Local demo only, with a token, loopback, a page-origin check and a job budget. Validated with a real cheating job on diana, which was slashed for missing a trap. The funding step was first blocked by the session's permission check, then done after Niels confirmed.
- Audit #8 (written by Noé, issue #27): fixed F1 (a malformed public post could take the read model down for good), F2 (reveals must replay), F3 (pay goes with pass), F6 (foreign escrow account), F7 (exact bps, 32-bit shots) and F8 (live lab on loopback), each with a hostile test first; re-checked on the real diana data.
- Lab simulation (`packages/sim`, plus a Lab panel for Noé's review): a whole job in the browser with the real ML-KEM-1024 and ML-DSA-87 cryptography and the watchtower's code, for the public site, checked in Chrome.
- Real IBM hardware: rehearsed the whole path on a local `FakeKingston` backend first (same transpilation and sampler, no IBM time). Then ran the job on `ibm_kingston` (traps 769/893/824), replayed it as Honest Q's answers in a real diana job (pay), and recorded the verdict on the EVM. The API key Niels pasted was saved once in Qiskit's local account file, outside the repository; rotating it after the event is advised.
- Switched GitHub Pages to GitHub Actions at Noé's request, after checking that the public build carries no key or token.

**What the agent could not or did not do:** funding the operator (needs the organisers); any message or submission on the team's behalf (texts were prepared, humans sent them). It merged pull requests only when Niels or Noé asked for it. Web changes (`apps/web`) go to Noé for review and are never merged by the agent.

**Security review (`/security-review`, Claude Code, 1 December 2026, whole repository):** no HIGH or MEDIUM finding; no secret in the repository or its history. Two low notes were addressed: the API's 500 errors no longer return raw messages, and the first-come provider id is documented in the threat model (limit 8).

**Verification (Dev A, final, 1 December 2026 evening):** tests verdict 31, chain 43, api 52, registry 12, sim 9, web 100; typecheck, web production build and CI green on main; `node scripts/diana-readcheck.ts coherence-diana`: no false alarm, receipt VALID.

**Verification (Dev A, 1 December 2026, clean clone of the audit branch):** `pnpm install --frozen-lockfile` from an empty store; typecheck passed; tests: verdict 28, chain 43, api 31 (33 with the diana-prep branch), web 47; web production build; `uv run pytest` 5 passed; `node apps/api/src/cli.ts demo` with real Qiskit (Honest Q ~80 % on the traps, paid; Lazy Q 0 %, slashed; withdrawal paid once; tampered batch challenged and rejected).


## Dev B follow-up: audit #7 items 7-11 (Noé)

**Agent:** Claude Code (`claude-opus-5-5`), in Noé's hackathon session, on `apps/web` only (branch `dev-b/audit-web`, PR #13).

**Human decision (Noé):** asked for the PR to be merged and every point addressed to Dev B to be done. The Lab question that the audit left to Noé was settled with the audit's safe default, read-only (D6 in `docs/decisions.md`), so that Noé can still reverse it.

**What the agent did:**
- First ran a spike to check that the RDK's `verifySettlementReceipt` works in **chain** mode against the public testnet API, and that this API allows calls from a browser (CORS). Then wired it into the receipt page. In a real browser, the batch 1 receipt is VALID with 6/6 checks, the same receipt with its state root altered is NOT VALID, and the rejected batch 2 has no receipt and is shown as unverified.
- Mock mode now serves the API's own fixtures, with a parity test that starts the API. The settlement timeline and the paid/slashed wording follow the batch's finality. Added the `/api` dev proxy, the read-only Lab with wording that depends on the mode, and the `malformed` Re-check fix. Each part has unit tests, plus one live Diana test (`COHERENCE_LIVE_DIANA=1`).
- Made a first cover image from the measured Diana results (later replaced, see below).

**What it did not do:** sign or send any transaction, merge PR #13 (blocked by the session's permissions; a human merges), fill in the project page or submit.

**Verification (1 December 2026):** tests verdict 28, chain 43, api 33, web 76 (+1 live); web typecheck and production build pass; browser checks with agent-browser, on desktop and at 390 px, in mock mode and in API mode.

## Dev B: web, demo video and cover, 1 December afternoon to the freeze (Noé)

**Agent:** Claude Code (`claude-opus-5-5`), in Noé's sessions, on `apps/web`, the README and the submission material. Branches `dev-b/*`, one pull request each (#16, #17, #19 to #24, #26, #36, #37).

**Human decisions (Noé):** the visual direction (a monolith painting, used with its author's permission, and the classical serif style); the "Spot the 3 hidden traps" game and its place on the machine's screen; that the public site shows a recorded Diana snapshot while real jobs are sent only from the local Lab; the video storyboard, its pace, its wording and its voice; which pull requests to merge. Noé reviewed every visual change in the browser.

**What the agent did:**
- Web: the `Verified on the EVM` badge, read with a plain `eth_call` to `VerdictRegistry.recorded()` and tested on real diana vectors (#16); the monolith theme and the antique-coin logo (#17, #19; the painting was upscaled with Google Gemini, then aligned by hand with a copy without the machine); the public site on GitHub Pages from a static snapshot of the Diana read model (#20); the Lab live panel that sends real testnet jobs through Dev A's API (#21); the page style on every route (#22); the trap game on real Diana jobs (#26).
- Audit #8, web side (#37): the API and snapshot data are validated before rendering, so one malformed post can no longer blank a page; the EVM badge requires the contract's `messageHash` to match the exact signed verdict; a receipt is VALID only if the core chain checks are present; the Lab token is never put in a production build. The fixes had been left in a local stash; they were moved to a branch from `main`, all workspace tests were run, and the published snapshot was checked to pass the new guards unchanged.
- A review of Dev A's web pull request #35 on Noé's request, and the README for the jury (#23, #36).
- Demo video: storyboard, screen recordings of the local site running on diana data (one real "try to cheat" job sent from the Lab live during the recording, slashed on chain), editing in Remotion, voiceover generated with Chatterbox text-to-speech and timed sentence by sentence with the captions. Every number and hash shown is read from diana, `PROOF.md` or IBM's records; nothing is mocked as on-chain.
- Cover image, rendered in Remotion from the same art.

**What it did not do:** fill in the project page, upload the video or submit (humans did); send any message on the team's behalf; touch real funds.

**Verification (2 December 2026, `main` after #37):** tests verdict 31, chain 43, api 52, registry 12, sim 9, web 115; typecheck, web production build and CI green; public site redeployed and checked in a browser (Lab, Jobs, Lazy Q, receipt, EVM badge still verified).
