// VerdictRegistry (EVM, QoreChain): ABI, bytecode and the mapping from a job.verdict post to the
// contract's Verdict struct. The contract rebuilds the signed bytes itself, so only the numbers go in.
import { keccak256, toHex } from "viem";
import type { JobVerdictPost } from "@coherence/types";
import artifact from "./artifact.json" with { type: "json" };

export const VERDICT_REGISTRY_ABI = artifact.abi;
export const VERDICT_REGISTRY_BYTECODE = artifact.bytecode as `0x${string}`;
/** QoreChain's ML-DSA-87 verification precompile. */
export const PQC_VERIFY_ADDRESS = "0x0000000000000000000000000000000000000a01" as const;

export interface ContractVerdict {
  jobId: string;
  resultRoot: string;
  thresholdBps: number;
  traps: { index: number; hits: number; shots: number }[];
  pass: boolean;
  pay: boolean;
}

/** The contract's view of a verdict post (rateBps and per-trap pass are re-derived on chain). */
export function toContractVerdict(v: Pick<JobVerdictPost, "jobId" | "resultRoot" | "thresholdBps" | "traps" | "pass" | "settlement">): ContractVerdict {
  return {
    jobId: v.jobId, resultRoot: v.resultRoot, thresholdBps: v.thresholdBps,
    traps: v.traps.map((t) => ({ index: t.index, hits: t.hits, shots: t.shots })),
    pass: v.pass, pay: v.settlement === "pay",
  };
}

/** What the constructor takes: keccak256 of the watchtower's ML-DSA-87 public key. */
export const watchtowerKeyHash = (publicKey: Uint8Array | `0x${string}`) => keccak256(typeof publicKey === "string" ? publicKey : toHex(publicKey));

export { ESCROW_ABI, ESCROW_BYTECODE, OUTCOME_WIDTH, toContractRevealV2 } from "./escrow.ts";
export type { ContractReveal } from "./escrow.ts";
