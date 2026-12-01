import type { JobView, ProviderView } from "@coherence/types";
import honestFixture from "@coherence/types/fixtures/runs/honest-q.json";
import lazyFixture from "@coherence/types/fixtures/runs/lazy-q.json";
import type { DataSource, RollupView } from "../DataSource";
import { deriveJob, mockReceipt, parseRunFixture } from "./derive";

const honestRun = parseRunFixture(honestFixture);
const lazyRun = parseRunFixture(lazyFixture);

const providers: ProviderView[] = [
  {
    providerId: "honest-q",
    name: "Honest Q",
    address: "mock:honest-q",
    priceUqor: "25000000",
    bondUqor: "5000000",
    jobsPassed: 1,
    jobsSlashed: 0,
  },
  {
    providerId: "lazy-q",
    name: "Lazy Q",
    address: "mock:lazy-q",
    priceUqor: "25000000",
    bondUqor: "5000000",
    jobsPassed: 0,
    jobsSlashed: 1,
  },
];

const jobs: JobView[] = [
  deriveJob(honestRun, {
    jobId: "7a0f38bd2cb7449f8758f06dd5a7f101",
    status: "final",
    final: true,
    batchIndex: 41,
  }),
  deriveJob(lazyRun, {
    jobId: "8c72f637deda4774a103ebde05e4c202",
    status: "final",
    final: true,
    batchIndex: 42,
  }),
  deriveJob(honestRun, {
    jobId: "f47ac10b58cc4372a5670e02b2c3d479",
    status: "answered",
    final: false,
  }),
];

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MockDataSource implements DataSource {
  readonly mode = "mock" as const;

  async getProviders(): Promise<ProviderView[]> {
    return clone(providers);
  }

  async getJobs(): Promise<JobView[]> {
    return clone(jobs);
  }

  async getJob(jobId: string): Promise<JobView> {
    const job = jobs.find((candidate) => candidate.jobId === jobId);
    if (!job) throw new Error(`Mock job not found: ${jobId}`);
    return clone(job);
  }

  async getReceipt(batchIndex: number): Promise<unknown> {
    const job = jobs.find((candidate) => candidate.settlementBatch?.batchIndex === batchIndex);
    if (!job) throw new Error(`Mock receipt not found: batch ${batchIndex}`);
    return mockReceipt(job);
  }

  async getRollup(): Promise<RollupView> {
    return {
      rollupId: "mock-qledger-v1",
      latestBatch: 42,
      challengeWindowSec: 3600,
    };
  }
}
