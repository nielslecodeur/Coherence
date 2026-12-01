// Sealed envelopes (ML-KEM-1024, RDK QoreSeal format) for circuits, traps and results.
// Plaintext = gzip(JSON): a Lazy Q result is ~120 KB of JSON, ~20 KB gzipped. Opening
// inflates at most MAX_JSON_BYTES. CompressionStream exists in Node 18+ and every browser.
import { kemKeypairFromSeed, sealEnvelope, openEnvelope } from "@qorechain/rdk";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

export interface Recipient {
  /** qor1 address of the recipient (the envelope entry names it). */
  member: string;
  /** ML-KEM-1024 encapsulation key (1568 bytes), hex or bytes. */
  encapsulationKey: string | Uint8Array;
}

interface Where {
  chainId: string;
  rollupId: string;
}

/** ML-KEM-1024 key pair from a 64-byte seed (d || z), the form the chain's tooling stores. */
export function kemKeyFromSeed(seed: Uint8Array | string): { publicKey: Uint8Array; secretKey: Uint8Array } {
  return kemKeypairFromSeed(seed);
}

/**
 * Largest JSON a reader inflates: a Coherence post (reassembled from chunks) or a sealed
 * plaintext. 1 MiB, about 8x the largest real one (a Lazy Q's sealed counts, ~121 KB;
 * its job.result post is ~58 KB). Anything bigger is refused while decompressing.
 */
export const MAX_JSON_BYTES = 1 << 20;

export async function gzip(d: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([d as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
}

/** Inflate gzip, aborting as soon as the output passes `maxBytes` (a gzip bomb never gets allocated). */
export async function gunzip(d: Uint8Array, maxBytes = MAX_JSON_BYTES): Promise<Uint8Array> {
  const reader = new Blob([d as BlobPart]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`gzip output over the ${maxBytes}-byte limit`);
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** sealEnvelope(gzip(JSON.stringify(value))) to every recipient, as hex. Public rollup: epoch 0. */
export async function sealJson(value: unknown, w: Where & { recipients: Recipient[] }): Promise<string> {
  const plaintext = await gzip(new TextEncoder().encode(JSON.stringify(value)));
  return bytesToHex(sealEnvelope({ chainId: w.chainId, rollupId: w.rollupId, epoch: 0, recipients: w.recipients, plaintext }));
}

/** Open an envelope as `member` with its 64-byte ML-KEM seed (or 3168-byte secret key). Throws if it is not for this key. */
export async function openJson<T>(envelopeHex: string, w: Where & { member: string; decapsulationKey: Uint8Array | string }): Promise<T> {
  const plain = openEnvelope({ envelope: hexToBytes(envelopeHex), chainId: w.chainId, rollupId: w.rollupId, member: w.member, decapsulationKey: w.decapsulationKey });
  return JSON.parse(new TextDecoder().decode(await gunzip(plain))) as T;
}
