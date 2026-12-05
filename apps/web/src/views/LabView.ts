import type { DataSource } from "../data";
import { arrowLink, h } from "../lib/dom";
import { routeHref } from "../router";
import { formatBps } from "../lib/format";
import { trapTotals } from "../components/TrapMeterList";
import { monolithStage } from "../components/MonolithStage";
import { labLivePanel } from "../components/LabLivePanel";
import { labSimPanel } from "../components/LabSimPanel";

export async function LabView(data: DataSource): Promise<HTMLElement> {
  const jobs = await data.getJobs();
  // Prefer a final job, else any job with a published verdict: the Lab only links to existing evidence.
  const pick = (providerId: string) => jobs.find((job) => job.providerId === providerId && job.status === "final" && job.verdict) ??
    jobs.find((job) => job.providerId === providerId && job.verdict);
  const honest = pick("honest-q");
  const lazy = pick("lazy-q");
  if (!honest?.verdict || !lazy?.verdict) throw new Error("The demo needs a judged Honest Q job and a judged Lazy Q job");
  const honestTotals = trapTotals(honest.verdict.traps);
  const lazyTotals = trapTotals(lazy.verdict.traps);
  const diana = data.mode === "diana";
  const receiptBatch = honest.settlementBatch?.batchIndex;

  // Demo order (audit of 5 Dec., point 4): start with the proof that is hardest to fake, then the traps,
  // then say who moves the money.
  const proofFirst = h("section", { className: "protocol-section proof-first", attrs: { "aria-labelledby": "proof-first-title" } },
    h("div", { className: "section-intro" },
      h("p", { className: "eyebrow", text: "Start here · thirty seconds" }),
      h("h2", { text: "Check the settlement yourself, then try to fake it.", id: "proof-first-title" }),
    ),
    h("ol", { className: "protocol-steps" },
      h("li", {},
        h("span", { className: "protocol-index", text: "01 / VERIFY" }),
        h("h3", { text: "A real receipt, checked by your browser" }),
        h("p", { text: "Honest Q’s payment sits in a qledger-v1 batch on QoreChain. Your browser checks its settlement receipt against the chain with the QoreChain RDK: VALID." }),
        receiptBatch === undefined ? null : arrowLink("Open the receipt", routeHref({ name: "receipt", batchIndex: receiptBatch })),
      ),
      h("li", {},
        h("span", { className: "protocol-index", text: "02 / TAMPER" }),
        h("h3", { text: "Change one root, get refused" }),
        h("p", { text: "On the same page, alter the receipt’s state root and verify again: NOT VALID. A batch the operator forged was rejected by the chain after the watchtower proved the fraud." }),
      ),
      h("li", {},
        h("span", { className: "protocol-index", text: "03 / TRAPS" }),
        h("h3", { text: "Then: why the lab paid" }),
        h("p", { text: "Hidden trap circuits decide pay or slash. On this testnet the watchtower holds the escrow key; anyone can re-check its verdict afterwards." }),
        arrowLink("See Lazy Q get caught", routeHref({ name: "job", jobId: lazy.jobId })),
      ),
    ),
  );

  const form = h("form", { className: "lab-form", attrs: { "aria-labelledby": "lab-form-title" } },
    h("div", { className: "lab-form-heading" },
      h("span", { className: "step-number", text: "01" }),
      h("div", {},
        h("h2", { text: "Open a judged job", id: "lab-form-title" }),
        h("p", { text: diana
          ? "Pick a provider to open the evidence of its job on qorechain-diana."
          : "Pick a provider to open the evidence of its pre-computed demo job." }),
      ),
    ),
    h("fieldset", { className: "provider-choice" },
      h("legend", { className: "sr-only", text: "Demo provider" }),
      ...[honest, lazy].map((job, index) => h("label", { className: "provider-option" },
        h("input", {
          attrs: { type: "radio", name: "provider", value: job.providerId, checked: index === 0 },
        }),
        h("span", { className: "provider-option-copy" },
          h("strong", { text: job.providerId === "honest-q" ? "Honest Q" : "Lazy Q" }),
          h("small", { text: job.providerId === "honest-q" ? "Noisy quantum simulator" : "Random answers · dishonest" }),
        ),
        h("span", { className: "radio-mark", attrs: { "aria-hidden": "true" } }),
      )),
    ),
    h("dl", { className: "job-spec" },
      h("div", {}, h("dt", { text: "Workload" }), h("dd", { text: "8 circuits · 12 measured qubits" })),
      h("div", {}, h("dt", { text: "Hidden traps" }), h("dd", { text: "3 Bernstein-Vazirani circuits" })),
      h("div", {}, h("dt", { text: "Shots per circuit" }), h("dd", { text: "1,000" })),
    ),
    h("button", { className: "button button--primary button--full", text: "Open the job’s evidence", attrs: { type: "submit", "data-action": "open-job" } }),
    h("p", { className: "form-disclaimer", text: diana
      ? "Read-only. These jobs were sealed, run and settled on qorechain-diana by the Coherence CLI (apps/api/src/cli.ts job). This page never signs or sends a transaction."
      : "Read-only mock. Circuits and results come from real local simulator runs; chain references are mock. This page never signs or sends a transaction; jobs are created by the Coherence CLI." }),
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const selected = new FormData(form).get("provider");
    const destination = selected === "lazy-q" ? lazy : honest;
    window.location.hash = routeHref({ name: "job", jobId: destination.jobId });
  });

  return h("div", { className: "view lab-view" },
    monolithStage(jobs),
    h("section", { className: "lab-intro", attrs: { "aria-labelledby": "page-title" } },
      h("p", { className: "eyebrow", text: "Post-quantum compute market · QoreChain" }),
      h("h1", { id: "page-title", attrs: { tabindex: "-1" } },
        "Don’t trust the answer.",
        h("span", { className: "hero-title-accent", text: "Re-check it." }),
      ),
      h("p", { className: "hero-lede", text: "Rent quantum compute without broadcasting your circuits or accepting results on faith. Hidden test circuits catch a provider that never ran the job." }),
      h("div", { className: "hero-actions" },
        h("button", {
          className: "button button--primary",
          text: "Verify a receipt",
          attrs: { type: "button" },
          on: { click: () => document.getElementById("proof-first-title")?.closest("section")?.scrollIntoView({ behavior: "smooth", block: "start" }) },
        }),
        h("button", {
          className: "button button--secondary",
          text: "Open the lab",
          attrs: { type: "button" },
          on: { click: () => document.getElementById("lab-run")?.scrollIntoView({ behavior: "smooth", block: "center" }) },
        }),
      ),
    ),
    proofFirst,
    h("section", { className: "hero lab-run-section" },
      h("div", { className: "hero-copy" },
        h("p", { className: "eyebrow", text: "The lab" }),
        h("h2", { className: "lab-run-title", text: "Two providers. One sealed workload. Three hidden traps." }),
        h("p", { className: "hero-lede", text: "Honest Q runs the circuits on a noisy simulator. Lazy Q returns random answers and hopes nobody checks. Open either job and recompute its verdict in your browser." }),
        h("ul", { className: "hero-assurances", attrs: { "aria-label": "Protocol guarantees" } },
          h("li", { text: "ML-KEM sealed" }),
          h("li", { text: "ML-DSA signed" }),
          h("li", { text: "Independently replayable" }),
        ),
      ),
      h("div", { className: "hero-lab", id: "lab-run" },
        h("div", { className: "lab-window-bar" },
          h("span", { className: "window-dots", text: "● ● ●", attrs: { "aria-hidden": "true" } }),
          h("span", { text: "COHERENCE / LAB_01" }),
          h("span", { className: "lab-live", text: diana ? "DIANA · READ-ONLY" : "MOCK · READ-ONLY" }),
        ),
        h("div", { className: "lab-window-body" }, form),
      ),
    ),
    // Lab simulation: every site, the public one included (real crypto in the browser, no chain).
    labSimPanel(),
    // Lab live: only against the local API (never on the public static snapshot site).
    diana && import.meta.env.VITE_QORE_SOURCE !== "snapshot" ? labLivePanel() : null,
    h("section", { className: "proof-strip", attrs: { "aria-label": "Measured demo parameters" } },
      h("div", { className: "proof-stat" }, h("strong", { text: formatBps(honestTotals.rateBps) }), h("span", { text: "Honest Q aggregate trap accuracy" })),
      h("div", { className: "proof-stat" }, h("strong", { text: `${lazyTotals.hits.toLocaleString("en-US")} / ${lazyTotals.shots.toLocaleString("en-US")}` }), h("span", { text: "Lazy Q correct hidden-trap shots" })),
      h("div", { className: "proof-stat" }, h("strong", { text: formatBps(honest.verdict.thresholdBps) }), h("span", { text: "Required on every hidden trap" })),
      h("div", { className: "proof-stat" }, h("strong", { text: "0" }), h("span", { text: "Trusted provider promises" })),
    ),
    h("section", { className: "protocol-section", attrs: { "aria-labelledby": "protocol-title" } },
      h("div", { className: "section-intro" },
        h("p", { className: "eyebrow", text: "A mystery shopper for quantum computers" }),
        h("h2", { text: "The circuit stays sealed. The excuse doesn’t survive.", id: "protocol-title" }),
      ),
      h("ol", { className: "protocol-steps" },
        h("li", {},
          h("span", { className: "protocol-index", text: "01 / SEAL" }),
          h("h3", { text: "Protect the workload" }),
          h("p", { text: "ML-KEM-1024 seals circuits for the chosen provider. The public inbox sees ciphertext and a trap commitment, not the workload." }),
        ),
        h("li", {},
          h("span", { className: "protocol-index", text: "02 / HIDE" }),
          h("h3", { text: "Hide the tests in plain sight" }),
          h("p", { text: "Three traps with known answers are permuted and disguised among real circuits. A lazy provider cannot know which answers to invent." }),
        ),
        h("li", {},
          h("span", { className: "protocol-index", text: "03 / PROVE" }),
          h("h3", { text: "Re-count before paying" }),
          h("p", { text: "ML-DSA signatures, Merkle proofs and revealed traps let any browser reproduce the verdict. Honest work is paid; random answers are slashed." }),
        ),
      ),
      h("p", { className: "scope-note", text: "Scope: the provider must decrypt its own circuits to run them. Today’s traps catch random answers, not a provider that inspects the circuits: we measured that it can tell them apart (docs/experiments). On this testnet the watchtower holds the escrow key and its verdict stays publicly re-checkable; the CoherenceEscrow contract removes that power (docs/threat-model.md)." }),
    ),
  );
}
