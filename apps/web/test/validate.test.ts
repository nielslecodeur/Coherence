// Audit #8: the read model is untrusted input. One hostile post must not be able to blank a page.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseJob, parseJobs, parseProvider, parseVerdict } from "../src/data/validate";
import { ApiDataSource } from "../src/data/api/apiDataSource";
import { formatUqor } from "../src/lib/format";

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/${name}`, import.meta.url), "utf8"));
const [honestJob] = fixture("jobs.json") as Record<string, unknown>[];
const [honestProvider] = fixture("providers.json") as Record<string, unknown>[];

const job = (patch: Record<string, unknown>) => ({ ...honestJob, ...patch });

describe("job records", () => {
  it("keeps a sound job unchanged (amounts stay renderable)", () => {
    const parsed = parseJob(honestJob);
    expect(parsed).toEqual(honestJob);
    expect(formatUqor(parsed!.priceUqor)).toMatch(/QOR$/);
  });

  it("drops a job whose price is not a decimal amount (the old page crash)", () => {
    for (const priceUqor of ["1_000", "1.5", "", " 1", "-1", "1e6", null, 1000]) {
      expect(parseJob(job({ priceUqor }))).toBeUndefined();
    }
  });

  it("drops a job with a malformed id, status, params or txs", () => {
    expect(parseJob(job({ jobId: "not-a-job-id" }))).toBeUndefined();
    expect(parseJob(job({ status: "paid" }))).toBeUndefined();
    expect(parseJob(job({ params: { ...(honestJob.params as object), shots: 0 } }))).toBeUndefined();
    expect(parseJob(job({ params: { ...(honestJob.params as object), thresholdBps: 10_001 } }))).toBeUndefined();
    expect(parseJob(job({ txs: { open: { hash: "x", height: "tall", explorerUrl: "" } } }))).toBeUndefined();
  });

  it("keeps the job but drops a verdict or reveal that belongs to another job or is malformed", () => {
    const settled = job({
      verdict: { ...(honestJob.verdict as object), jobId: "11".repeat(16) },
      reveal: { ...(honestJob.reveal as object), trapCounts: "nope" },
    });
    const parsed = parseJob(settled);
    expect(parsed?.priceUqor).toBe(honestJob.priceUqor);
    expect(parsed?.verdict).toBeUndefined();
    expect(parsed?.reveal).toBeUndefined();
  });

  it("filters a hostile list instead of throwing, and refuses to read a non-list", () => {
    expect(parseJobs([honestJob, job({ priceUqor: "abc" })])).toHaveLength(1);
    expect(() => parseJobs({ jobs: [] })).toThrow();
  });

  it("accepts the real verdict only for its own job", () => {
    const verdict = honestJob.verdict as Record<string, unknown>;
    expect(parseVerdict(verdict, String(honestJob.jobId))).toEqual(verdict);
    expect(parseVerdict(verdict, "00".repeat(16))).toBeUndefined();
  });

  it("drops a verdict whose trap numbers cannot be rendered", () => {
    const verdict = honestJob.verdict as Record<string, unknown>;
    const traps = (verdict.traps as Record<string, unknown>[]).map((t, i) => (i === 0 ? { ...t, hits: "many" } : t));
    expect(parseVerdict({ ...verdict, traps }, String(honestJob.jobId))).toBeUndefined();
  });
});

describe("provider records", () => {
  it("keeps a sound provider and drops one with a bad price or counter", () => {
    expect(parseProvider(honestProvider)).toEqual(honestProvider);
    expect(parseProvider({ ...honestProvider, priceUqor: "free" })).toBeUndefined();
    expect(parseProvider({ ...honestProvider, jobsPassed: -1 })).toBeUndefined();
  });
});

describe("API boundary", () => {
  it("a hostile /api/jobs answer never reaches the views", async () => {
    const original = globalThis.fetch;
    const hostile = [honestJob, job({ bondUqor: "<img src=x onerror=alert(1)>" })];
    globalThis.fetch = (async () => ({ ok: true, status: 200, json: async () => hostile })) as unknown as typeof fetch;
    try {
      const jobs = await new ApiDataSource().getJobs();
      expect(jobs).toHaveLength(1);
      expect(jobs[0].jobId).toBe(honestJob.jobId);
    } finally {
      globalThis.fetch = original;
    }
  });
});
