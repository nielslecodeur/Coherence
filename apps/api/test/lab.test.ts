// Lab live on the mock chain: the same runJob as the CLI, driven by a visitor's request.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MockChain, fixtureSeed } from "@coherence/chain";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Coherence, loadActors } from "../src/coherence.ts";
import type { Quantum } from "../src/coherence.ts";
import { Lab, LabBadRequest, LabBusy, LabLimit, cheatingQuantum, labRequestAllowed, parseLabRequest } from "../src/lab.ts";
import type { LabRun } from "../src/lab.ts";

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/runs/${f}.json`, import.meta.url), "utf8"));
const honest = run("honest-q");
const lazy = run("lazy-q");
const seedsOf = (name: string) => ({ dsa: bytesToHex(fixtureSeed(`${name}/dsa`)), kem: bytesToHex(fixtureSeed(`${name}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${name}/l2`)) });
// The lab always sends Honest Q's recorded job (circuits + traps); each provider answers with its recorded counts.
const quantum: Quantum = { makeJob: async () => ({ circuits: honest.circuits, traps: honest.traps }), run: async (p) => ({ counts: (p === "honest-q" ? honest : lazy).counts, backend: p }) };
const TRAPS: number[] = honest.traps.indices;

async function setupLab(maxJobs = 10) {
  const chain = new MockChain({ rollupId: "coherence-lab-test" });
  const actors = await loadActors(chain, seedsOf);
  await new Coherence(chain, actors, quantum).setup();
  const lab = new Lab({ quantum, maxJobs, batch: true, open: async (q) => new Coherence(chain, actors, q) });
  return { chain, lab };
}
async function finished(lab: Lab, r: LabRun): Promise<LabRun> {
  for (let i = 0; i < 400; i++) {
    const got = lab.get(r.runId)!;
    if (got.status !== "running") return got;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error("run did not finish");
}

describe("lab live", () => {
  it("Honest Q: a full job with every transaction reported, paid, then batched", async () => {
    const { lab } = await setupLab();
    const r = await finished(lab, lab.start({ mode: "honest-q" }));
    expect(r.status).toBe("done");
    expect(r.outcome).toMatchObject({ settlement: "pay", reason: "ok", trapIndices: TRAPS });
    expect(r.steps.map((s) => s.label).join("\n")).toMatch(/job\.open[\s\S]*job\.traps[\s\S]*bonds[\s\S]*job\.result[\s\S]*job\.verdict[\s\S]*job\.reveal[\s\S]*escrow[\s\S]*batch/);
    expect(r.steps.every((s) => s.tx?.hash)).toBe(true);
    expect(r.batchIndex).toBeTypeOf("number");
  });

  it("try to cheat, missing a trap: slashed, and told which trap it missed", async () => {
    const { lab } = await setupLab();
    const notTraps = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !TRAPS.includes(i));
    const execute = [TRAPS[0], TRAPS[1], notTraps[0]];
    const r = await finished(lab, lab.start({ mode: "cheat", execute }));
    expect(r.status).toBe("done");
    expect(r.provider).toBe("lazy-q");
    expect(r.outcome).toMatchObject({ settlement: "slash", reason: "traps", missedTraps: [TRAPS[2]] });
  });

  it("try to cheat and pick exactly the 3 traps (1 chance in 56): paid", async () => {
    const { lab } = await setupLab();
    const r = await finished(lab, lab.start({ mode: "cheat", execute: TRAPS }));
    expect(r.outcome).toMatchObject({ settlement: "pay", missedTraps: [] });
  });

  it("Lazy Q: slashed", async () => {
    const { lab } = await setupLab();
    expect((await finished(lab, lab.start({ mode: "lazy-q" }))).outcome?.settlement).toBe("slash");
  });

  it("deposits the missing bond before the job when the provider's rollup balance is short", async () => {
    const { lab } = await setupLab();
    await finished(lab, lab.start({ mode: "lazy-q" })); // Lazy Q started with 6 QOR on L2 and lost a 5 QOR bond
    const r = await finished(lab, lab.start({ mode: "lazy-q" }));
    expect(r.status).toBe("done");
    expect(r.steps[0].label).toMatch(/^deposit .* QOR into the rollup for lazy-q$/);
  });

  it("one job at a time, and a cap on jobs", async () => {
    const { lab } = await setupLab(2);
    const first = lab.start({ mode: "honest-q" });
    expect(() => lab.start({ mode: "honest-q" })).toThrow(LabBusy);
    await finished(lab, first);
    await finished(lab, lab.start({ mode: "lazy-q" }));
    expect(() => lab.start({ mode: "honest-q" })).toThrow(LabLimit);
    expect(lab.status()).toMatchObject({ busy: false, jobsLeft: 0 });
  });

  it("a failing job is reported, not thrown, and frees the lab", async () => {
    const { lab } = await setupLab();
    const broken = new Lab({ ...lab.opts, quantum: { ...quantum, makeJob: async () => { throw new Error("qiskit is down"); } } });
    const r = await finished(broken, broken.start({ mode: "honest-q" }));
    expect(r).toMatchObject({ status: "failed", error: "qiskit is down" });
    expect(broken.status().busy).toBe(false);
  });
});

describe("requests", () => {
  it("parses the three modes and refuses anything else", () => {
    expect(parseLabRequest({ mode: "honest-q" })).toEqual({ mode: "honest-q" });
    expect(parseLabRequest({ mode: "cheat", execute: [6, 1, 4] })).toEqual({ mode: "cheat", execute: [1, 4, 6] });
    for (const bad of [{}, { mode: "rich-q" }, { mode: "cheat" }, { mode: "cheat", execute: [1, 2] }, { mode: "cheat", execute: [1, 1, 2] },
      { mode: "cheat", execute: [1, 2, 8] }, { mode: "cheat", execute: [1, 2, 2.5] }, { mode: "cheat", execute: ["1", 2, 3] }, null]) {
      expect(() => parseLabRequest(bad)).toThrow(LabBadRequest);
    }
  });
  it("a cheater's answers: real counts on the circuits it ran, made-up ones elsewhere", async () => {
    const q = cheatingQuantum(quantum, [0, 3, 5]);
    const r = await q.run("lazy-q", { jobId: "ab".repeat(16), circuits: honest.circuits, shots: 1000 });
    r.counts.forEach((c, i) => expect(c).toEqual([0, 3, 5].includes(i) ? honest.counts[i] : lazy.counts[i]));
  });
});

describe("who may send a live job (audit #8 F8 and the LAN proxy)", () => {
  const TOKEN = "t".repeat(32);
  const ok = (over: Partial<Parameters<typeof labRequestAllowed>[0]>) => labRequestAllowed({ remoteAddress: "127.0.0.1", token: TOKEN, ...over }, TOKEN).ok;
  it("this machine, with the token, from a page opened on localhost (or curl, which sends no Origin)", () => {
    expect(ok({})).toBe(true);
    expect(ok({ origin: "http://localhost:5173" })).toBe(true);
    expect(ok({ origin: "http://127.0.0.1:5173", remoteAddress: "::1" })).toBe(true);
    expect(ok({ remoteAddress: "::ffff:127.0.0.1" })).toBe(true);
  });
  it("a browser on the same Wi-Fi, through the web's proxy: its page origin is the LAN address, refused", () => {
    expect(ok({ origin: "http://192.168.68.104:5173" })).toBe(false);
    expect(ok({ origin: "http://localhost.evil.example" })).toBe(false);
    expect(ok({ origin: "null" })).toBe(false);
  });
  it("another machine, a missing or wrong token (also of another length)", () => {
    expect(ok({ remoteAddress: "192.168.68.20" })).toBe(false);
    expect(ok({ token: undefined })).toBe(false);
    expect(ok({ token: "t".repeat(31) + "x" })).toBe(false);
    expect(ok({ token: "short" })).toBe(false);
    expect(ok({ token: [TOKEN, TOKEN] })).toBe(false);
  });
});

describe("the job budget survives restarts", () => {
  it("starts from the jobs already used and reports each new one", async () => {
    const { lab: l } = await setupLab();
    const saved: number[] = [];
    const lab = new Lab({ ...l.opts, maxJobs: 3, used: 2, persist: (n) => saved.push(n) });
    expect(lab.status().jobsLeft).toBe(1);
    await finished(lab, lab.start({ mode: "lazy-q" }));
    expect(saved).toEqual([3]);
    expect(() => lab.start({ mode: "lazy-q" })).toThrow(LabLimit);
  });
});
