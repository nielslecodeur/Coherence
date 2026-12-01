import type { JobView, TxRef } from "@coherence/types";
import { h, codeValue } from "../lib/dom";
import { shortHash } from "../lib/format";
import type { DataMode } from "../data";
import { isMockHash, settlementStepCopy } from "../lib/settlement";

const STEPS = [
  ["open", "Job opened", "Circuits sealed · trap commitment posted"],
  ["traps", "Watchtower briefed", "Trap secrets sealed for the watchtower"],
  ["result", "Results signed", "Provider committed to every circuit’s counts"],
  ["verdict", "Verdict published", "Trap scores and settlement signed"],
  ["reveal", "Evidence revealed", "Traps, counts and Merkle proofs made public"],
] as const;

export function txTimeline(job: JobView, mode: DataMode): HTMLElement {
  return h("section", { className: "panel timeline-panel", attrs: { "aria-labelledby": "timeline-title" } },
    h("p", { className: "section-kicker", text: "Public trail" }),
    h("h2", { text: "From sealed job to settlement", id: "timeline-title" }),
    h("ol", { className: "timeline" },
      ...STEPS.map(([key, label, description]) => {
        const tx = job.txs[key];
        return step(tx ? { done: true, label, description, pendingLabel: "" } : { done: false, label, description, pendingLabel: "Waiting" }, tx, mode);
      }),
      step(settlementStepCopy(job), job.txs.settlement, mode),
    ),
  );
}

function step(copy: { done: boolean; label: string; description: string; pendingLabel: string }, tx: TxRef | undefined, mode: DataMode): HTMLElement {
  const mock = tx ? mode === "mock" || isMockHash(tx.hash) : false;
  const reference = tx ? codeValue(shortHash(tx.hash), `Transaction ${copy.label}`) : null;
  const explorer = tx && !mock && tx.explorerUrl ? h("a", {
    className: "tx-explorer",
    text: "Explorer ↗",
    attrs: { href: tx.explorerUrl, target: "_blank", rel: "noopener noreferrer" },
  }) : tx && mock ? h("span", { className: "mock-reference", text: "Mock reference" }) : null;
  return h("li", { className: `timeline-step ${copy.done ? "timeline-step--done" : "timeline-step--pending"}`, attrs: { "data-done": copy.done ? "true" : "false" } },
    h("span", { className: "timeline-dot", text: copy.done ? "✓" : "○", attrs: { "aria-hidden": "true" } }),
    h("div", { className: "timeline-copy" },
      h("h3", { text: copy.label }),
      h("p", { text: copy.description }),
      tx ? h("div", { className: "tx-reference" }, reference, explorer) : null,
      copy.done ? null : h("span", { className: "pending-label", text: copy.pendingLabel }),
    ),
  );
}
