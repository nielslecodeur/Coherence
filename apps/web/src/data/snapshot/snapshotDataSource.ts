import type { JobView, ProviderView } from "@coherence/types";
import type { DataSource, RollupView } from "../DataSource";
import { parseJob, parseJobs, parseProviders } from "../validate";
import { parseRollup } from "../api/apiDataSource";

/**
 * Static snapshot of the Diana read model, for the public site (GitHub Pages): the same answers
 * the API gives in diana mode, recorded by scripts/snapshot-diana.mjs into public/snapshot.json.
 * No server and no key. Receipt verification, the EVM badge and the Re-check still run live in the
 * visitor's browser against qorechain-diana; only the read model is frozen (its batches are final).
 */
export interface Snapshot {
  takenAt: string;
  source: string;
  providers: ProviderView[];
  jobs: JobView[];
  rollup: RollupView;
  receipts: Record<string, unknown>;
}

export function parseSnapshot(value: unknown): Snapshot {
  const s = value as Partial<Snapshot> | null;
  if (!s || typeof s !== "object" || !Array.isArray(s.providers) || !Array.isArray(s.jobs) || !s.rollup || typeof s.rollup.rollupId !== "string" ||
    !s.receipts || typeof s.receipts !== "object" || typeof s.takenAt !== "string") {
    throw new Error("Invalid snapshot");
  }
  // Same guards as the live API: the snapshot is a published file, not a trusted one.
  return {
    takenAt: s.takenAt,
    source: typeof s.source === "string" ? s.source : "",
    providers: parseProviders(s.providers),
    jobs: parseJobs(s.jobs),
    rollup: parseRollup(s.rollup),
    receipts: s.receipts,
  };
}

export class SnapshotDataSource implements DataSource {
  readonly mode = "diana" as const;
  private loaded?: Promise<Snapshot>;

  constructor(private readonly url = "./snapshot.json", private readonly fetchFn: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> = (url) => fetch(url)) {}

  private snapshot(): Promise<Snapshot> {
    this.loaded ??= this.fetchFn(this.url).then(async (response) => {
      if (!response.ok) throw new Error(`Snapshot unavailable (${response.status})`);
      return parseSnapshot(await response.json());
    });
    return this.loaded;
  }

  async getProviders(): Promise<ProviderView[]> {
    return structuredClone((await this.snapshot()).providers);
  }

  async getJobs(): Promise<JobView[]> {
    return structuredClone((await this.snapshot()).jobs);
  }

  async getJob(jobId: string): Promise<JobView> {
    const job = (await this.snapshot()).jobs.find((candidate) => candidate.jobId === jobId);
    if (!job) throw new Error(`Job not found: ${jobId}`);
    return structuredClone(parseJob(job) ?? job);
  }

  async getReceipt(batchIndex: number): Promise<unknown> {
    if (!Number.isSafeInteger(batchIndex) || batchIndex < 0) throw new Error("Invalid batch index");
    const receipt = (await this.snapshot()).receipts[String(batchIndex)];
    if (receipt === undefined) throw new Error(`No settlement receipt for batch ${batchIndex} (rejected or not anchored)`);
    return structuredClone(receipt);
  }

  async getRollup(): Promise<RollupView> {
    return structuredClone((await this.snapshot()).rollup);
  }
}
