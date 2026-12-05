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

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/**
 * Why these counts are not valid measurement counts, or undefined if they are:
 * a plain object of `width`-bit outcomes ("0"/"1", Qiskit order) to non-negative
 * safe integers adding up to at most `shots`. Missing outcomes are fine (counts are sparse).
 */
export function countsProblem(counts: unknown, shots: number, width: number): string | undefined {
  if (!isPlainObject(counts)) return "counts must be an object of outcome -> count";
  const outcome = new RegExp(`^[01]{${width}}$`);
  let total = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (!outcome.test(k)) return `outcome ${JSON.stringify(k.slice(0, 40))} is not a ${width}-bit string`;
    if (!isCount(v)) return `count for ${k} must be a non-negative integer`;
    total += v;
  }
  if (total > shots) return `${total} counts for ${shots} shots`;
  return undefined;
}

/** Why shots / threshold are not valid scoring parameters, or undefined. */
export function paramsProblem(shots: unknown, thresholdBps: unknown): string | undefined {
  if (typeof shots !== "number" || !Number.isSafeInteger(shots) || shots <= 0) return "shots must be a positive integer";
  if (shots > 0xffff_ffff) return "shots must fit in 32 bits (the on-chain trap score is uint32)";
  if (typeof thresholdBps !== "number" || !Number.isInteger(thresholdBps) || thresholdBps < 0 || thresholdBps > 10000) {
    return "threshold must be an integer number of basis points in [0, 10000]";
  }
  return undefined;
}

/** JSON with keys sorted, values as non-negative integers: the bytes every party hashes. Throws on anything else. */
export function canonicalCounts(counts: Counts): string {
  if (!isPlainObject(counts)) throw new Error("counts must be an object");
  const keys = Object.keys(counts).sort();
  return "{" + keys.map((k) => {
    if (!isCount(counts[k])) throw new Error(`count for ${JSON.stringify(k)} must be a non-negative integer`);
    return `${JSON.stringify(k)}:${counts[k]}`;
  }).join(",") + "}";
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
 * the DECLARED shots (missing shots are misses). Throws on malformed input:
 * counts must be non-negative integers on bitstrings of the secret's width,
 * adding up to at most the declared shots, so a provider cannot inflate its
 * answers (not even by offsetting them with negative counts).
 */
export function scoreTraps(t: TrapSecret, trapCounts: Counts[], shots: number, thresholdBps: number): Score {
  const p = paramsProblem(shots, thresholdBps);
  if (p) throw new Error(p);
  if (!Array.isArray(trapCounts) || !Array.isArray(t?.indices) || !Array.isArray(t.secrets)) throw new Error("malformed traps");
  if (trapCounts.length !== t.indices.length || t.secrets.length !== t.indices.length) {
    throw new Error("one counts entry and one secret per trap");
  }
  const traps = t.indices.map((index, k) => {
    const counts = trapCounts[k];
    const secret = t.secrets[k];
    if (typeof secret !== "string" || !/^[01]+$/.test(secret)) throw new Error(`trap ${index}: secret is not a bitstring`);
    const problem = countsProblem(counts, shots, secret.length);
    if (problem) throw new Error(`trap ${index}: ${problem}`);
    const hits = counts[secret] ?? 0;
    const rateBps = Number((BigInt(hits) * 10_000n) / BigInt(shots)); // exact, as on chain
    return { index, hits, shots, rateBps, pass: rateBps >= thresholdBps };
  });
  return { traps, pass: traps.every((x) => x.pass) };
}

export interface RecheckInput {
  trapCommitment: string;
  resultRoot: string;
  shots: number;
  verdict: { thresholdBps: number; traps: TrapScore[]; pass: boolean; settlement: "pay" | "slash" };
  reveal: { traps: TrapSecret; trapCounts: Counts[]; proofs: string[][] };
}

export interface RecheckResult {
  ok: boolean;
  pass: boolean;
  /** "commitment" | "merkle" | "verdict" | "malformed" (the evidence cannot even be checked) */
  reasons: string[];
}

/**
 * Everything a judge needs, from public posts only: commitment, Merkle proofs, recount.
 * Never throws: malformed or tampered evidence gives { ok: false, reasons: [..., "malformed"] }.
 */
export function recheck(job: RecheckInput): RecheckResult {
  try {
    return recheckUnsafe(job);
  } catch {
    return { ok: false, pass: false, reasons: ["malformed"] };
  }
}

function recheckUnsafe(job: RecheckInput): RecheckResult {
  const reasons: string[] = [];
  const { traps, trapCounts, proofs } = job.reveal;
  if (trapCommitment(traps) !== job.trapCommitment) reasons.push("commitment");
  const inRoot = traps.indices.every((idx, k) => verifyMerkleProof(trapCounts[k], idx, proofs[k] ?? [], job.resultRoot));
  if (!inRoot) reasons.push("merkle");
  const s = scoreTraps(traps, trapCounts, job.shots, job.verdict.thresholdBps);
  const published = job.verdict.traps.map(({ index, hits, shots, rateBps, pass }) => ({ index, hits, shots, rateBps, pass }));
  if (s.pass !== job.verdict.pass || JSON.stringify(s.traps) !== JSON.stringify(published)) reasons.push("verdict");
  else if ((job.verdict.settlement === "pay") !== job.verdict.pass) reasons.push("verdict"); // pay goes with pass, slash with fail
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
export * from "./v2";
