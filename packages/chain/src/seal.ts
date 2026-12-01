// Sealed envelopes (ML-KEM-1024, RDK QoreSeal format) for circuits, traps and results.
// Plaintext = gzip(JSON): a Lazy Q result is ~120 KB of JSON, ~20 KB gzipped, and a
// rollup post is at most 128 KB. CompressionStream exists in Node 18+ and every browser.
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

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export const gzip = (d: Uint8Array) => pipe(d, new CompressionStream("gzip"));
export const gunzip = (d: Uint8Array) => pipe(d, new DecompressionStream("gzip"));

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
