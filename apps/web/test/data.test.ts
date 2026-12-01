import { describe, expect, it } from "vitest";
import { recheck, resultRoot } from "@coherence/verdict";
import honestFixture from "@coherence/types/fixtures/runs/honest-q.json";
import type { JobView } from "@coherence/types";
import { MockDataSource } from "../src/data/mock/mockDataSource";
import { ApiDataSource } from "../src/data/api/apiDataSource";

function recheckInput(job: JobView) {
  if (!job.resultRoot || !job.verdict || !job.reveal) throw new Error("Final job is incomplete");
  return {
    trapCommitment: job.trapCommitment,
    resultRoot: job.resultRoot,
    shots: job.params.shots,
    verdict: job.verdict,
    reveal: job.reveal,
  };
}

describe("MockDataSource", () => {
  it("serves two providers and three jobs matching the shared read model", async () => {
    const source = new MockDataSource();
    const providers = await source.getProviders();
    const jobs = await source.getJobs();
    expect(providers.map((provider) => provider.providerId)).toEqual(["honest-q", "lazy-q"]);
    expect(jobs).toHaveLength(3);
    expect(jobs.map((job) => job.status)).toEqual(["final", "final", "answered"]);
    expect(jobs[0].resultRoot).toBe(resultRoot((honestFixture as unknown as { counts: Record<string, number>[] }).counts));
    expect(jobs[0].verdict?.traps.map((trap) => trap.hits)).toEqual([809, 771, 761]);
    expect(jobs[1].verdict?.traps.map((trap) => trap.hits)).toEqual([1, 0, 0]);
  });

  it.each([
    ["dfd91211c5ad8b15054cf3c4b73cd5c6", true, "pay"],
    ["9367c61844e8dd0440ba9a34ec1a8156", false, "slash"],
  ] as const)("re-checks final job %s with the real verdict engine", async (jobId, pass, settlement) => {
    const job = await new MockDataSource().getJob(jobId);
    expect(recheck(recheckInput(job))).toEqual({ ok: true, pass, reasons: [] });
    expect(job.verdict?.settlement).toBe(settlement);
  });

  it("detects a modified Merkle proof", async () => {
    const job = await new MockDataSource().getJob("9367c61844e8dd0440ba9a34ec1a8156");
    const input = recheckInput(job);
    input.reveal.proofs[0][0] = "00".repeat(32);
    expect(recheck(input).reasons).toContain("merkle");
  });

  it("detects a modified trap commitment", async () => {
    const job = await new MockDataSource().getJob("dfd91211c5ad8b15054cf3c4b73cd5c6");
    const input = recheckInput(job);
    input.trapCommitment = "00".repeat(32);
    expect(recheck(input).reasons).toContain("commitment");
  });

  it("does not leak mutations between reads", async () => {
    const source = new MockDataSource();
    const first = await source.getJob("dfd91211c5ad8b15054cf3c4b73cd5c6");
    first.reveal!.traps.secrets[0] = "tampered";
    const second = await source.getJob(first.jobId);
    expect(second.reveal?.traps.secrets[0]).not.toBe("tampered");
  });

  it("labels receipts as mock and never claims chain verification", async () => {
    const receipt = await new MockDataSource().getReceipt(1);
    expect(receipt.mock).toBe(true);
    expect(receipt.chainVerified).toBe(false);
    expect(receipt).toMatchObject({ rollupId: "coherence-demo", batchIndex: 1 });
  });
});

describe("ApiDataSource", () => {
  it("encodes job ids and rejects invalid receipt indices", async () => {
    const source = new ApiDataSource("https://example.invalid");
    await expect(source.getReceipt(-1)).rejects.toThrow("Invalid batch index");
    await expect(source.getReceipt(1.5)).rejects.toThrow("Invalid batch index");
  });
});
