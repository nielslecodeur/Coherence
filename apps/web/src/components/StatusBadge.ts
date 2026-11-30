import type { JobStatus } from "@coherence/types";
import { formatStatus } from "../lib/format";
import { h } from "../lib/dom";

export type BadgeStatus = JobStatus | "pass" | "slash" | "mock" | "pending";

const ICONS: Record<BadgeStatus, string> = {
  open: "○",
  running: "◌",
  answered: "↗",
  verified: "✓",
  settled: "✓",
  final: "✓",
  pass: "✓",
  slash: "×",
  mock: "○",
  pending: "◌",
};

export function statusBadge(status: BadgeStatus, label?: string): HTMLElement {
  const defaultLabel = status === "pass" ? "Passed" : status === "slash" ? "Slashed" :
    status === "mock" ? "Mock" : status === "pending" ? "Pending" : formatStatus(status);
  return h("span", { className: `status-badge status-badge--${status}` },
    h("span", { className: "status-icon", text: ICONS[status], attrs: { "aria-hidden": "true" } }),
    label ?? defaultLabel,
  );
}
