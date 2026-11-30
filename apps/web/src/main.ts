import "./styles/index.css";
import { pickDataSource } from "./data";
import { h } from "./lib/dom";
import { startRouter, type Route } from "./router";
import { mountLayout } from "./components/Layout";
import { LabView } from "./views/LabView";
import { ProvidersView } from "./views/ProvidersView";
import { JobsView } from "./views/JobsView";
import { JobDetailView } from "./views/JobDetailView";
import { ReceiptView } from "./views/ReceiptView";
import { NotFoundView } from "./views/NotFoundView";

const root = document.getElementById("app");
if (!root) throw new Error("Missing #app root");

const data = pickDataSource();
const layout = mountLayout(root, data.mode);
let renderSequence = 0;
let hasMountedView = false;

document.querySelector<HTMLAnchorElement>(".skip-link")?.addEventListener("click", (event) => {
  event.preventDefault();
  layout.main.focus();
  layout.main.scrollIntoView({ block: "start" });
});

function titleFor(route: Route): string {
  switch (route.name) {
    case "lab": return "Coherence — Quantum compute, independently checked";
    case "providers": return "Providers — Coherence";
    case "jobs": return "Job ledger — Coherence";
    case "job": return "Job evidence — Coherence";
    case "receipt": return `Receipt #${route.batchIndex} — Coherence`;
    case "not-found": return "Page not found — Coherence";
  }
}

function loadingView(): HTMLElement {
  return h("div", { className: "view loading-view", attrs: { role: "status" } },
    h("p", { className: "eyebrow", text: "Reading the evidence" }),
    h("h1", { text: "Loading the ledger…", id: "page-title", attrs: { tabindex: "-1" } }),
  );
}

async function render(route: Route): Promise<void> {
  const sequence = ++renderSequence;
  document.title = titleFor(route);
  layout.setCurrent(route);
  layout.main.replaceChildren(loadingView());
  window.scrollTo(0, 0);

  try {
    let view: HTMLElement;
    switch (route.name) {
      case "lab": view = await LabView(data); break;
      case "providers": view = await ProvidersView(data); break;
      case "jobs": view = await JobsView(data); break;
      case "job": view = await JobDetailView(data, route.jobId); break;
      case "receipt": view = await ReceiptView(data, route.batchIndex); break;
      case "not-found": view = NotFoundView(); break;
    }
    if (sequence !== renderSequence) return;
    layout.main.replaceChildren(view);
    if (hasMountedView) view.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    hasMountedView = true;
  } catch (error) {
    if (sequence !== renderSequence) return;
    const retry = h("button", { className: "button button--primary", text: "Try again", attrs: { type: "button" } });
    retry.addEventListener("click", () => void render(route));
    layout.main.replaceChildren(h("div", { className: "view error-view", attrs: { role: "alert" } },
      h("p", { className: "eyebrow", text: "Data source unavailable" }),
      h("h1", { text: "We couldn’t read the evidence.", id: "page-title", attrs: { tabindex: "-1" } }),
      h("p", { className: "page-lede", text: error instanceof Error ? error.message : "Unknown data error" }),
      retry,
    ));
  }
}

startRouter((route) => void render(route));
