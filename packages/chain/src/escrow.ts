// The qledger-v1 transactions that move a job's money (decision D1).
// Every job has its own escrow account; its ML-DSA-44 key is derived from the
// watchtower's master seed and the job id, so only the watchtower can settle it.
//   lab      --price-->  escrow   (fundEscrowTx)
//   provider --bond--->  escrow   (bondEscrowTx)
//   escrow   --price+bond--> provider (pay) | lab (slash)   (settleEscrowTx)
//   anyone   --withdraw--> qor1 address on QoreChain   (withdrawTx)
import { qledgerKeypairFromSeed, signQledgerTx } from "@qorechain/rdk";
import type { QledgerTx, QledgerState } from "@qorechain/rdk";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

export interface L2Key {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  /** 32-byte qledger account id. */
  accountId: Uint8Array;
}

interface Env {
  chainId: string;
  rollupId: string;
}

type Amount = bigint | number | string;

export function l2KeyFromSeed(seed: Uint8Array | string): L2Key {
  return qledgerKeypairFromSeed(seed);
}

/** The escrow account of one job: SHA3-256("coherence/v1/escrow" | masterSeed | jobId) as an ML-DSA-44 seed. */
export function escrowKey(watchtowerMasterSeed: Uint8Array, jobId: string): L2Key {
  if (!/^[0-9a-f]{32}$/.test(jobId)) throw new Error(`job id must be 16 bytes of lowercase hex, got "${jobId}"`);
  const seed = sha3_256(concatBytes(utf8ToBytes("coherence/v1/escrow|"), watchtowerMasterSeed, hexToBytes(jobId)));
  return qledgerKeypairFromSeed(seed);
}

export function settlementAmount(price: Amount, bond: Amount): bigint {
  return BigInt(price) + BigInt(bond);
}

/** The nonce an account's next transaction must carry. */
export function nextNonce(ledger: QledgerState, accountId: Uint8Array): bigint {
  return ledger.get(accountId).nonce;
}

const transfer = (env: Env, from: L2Key, nonce: Amount, to: Uint8Array, amount: Amount): QledgerTx =>
  signQledgerTx({ ...env, secretKey: from.secretKey, publicKey: from.publicKey, nonce: BigInt(nonce), to, amount: BigInt(amount) });

export function fundEscrowTx(i: Env & { lab: L2Key; nonce: Amount; escrow: Uint8Array; price: Amount }): QledgerTx {
  return transfer(i, i.lab, i.nonce, i.escrow, i.price);
}

export function bondEscrowTx(i: Env & { provider: L2Key; nonce: Amount; escrow: Uint8Array; bond: Amount }): QledgerTx {
  return transfer(i, i.provider, i.nonce, i.escrow, i.bond);
}

/** Signed with the escrow key (held by the watchtower), after the verdict. */
export function settleEscrowTx(i: Env & {
  escrow: L2Key;
  nonce: Amount;
  settlement: "pay" | "slash";
  provider: Uint8Array;
  lab: Uint8Array;
  amount: Amount;
}): QledgerTx {
  return transfer(i, i.escrow, i.nonce, i.settlement === "pay" ? i.provider : i.lab, i.amount);
}

export function withdrawTx(i: Env & { key: L2Key; nonce: Amount; recipient: string; amount: Amount }): QledgerTx {
  return signQledgerTx({
    chainId: i.chainId, rollupId: i.rollupId, secretKey: i.key.secretKey, publicKey: i.key.publicKey,
    nonce: BigInt(i.nonce), recipient: i.recipient, amount: BigInt(i.amount),
  });
}
