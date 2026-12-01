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

/**
 * Brand emblem: an antique coin. Ancient assayers tested coins to expose counterfeits, which is what
 * Coherence's hidden traps do to a provider's answers. Thin rim, a beaded ring (the painting's dots),
 * a serif C. One colour (currentColor), no gradient.
 */
const COIN_BEADS = Array.from({ length: 30 }, (_, i) => {
  const angle = (i / 30) * 2 * Math.PI;
  return `<circle cx="${(20 + 15.7 * Math.cos(angle)).toFixed(2)}" cy="${(20 + 15.7 * Math.sin(angle)).toFixed(2)}" r="0.62"/>`;
}).join("");

function brandEmblem(className: string): HTMLElement {
  const mark = h("span", { className, attrs: { "aria-hidden": "true" } });
  mark.innerHTML = `<svg viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" class="coin-logo">
    <circle cx="20" cy="20" r="18.7" fill="none" stroke="currentColor" stroke-width="1.3"/>
    <g fill="currentColor">${COIN_BEADS}</g>
    <circle cx="20" cy="20" r="13.6" fill="none" stroke="currentColor" stroke-width="0.7"/>
    <path d="M25.3 14.9A7.4 7.4 0 1 0 25.3 25.1" fill="none" stroke="currentColor" stroke-width="2.3"/>
    <path d="M25.3 13.2V16.6M25.3 23.4V26.8" fill="none" stroke="currentColor" stroke-width="1.1"/>
  </svg>`;
  return mark;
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
        brandEmblem("brand-mark"),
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
        brandEmblem("footer-mark"),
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
