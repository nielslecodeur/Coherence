import type { JobView, ProviderView } from "@coherence/types";
import providersFixture from "@coherence/types/fixtures/providers.json";
import jobsFixture from "@coherence/types/fixtures/jobs.json";
import rollupFixture from "@coherence/types/fixtures/rollup.json";
import type { DataSource, RollupView } from "../DataSource";

/**
 * Mock mode reads the same read-model fixtures the API serves with QORE_MODE=mock
 * (packages/types/fixtures, built by scripts/build-fixtures.mjs from the real Qiskit runs).
 * One source for both, so switching DataSource changes the backend, never the demo
 * (audit #7, item 7; parity test in test/parity.test.ts).
 */
const providers = providersFixture as ProviderView[];
const jobs = jobsFixture as unknown as JobView[];
const rollup = rollupFixture as RollupView;

function clone<T>(value: T): T {
  return structuredClone(value);
}

export interface MockReceipt {
  mock: true;
  chainVerified: false;
  rollupId: string;
  batchIndex: number;
  batchStatus: string;
  note: string;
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

  /** Same identity as the API's mock receipt; never an RDK receipt, never verifiable. */
  async getReceipt(batchIndex: number): Promise<MockReceipt> {
    const job = jobs.find((candidate) => candidate.settlementBatch?.batchIndex === batchIndex);
    if (!job?.settlementBatch) throw new Error(`Mock receipt not found: batch ${batchIndex}`);
    return {
      mock: true,
      chainVerified: false,
      rollupId: job.settlementBatch.rollupId,
      batchIndex,
      batchStatus: job.settlementBatch.status,
      note: "Mock read model only. Nothing was anchored on QoreChain, so there is nothing to verify.",
    };
  }

  async getRollup(): Promise<RollupView> {
    return clone(rollup);
  }
}
