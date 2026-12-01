import type { DataMode } from "../data";
import type { Route } from "../router";
import { h, link } from "../lib/dom";
import landscape from "../assets/landscape.jpg";

const NAV_ITEMS = [
  { name: "lab", label: "Lab", href: "#/lab" },
  { name: "providers", label: "Providers", href: "#/providers" },
  { name: "jobs", label: "Jobs", href: "#/jobs" },
] as const;

export interface Layout {
  main: HTMLElement;
  setCurrent(route: Route): void;
}

export function mountLayout(root: HTMLElement, mode: DataMode): Layout {
  const nav = h("nav", { className: "site-nav", attrs: { "aria-label": "Primary navigation" } });
  const links = NAV_ITEMS.map((item) => {
    const anchor = link(item.label, item.href, "nav-link");
    anchor.dataset.route = item.name;
    nav.append(anchor);
    return anchor;
  });

  const modeBadge = h("span", {
    className: `environment-badge environment-badge--${mode}`,
    attrs: { title: mode === "mock" ? "Real run fixtures, mock chain references. No transaction can be sent." : "Diana API mode" },
  },
    h("span", { className: "environment-dot", attrs: { "aria-hidden": "true" } }),
    mode === "mock" ? "Mock · read only" : "Diana testnet",
  );

  const header = h("header", { className: "site-header" },
    h("div", { className: "header-inner" },
      h("a", { className: "brand", attrs: { href: "#/lab", "aria-label": "Coherence home" } },
        h("span", { className: "brand-mark", text: "C", attrs: { "aria-hidden": "true" } }),
        h("span", { className: "brand-name", text: "Coherence" }),
      ),
      nav,
      modeBadge,
    ),
  );

  const main = h("main", {
    className: "main-content",
    id: "main-content",
    attrs: { tabindex: "-1", "aria-labelledby": "page-title" },
  });

  const footer = h("footer", { className: "site-footer" },
    h("div", { className: "footer-inner" },
      h("p", { className: "footer-statement" },
        h("span", { className: "footer-mark", text: "C", attrs: { "aria-hidden": "true" } }),
        "Evidence over promises.",
      ),
      h("p", { className: "footer-tech" },
        "QoreChain · qledger-v1 · ML-KEM-1024 · ML-DSA · Art: ",
        h("a", { text: "Krzysztof Deptula", attrs: { href: "https://x.com/deptulaaa/status/2095518773985874223", target: "_blank", rel: "noopener noreferrer" } }),
        " (upscaled with Gemini)",
      ),
    ),
  );

  // The painting is the site's backdrop (the Lab lays the monolith over it; see MonolithStage).
  const scene = h("div", { className: "scene", attrs: { "aria-hidden": "true" } },
    h("div", { className: "scene-art" },
      h("img", { className: "scene-media", attrs: { src: landscape, alt: "", decoding: "async" } }),
    ),
  );

  root.replaceChildren(scene, header, main, footer);

  return {
    main,
    setCurrent(route) {
      const current = route.name === "job" || route.name === "receipt" ? "jobs" : route.name;
      for (const anchor of links) {
        if (anchor.dataset.route === current) anchor.setAttribute("aria-current", "page");
        else anchor.removeAttribute("aria-current");
      }
    },
  };
}
