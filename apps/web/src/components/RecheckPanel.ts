import type { JobView } from "@coherence/types";
import { recheck, type RecheckInput, type RecheckResult } from "@coherence/verdict";
import { h } from "../lib/dom";
import { statusBadge } from "./StatusBadge";

function inputFor(job: JobView): RecheckInput {
  if (!job.resultRoot || !job.verdict || !job.reveal) throw new Error("Re-check needs a verdict and revealed evidence");
  return {
    trapCommitment: job.trapCommitment,
    resultRoot: job.resultRoot,
    shots: job.params.shots,
    verdict: job.verdict,
    reveal: job.reveal,
  };
}

function resultView(result: RecheckResult, tampered: boolean): HTMLElement {
  const evidenceLabel = result.ok ? "Evidence consistent" : "Mismatch detected";
  return h("div", { className: `recheck-result${result.ok ? "" : " recheck-result--invalid"}`, attrs: { "data-recheck-result": result.ok ? "valid" : "invalid" } },
    h("div", { className: "recheck-result-heading" },
      h("div", {},
        h("p", { className: "section-kicker", text: tampered ? "Tamper test" : "Browser result" }),
        h("h3", { text: evidenceLabel }),
      ),
      statusBadge(result.ok ? "pass" : "slash", result.ok ? "Reproduced" : "Rejected"),
    ),
    result.reasons.includes("malformed") ? h("ul", { className: "evidence-checks" },
      h("li", { text: "× Evidence is malformed: it cannot even be checked" }),
      h("li", { text: "– Trap commitment not checked" }),
      h("li", { text: "– Merkle proofs not checked" }),
      h("li", { text: "– Published verdict not checked" }),
    ) : h("ul", { className: "evidence-checks" },
      h("li", { text: `${result.reasons.includes("commitment") ? "×" : "✓"} Trap commitment ${result.reasons.includes("commitment") ? "does not match" : "matches the revealed secrets"}` }),
      h("li", { text: `${result.reasons.includes("merkle") ? "×" : "✓"} Merkle proofs ${result.reasons.includes("merkle") ? "failed" : "link every trap to the signed result root"}` }),
      h("li", { text: `${result.reasons.includes("verdict") ? "×" : "✓"} Published verdict ${result.reasons.includes("verdict") ? "cannot be reproduced" : "reproduced shot for shot"}` }),
    ),
    result.ok ? h("p", { className: "independent-verdict" },
      h("strong", { text: result.pass ? "Independent verdict: PASS." : "Independent verdict: FAIL." }),
      result.pass ? " The payment decision is supported by the revealed evidence." : " The slash is confirmed: the provider missed the hidden traps.",
    ) : h("p", { className: "independent-verdict", text: `Reason codes: ${result.reasons.join(", ")}. The published result must not be trusted.` }),
  );
}

export function recheckPanel(job: JobView): HTMLElement | null {
  if (!job.reveal || !job.verdict) return null;
  const live = h("div", { className: "recheck-live", attrs: { "aria-live": "polite", "aria-atomic": "true" } });
  const runButton = h("button", { className: "button button--primary", text: "Re-check in this browser", attrs: { type: "button", "data-action": "recheck" } });
  const tamperButton = h("button", { className: "button button--secondary", text: "Test with a tampered proof", attrs: { type: "button", "data-action": "tamper" } });

  runButton.addEventListener("click", () => {
    live.replaceChildren(resultView(recheck(inputFor(job)), false));
  });
  tamperButton.addEventListener("click", () => {
    const input = inputFor(job);
    input.reveal = structuredClone(input.reveal);
    input.reveal.proofs[0][0] = "00".repeat(32);
    live.replaceChildren(resultView(recheck(input), true));
  });

  return h("section", { className: "panel recheck-panel", attrs: { "aria-labelledby": "recheck-title" } },
    h("div", { className: "recheck-intro" },
      h("div", {},
        h("p", { className: "section-kicker", text: "Don’t take our word for it" }),
        h("h2", { text: "Recompute the verdict yourself", id: "recheck-title" }),
      ),
      h("span", { className: "local-badge", text: "Local · no wallet" }),
    ),
    h("p", { className: "panel-description", text: "Your browser checks the original commitment, follows every Merkle proof and recounts the hidden-trap shots with the same tested engine as the watchtower. No quantum circuit is re-executed." }),
    h("div", { className: "recheck-actions" }, runButton, tamperButton),
    live,
  );
}
