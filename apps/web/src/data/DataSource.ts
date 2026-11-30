import type { ApiRoutes, JobView, ProviderView } from "@coherence/types";

export type RollupView = ApiRoutes["GET /api/rollup"];
export type DataMode = "mock" | "diana";

/** The only data dependency exposed to views. Mutations belong to Dev A's orchestrator. */
export interface DataSource {
  readonly mode: DataMode;
  getProviders(): Promise<ProviderView[]>;
  getJobs(): Promise<JobView[]>;
  getJob(jobId: string): Promise<JobView>;
  getReceipt(batchIndex: number): Promise<unknown>;
  getRollup(): Promise<RollupView>;
}
