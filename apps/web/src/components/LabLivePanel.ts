import { h, link } from "../lib/dom";
import { shortHash } from "../lib/format";
import { routeHref } from "../router";
import { CIRCUIT_COUNT, LabClient, canSend, togglePick, type LabMode, type LabRun, type LabStatus } from "../data/lab/labClient";
import { statusBadge } from "./StatusBadge";

/**
 * Lab live (local demo only): the visitor plays the lab and sends a REAL job on qorechain-diana
 * through Dev A's API. Hidden unless the API runs with COHERENCE_LAB_LIVE=1. Every step shows its
 * transaction. The token comes from VITE_LAB_TOKEN (local .env, never in the public build) or is typed.
 */
const MODES: { mode: LabMode; title: string; detail: string }[] = [
  { mode: "honest-q", title: "Honest Q", detail: "Runs the 8 circuits on a noisy quantum simulator" },
  { mode: "lazy-q", title: "Lazy Q", detail: "Returns random bits and hopes nobody checks" },
  { mode: "cheat", title: "Try to cheat", detail: "You play Lazy Q: run only 3 circuits, invent the rest" },
];

const POLL_MS = 1500;

function txLink(tx: { hash: string; explorerUrl?: string }): HTMLElement {
  return tx.explorerUrl
    ? h("a", { className: "tx-explorer", text: `${shortHash(tx.hash)} ↗`, attrs: { href: tx.explorerUrl, target: "_blank", rel: "noopener noreferrer" } })
    : h("code", { className: "code-value", text: shortHash(tx.hash) });
}

