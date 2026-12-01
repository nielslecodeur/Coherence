import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ApiDataSource } from "../src/data/api/apiDataSource";
import { MockDataSource } from "../src/data/mock/mockDataSource";

// Audit #7, item 7: the web mock and the API (QORE_MODE=mock) must serve the same read model.
// Also the deterministic API integration fixture for item 9: no Diana funds or network needed.
const SERVER = path.resolve(import.meta.dirname, "../../api/src/server.ts");
const PORT = 18_000 + Math.floor(Math.random() * 2_000);
let api: ChildProcess;
const web = new MockDataSource();
const remote = new ApiDataSource(`http://127.0.0.1:${PORT}`);

beforeAll(async () => {
  api = spawn(process.execPath, [SERVER], { env: { ...process.env, QORE_MODE: "mock", COHERENCE_LIVE: "", PORT: String(PORT) }, stdio: "pipe" });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("API did not start")), 15_000);
    api.stdout?.on("data", (chunk) => { if (String(chunk).includes("coherence api on")) { clearTimeout(timer); resolve(); } });
    api.on("exit", (code) => reject(new Error(`API exited with ${code}`)));
  });
}, 20_000);

afterAll(() => { api?.kill(); });

describe("web mock ↔ API mock parity", () => {
  it("same providers (ids, addresses, prices, bonds, counters)", async () => {
    expect(await web.getProviders()).toEqual(await remote.getProviders());
  });

  it("same jobs, statuses, prices, bonds and settlement batches", async () => {
    expect(await web.getJobs()).toEqual(await remote.getJobs());
  });

  it("same job detail for every job id", async () => {
    for (const job of await web.getJobs()) {
      expect(await web.getJob(job.jobId)).toEqual(await remote.getJob(job.jobId));
    }
  });

  it("same rollup metadata", async () => {
    expect(await web.getRollup()).toEqual(await remote.getRollup());
  });

  it("same receipt identity, and both are explicitly mock", async () => {
    const mine = await web.getReceipt(1);
    const theirs = await remote.getReceipt(1) as Record<string, unknown>;
    expect(theirs).toMatchObject({ mock: true, rollupId: mine.rollupId, batchIndex: mine.batchIndex });
    expect(mine.mock).toBe(true);
  });
});
