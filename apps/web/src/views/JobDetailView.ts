import type { DataSource } from "../data";
import { h, link, codeValue } from "../lib/dom";
import { formatBackend, formatUqor, shortHash } from "../lib/format";
import { routeHref } from "../router";
import { pageHeader } from "../components/PageHeader";
import { statusBadge } from "../components/StatusBadge";
import { verdictPanel } from "../components/VerdictPanel";
import { trapMeterList } from "../components/TrapMeterList";
import { recheckPanel } from "../components/RecheckPanel";
import { txTimeline } from "../components/TxTimeline";
import { evmRegistryPanel } from "../components/EvmRegistryPanel";
import { jobHeaderCopy } from "../lib/jobCopy";

export async function JobDetailView(data: DataSource, jobId: string): Promise<HTMLElement> {
  const [job, providers] = await Promise.all([data.getJob(jobId), data.getProviders()]);
  const provider = providers.find((candidate) => candidate.providerId === job.providerId);
  const providerName = provider?.name ?? job.providerId;
  const header = jobHeaderCopy(job, providerName);
  const receipt = job.settlementBatch ? link("Open settlement receipt", routeHref({ name: "receipt", batchIndex: job.settlementBatch.batchIndex }), "button button--secondary") : null;

  return h("div", { className: "view job-detail-view" },
    h("nav", { className: "breadcrumbs", attrs: { "aria-label": "Breadcrumb" } },
      link("Jobs", "#/jobs"),
      h("span", { text: "/", attrs: { "aria-hidden": "true" } }),
      h("span", { text: shortHash(job.jobId), attrs: { "aria-current": "page" } }),
    ),
    pageHeader(
      `${job.providerId} · ${job.backend ? formatBackend(job.backend) : "Quantum job"}`,
      header.title,
      header.lede,
      statusBadge(job.status),
      receipt,
    ),
    h("div", { className: "job-detail-grid" },
      h("div", { className: "job-main-column" },
        verdictPanel(job, providerName),
        !job.verdict ? h("section", { className: "panel pending-panel" },
          h("p", { className: "section-kicker", text: "Watchtower review" }),
          h("h2", { text: "Evidence is being checked" }),
          h("p", { text: "The result root is committed. Re-check becomes available once the verdict and trap reveal are published." }),
        ) : null,
        trapMeterList(job),
        recheckPanel(job),
      ),
      h("aside", { className: "job-side-column", attrs: { "aria-label": "Job metadata and public trail" } },
        h("section", { className: "panel job-facts", attrs: { "aria-labelledby": "job-facts-title" } },
          h("p", { className: "section-kicker", text: "Job manifest" }),
          h("h2", { text: "What was committed", id: "job-facts-title" }),
          h("dl", { className: "fact-list" },
            h("div", {}, h("dt", { text: "Job ID" }), h("dd", {}, codeValue(shortHash(job.jobId), job.jobId))),
            h("div", {}, h("dt", { text: "Workload" }), h("dd", { text: `${job.params.circuitCount} circuits · ${job.params.trapQubits} measured qubits` })),
            h("div", {}, h("dt", { text: "Hidden traps" }), h("dd", { text: `${job.params.trapCount} · ${job.params.shots.toLocaleString("en-US")} shots each` })),
            h("div", {}, h("dt", { text: "Price" }), h("dd", { text: formatUqor(job.priceUqor) })),
            h("div", {}, h("dt", { text: "Provider bond" }), h("dd", { text: formatUqor(job.bondUqor) })),
            h("div", {}, h("dt", { text: "Trap commitment" }), h("dd", {}, codeValue(shortHash(job.trapCommitment), job.trapCommitment))),
            job.resultRoot ? h("div", {}, h("dt", { text: "Result root" }), h("dd", {}, codeValue(shortHash(job.resultRoot), job.resultRoot))) : null,
            job.settlementBatch ? h("div", {}, h("dt", { text: "Settlement batch" }), h("dd", { text: `#${job.settlementBatch.batchIndex} · ${job.settlementBatch.status}` })) : null,
          ),
        ),
        evmRegistryPanel(job, data.mode),
        txTimeline(job, data.mode),
      ),
    ),
  );
}
