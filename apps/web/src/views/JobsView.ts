import type { DataSource } from "../data";
import type { JobView, ProviderView } from "@coherence/types";
import { h, link, codeValue } from "../lib/dom";
import { formatBackend, formatBps, formatUqor, shortHash } from "../lib/format";
import { routeHref } from "../router";
import { pageHeader } from "../components/PageHeader";
import { statusBadge } from "../components/StatusBadge";
import { trapTotals } from "../components/TrapMeterList";

type Filter = "all" | "pass" | "slash" | "progress";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All jobs" },
  { id: "pass", label: "Paid" },
  { id: "slash", label: "Slashed" },
  { id: "progress", label: "In progress" },
];

function jobCard(job: JobView, provider?: ProviderView): HTMLElement {
  const totals = job.verdict ? trapTotals(job.verdict.traps) : null;
  return h("li", { className: `job-row ${job.verdict?.pass === false ? "job-row--slash" : ""}` },
    h("a", { className: "job-row-link", attrs: { href: routeHref({ name: "job", jobId: job.jobId }), "aria-label": `Open ${provider?.name ?? job.providerId} job ${job.jobId}` } },
      h("div", { className: "job-identity" },
        h("div", { className: "job-provider-line" },
          h("span", { className: `provider-avatar provider-avatar--${job.providerId}`, text: job.providerId === "lazy-q" ? "LQ" : "HQ", attrs: { "aria-hidden": "true" } }),
          h("div", {},
            h("h2", { text: provider?.name ?? job.providerId }),
            h("p", { text: job.backend ? formatBackend(job.backend) : "Waiting for backend response" }),
          ),
        ),
        codeValue(shortHash(job.jobId), `Job ${job.jobId}`),
      ),
      h("div", { className: "job-cell" },
        h("span", { className: "job-cell-label", text: "Status" }),
        statusBadge(job.status),
      ),
      h("div", { className: "job-cell" },
        h("span", { className: "job-cell-label", text: "Trap evidence" }),
        totals ? h("strong", { text: formatBps(totals.rateBps) }) : h("strong", { text: "Awaiting verdict" }),
        totals ? h("small", { text: `${totals.hits.toLocaleString("en-US")} / ${totals.shots.toLocaleString("en-US")} correct` }) : null,
      ),
      h("div", { className: "job-cell" },
        h("span", { className: "job-cell-label", text: "Settlement" }),
        job.verdict ? statusBadge(job.verdict.pass ? "pass" : "slash", job.verdict.pass ? "Pay provider" : "Slash bond") : statusBadge("pending"),
        h("small", { text: `${formatUqor(job.priceUqor)} + ${formatUqor(job.bondUqor)} bond` }),
      ),
      h("span", { className: "job-open-icon", text: "↗", attrs: { "aria-hidden": "true" } }),
    ),
  );
}

export async function JobsView(data: DataSource): Promise<HTMLElement> {
  const [jobs, providers] = await Promise.all([data.getJobs(), data.getProviders()]);
  const providerMap = new Map(providers.map((provider) => [provider.providerId, provider]));
  const list = h("ul", { className: "job-list", attrs: { "aria-live": "polite" } });
  const count = h("p", { className: "filter-count", attrs: { "aria-live": "polite" } });
  let active: Filter = "all";

  const render = () => {
    const visible = jobs.filter((job) => active === "all" ||
      (active === "progress" ? !job.verdict : active === "pass" ? job.verdict?.pass === true : job.verdict?.pass === false));
    list.replaceChildren(...visible.map((job) => jobCard(job, providerMap.get(job.providerId))));
    count.textContent = `${visible.length} of ${jobs.length} jobs`;
    if (visible.length === 0) list.append(h("li", { className: "empty-state", text: "No jobs match this filter." }));
  };

  const filterBar = h("div", { className: "job-filters", attrs: { role: "group", "aria-label": "Filter jobs by outcome" } },
    ...FILTERS.map((filter) => {
      const button = h("button", {
        className: "filter-button",
        text: filter.label,
        attrs: { type: "button", "aria-pressed": filter.id === active, "data-filter": filter.id },
      });
      button.addEventListener("click", () => {
        active = filter.id;
        filterBar.querySelectorAll("button").forEach((candidate) => candidate.setAttribute("aria-pressed", String(candidate === button)));
        render();
      });
      return button;
    }),
  );

  render();
  return h("div", { className: "view jobs-view" },
    pageHeader(
      "Public job ledger",
      "Every job leaves a trail.",
      data.mode === "mock"
        ? "Compare providers, inspect the hidden-test evidence and follow each settlement. The mock ledger derives its verdicts from real simulator outputs."
        : "Compare providers, inspect the hidden-test evidence and follow each settlement in the Diana testnet read model.",
      link("Back to the lab", "#/lab", "button button--primary"),
    ),
    h("section", { className: "jobs-ledger", attrs: { "aria-label": "Quantum compute jobs" } },
      h("div", { className: "ledger-toolbar" }, filterBar, count),
      list,
    ),
  );
}
