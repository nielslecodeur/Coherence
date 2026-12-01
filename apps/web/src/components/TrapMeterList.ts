import type { JobView, TrapScore } from "@coherence/types";
import { formatBps } from "../lib/format";
import { h } from "../lib/dom";
import { statusBadge } from "./StatusBadge";

export function trapTotals(traps: TrapScore[]): { hits: number; shots: number; rateBps: number } {
  const hits = traps.reduce((total, trap) => total + trap.hits, 0);
  const shots = traps.reduce((total, trap) => total + trap.shots, 0);
  return { hits, shots, rateBps: shots === 0 ? 0 : Math.floor(hits * 10000 / shots) };
}

function meter(trap: TrapScore, thresholdBps: number): HTMLElement {
  const track = h("span", {
    className: "meter-track",
    attrs: {
      role: "meter",
      "aria-label": `Circuit ${trap.index} accuracy, threshold ${formatBps(thresholdBps)}`,
      "aria-valuemin": 0,
      "aria-valuemax": 10000,
      "aria-valuenow": trap.rateBps,
      "aria-valuetext": formatBps(trap.rateBps),
      title: `${trap.hits} of ${trap.shots} shots · threshold ${formatBps(thresholdBps)}`,
    },
  });
  const fill = h("span", { className: "meter-fill", attrs: { "aria-hidden": "true" } });
  fill.style.setProperty("--score", `${trap.rateBps / 100}%`);
  const threshold = h("span", { className: "meter-threshold", attrs: { "aria-hidden": "true" } });
  threshold.style.setProperty("--threshold", `${thresholdBps / 100}%`);
  track.append(fill, threshold);
  return h("div", { className: "meter-with-value" }, track,
    h("strong", { text: formatBps(trap.rateBps), attrs: { "aria-hidden": "true" } }));
}

/** A meter list with a semantic table twin: every value is visible and keyboard-readable. */
export function trapMeterList(job: JobView): HTMLElement {
  if (!job.verdict) return h("p", { className: "empty-state", text: "Trap scores appear when the watchtower publishes its verdict." });
  const { traps, thresholdBps } = job.verdict;
  return h("section", { className: "panel trap-panel", attrs: { "aria-labelledby": "trap-results-title" } },
    h("div", { className: "panel-heading" },
      h("div", {},
        h("p", { className: "section-kicker", text: "Hidden-test results" }),
        h("h2", { text: "Three circuits the provider couldn’t predict", id: "trap-results-title" }),
      ),
      h("span", { className: "threshold-label", text: `Minimum ${formatBps(thresholdBps)} on every trap` }),
    ),
    h("div", { className: "table-wrap" },
      h("table", { className: "trap-table" },
        h("caption", { className: "sr-only", text: "Accuracy of each hidden Bernstein-Vazirani trap circuit against the required threshold" }),
        h("thead", {},
          h("tr", {},
            h("th", { className: "trap-circuit", text: "Trap circuit", attrs: { scope: "col" } }),
            h("th", { className: "trap-shots", text: "Correct shots", attrs: { scope: "col" } }),
            h("th", { className: "trap-accuracy", text: "Accuracy vs. threshold", attrs: { scope: "col" } }),
            h("th", { className: "trap-result", text: "Result", attrs: { scope: "col" } }),
          ),
        ),
        h("tbody", {}, ...traps.map((trap) => h("tr", {},
          h("th", { className: "trap-circuit", attrs: { scope: "row" } },
            `Circuit ${trap.index}`,
            h("small", { className: "trap-shots-inline", text: `${trap.hits.toLocaleString("en-US")} / ${trap.shots.toLocaleString("en-US")} correct` })),
          h("td", { className: "trap-shots numeric", text: `${trap.hits.toLocaleString("en-US")} / ${trap.shots.toLocaleString("en-US")}` }),
          h("td", { className: "trap-accuracy" }, meter(trap, thresholdBps)),
          h("td", { className: "trap-result" }, statusBadge(trap.pass ? "pass" : "slash", trap.pass ? "Above" : "Below")),
        ))),
      ),
    ),
    h("p", { className: "panel-note", text: "The vertical rule marks the required threshold. Every trap must pass independently; an average cannot hide a failed circuit." }),
  );
}