function circuitGrid(picks: number[], run?: LabRun, onToggle?: (index: number) => void): HTMLElement {
  const traps = new Set(run?.outcome?.trapIndices ?? []);
  const missed = new Set(run?.outcome?.missedTraps ?? []);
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

function runView(run: LabRun, picks: number[]): HTMLElement {
  const outcome = run.outcome;
  return h("div", { className: "lab-live-run", attrs: { "data-lab-run": run.status } },
    h("ol", { className: "lab-live-steps" },
      ...run.steps.map((step) => h("li", {},
        h("span", { className: "lab-live-step-label", text: step.label }),
        step.tx ? txLink(step.tx) : null,
      )),
      run.status === "running" ? h("li", { className: "lab-live-step-pending", text: "Working on qorechain-diana…" }) : null,
    ),
    run.status === "failed" ? h("p", { className: "lab-live-error", attrs: { role: "alert" }, text: `The run failed: ${run.error ?? "unknown error"}` }) : null,
    outcome ? h("div", { className: `lab-live-outcome lab-live-outcome--${outcome.settlement}` },
      h("div", { className: "recheck-result-heading" },
        h("h3", { text: outcome.settlement === "pay" ? "Paid. The work held up." : "Slashed. The traps caught it." }),
        statusBadge(outcome.settlement === "pay" ? "pass" : "slash", outcome.settlement === "pay" ? "PAY" : "SLASH"),
      ),
      h("p", { text: outcome.reason }),
      h("p", { className: "lab-live-hits", text: `Hidden-trap shots right: ${outcome.trapHits.join(" · ")} of 1,000` }),
      run.mode === "cheat" && outcome.trapIndices ? h("div", {},
        h("p", { className: "lab-live-hint", text: `The hidden traps were C${outcome.trapIndices.join(", C")}. You ran C${picks.join(", C")}.` }),
        circuitGrid(picks, run),
      ) : null,
      run.jobId ? link("Open the job’s evidence", routeHref({ name: "job", jobId: run.jobId }), "button button--primary") : null,
      run.batchIndex !== undefined ? h("p", { className: "lab-live-hint", text: `Settled in batch #${run.batchIndex}; final after the 1 h challenge window. The job ledger refreshes within 15 s.` }) : null,
    ) : null,
  );
}

export function labLivePanel(client = new LabClient()): HTMLElement {
  const section = h("section", { className: "panel live-lab", id: "live-lab", attrs: { "aria-labelledby": "live-lab-title", hidden: true } });
  let status: LabStatus | null = null;
  let mode: LabMode = "cheat";
  let picks: number[] = [];
  let run: LabRun | undefined;
  let message = "";
  let sending = false;
  // Audit #8: the token is a local-demo secret. Only a dev build may inline it, so a production
  // build can never ship COHERENCE_LAB_TOKEN inside its JavaScript bundle.
  const envToken = import.meta.env.DEV ? ((import.meta.env.VITE_LAB_TOKEN as string | undefined) ?? "") : "";
  const tokenInput = h("input", { className: "lab-live-token", attrs: { type: "password", autocomplete: "off", placeholder: "Lab token", "aria-label": "Lab token" } });

  const render = () => {
    const busy = sending || run?.status === "running" || status?.busy === true;
    const send = h("button", {
      className: "button button--primary",
      text: busy ? "A job is running…" : "Send a real job to the provider",
      attrs: { type: "button", "data-action": "lab-live-send", disabled: busy || !canSend(mode, picks) || status?.jobsLeft === 0 },
    });
    send.addEventListener("click", () => void submit());

    const children: (HTMLElement | null)[] = [
      h("div", { className: "recheck-intro" },
        h("div", {},
          h("p", { className: "section-kicker", text: "Lab live · qorechain-diana" }),
          h("h2", { text: "Play the lab. Send a real job.", id: "live-lab-title" }),
        ),
        h("span", { className: "local-badge", text: status?.jobsLeft !== undefined ? `Real testnet · ${status.jobsLeft} jobs left` : "Real testnet" }),
      ),
      h("p", { className: "panel-description", text: "This sends real transactions on the QoreChain testnet, signed with the team’s demo keys: sealed circuits, the provider’s run, the watchtower’s verdict and the escrow settlement, then a batch. Local demo only." }),
      h("fieldset", { className: "lab-live-modes" },
        h("legend", { className: "sr-only", text: "Provider" }),
        ...MODES.map((option) => {
          const input = h("input", { attrs: { type: "radio", name: "lab-live-mode", value: option.mode, checked: option.mode === mode, disabled: busy } });
          input.addEventListener("change", () => { mode = option.mode; render(); });
          return h("label", { className: "provider-option" },
            input,
            h("span", { className: "provider-option-copy" }, h("strong", { text: option.title }), h("small", { text: option.detail })),
            h("span", { className: "radio-mark", attrs: { "aria-hidden": "true" } }),
          );
        }),
      ),
      mode === "cheat" ? h("div", { className: "lab-live-cheat" },
        h("p", { className: "lab-live-hint", text: "Pick the 3 circuits Lazy Q really runs; it invents the other 5. It is paid only if your 3 are exactly the hidden traps: 1 chance in 56." }),
        circuitGrid(picks, undefined, busy ? undefined : (index) => { picks = togglePick(picks, index); render(); }),
      ) : null,
      envToken ? null : tokenInput,
      h("div", { className: "recheck-actions" }, send),
      message ? h("p", { className: "lab-live-error", attrs: { role: "alert" }, text: message }) : null,
      h("div", { attrs: { "aria-live": "polite" } }, run ? runView(run, run.execute ?? picks) : null),
    ];
    section.replaceChildren(...children.filter((child): child is HTMLElement => child !== null));
  };

  const poll = (runId: string) => {
    const timer = setInterval(async () => {
      if (!section.isConnected) { clearInterval(timer); return; }
      try {
        run = await client.run(runId);
        if (run.status !== "running") { clearInterval(timer); status = await client.status(); }
        render();
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
        render();
      }
    }, POLL_MS);
  };

  const submit = async () => {
    const token = envToken || tokenInput.value.trim();
    if (!token) { message = "Enter the lab token printed by the API."; render(); return; }
    sending = true;
    message = "";
    render();
    try {
      run = await client.start(mode, token, mode === "cheat" ? picks : undefined);
      poll(run.runId);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    } finally {
      sending = false;
      render();
    }
  };

  void client.status().then((value) => {
    status = value;
    if (!status) { section.remove(); return; }
    section.hidden = false;
    render();
  });

  return section;
}
