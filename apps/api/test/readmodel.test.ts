// A6: the read model rebuilt from the mock chain after a real end-to-end run.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MockChain, fixtureSeed } from "@coherence/chain";
import { recheck } from "@coherence/verdict";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Coherence, loadActors } from "../src/coherence.ts";
import type { Quantum } from "../src/coherence.ts";
import { buildReadModel } from "../src/readmodel.ts";

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/runs/${f}.json`, import.meta.url), "utf8"));
const runs: Record<string, ReturnType<typeof run>> = { "honest-q": run("honest-q"), "lazy-q": run("lazy-q") };
const seedsOf = (name: string) => ({ dsa: bytesToHex(fixtureSeed(`${name}/dsa`)), kem: bytesToHex(fixtureSeed(`${name}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${name}/l2`)) });

describe("read model", () => {
  it("rebuilds providers and jobs, with statuses, verdicts and a reveal that re-checks", async () => {
    const chain = new MockChain({ rollupId: "coherence-rm" });
    let next = "honest-q";
    const q: Quantum = { makeJob: async () => ({ circuits: runs[next].circuits, traps: runs[next].traps }), run: async (p) => ({ counts: runs[p].counts, backend: runs[p].backend }) };
    const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
    await c.setup();
    const h = await c.runJob("honest-q");
    await c.submitBatch();
    next = "lazy-q";
    const l = await c.runJob("lazy-q");
    next = "honest-q";
    const pending = await c.runJob("honest-q");

    const tower = { address: c.actors.watchtower.account.address, dsaPublicKey: bytesToHex(c.actors.watchtower.dsa.publicKey) };
    const rm = await buildReadModel({ rollupId: chain.rollupId, entries: await chain.inbox(), batches: await chain.batches(), watchtower: tower });

    expect(rm.providers.map((p) => [p.providerId, p.jobsPassed, p.jobsSlashed])).toEqual([["honest-q", 2, 0], ["lazy-q", 0, 1]]);
    const byId = Object.fromEntries(rm.jobs.map((j) => [j.jobId, j]));
    expect(byId[h.jobId].status).toBe("final");
    expect(byId[h.jobId].settlementBatch?.batchIndex).toBe(0);
    expect(byId[l.jobId].status).toBe("verified"); // not batched yet
    expect(byId[l.jobId].verdict?.settlement).toBe("slash");
    expect(byId[pending.jobId].txs.settlement?.hash).toMatch(/^mock-/);
    for (const j of [byId[h.jobId], byId[l.jobId]]) {
      const r = recheck({ trapCommitment: j.trapCommitment, resultRoot: j.resultRoot!, shots: j.params.shots, verdict: j.verdict!, reveal: j.reveal! });
      expect(r.ok).toBe(true);
    }
    expect(rm.rollup.latestBatch).toBe(0);

    await c.submitBatch();
    const rm2 = await buildReadModel({ rollupId: chain.rollupId, entries: await chain.inbox(), batches: await chain.batches(), watchtower: tower });
    expect(rm2.jobs.find((j) => j.jobId === l.jobId)?.status).toBe("final");
  });

  it("ignores a verdict that is not signed by the configured watchtower", async () => {
    const chain = new MockChain({ rollupId: "coherence-rm2" });
    const q: Quantum = { makeJob: async () => ({ circuits: runs["lazy-q"].circuits, traps: runs["lazy-q"].traps }), run: async (p) => ({ counts: runs[p].counts, backend: "x" }) };
    const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
    await c.setup();
    await c.runJob("lazy-q");
    const impostor = { address: c.actors.watchtower.account.address, dsaPublicKey: bytesToHex(c.actors.lab.dsa.publicKey) };
    const rm = await buildReadModel({ rollupId: chain.rollupId, entries: await chain.inbox(), batches: [], watchtower: impostor });
    expect(rm.jobs[0].verdict).toBeUndefined();
    expect(rm.jobs[0].status).toBe("answered");
  });
});
