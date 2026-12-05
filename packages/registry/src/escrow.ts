// CoherenceEscrow (EVM, QoreChain): ABI, bytecode and the reveal the contract checks. The contract
// redoes the commitment, Merkle-sum and trap checks itself (coherence/v2, packages/verdict/src/v2.ts).
import type { Counts, TrapSecret } from "@coherence/types";
import { trapEvidenceV2 } from "@coherence/verdict/v2";
import artifact from "./escrow-artifact.json" with { type: "json" };

export const ESCROW_ABI = artifact.abi;
export const ESCROW_BYTECODE = artifact.bytecode as `0x${string}`;
/** Bits per outcome of Coherence's circuits. */
export const OUTCOME_WIDTH = 12;

const h = (s: string) => `0x${s}` as `0x${string}`;

export interface ContractReveal {
  indices: number[];
  secrets: string[];
  salt: string;
  hits: bigint[];
  sumProofs: { hash: `0x${string}`; sum: bigint }[][];
  outerProofs: `0x${string}`[][];
}

/** The reveal from the traps and the provider's full results (what the lab or a watchtower holds). */
export function toContractRevealV2(traps: TrapSecret, allCounts: Counts[], width = OUTCOME_WIDTH): ContractReveal {
  const ev = traps.indices.map((i, k) => trapEvidenceV2(allCounts, width, i, traps.secrets[k]));
  return {
    indices: traps.indices,
    secrets: traps.secrets,
    salt: traps.salt,
    hits: ev.map((e) => e.hits),
    sumProofs: ev.map((e) => e.sumProof.map((s) => ({ hash: h(s.hash), sum: s.sum }))),
    outerProofs: ev.map((e) => e.outerProof.map(h)),
  };
}
