// Coherence verdict: pure, deterministic, runs in Node and in the browser.
// Used by the watchtower (to decide) and by the judge page (to re-check).
import { sha3_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Counts, TrapScore, TrapSecret } from "@coherence/types";
import { PROTOCOL } from "@coherence/types";

const LEAF = 0x00;
const NODE = 0x01;
const EMPTY = new Uint8Array(32);

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** JSON with keys sorted, values as integers: the bytes every party hashes. */
export function canonicalCounts(counts: Counts): string {
  const keys = Object.keys(counts).sort();
  return "{" + keys.map((k) => `${JSON.stringify(k)}:${Math.trunc(counts[k])}`).join(",") + "}";
}

function leafBytes(counts: Counts): Uint8Array {
  return sha3_256(concat(Uint8Array.of(LEAF), utf8ToBytes(canonicalCounts(counts))));
}

export function countsLeaf(counts: Counts): string {
  return bytesToHex(leafBytes(counts));
}

function node(l: Uint8Array, r: Uint8Array): Uint8Array {
  return sha3_256(concat(Uint8Array.of(NODE), l, r));
}

function levels(all: Counts[]): Uint8Array[][] {
  if (all.length === 0) throw new Error("no circuits");
  let size = 1;
  while (size < all.length) size *= 2;
  let level = Array.from({ length: size }, (_, i) => (i < all.length ? leafBytes(all[i]) : EMPTY));
  const out = [level];
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(node(level[i], level[i + 1]));
    out.push(next);
    level = next;
  }
  return out;
}

/** Binary Merkle root (SHA3-256, leaf 0x00 / node 0x01, padded with zero hashes) over every circuit's counts. */
export function resultRoot(all: Counts[]): string {
  const ls = levels(all);
  return bytesToHex(ls[ls.length - 1][0]);
}

/** Sibling hashes from leaf `index` up to the root. */
export function merkleProof(all: Counts[], index: number): string[] {
  const ls = levels(all);
  const proof: string[] = [];
  let i = index;
  for (let d = 0; d < ls.length - 1; d++) {
    proof.push(bytesToHex(ls[d][i ^ 1]));
    i >>= 1;
  }
  return proof;
}

export function verifyMerkleProof(counts: Counts, index: number, proof: string[], root: string): boolean {
  let h = leafBytes(counts);
  let i = index;
  for (const sib of proof) {
    const s = hexToBytes(sib);
    h = i & 1 ? node(s, h) : node(h, s);
    i >>= 1;
  }
  return i === 0 && bytesToHex(h) === root;
}

/** SHA3-256("coherence/v1/traps|<indices>|<secrets>|<salt>"). Posted in job.open before the job runs. */
export function trapCommitment(t: TrapSecret): string {
  const s = `${PROTOCOL}/traps|${t.indices.join(",")}|${t.secrets.join(",")}|${t.salt.toLowerCase()}`;
  return bytesToHex(sha3_256(utf8ToBytes(s)));
}

export interface Score {
  traps: TrapScore[];
  pass: boolean;
}

/**
 * Score each trap: hits = shots that returned the trap's secret, rated over
 * the DECLARED shots (missing shots are misses). Counts adding up to more than
 * the declared shots are refused, so a provider cannot inflate its answers.
 */
export function scoreTraps(t: TrapSecret, trapCounts: Counts[], shots: number, thresholdBps: number): Score {
  if (trapCounts.length !== t.indices.length || t.secrets.length !== t.indices.length) {
    throw new Error("one counts entry and one secret per trap");
  }
  const traps = t.indices.map((index, k) => {
    const counts = trapCounts[k];
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    if (total > shots) throw new Error(`trap ${index}: ${total} counts for ${shots} shots`);
    const hits = counts[t.secrets[k]] ?? 0;
    const rateBps = Math.floor((hits * 10000) / shots);
    return { index, hits, shots, rateBps, pass: rateBps >= thresholdBps };
  });
  return { traps, pass: traps.every((x) => x.pass) };
}

export interface RecheckInput {
  trapCommitment: string;
  resultRoot: string;
  shots: number;
  verdict: { thresholdBps: number; traps: TrapScore[]; pass: boolean };
  reveal: { traps: TrapSecret; trapCounts: Counts[]; proofs: string[][] };
}

export interface RecheckResult {
  ok: boolean;
  pass: boolean;
  /** "commitment" | "merkle" | "verdict" */
  reasons: string[];
}

/** Everything a judge needs, from public posts only: commitment, Merkle proofs, recount. */
export function recheck(job: RecheckInput): RecheckResult {
  const reasons: string[] = [];
  const { traps, trapCounts, proofs } = job.reveal;
  if (trapCommitment(traps) !== job.trapCommitment) reasons.push("commitment");
  const inRoot = traps.indices.every((idx, k) => verifyMerkleProof(trapCounts[k], idx, proofs[k] ?? [], job.resultRoot));
  if (!inRoot) reasons.push("merkle");
  const s = scoreTraps(traps, trapCounts, job.shots, job.verdict.thresholdBps);
  const published = job.verdict.traps.map(({ index, hits, shots, rateBps, pass }) => ({ index, hits, shots, rateBps, pass }));
  if (s.pass !== job.verdict.pass || JSON.stringify(s.traps) !== JSON.stringify(published)) reasons.push("verdict");
  return { ok: reasons.length === 0, pass: s.pass, reasons };
}

/** Bytes the provider signs with ML-DSA-87. */
export function resultMessage(jobId: string, root: string): Uint8Array {
  return utf8ToBytes(`${PROTOCOL}/result|${jobId}|${root}`);
}

function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",") + "}";
  }
  return JSON.stringify(v);
}

/** Bytes the watchtower signs with ML-DSA-87: the verdict post without its signature, canonical JSON. */
export function verdictMessage(verdict: Record<string, unknown>): Uint8Array {
  const { signature: _s, ...rest } = verdict;
  return utf8ToBytes(`${PROTOCOL}/verdict|${canonicalJson(rest)}`);
}
