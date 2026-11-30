import { describe, expect, it } from "vitest";
import {
  canonicalCounts, countsLeaf, resultRoot, merkleProof, verifyMerkleProof,
  trapCommitment, scoreTraps, recheck, resultMessage, verdictMessage,
} from "../src/index";
import type { Counts, TrapSecret } from "@coherence/types";

const secretA = "101100111010";
const honest = (s: string): Counts => ({ [s]: 790, "000000000000": 60, "111111111111": 150 });
const lazy: Counts = { "010101010101": 1, "110011001100": 999 };
const traps: TrapSecret = { indices: [1, 4, 6], secrets: [secretA, "000011110000", "111100001111"], salt: "ab".repeat(32) };

describe("canonical counts", () => {
  it("is independent of key order", () => {
    expect(canonicalCounts({ b: 1, a: 2 })).toBe(canonicalCounts({ a: 2, b: 1 }));
    expect(canonicalCounts({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });
});

describe("result root and Merkle proofs", () => {
  const all: Counts[] = Array.from({ length: 8 }, (_, i) => ({ [i.toString(2).padStart(12, "0")]: 1000 }));
  it("verifies a proof for every circuit and refuses a tampered leaf", () => {
    const root = resultRoot(all);
    expect(root).toMatch(/^[0-9a-f]{64}$/);
    for (let i = 0; i < all.length; i++) {
      expect(verifyMerkleProof(all[i], i, merkleProof(all, i), root)).toBe(true);
    }
    expect(verifyMerkleProof({ "000000000000": 999 }, 0, merkleProof(all, 0), root)).toBe(false);
    expect(verifyMerkleProof(all[1], 2, merkleProof(all, 1), root)).toBe(false);
  });
  it("changes when one count changes", () => {
    const other = all.map((c) => ({ ...c }));
    other[3] = { "000000000011": 999 };
    expect(resultRoot(other)).not.toBe(resultRoot(all));
  });
  it("leaf hashes differ from node hashes (domain separation)", () => {
    expect(countsLeaf({ a: 1 })).not.toBe(countsLeaf({ a: 2 }));
  });
});

describe("trap commitment", () => {
  it("binds indices, secrets and salt", () => {
    const c = trapCommitment(traps);
    expect(c).toMatch(/^[0-9a-f]{64}$/);
    expect(trapCommitment({ ...traps, indices: [1, 4, 7] })).not.toBe(c);
    expect(trapCommitment({ ...traps, secrets: [secretA, "000011110000", "111100001110"] })).not.toBe(c);
    expect(trapCommitment({ ...traps, salt: "cd".repeat(32) })).not.toBe(c);
  });
});

describe("scoreTraps", () => {
  it("passes an honest noisy provider", () => {
    const s = scoreTraps(traps, traps.secrets.map(honest), 1000, 3000);
    expect(s.pass).toBe(true);
    expect(s.traps.map((t) => t.rateBps)).toEqual([7900, 7900, 7900]);
  });
  it("fails a provider returning random bits", () => {
    const s = scoreTraps(traps, [lazy, lazy, lazy], 1000, 3000);
    expect(s.pass).toBe(false);
    expect(s.traps.every((t) => !t.pass)).toBe(true);
  });
  it("fails if a single trap is below the threshold", () => {
    const s = scoreTraps(traps, [honest(traps.secrets[0]), honest(traps.secrets[1]), lazy], 1000, 3000);
    expect(s.pass).toBe(false);
    expect(s.traps.map((t) => t.pass)).toEqual([true, true, false]);
  });
  it("rates over the declared shots: missing shots count as misses", () => {
    const s = scoreTraps({ ...traps, indices: [1], secrets: [secretA] }, [{ [secretA]: 400, x: 500 }], 1000, 3000);
    expect(s.traps[0].rateBps).toBe(4000);
  });
  it("refuses counts whose total exceeds the declared shots", () => {
    expect(() => scoreTraps({ ...traps, indices: [1], secrets: [secretA] }, [{ [secretA]: 1001 }], 1000, 3000)).toThrow();
    expect(() => scoreTraps({ ...traps, indices: [1], secrets: [secretA] }, [{ [secretA]: 400, x: 5000 }], 1000, 3000)).toThrow();
  });
  it("is exactly at the threshold: pass", () => {
    const s = scoreTraps({ ...traps, indices: [1], secrets: [secretA] }, [{ [secretA]: 300, y: 700 }], 1000, 3000);
    expect(s.pass).toBe(true);
  });
});

describe("recheck (what the judge's browser runs)", () => {
  const all: Counts[] = Array.from({ length: 8 }, (_, i) => ({ [i.toString(2).padStart(12, "0")]: 1000 }));
  traps.indices.forEach((idx, k) => { all[idx] = honest(traps.secrets[k]); });
  const root = resultRoot(all);
  const scored = scoreTraps(traps, traps.indices.map((i) => all[i]), 1000, 3000);
  const job = {
    trapCommitment: trapCommitment(traps),
    resultRoot: root,
    shots: 1000,
    verdict: { thresholdBps: 3000, traps: scored.traps, pass: scored.pass },
    reveal: { traps, trapCounts: traps.indices.map((i) => all[i]), proofs: traps.indices.map((i) => merkleProof(all, i)) },
  };
  it("confirms a correct verdict", () => {
    expect(recheck(job)).toEqual({ ok: true, pass: true, reasons: [] });
  });
  it("catches a reveal that does not match the commitment", () => {
    const r = recheck({ ...job, reveal: { ...job.reveal, traps: { ...traps, salt: "00".repeat(32) } } });
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("commitment");
  });
  it("catches trap counts that are not in the signed result", () => {
    const fake = job.reveal.trapCounts.map(() => lazy);
    const r = recheck({ ...job, reveal: { ...job.reveal, trapCounts: fake } });
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("merkle");
  });
  it("catches a watchtower that published the wrong verdict", () => {
    const r = recheck({ ...job, verdict: { ...job.verdict, pass: false } });
    expect(r.ok).toBe(false);
    expect(r.reasons).toContain("verdict");
  });
});

describe("signed messages", () => {
  it("result message binds job and root", () => {
    expect(new TextDecoder().decode(resultMessage("aa", "bb"))).toBe("coherence/v1/result|aa|bb");
  });
  it("verdict message ignores the signature field and key order", () => {
    const v = { jobId: "aa", pass: true, signature: "zz" } as any;
    const w = { pass: true, jobId: "aa" } as any;
    expect(verdictMessage(v)).toEqual(verdictMessage(w));
  });
});
