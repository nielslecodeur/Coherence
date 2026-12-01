// Coherence posts in the rollup inbox: UTF-8 JSON { "p": "coherence/v1", "type": ... }.
// They are not qledger transactions, so the chain stores them and executes nothing.
//
// Size: a qledger-v1 inbox entry is at most 6 KiB (RDK QLEDGER_MAX_POST_BYTES; a fraud
// proof carrying a bigger entry is malformed, so a batch holding one could not be
// challenged). A post that fits is posted as is. A bigger one (job.open, job.result,
// job.reveal) is gzipped and split into chunks:
//   "CHK1" | id[8] | index u8 | count u8 | data      (each chunk <= 6 KiB)
// id = first 8 bytes of SHA3-256 of the gzipped post. Readers reassemble chunks
// from the same poster and id, in any order, once all are there. A post is at most
// MAX_JSON_BYTES (1 MiB) of JSON: writers refuse bigger ones, readers stop inflating
// past it. Readers skip chunks over 6 KiB, with count 0 or index >= count, with a
// count that disagrees with the group's, or repeating an index already received.
import { PROTOCOL } from "@coherence/types";
import type { CoherencePost } from "@coherence/types";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { gzip, gunzip, MAX_JSON_BYTES } from "./seal.ts";

const TYPES = new Set(["provider.register", "job.open", "job.traps", "job.result", "job.verdict", "job.reveal"]);
/** Largest inbox entry a qledger-v1 rollup takes (QLEDGER_MAX_POST_BYTES in the RDK). */
export const MAX_POST_BYTES = 6 * 1024;
const MAGIC = [0x43, 0x48, 0x4b, 0x31]; // "CHK1"
const HEADER = 4 + 8 + 2;
const MAX_CHUNKS = 255;

/** The payloads to post for one Coherence post, each at most 6 KiB. */
export async function encodePost(post: CoherencePost): Promise<Uint8Array[]> {
  const json = new TextEncoder().encode(JSON.stringify(post));
  if (json.length > MAX_JSON_BYTES) throw new Error(`${post.type} post is ${json.length} bytes, over the ${MAX_JSON_BYTES}-byte limit`);
  if (json.length <= MAX_POST_BYTES) return [json];
  const z = await gzip(json);
  const id = sha3_256(z).slice(0, 8);
  const size = MAX_POST_BYTES - HEADER;
  const count = Math.ceil(z.length / size);
  if (count > MAX_CHUNKS) throw new Error(`${post.type} post needs ${count} chunks, max ${MAX_CHUNKS}`);
  return Array.from({ length: count }, (_, i) => {
    const data = z.subarray(i * size, (i + 1) * size);
    const out = new Uint8Array(HEADER + data.length);
    out.set(MAGIC, 0);
    out.set(id, 4);
    out[12] = i;
    out[13] = count;
    out.set(data, HEADER);
    return out;
  });
}

function parseJsonPost(bytes: Uint8Array): CoherencePost | undefined {
  if (bytes.length === 0 || bytes[0] !== 0x7b /* { */) return undefined;
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    return v && v.p === PROTOCOL && TYPES.has(v.type) ? (v as CoherencePost) : undefined;
  } catch {
    return undefined;
  }
}

/** A single-entry Coherence post, or undefined (chunk, qledger tx, deposit, anything else). */
export function decodePost(payload: Uint8Array): CoherencePost | undefined {
  return parseJsonPost(payload);
}

function chunkOf(payload: Uint8Array) {
  if (payload.length <= HEADER || payload.length > MAX_POST_BYTES || !MAGIC.every((b, i) => payload[i] === b)) return undefined;
  const count = payload[13];
  const index = payload[12];
  if (count === 0 || index >= count) return undefined;
  return { id: bytesToHex(payload.subarray(4, 12)), index, count };
}

export interface PostedEntry {
  sequence: bigint;
  height: number | bigint;
  poster: string;
  payload: Uint8Array;
}

export interface DecodedPost<E extends PostedEntry = PostedEntry> {
  post: CoherencePost;
  poster: string;
  /** The entry that completed the post (its last chunk). */
  last: E;
  /** Every entry that carried it, in inbox order. */
  entries: E[];
}

/** Every Coherence post in inbox order (a chunked post appears where its last chunk lands). */
export async function readPosts<E extends PostedEntry>(entries: E[]): Promise<DecodedPost<E>[]> {
  const out: DecodedPost<E>[] = [];
  const open = new Map<string, { count: number; parts: Map<number, E> }>();
  for (const e of entries) {
    const single = parseJsonPost(e.payload);
    if (single) {
      out.push({ post: single, poster: e.poster, last: e, entries: [e] });
      continue;
    }
    const c = chunkOf(e.payload);
    if (!c) continue;
    const key = `${e.poster}/${c.id}`;
    const g = open.get(key) ?? { count: c.count, parts: new Map<number, E>() };
    if (g.count !== c.count || g.parts.has(c.index)) continue;
    g.parts.set(c.index, e);
    open.set(key, g);
    if (g.parts.size < g.count) continue;
    open.delete(key);
    const parts = [...g.parts.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    const z = new Uint8Array(parts.reduce((n, x) => n + x.payload.length - HEADER, 0));
    let o = 0;
    for (const x of parts) { z.set(x.payload.subarray(HEADER), o); o += x.payload.length - HEADER; }
    if (bytesToHex(sha3_256(z).slice(0, 8)) !== c.id) continue;
    let post: CoherencePost | undefined;
    try { post = parseJsonPost(await gunzip(z)); } catch { post = undefined; }
    if (post) out.push({ post, poster: e.poster, last: e, entries: [...parts].sort((a, b) => Number(a.sequence - b.sequence)) });
  }
  return out;
}
