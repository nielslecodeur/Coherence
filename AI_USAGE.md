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

**What the agent could not or did not do:** merging pull requests (blocked by the session's permissions, so a human merges), funding the operator (needs the organisers), any message or submission on the team's behalf (texts were prepared, humans sent them).

**Security review (`/security-review`, Claude Code, 1 December 2026, whole repository):** no HIGH or MEDIUM finding; no secret in the repository or its history. Two low notes were addressed: the API's 500 errors no longer return raw messages, and the first-come provider id is documented in the threat model (limit 8).

**Verification (Dev A, 1 December 2026, clean clone of the audit branch):** `pnpm install --frozen-lockfile` from an empty store; typecheck passed; tests: verdict 28, chain 43, api 31 (33 with the diana-prep branch), web 47; web production build; `uv run pytest` 5 passed; `node apps/api/src/cli.ts demo` with real Qiskit (Honest Q ~80 % on the traps, paid; Lazy Q 0 %, slashed; withdrawal paid once; tampered batch challenged and rejected).

