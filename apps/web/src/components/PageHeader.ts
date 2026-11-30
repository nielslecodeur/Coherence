import { h, type Child } from "../lib/dom";

export function pageHeader(eyebrow: string, title: string, lede: string, ...actions: Child[]): HTMLElement {
  return h("section", { className: "page-heading" },
    h("div", { className: "page-heading-copy" },
      h("p", { className: "eyebrow", text: eyebrow }),
      h("h1", { text: title, id: "page-title", attrs: { tabindex: "-1" } }),
      h("p", { className: "page-lede", text: lede }),
    ),
    actions.length > 0 ? h("div", { className: "page-actions" }, ...actions) : null,
  );
}
