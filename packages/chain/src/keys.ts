// Application keys of Coherence.
// - ML-DSA-87: providers sign their results, the watchtower signs its verdicts.
// - ML-KEM-1024: circuits, traps and results travel in sealed envelopes (RDK QoreSeal format).
// - ML-DSA-44: qledger-v1 accounts inside the rollup (RDK qledgerKeypairFromSeed).
// Seeds are 32 bytes (ML-DSA) or 64 bytes (ML-KEM), hex. They live in a git-ignored folder, never in the repo.
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export interface DsaKeypair {
  publicKey: Uint8Array; // 2592 bytes
  secretKey: Uint8Array;
}

export function dsaKeypairFromSeed(seed: Uint8Array | string): DsaKeypair {
  const s = typeof seed === "string" ? hexToBytes(seed) : seed;
  if (s.length !== 32) throw new Error(`ML-DSA-87 seed must be 32 bytes, got ${s.length}`);
  const { publicKey, secretKey } = ml_dsa87.keygen(s);
  return { publicKey, secretKey };
}

/** ML-DSA-87 signature (4627 bytes), hex. Hedged (randomized) unless `deterministic` (fixtures, tests). */
export function signDsa(message: Uint8Array, secretKey: Uint8Array, deterministic = false): string {
  return bytesToHex(ml_dsa87.sign(message, secretKey, deterministic ? { extraEntropy: false } : undefined));
}

export function verifyDsa(signatureHex: string, message: Uint8Array, publicKey: Uint8Array | string): boolean {
  try {
    const pk = typeof publicKey === "string" ? hexToBytes(publicKey) : publicKey;
    return ml_dsa87.verify(hexToBytes(signatureHex), message, pk);
  } catch {
    return false;
  }
}

/** A deterministic seed for PUBLIC demo fixtures only (never for keys that hold funds). */
export function fixtureSeed(label: string, bytes = 32): Uint8Array {
  const out = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i += 32) {
    out.set(sha3_256(utf8ToBytes(`coherence/fixture/${label}/${i / 32}`)).slice(0, Math.min(32, bytes - i)), i);
  }
  return out;
}
