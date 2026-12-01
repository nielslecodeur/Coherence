// Coherence posts in the rollup inbox: UTF-8 JSON { "p": "coherence/v1", "type": ... }.
// They are not qledger transactions, so the chain stores them and executes nothing.
import { PROTOCOL } from "@coherence/types";
import type { CoherencePost } from "@coherence/types";

const TYPES = new Set(["provider.register", "job.open", "job.traps", "job.result", "job.verdict", "job.reveal"]);
/** Largest post a qledger-v1 rollup accepts (QLEDGER_MAX_POST_BYTES). */
export const MAX_POST_BYTES = 128 * 1024;

export function encodePost(post: CoherencePost): Uint8Array {
  const bytes = new TextEncoder().encode(JSON.stringify(post));
  if (bytes.length > MAX_POST_BYTES) throw new Error(`${post.type} post is ${bytes.length} bytes, max ${MAX_POST_BYTES}`);
  return bytes;
}

/** The Coherence post in an inbox payload, or undefined (qledger tx, deposit, anything else). */
export function decodePost(payload: Uint8Array): CoherencePost | undefined {
  if (payload.length === 0 || payload[0] !== 0x7b /* { */) return undefined;
  try {
    const v = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(payload));
    return v && v.p === PROTOCOL && TYPES.has(v.type) ? (v as CoherencePost) : undefined;
  } catch {
    return undefined;
  }
}
