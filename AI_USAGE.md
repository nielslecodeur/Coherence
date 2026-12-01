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
