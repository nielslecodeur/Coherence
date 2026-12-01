// A4 end to end on the mock chain: honest paid, lazy slashed, withdrawal paid once,
// a wrong batch caught by the watchtower. Quantum runs come from the recorded Qiskit runs.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MockChain, fixtureSeed } from "@coherence/chain";
import { bytesToHex } from "@noble/hashes/utils.js";
import { Coherence, loadActors } from "../src/coherence.ts";
import type { Quantum } from "../src/coherence.ts";

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/runs/${f}.json`, import.meta.url), "utf8"));
const runs = { "honest-q": run("honest-q"), "lazy-q": run("lazy-q") };

function recorded(): Quantum {
  let last: "honest-q" | "lazy-q" = "honest-q";
  const q: Quantum & { next: (p: "honest-q" | "lazy-q") => void } = {
    next: (p) => { last = p; },
    makeJob: async () => ({ circuits: runs[last].circuits, traps: runs[last].traps }),
    run: async (p) => ({ counts: runs[p].counts, backend: runs[p].backend }),
  };
  return q;
}

const seedsOf = (name: string) => ({
  dsa: bytesToHex(fixtureSeed(`${name}/dsa`)), kem: bytesToHex(fixtureSeed(`${name}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${name}/l2`)),
});

async function market() {
  const chain = new MockChain({ rollupId: "coherence-e2e" });
  const q = recorded() as Quantum & { next: (p: "honest-q" | "lazy-q") => void };
  const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
  await c.setup();
  return { chain, c, q };
}

describe("Coherence end to end (mock chain)", () => {
  it("Honest Q is paid, Lazy Q is slashed, and the batch settles both", async () => {
    const { c, q } = await market();
    q.next("honest-q");
    const h = await c.runJob("honest-q");
    q.next("lazy-q");
    const l = await c.runJob("lazy-q");
    expect(h.judgement.verdict.settlement).toBe("pay");
    expect(l.judgement.verdict.settlement).toBe("slash");
    await c.submitBatch();
    const s = await c.parentLedger();
    const bal = (id: Uint8Array) => s.ledger.get(id).balance;
    expect(bal(c.actors["honest-q"].l2.accountId)).toBe(6_000_000n + 5_000_000n); // price earned, bond back
    expect(bal(c.actors["lazy-q"].l2.accountId)).toBe(6_000_000n - 5_000_000n); // bond lost
    expect(bal(c.actors.lab.l2.accountId)).toBe(20_000_000n - 5_000_000n + 5_000_000n); // paid Honest Q, got Lazy Q's bond
    expect(bal(c.escrowOf(h.jobId).accountId)).toBe(0n);
    expect(bal(c.escrowOf(l.jobId).accountId)).toBe(0n);
  });

  it("Honest Q withdraws its earnings to QoreChain, once", async () => {
    const { c, chain, q } = await market();
    q.next("honest-q");
    await c.runJob("honest-q");
    await c.requestWithdrawal(c.actors["honest-q"], 10_000_000n);
    const b = await c.submitBatch();
    const addr = c.actors["honest-q"].account.address;
    const before = await chain.balance(addr);
    await c.executeWithdrawals(b.batchIndex);
    expect(await chain.balance(addr)).toBe(before + 10_000_000n);
    await expect(c.executeWithdrawals(b.batchIndex)).rejects.toThrow(/already/);
  });

  it("the watchtower proves a wrong batch and the chain rejects it; honest batches pass", async () => {
    const { c, chain, q } = await market();
    chain.challengeWindowSec = 3600;
    await c.submitBatch();
    expect(await c.watchBatches()).toEqual([]);
    q.next("honest-q");
    await c.runJob("honest-q");
    const bad = await c.submitBatch({ tamper: true });
    const challenged = await c.watchBatches();
    expect(challenged.map((x) => x.batchIndex)).toEqual([bad.batchIndex]);
    expect((await chain.batches())[bad.batchIndex].status).toBe("rejected");
    // The operator tops its bond back up; the honest batch for the same range goes through.
    await chain.bond(c.actors.operator.account);
    const again = await c.submitBatch();
    expect(again.entries.length).toBe(bad.entries.length);
    expect(await c.watchBatches()).toEqual([]);
  });
});
