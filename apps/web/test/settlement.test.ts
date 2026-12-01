import { describe, expect, it } from "vitest";
import type { JobView } from "@coherence/types";
import { isMockHash, isSettlementFinal, settlementState, settlementStepCopy } from "../src/lib/settlement";

const tx = { hash: "AB".repeat(32), height: 1, explorerUrl: "https://dashboard.qorechain.io/explorer/tx/AB" };

function job(settlement: boolean, status?: string): Pick<JobView, "txs" | "settlementBatch"> {
  return {
    txs: settlement ? { settlement: tx } : {},
    settlementBatch: status === undefined ? undefined : { rollupId: "r", batchIndex: 3, status },
  };
}

describe("settlement state (audit #7, item 8)", () => {
  it("no settlement: waiting, not done", () => {
    expect(settlementState(job(false)).kind).toBe("none");
    expect(settlementStepCopy(job(false)).done).toBe(false);
  });

  it("a transfer reference alone is never 'finalized'", () => {
    const copy = settlementStepCopy(job(true));
    expect(settlementState(job(true)).kind).toBe("transfer");
    expect(copy.done).toBe(false);
    expect(copy.label).not.toMatch(/finali[sz]ed/i);
  });

  it.each(["pending", "submitted", "BATCH_STATUS_PENDING"])("a batch in status %s is included but not final", (status) => {
    const copy = settlementStepCopy(job(true, status));
    expect(settlementState(job(true, status)).kind).toBe("in-batch");
    expect(copy.done).toBe(false);
    expect(copy.label).toBe("Settlement in batch #3");
    expect(copy.description).toContain("1 h challenge window");
    expect(isSettlementFinal(job(true, status))).toBe(false);
  });

  it("a challenged batch is disputed, not final", () => {
    const copy = settlementStepCopy(job(true, "challenged"));
    expect(copy.done).toBe(false);
    expect(copy.pendingLabel).toBe("Disputed");
  });

  it("a rejected batch says the settlement did not happen", () => {
    const copy = settlementStepCopy(job(true, "rejected"));
    expect(settlementState(job(true, "rejected")).kind).toBe("rejected");
    expect(copy.done).toBe(false);
    expect(copy.description).toContain("did not happen");
  });

  it.each(["final", "finalized", "BATCH_STATUS_FINALIZED"])("only a %s batch is finalized", (status) => {
    const copy = settlementStepCopy(job(true, status));
    expect(copy.done).toBe(true);
    expect(copy.label).toBe("Settlement finalized");
    expect(isSettlementFinal(job(true, status))).toBe(true);
  });

  it("recognises mock references", () => {
    expect(isMockHash("mock-6d133f934fec3ca4")).toBe(true);
    expect(isMockHash("mock:honest-q")).toBe(true);
    expect(isMockHash("496BCAF799D9C526")).toBe(false);
  });
});
