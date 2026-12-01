import type { JobView } from "@coherence/types";

/**
 * Where a job's settlement really stands. Derived from the settlement batch's
 * status, never from the mere existence of a transfer reference (audit #7, item 8).
 */
export type SettlementState =
  | { kind: "none" }
  | { kind: "transfer"; }
  | { kind: "in-batch"; batchIndex: number; status: string }
  | { kind: "challenged"; batchIndex: number; status: string }
  | { kind: "rejected"; batchIndex: number; status: string }
  | { kind: "final"; batchIndex: number; status: string };

type SettlementFields = Pick<JobView, "txs" | "settlementBatch">;

export function settlementState(job: SettlementFields): SettlementState {
  const batch = job.settlementBatch;
  if (!batch) return job.txs.settlement ? { kind: "transfer" } : { kind: "none" };
  const status = String(batch.status ?? "").toLowerCase();
  const base = { batchIndex: batch.batchIndex, status: batch.status };
  if (status.includes("reject")) return { kind: "rejected", ...base };
  if (status.includes("challeng")) return { kind: "challenged", ...base };
  if (status.includes("final")) return { kind: "final", ...base };
  return { kind: "in-batch", ...base };
}

export function isSettlementFinal(job: SettlementFields): boolean {
  return settlementState(job).kind === "final";
}

export interface SettlementStepCopy {
  done: boolean;
  label: string;
  description: string;
  pendingLabel: string;
}

export function settlementStepCopy(job: SettlementFields, challengeWindowSec = 3600): SettlementStepCopy {
  const state = settlementState(job);
  const window = challengeWindowSec >= 3600 && challengeWindowSec % 3600 === 0
    ? `${challengeWindowSec / 3600} h`
    : `${challengeWindowSec} s`;
  switch (state.kind) {
    case "none":
      return { done: false, label: "Settlement", description: "No escrow transfer yet", pendingLabel: "Waiting" };
    case "transfer":
      return { done: false, label: "Settlement transfer posted", description: "qledger transfer is in the inbox but not yet in a submitted batch", pendingLabel: "Not in a batch yet" };
    case "in-batch":
      return { done: false, label: `Settlement in batch #${state.batchIndex}`, description: `Batch submitted (${state.status}); final once the ${window} challenge window closes unchallenged`, pendingLabel: "Not final" };
    case "challenged":
      return { done: false, label: `Batch #${state.batchIndex} challenged`, description: `A watchtower disputed this batch (${state.status}); the chain is re-executing it`, pendingLabel: "Disputed" };
    case "rejected":
      return { done: false, label: `Batch #${state.batchIndex} rejected`, description: `QoreChain rejected this batch (${state.status}); this settlement did not happen`, pendingLabel: "Rejected" };
    case "final":
      return { done: true, label: "Settlement finalized", description: `qledger transfer included in batch #${state.batchIndex}, final on QoreChain`, pendingLabel: "" };
  }
}

/** Mock references point at nothing real: never render them as explorer links. */
export function isMockHash(hash: string): boolean {
  return hash.startsWith("mock-") || hash.startsWith("mock:");
}
