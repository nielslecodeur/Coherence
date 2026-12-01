import { h, link } from "../lib/dom";
import { routeHref } from "../router";
import { CIRCUIT_COUNT, canSend, togglePick, type LabMode } from "../data/lab/labClient";
import { statusBadge } from "./StatusBadge";
import type { SimRun, SimStep } from "@coherence/sim";
import { SIM_PICKS_EVENT, parseSimPicks } from "../lib/simHandoff";

/**
 * Lab simulation (every site, the public one included): the visitor plays the lab and runs a whole
 * job in the browser with the real cryptography (ML-KEM-1024 sealing, ML-DSA-87 signatures) and the
 * watchtower's own scoring code. Only the chain is simulated: nothing is sent, and the panel says so.
 * The engine is @coherence/sim (Dev A), loaded on first use.
 */
const MODES: { mode: LabMode; title: string; detail: string }[] = [
  { mode: "honest-q", title: "Honest Q", detail: "Runs the 8 circuits (its real noisy-simulator shots)" },
  { mode: "lazy-q", title: "Lazy Q", detail: "Returns random bits and hopes nobody checks" },
  { mode: "cheat", title: "Try to cheat", detail: "You play Lazy Q: run only 3 circuits, invent the rest" },
];
const ACTOR: Record<SimStep["actor"], string> = { lab: "LAB", provider: "PROVIDER", watchtower: "WATCHTOWER", escrow: "ESCROW", you: "YOU" };
const STEP_MS = 450;

function circuitGrid(picks: number[], run?: SimRun, onToggle?: (index: number) => void): HTMLElement {
  const traps = new Set(run?.outcome.trapIndices ?? []);
  const missed = new Set(run?.outcome.missedTraps ?? []);
  return h("div", { className: "lab-live-circuits", attrs: { role: "group", "aria-label": "Circuits" } },
    ...Array.from({ length: CIRCUIT_COUNT }, (_, index) => {
      const picked = picks.includes(index);
      const state = [picked ? "picked" : "", traps.has(index) ? "trap" : "", missed.has(index) ? "missed" : ""].filter(Boolean).join(" ");
      const label = `Circuit ${index}${traps.has(index) ? " · hidden trap" : ""}${missed.has(index) ? " · not run" : ""}`;
      const button = h("button", {
        className: `lab-live-circuit ${state}`,
        text: `C${index}`,
        attrs: { type: "button", "aria-pressed": picked ? "true" : "false", "aria-label": label, title: label, disabled: !onToggle },
      });
      if (onToggle) button.addEventListener("click", () => onToggle(index));
      return button;
    }),
  );
}

function stepItem(step: SimStep): HTMLElement {
  return h("li", { className: `lab-sim-step lab-sim-step--${step.actor}` },
    h("span", { className: "lab-sim-actor", text: ACTOR[step.actor] }),
    h("span", { className: "lab-live-step-label", text: step.label }),
    h("code", { className: "lab-sim-detail", text: step.detail }),
  );
}

