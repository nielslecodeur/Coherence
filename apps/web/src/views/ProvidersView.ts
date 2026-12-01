import { DEFAULT_PARAMS, type JobView, type ProviderView } from "@coherence/types";
import { pageHeader } from "../components/PageHeader";
import { statusBadge, type BadgeStatus } from "../components/StatusBadge";
import type { DataSource } from "../data";
import { arrowLink, h, link } from "../lib/dom";
import { formatBackend, formatUqor, shortHash } from "../lib/format";
import { routeHref } from "../router";

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

/** Prefer the job that carries both a verdict and a backend, then the most complete one. */
function latestJobFor(provider: ProviderView, jobs: JobView[]): JobView | undefined {
  const owned = jobs.filter((job) => job.providerId === provider.providerId);
  return owned.find((job) => job.verdict !== undefined && job.backend !== undefined)
    ?? owned.find((job) => job.verdict !== undefined)
    ?? owned.find((job) => job.backend !== undefined)
    ?? owned[0];
}

function providerStatus(provider: ProviderView): { status: BadgeStatus; label: string } {
  if (provider.jobsSlashed > 0) return { status: "slash", label: "Slashed after verification" };
  if (provider.jobsPassed > 0) return { status: "pass", label: "Paid after verification" };
  return { status: "pending", label: "No settled job yet" };
}

function providerSummary(provider: ProviderView): string {
  if (provider.jobsSlashed > 0) {
    return "The hidden traps did not reproduce this provider’s answers. The verdict sent the price and bond back to the lab.";
  }
  if (provider.jobsPassed > 0) {
    return "Cleared every hidden trap and was paid from escrow. The revealed evidence stays public and replayable.";
  }
  return "Registered, with no verified job on the ledger yet.";
}

function jobLinkLabel(job: JobView): string {
  if (job.verdict === undefined) return "Inspect the pending job";
  return job.verdict.pass ? "Inspect the paid job" : "Inspect the slashed job";
}

function fact(label: string, value: string | HTMLElement): HTMLElement {
  return h("div", { className: "providers-fact" },
    h("dt", { className: "providers-fact-label", text: label }),
    h("dd", { className: "providers-fact-value" }, value),
  );
}

function providerCard(provider: ProviderView, job: JobView | undefined): HTMLElement {
  const record = providerStatus(provider);
  const modifier = provider.jobsSlashed > 0
    ? " providers-card--flagged"
    : provider.jobsPassed > 0 ? " providers-card--clean" : "";

  return h("li", { className: `providers-card${modifier}` },
    h("div", { className: "providers-card-top" },
      h("span", { className: "providers-avatar", text: initials(provider.name), attrs: { "aria-hidden": "true" } }),
      h("div", { className: "providers-identity" },
        h("p", { className: "providers-kicker", text: provider.providerId }),
        h("h3", { className: "providers-name", text: provider.name }),
      ),
      h("div", { className: "providers-status" }, statusBadge(record.status, record.label)),
    ),
    h("p", { className: "providers-summary", text: providerSummary(provider) }),
    h("dl", { className: "providers-facts" },
      fact("Price per job", formatUqor(provider.priceUqor)),
      fact("Bond at stake", formatUqor(provider.bondUqor)),
      fact("Jobs passed", provider.jobsPassed.toLocaleString("en-US")),
      fact("Jobs slashed", provider.jobsSlashed.toLocaleString("en-US")),
      fact("Backend", job?.backend ? formatBackend(job.backend) : "No result yet"),
      fact("Latest job", job ? statusBadge(job.status) : statusBadge("pending", "No job yet")),
    ),
    h("div", { className: "providers-actions" },
      job
        ? arrowLink(jobLinkLabel(job), routeHref({ name: "job", jobId: job.jobId }))
        : link("Browse all jobs", routeHref({ name: "jobs" })),
      job ? h("span", { className: "providers-action-hint", text: `Job ${shortHash(job.jobId, 8, 4)}` }) : null,
    ),
  );
}

export async function ProvidersView(data: DataSource): Promise<HTMLElement> {
  const [providers, jobs] = await Promise.all([data.getProviders(), data.getJobs()]);
  const params = jobs[0]?.params ?? DEFAULT_PARAMS;
  const workload = `${params.circuitCount} circuits, ${params.trapCount} hidden traps, ${params.shots.toLocaleString("en-US")} shots each`;
  const note = data.mode === "mock"
    ? "Mock data: outcomes derive from pre-computed simulator runs and settlement references are mock. No live transaction is claimed."
    : "Read-only view of the Diana testnet read model.";

  return h("div", { className: "view providers-view" },
    pageHeader(
      "Provider registry",
      "Two providers. One hidden test.",
      "Each provider quotes a price and posts a bond. Hidden Bernstein-Vazirani traps decide who gets paid and whose bond returns to the lab.",
      link("All jobs", routeHref({ name: "jobs" }), "button button--secondary"),
    ),
    h("section", { className: "providers-board", attrs: { "aria-labelledby": "providers-board-title" } },
      h("div", { className: "providers-board-head" },
        h("h2", { className: "providers-board-title", text: "Provider scoreboard", id: "providers-board-title" }),
        h("p", { className: "providers-board-lede", text: `Backend and job status are read from each provider’s corresponding job. Every provider faces the same workload: ${workload}.` }),
      ),
      providers.length === 0
        ? h("p", { className: "providers-empty", text: "No provider is registered yet." })
        : h("ul", { className: "providers-grid" },
            ...providers.map((provider) => providerCard(provider, latestJobFor(provider, jobs)))),
    ),
    h("p", { className: "providers-note", text: note }),
  );
}
