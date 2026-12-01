import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { recheck } from "@coherence/verdict";
import { parseSnapshot, SnapshotDataSource } from "../src/data/snapshot/snapshotDataSource";

const file = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../public/snapshot.json"), "utf8"));
const source = new SnapshotDataSource("snapshot.json", async () => ({ ok: true, status: 200, json: async () => file }));

describe("Diana snapshot (public static site)", () => {
  it("is a real Diana read model, not mock data", () => {
    const snapshot = parseSnapshot(file);
    expect(snapshot.rollup.rollupId).toBe("coherence-diana");
    expect(snapshot.jobs.length).toBeGreaterThan(0);
    for (const job of snapshot.jobs) {
      for (const tx of Object.values(job.txs)) expect(tx?.hash.startsWith("mock")).toBe(false);
    }
  });

  it("every judged job re-checks with the real verdict engine", async () => {
    for (const job of await source.getJobs()) {
      if (!job.verdict || !job.reveal || !job.resultRoot) continue;
      const result = recheck({ trapCommitment: job.trapCommitment, resultRoot: job.resultRoot, shots: job.params.shots, verdict: job.verdict, reveal: job.reveal });
      expect(result.ok).toBe(true);
      expect(result.pass).toBe(job.verdict.pass);
    }
  });

  it("serves receipts only for batches that have one, as real RDK receipts", async () => {
    const receipt = await source.getReceipt(0) as Record<string, unknown>;
    expect(receipt).toMatchObject({ chainId: "qorechain-diana", rollupId: "coherence-diana", batchIndex: 0, algorithm: "ML-DSA-87" });
    await expect(source.getReceipt(999)).rejects.toThrow("No settlement receipt");
    await expect(source.getReceipt(-1)).rejects.toThrow("Invalid batch index");
  });

  it("does not leak mutations between reads, and reports a missing file", async () => {
    const first = await source.getJobs();
    first[0].providerId = "tampered";
    expect((await source.getJobs())[0].providerId).not.toBe("tampered");
    const missing = new SnapshotDataSource("x", async () => ({ ok: false, status: 404, json: async () => ({}) }));
    await expect(missing.getJobs()).rejects.toThrow("Snapshot unavailable (404)");
  });

  it("refuses a malformed snapshot", () => {
    expect(() => parseSnapshot({ jobs: [] })).toThrow("Invalid snapshot");
  });
});
