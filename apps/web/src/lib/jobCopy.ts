import type { JobStatus } from "@coherence/types";
import { formatBackend } from "./format";

/** Paid / slashed in the past tense only once the settlement batch is final on QoreChain. */
function isFinal(job: JobCopyState): boolean {
  const status = job.settlementBatch?.status.toLowerCase() ?? "";
  return status.includes("final") && !status.includes("reject");
}

/** The read-model fields needed for truthful status and settlement copy. */
export interface JobCopyState {
  status: JobStatus;
  verdict?: { pass: boolean };
  settlementBatch?: { status: string };
}

export function verdictCopy(job: JobCopyState, providerName: string, totalAmount: string): { title: string; detail: string } {
  if (!job.verdict) throw new Error("Verdict copy requires a published verdict");
  const settled = isFinal(job);
  if (job.verdict.pass) {
    return settled ? {
      title: "Work verified. Provider paid.",
      detail: `${totalAmount} released to the provider: job price plus returned bond.`,
    } : {
      title: "Work verified. Payment ordered.",
      detail: `${totalAmount} to be released to the provider: job price plus returned bond. The transfer is not yet in a final settlement batch.`,
    };
  }
  return settled ? {
    title: "Payment refused. Bond slashed.",
    detail: `${totalAmount} returned to the lab: refused job price plus ${providerName}’s slashed bond.`,
  } : {
    title: "Payment refused. Bond slash ordered.",
    detail: `${totalAmount} marked for return to the lab: refused job price plus ${providerName}’s bond. The transfer is not yet in a final settlement batch.`,
  };
}

export function jobHeaderCopy(job: JobCopyState, providerName: string): { title: string; lede: string } {
  if (job.verdict) {
    const settled = isFinal(job);
    if (job.verdict.pass) {
      return {
        title: `${providerName} passed the traps.`,
        lede: settled
          ? "Every hidden circuit cleared the threshold. The signed verdict releases the escrowed price and bond."
          : "Every hidden circuit cleared the threshold. The signed verdict orders the release of the escrowed price and bond; settlement is still pending.",
      };
    }
    return {
      title: `${providerName} missed the traps.`,
      lede: settled
        ? "The revealed evidence reproduces the failure. The job price is refused and the provider’s bond goes back to the lab."
        : "The revealed evidence reproduces the failure. The verdict refuses the job price and orders the provider’s bond back to the lab; settlement is still pending.",
    };
  }

  switch (job.status) {
    case "open":
      return {
        title: `${providerName} job is open.`,
        lede: "The job is open and its escrow is funded. The provider has not returned results yet.",
      };
    case "running":
      return {
        title: `${providerName} is running the job.`,
        lede: "The provider has acknowledged the job. Results and the watchtower verdict are still pending.",
      };
    case "answered":
      return {
        title: `${providerName} has answered.`,
        lede: "The provider has committed to its results. The watchtower’s verdict and public reveal are still pending.",
      };
    default:
      return {
        title: `${providerName} job is awaiting evidence.`,
        lede: "The current read model does not include the evidence required to describe a result or settlement.",
      };
  }
}

/**
 * The line under the provider's name in the jobs list. The diana read model never carries a
 * backend (the provider's result is posted only inside an ML-KEM-1024 envelope), so the old
 * fallback "Quantum result pending" stayed on finished jobs. Pending only until results exist.
 */
export function resultLine(job: { status: JobStatus; backend?: string; resultRoot?: string }): string {
  if (job.backend) return formatBackend(job.backend);
  if (job.resultRoot || (job.status !== "open" && job.status !== "running")) return "Results sealed with ML-KEM-1024";
  return "Quantum result pending";
}
