import { h, link } from "../lib/dom";

export function NotFoundView(): HTMLElement {
  return h("div", { className: "view not-found-view" },
    h("p", { className: "eyebrow", text: "404 · outside the ledger" }),
    h("h1", { text: "This page left no evidence.", id: "page-title", attrs: { tabindex: "-1" } }),
    h("p", { className: "page-lede", text: "The route does not exist, or the requested job is not in this data source." }),
    link("Return to the job ledger", "#/jobs", "button button--primary"),
  );
}