export function labSimPanel(): HTMLElement {
  const section = h("section", { className: "panel live-lab lab-sim", id: "sim-lab", attrs: { "aria-labelledby": "sim-lab-title" } });
  let mode: LabMode = "cheat";
  let picks: number[] = [];
  let steps: SimStep[] = [];
  let run: SimRun | undefined;
  let running = false;
  let message = "";
  /** Set when the picks came from the machine's screen. */
  let handedOver = false;

  const render = () => {
    const go = h("button", {
      className: "button button--primary",
      text: running ? "Running in your browser…" : "Run the job in my browser",
      attrs: { type: "button", "data-action": "lab-sim-run", disabled: running || !canSend(mode, picks) },
    });
    go.addEventListener("click", () => void start());
    const outcome = run?.outcome;
    const children: (HTMLElement | null)[] = [
      h("div", { className: "recheck-intro" },
        h("div", {},
          h("p", { className: "section-kicker", text: "Lab simulation · in your browser" }),
          h("h2", { text: "Play the lab. Try to cheat.", id: "sim-lab-title" }),
        ),
        h("span", { className: "local-badge", text: "Simulation · nothing is sent to the chain" }),
      ),
      h("p", { className: "panel-description", text: "A whole job, here in your browser: the circuits and traps are really sealed with ML-KEM-1024, the provider and the watchtower really sign with ML-DSA-87, and the verdict comes from the watchtower’s own scoring code. Honest Q’s answers are re-drawn from its real Qiskit run. Only the chain is simulated." }),
      h("fieldset", { className: "lab-live-modes" },
        h("legend", { className: "sr-only", text: "Provider" }),
        ...MODES.map((option) => {
          const input = h("input", { attrs: { type: "radio", name: "lab-sim-mode", value: option.mode, checked: option.mode === mode, disabled: running } });
          input.addEventListener("change", () => { mode = option.mode; render(); });
          return h("label", { className: "provider-option" },
            input,
            h("span", { className: "provider-option-copy" }, h("strong", { text: option.title }), h("small", { text: option.detail })),
            h("span", { className: "radio-mark", attrs: { "aria-hidden": "true" } }),
          );
        }),
      ),
      mode === "cheat" ? h("div", { className: "lab-live-cheat" },
        h("p", { className: "lab-live-hint", text: handedOver
          ? `Your 3 picks from the machine's screen: C${picks.join(", C")}. This is a fresh job: its traps were hidden anew, and you will really run only those 3 circuits. Press Run.`
          : "Pick the 3 circuits you really run; you invent the other 5. You are paid only if your 3 are exactly the hidden traps: 1 chance in 56." }),
        circuitGrid(picks, undefined, running ? undefined : (index) => { picks = togglePick(picks, index); handedOver = false; render(); }),
      ) : null,
      h("div", { className: "recheck-actions" }, go),
      message ? h("p", { className: "lab-live-error", attrs: { role: "alert" }, text: message }) : null,
      h("div", { attrs: { "aria-live": "polite" } },
        steps.length ? h("ol", { className: "lab-live-steps lab-sim-steps" },
          ...steps.map(stepItem),
          running ? h("li", { className: "lab-live-step-pending", text: "Working…" }) : null,
        ) : null,
        outcome && !running ? h("div", { className: `lab-live-outcome lab-live-outcome--${outcome.settlement}` },
          h("div", { className: "recheck-result-heading" },
            h("h3", { text: outcome.settlement === "pay" ? "Paid. The work held up." : "Slashed. The traps caught it." }),
            statusBadge(outcome.settlement === "pay" ? "pass" : "slash", outcome.settlement === "pay" ? "PAY" : "SLASH"),
          ),
          h("p", { text: outcome.reason }),
          h("p", { className: "lab-live-hits", text: `Hidden-trap shots right: ${outcome.trapHits.join(" · ")} of 1,000 (30 % needed on each)` }),
          h("p", { className: "lab-live-hint", text: `The hidden traps were C${outcome.trapIndices.join(", C")}.${run?.execute ? ` You ran C${run.execute.join(", C")}.` : ""} ${outcome.recheckOk ? "Your browser re-checked the verdict: reproduced." : "Re-check failed."}` }),
          circuitGrid(run?.execute ?? [], run),
          link("See real jobs judged on qorechain-diana", routeHref({ name: "jobs" }), "button button--primary"),
        ) : null,
      ),
    ];
    section.replaceChildren(...children.filter((child): child is HTMLElement => child !== null));
  };

  const start = async () => {
    running = true;
    steps = [];
    run = undefined;
    message = "";
    render();
    try {
      const { simulateJob } = await import("@coherence/sim");
      run = await simulateJob({
        mode,
        execute: mode === "cheat" ? picks : undefined,
        onStep: async (step) => {
          steps = [...steps, step];
          render();
          await new Promise((resolve) => setTimeout(resolve, STEP_MS));
        },
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    } finally {
      running = false;
      render();
    }
  };

  // The machine's screen hands over its 3 picks: switch to "try to cheat" with them, ready to run.
  const onPicks = (event: Event) => {
    if (!section.isConnected) { window.removeEventListener(SIM_PICKS_EVENT, onPicks); return; }
    const given = parseSimPicks((event as CustomEvent).detail);
    if (!given || running) return;
    mode = "cheat";
    picks = given;
    handedOver = true;
    run = undefined;
    steps = [];
    render();
    section.querySelector<HTMLButtonElement>('[data-action="lab-sim-run"]')?.focus({ preventScroll: true });
  };
  window.addEventListener(SIM_PICKS_EVENT, onPicks);

  render();
  return section;
}
