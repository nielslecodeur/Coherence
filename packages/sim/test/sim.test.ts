import { describe, expect, it } from "vitest";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { kemKeypairFromSeed, sealEnvelope, openEnvelope, hexToBech32 } from "@qorechain/rdk";
import { simulateJob, resample, randomCounts, validExecute } from "../src/index.ts";
import type { SimRun } from "../src/index.ts";

/** Deterministic randomness for tests (SHA3 in counter mode). */
function seeded(seed: string) {
  let counter = 0;
  return (n: number) => {
    const out = new Uint8Array(n);
    for (let o = 0; o < n; o += 32) out.set(sha3_256(utf8ToBytes(`${seed}/${counter++}`)).subarray(0, Math.min(32, n - o)), o);
    return out;
  };
}

describe("simulateJob", () => {
  it("Honest Q: paid, every trap well above 30 %, and the browser re-check reproduces it", async () => {
    const r = await simulateJob({ mode: "honest-q", randomBytes: seeded("h") });
    expect(r.outcome.settlement).toBe("pay");
    expect(r.outcome.recheckOk).toBe(true);
    expect(Math.min(...r.outcome.trapHits)).toBeGreaterThan(500);
    expect(r.steps.map((s) => s.actor)).toEqual(["lab", "lab", "lab", "escrow", "provider", "provider", "watchtower", "watchtower", "watchtower", "escrow", "you"]);
    expect(r.steps.find((s) => /Seals the circuits/.test(s.label))?.detail).toMatch(/^ML-KEM-1024 envelope · [\d,]+ bytes/);
  });
  it("Lazy Q: slashed, near zero on every trap, re-check still reproduces the slash", async () => {
    const r = await simulateJob({ mode: "lazy-q", randomBytes: seeded("l") });
    expect(r.outcome.settlement).toBe("slash");
    expect(Math.max(...r.outcome.trapHits)).toBeLessThan(10);
    expect(r.outcome.recheckOk).toBe(true);
  });
  it("try to cheat, missing a trap: slashed, and told which trap it skipped", async () => {
    const probe = await simulateJob({ mode: "honest-q", randomBytes: seeded("c") });
    const traps = probe.outcome.trapIndices;
    const other = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !traps.includes(i))!;
    const r = await simulateJob({ mode: "cheat", execute: [traps[0], traps[1], other], randomBytes: seeded("c") });
    expect(r.outcome.trapIndices).toEqual(traps); // same seed, same hidden traps
    expect(r.outcome).toMatchObject({ settlement: "slash", missedTraps: [traps[2]], recheckOk: true });
  });
  it("try to cheat, picking exactly the 3 traps: paid (1 chance in 56)", async () => {
    const traps = (await simulateJob({ mode: "honest-q", randomBytes: seeded("x") })).outcome.trapIndices;
    const r = await simulateJob({ mode: "cheat", execute: [...traps].reverse(), randomBytes: seeded("x") });
    expect(r.outcome).toMatchObject({ settlement: "pay", missedTraps: [] });
  });
  it("the traps move from one job to the next", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) seen.add((await simulateJob({ mode: "lazy-q", randomBytes: seeded(`m${i}`) })).outcome.trapIndices.join(","));
    expect(seen.size).toBeGreaterThan(3);
  });
  it("refuses a cheat that does not pick exactly 3 distinct circuits", async () => {
    for (const execute of [undefined, [1, 2], [1, 1, 2], [1, 2, 8], [1, 2, 2.5]]) {
      await expect(simulateJob({ mode: "cheat", execute: execute as number[] })).rejects.toThrow(/3/);
    }
    expect(validExecute([0, 3, 7])).toBe(true);
  });
  it("reports each step as it happens (for the page animation)", async () => {
    const seen: string[] = [];
    const r: SimRun = await simulateJob({ mode: "honest-q", randomBytes: seeded("s"), onStep: (s) => { seen.push(s.label); } });
    expect(seen).toEqual(r.steps.map((s) => s.label));
  });
});

describe("building blocks", () => {
  it("resample keeps the measured distribution (the honest trap answer stays dominant)", () => {
    const u = (() => { const r = seeded("r"); return () => { const b = r(4); return (((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) / 2 ** 32; }; })();
    const c = resample({ "101010101010": 800, "000000000000": 200 }, 1000, u);
    expect(Object.values(c).reduce((a, b) => a + b, 0)).toBe(1000);
    expect(c["101010101010"]).toBeGreaterThan(740);
    expect(c["101010101010"]).toBeLessThan(860);
    const r = randomCounts(1000, u);
    expect(Object.values(r).reduce((a, b) => a + b, 0)).toBe(1000);
    expect(Object.keys(r).every((k) => /^[01]{12}$/.test(k))).toBe(true);
  });
  it("an ML-KEM-1024 envelope opens only with the recipient's key", () => {
    const rand = seeded("k");
    const a = kemKeypairFromSeed(rand(64));
    const b = kemKeypairFromSeed(rand(64));
    const member = hexToBech32("ab".repeat(20), "qor");
    const w = { chainId: "qorechain-diana", rollupId: "coherence-sim" };
    const env = sealEnvelope({ ...w, epoch: 0, recipients: [{ member, encapsulationKey: a.publicKey }], plaintext: utf8ToBytes("circuits") });
    expect(new TextDecoder().decode(openEnvelope({ ...w, envelope: env, member, decapsulationKey: a.secretKey }))).toBe("circuits");
    expect(() => openEnvelope({ ...w, envelope: env, member, decapsulationKey: b.secretKey })).toThrow();
  });
});
