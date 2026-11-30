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

export async function JobDetailView(data: DataSource, jobId: string): Promise<HTMLElement> {
  const [job, providers] = await Promise.all([data.getJob(jobId), data.getProviders()]);
  const provider = providers.find((candidate) => candidate.providerId === job.providerId);
  const title = job.verdict ? (job.verdict.pass ? `${provider?.name ?? job.providerId} passed the traps.` : `${provider?.name ?? job.providerId} missed the traps.`) : `${provider?.name ?? job.providerId} has answered.`;
  const receipt = job.settlementBatch ? link("Open settlement receipt", routeHref({ name: "receipt", batchIndex: job.settlementBatch.batchIndex }), "button button--secondary") : null;

  return h("div", { className: `view job-detail-view ${job.verdict?.pass === false ? "job-detail-view--slash" : ""}` },
    h("nav", { className: "breadcrumbs", attrs: { "aria-label": "Breadcrumb" } },
      link("Jobs", "#/jobs"),
      h("span", { text: "/", attrs: { "aria-hidden": "true" } }),
      h("span", { text: shortHash(job.jobId), attrs: { "aria-current": "page" } }),
    ),
    pageHeader(
      `${job.providerId} · ${job.backend ? formatBackend(job.backend) : "Quantum job"}`,
      title,
      job.verdict ? (job.verdict.pass ? "Every hidden circuit cleared the threshold. The signed verdict releases the escrowed price and bond." : "The revealed evidence reproduces the failure. The job price is refused and the provider’s bond goes back to the lab.") : "The provider has committed to its results. The watchtower’s verdict and public reveal are still pending.",
      statusBadge(job.status),
      receipt,
    ),
    h("div", { className: "job-detail-grid" },
      h("div", { className: "job-main-column" },
        verdictPanel(job),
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
            job.settlementBatch ? h("div", {}, h("dt", { text: "Final batch" }), h("dd", { text: `#${job.settlementBatch.batchIndex} · ${job.settlementBatch.status}` })) : null,
          ),
        ),
        txTimeline(job, data.mode),
      ),
    ),
  );
}
