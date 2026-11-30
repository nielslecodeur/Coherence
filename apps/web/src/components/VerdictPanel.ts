import type { JobView } from "@coherence/types";
import { formatBps, formatUqor } from "../lib/format";
import { h } from "../lib/dom";
import { trapTotals } from "./TrapMeterList";
import { statusBadge } from "./StatusBadge";

export function verdictPanel(job: JobView): HTMLElement | null {
  if (!job.verdict) return null;
  const { pass, traps } = job.verdict;
  const totals = trapTotals(traps);
  const totalAmount = formatUqor((BigInt(job.priceUqor) + BigInt(job.bondUqor)).toString());
  return h("section", { className: `verdict-card verdict-card--${pass ? "pass" : "slash"}`, attrs: { "aria-labelledby": "verdict-title" } },
    h("div", { className: "verdict-topline" },
      h("p", { className: "section-kicker", text: "Watchtower verdict" }),
      statusBadge(pass ? "pass" : "slash", pass ? "All traps passed" : "Traps failed"),
    ),
    h("h2", { text: pass ? "Work verified. Provider paid." : "Payment refused. Bond slashed.", id: "verdict-title" }),
    h("div", { className: "verdict-figure" },
      h("strong", { text: `${totals.hits.toLocaleString("en-US")} / ${totals.shots.toLocaleString("en-US")}` }),
      h("span", { text: "correct hidden-trap shots" }),
    ),
    h("div", { className: "verdict-meta" },
      h("p", {}, h("strong", { text: formatBps(totals.rateBps) }), ` aggregate accuracy · ${formatBps(job.verdict.thresholdBps)} required per trap`),
      h("p", { text: pass ? `${totalAmount} released to the provider: job price plus returned bond.` : `${totalAmount} returned to the lab: refused job price plus Lazy Q’s slashed bond.` }),
    ),
  );
}
