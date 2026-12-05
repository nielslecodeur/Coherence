import { describe, expect, it } from "vitest";
import type { Counts, TrapSecret } from "@coherence/types";
import { scoreTraps } from "../src/index";
import { circuitRoot, outerProofV2, resultRootV2, rootFromProof, sumLeaf, sumNode, sumProof, trapCommitmentV2, trapEvidenceV2 } from "../src/v2";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import honestRun from "@coherence/types/fixtures/runs/honest-q.json" with { type: "json" };
import lazyRun from "@coherence/types/fixtures/runs/lazy-q.json" with { type: "json" };

type Run = { traps: TrapSecret; counts: Counts[]; shots: number };
const RUNS: Record<string, Run> = { "honest-q.json": honestRun as unknown as Run, "lazy-q.json": lazyRun as unknown as Run };
const run = (f: string): Run => RUNS[f];
const W = 12;

describe("v2 sum tree", () => {
  it("a tiny tree by hand (width 2)", () => {
    const counts = { "01": 3, "11": 4 };
    const l = [sumLeaf(0n), sumLeaf(3n), sumLeaf(0n), sumLeaf(4n)];
    const root = sumNode(sumNode(l[0], l[1]), sumNode(l[2], l[3]));
    expect(circuitRoot(counts, 2)).toEqual(root);
    expect(root.sum).toBe(7n);
  });
  it("every outcome's proof rebuilds the root, with the total; absent outcomes prove 0", () => {
    for (const f of ["honest-q.json", "lazy-q.json"]) {
      const r = run(f);
      for (const c of r.counts.slice(0, 3)) {
        const root = circuitRoot(c, W);
        expect(root.sum).toBe(BigInt(Object.values(c).reduce((a, b) => a + b, 0)));
        const some = [...Object.keys(c).slice(0, 5), "000000000000", "111111111111"];
        for (const o of some) expect(rootFromProof(o, BigInt(c[o] ?? 0), sumProof(c, W, o))).toEqual(root);
      }
    }
  });
  it("a different count for the same outcome does not rebuild the root", () => {
    const c = run("honest-q.json").counts[0];
    const o = Object.keys(c)[0];
    expect(rootFromProof(o, BigInt(c[o] + 1), sumProof(c, W, o))).not.toEqual(circuitRoot(c, W));
  });
  it("trap evidence gives the same hits as v1 scoreTraps", () => {
    for (const f of ["honest-q.json", "lazy-q.json"]) {
      const r = run(f);
      const s = scoreTraps(r.traps, r.traps.indices.map((i) => r.counts[i]), r.shots, 3000);
      r.traps.indices.forEach((i, k) => expect(Number(trapEvidenceV2(r.counts, W, i, r.traps.secrets[k]).hits)).toBe(s.traps[k].hits));
    }
  });
  it("outer proofs have log2(circuits) siblings and the root changes with any count", () => {
    const r = run("honest-q.json");
    expect(outerProofV2(r.counts, W, 5)).toHaveLength(3);
    const changed = r.counts.map((c, i) => (i === 7 ? { ...c, [Object.keys(c)[0]]: c[Object.keys(c)[0]] + 1 } : c));
    expect(resultRootV2(changed, W)).not.toBe(resultRootV2(r.counts, W));
  });
  it("the trap commitment is keccak256 of the v2 preimage", () => {
    const t = { indices: [1, 4], secrets: ["01", "10"], salt: "AB" };
    expect(trapCommitmentV2(t)).toBe(bytesToHex(keccak_256(new TextEncoder().encode("coherence/v2/traps|1,4|01,10|ab"))));
    expect(hexToBytes(trapCommitmentV2(t))).toHaveLength(32);
  });
});
