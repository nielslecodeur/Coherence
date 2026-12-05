// coherence/v2 results: what an EVM contract can check in constant gas.
//
// v1 commits each circuit's counts as one SHA3-256 leaf of canonical JSON. Checking a trap on chain
// then means hashing the whole leaf, and the EVM has no SHA3-256: measured ~110k gas per Keccak-f
// permutation in Solidity, so a provider that returns 1,000 random outcomes per trap makes settlement
// cost more than a block (docs/experiments/escrow-gas.md). A lazy provider could then wait for the
// "no reveal" deadline and be paid.
//
// v2 commits each circuit as a Merkle-SUM tree indexed by the outcome itself (2^width leaves, leaf k =
// count of outcome k, absent = 0), hashed with keccak256 (the EVM opcode; same Keccak permutation as
// SHA3). A trap is checked with `width` hashes whatever the provider returned:
//   - the leaf at index = secret gives the hits (0 if the provider never returned it);
//   - the sums along the path rebuild the circuit's total, which must be <= shots (no inflation).
// Sums are bound inside every node hash, so they cannot be changed without changing the root.
// The scoring is exactly v1's scoreTraps: hits = counts[secret] ?? 0, total <= shots.
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { Counts, TrapSecret } from "@coherence/types";
import { countsProblem } from "@coherence/verdict";

export const PROTOCOL_V2 = "coherence/v2";
const LEAF = 0x00;
const NODE = 0x01;
const CIRCUIT = 0x02;
const OUTER = 0x03;

export interface SumNode { hash: string; sum: bigint }
export interface SumSibling { hash: string; sum: bigint }

function u256(n: bigint): Uint8Array {
  if (n < 0n || n >= 1n << 256n) throw new Error("sum out of range");
  return hexToBytes(n.toString(16).padStart(64, "0"));
}

function cat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const h = (b: Uint8Array) => bytesToHex(keccak_256(b));

export function sumLeaf(count: bigint): SumNode {
  return { hash: h(cat(Uint8Array.of(LEAF), u256(count))), sum: count };
}

export function sumNode(l: SumNode, r: SumNode): SumNode {
  return { hash: h(cat(Uint8Array.of(NODE), hexToBytes(l.hash), u256(l.sum), hexToBytes(r.hash), u256(r.sum))), sum: l.sum + r.sum };
}

/** Root of an all-zero subtree of each height: the tree is sparse. */
function zeros(width: number): SumNode[] {
  const z = [sumLeaf(0n)];
  for (let d = 1; d <= width; d++) z.push(sumNode(z[d - 1], z[d - 1]));
  return z;
}

/** Outcomes with a non-zero count, as sorted [index, count] pairs. */
function entries(counts: Counts, width: number): [bigint, bigint][] {
  const p = countsProblem(counts, Number.MAX_SAFE_INTEGER, width);
  if (p) throw new Error(p);
  return Object.entries(counts).filter(([, v]) => v > 0).map(([k, v]) => [BigInt(`0b${k}`), BigInt(v)] as [bigint, bigint])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** The node covering outcomes [start, start + 2^height); e = the entries in that range. */
function subtree(e: [bigint, bigint][], start: bigint, height: number, z: SumNode[]): SumNode {
  if (e.length === 0) return z[height];
  if (height === 0) return sumLeaf(e[0][1]);
  const mid = start + (1n << BigInt(height - 1));
  const split = e.findIndex(([k]) => k >= mid);
  const lo = split === -1 ? e : e.slice(0, split);
  const hi = split === -1 ? [] : e.slice(split);
  return sumNode(subtree(lo, start, height - 1, z), subtree(hi, mid, height - 1, z));
}

const inRange = (e: [bigint, bigint][], start: bigint, height: number) => {
  const end = start + (1n << BigInt(height));
  return e.filter(([k]) => k >= start && k < end);
};

/** A circuit's sum-tree root: hash and total count. */
export function circuitRoot(counts: Counts, width: number): SumNode {
  return subtree(entries(counts, width), 0n, width, zeros(width));
}

/** Siblings from the leaf of `outcome` up to the circuit root (`width` of them). */
export function sumProof(counts: Counts, width: number, outcome: string): SumSibling[] {
  if (!new RegExp(`^[01]{${width}}$`).test(outcome)) throw new Error("outcome width");
  const e = entries(counts, width);
  const z = zeros(width);
  const k = BigInt(`0b${outcome}`);
  const out: SumSibling[] = [];
  for (let d = 0; d < width; d++) {
    const sibStart = ((k >> BigInt(d)) ^ 1n) << BigInt(d);
    out.push(subtree(inRange(e, sibStart, d), sibStart, d, z));
  }
  return out;
}

/** Rebuild a circuit root from one leaf and its proof (what the contract does). */
export function rootFromProof(outcome: string, count: bigint, proof: SumSibling[]): SumNode {
  let node = sumLeaf(count);
  let k = BigInt(`0b${outcome}`);
  for (const s of proof) {
    node = (k & 1n) === 1n ? sumNode(s, node) : sumNode(node, s);
    k >>= 1n;
  }
  return node;
}

export function circuitLeaf(c: SumNode): string {
  return h(cat(Uint8Array.of(CIRCUIT), hexToBytes(c.hash), u256(c.sum)));
}

function outerLevels(all: Counts[], width: number): string[][] {
  if (all.length === 0) throw new Error("no circuits");
  let size = 1;
  while (size < all.length) size *= 2;
  const zero = "00".repeat(32);
  let level = Array.from({ length: size }, (_, i) => (i < all.length ? circuitLeaf(circuitRoot(all[i], width)) : zero));
  const out = [level];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(h(cat(Uint8Array.of(OUTER), hexToBytes(level[i]), hexToBytes(level[i + 1]))));
    out.push(next);
    level = next;
  }
  return out;
}

/** The v2 result root the provider signs: keccak Merkle tree over the circuits' sum-tree roots. */
export function resultRootV2(all: Counts[], width: number): string {
  const ls = outerLevels(all, width);
  return ls[ls.length - 1][0];
}

export function outerProofV2(all: Counts[], width: number, index: number): string[] {
  const ls = outerLevels(all, width);
  const proof: string[] = [];
  let i = index;
  for (let d = 0; d < ls.length - 1; d++) { proof.push(ls[d][i ^ 1]); i >>= 1; }
  return proof;
}

/** keccak256("coherence/v2/traps|<indices>|<secrets>|<salt>"): the lab's commitment, checkable by the EVM. */
export function trapCommitmentV2(t: TrapSecret): string {
  return h(utf8ToBytes(`${PROTOCOL_V2}/traps|${t.indices.join(",")}|${t.secrets.join(",")}|${t.salt.toLowerCase()}`));
}

/** Bytes the provider signs with ML-DSA-87 over a v2 root. */
export function resultMessageV2(jobId: string, root: string): Uint8Array {
  return utf8ToBytes(`${PROTOCOL_V2}/result|${jobId}|${root}`);
}

export interface TrapEvidenceV2 {
  hits: bigint;
  sumProof: SumSibling[];
  outerProof: string[];
}

/** Everything needed to check one trap on chain. */
export function trapEvidenceV2(all: Counts[], width: number, index: number, secret: string): TrapEvidenceV2 {
  const c = all[index];
  return { hits: BigInt(c[secret] ?? 0), sumProof: sumProof(c, width, secret), outerProof: outerProofV2(all, width, index) };
}
