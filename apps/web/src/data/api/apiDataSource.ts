import type { JobView, ProviderView } from "@coherence/types";
import type { DataSource, RollupView } from "../DataSource";
import { parseJob, parseJobs, parseProviders } from "../validate";

async function request<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`API request failed (${response.status}): ${path}`);
  }
  return await response.json() as T;
}

/** The rollup header, checked so a hostile API cannot shape whatever it likes into the page. */
export function parseRollup(value: unknown): RollupView {
  const r = value as Partial<RollupView> | null;
  if (!r || typeof r !== "object" || typeof r.rollupId !== "string" || !r.rollupId ||
    !Number.isSafeInteger(r.latestBatch) || !Number.isSafeInteger(r.challengeWindowSec) ||
    (r.latestBatch as number) < -1 || (r.challengeWindowSec as number) < 0) {
    throw new Error("Invalid rollup metadata");
  }
  return r as RollupView;
}

export class ApiDataSource implements DataSource {
  readonly mode = "diana" as const;

  constructor(private readonly baseUrl = "") {}

  async getProviders(): Promise<ProviderView[]> {
    return parseProviders(await request<unknown>(`${this.baseUrl}/api/providers`));
  }

  async getJobs(): Promise<JobView[]> {
    return parseJobs(await request<unknown>(`${this.baseUrl}/api/jobs`));
  }

  async getJob(jobId: string): Promise<JobView> {
    const job = parseJob(await request<unknown>(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}`));
    if (!job || job.jobId !== jobId) throw new Error(`Invalid job record for ${jobId}`);
    return job;
  }

  getReceipt(batchIndex: number): Promise<unknown> {
    if (!Number.isSafeInteger(batchIndex) || batchIndex < 0) {
      return Promise.reject(new Error("Invalid batch index"));
    }
    return request(`${this.baseUrl}/api/receipts/${batchIndex}`);
  }

  async getRollup(): Promise<RollupView> {
    return parseRollup(await request<unknown>(`${this.baseUrl}/api/rollup`));
  }
}
