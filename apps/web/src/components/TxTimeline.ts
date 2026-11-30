import type { JobView } from "@coherence/types";
import { h, codeValue } from "../lib/dom";
import { shortHash } from "../lib/format";
import type { DataMode } from "../data";

const STEPS = [
  ["open", "Job opened", "Circuits sealed · trap commitment posted"],
  ["traps", "Watchtower briefed", "Trap secrets sealed for the watchtower"],
  ["result", "Results signed", "Provider committed to every circuit’s counts"],
  ["verdict", "Verdict published", "Trap scores and settlement signed"],
  ["reveal", "Evidence revealed", "Traps, counts and Merkle proofs made public"],
  ["settlement", "Settlement finalized", "qledger transfer included in a final batch"],
] as const;

export function txTimeline(job: JobView, mode: DataMode): HTMLElement {
  return h("section", { className: "panel timeline-panel", attrs: { "aria-labelledby": "timeline-title" } },
    h("p", { className: "section-kicker", text: "Public trail" }),
    h("h2", { text: "From sealed job to settlement", id: "timeline-title" }),
    h("ol", { className: "timeline" }, ...STEPS.map(([key, label, description]) => {
      const tx = job.txs[key];
      const reference = tx ? codeValue(shortHash(tx.hash), `Transaction ${label}`) : null;
      const explorer = tx?.explorerUrl ? h("a", {
        className: "tx-explorer",
        text: "Explorer ↗",
        attrs: { href: tx.explorerUrl, target: "_blank", rel: "noopener noreferrer" },
      }) : tx && mode === "mock" ? h("span", { className: "mock-reference", text: "Mock reference" }) : null;
      return h("li", { className: `timeline-step ${tx ? "timeline-step--done" : "timeline-step--pending"}` },
        h("span", { className: "timeline-dot", text: tx ? "✓" : "○", attrs: { "aria-hidden": "true" } }),
        h("div", { className: "timeline-copy" },
          h("h3", { text: label }),
          h("p", { text: description }),
          tx ? h("div", { className: "tx-reference" }, reference, explorer) : h("span", { className: "pending-label", text: "Waiting" }),
        ),
      );
    })),
  );
}
