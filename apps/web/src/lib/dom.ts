export type Child = Node | string | null | undefined | false;

export interface ElementProps {
  className?: string;
  id?: string;
  text?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  on?: Partial<Record<keyof HTMLElementEventMap, (event: Event) => void>>;
}

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: ElementProps = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.id) node.id = props.id;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const [name, listener] of Object.entries(props.on ?? {})) {
    if (listener) node.addEventListener(name, listener);
  }
  node.append(...children.filter((child): child is Node | string => child !== null && child !== undefined && child !== false)
    .map((child) => typeof child === "string" ? document.createTextNode(child) : child));
  return node;
}

export function link(label: string, href: string, className = "text-link"): HTMLAnchorElement {
  return h("a", { className, text: label, attrs: { href } });
}

export function arrowLink(label: string, href: string, className = "arrow-link"): HTMLAnchorElement {
  return h("a", { className, attrs: { href } },
    h("span", { text: label }),
    h("span", { className: "arrow", text: "↗", attrs: { "aria-hidden": "true" } }),
  );
}

export function codeValue(value: string, label?: string): HTMLElement {
  return h("code", {
    className: "code-value",
    text: value,
    attrs: { title: label ?? value, "aria-label": label ? `${label}: ${value}` : value },
  });
}
