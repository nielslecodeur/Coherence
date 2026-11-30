import type { JobView, ProviderView } from "@coherence/types";
import type { DataSource, RollupView } from "../DataSource";

async function request<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new Error(`API request failed (${response.status}): ${path}`);
  }
  return await response.json() as T;
}

export class ApiDataSource implements DataSource {
  readonly mode = "diana" as const;

  constructor(private readonly baseUrl = "") {}

  getProviders(): Promise<ProviderView[]> {
    return request(`${this.baseUrl}/api/providers`);
  }

  getJobs(): Promise<JobView[]> {
    return request(`${this.baseUrl}/api/jobs`);
  }

  getJob(jobId: string): Promise<JobView> {
    return request(`${this.baseUrl}/api/jobs/${encodeURIComponent(jobId)}`);
  }

  getReceipt(batchIndex: number): Promise<unknown> {
    if (!Number.isSafeInteger(batchIndex) || batchIndex < 0) {
      return Promise.reject(new Error("Invalid batch index"));
    }
    return request(`${this.baseUrl}/api/receipts/${batchIndex}`);
  }

  getRollup(): Promise<RollupView> {
    return request(`${this.baseUrl}/api/rollup`);
  }
}
