import { describe, expect, it } from "vitest";
import genuine from "./fixtures/diana-receipt-batch1.json";
import { alterStateRoot, rdkVerifier, receiptShapeError, verifyReceipt, type ChainVerification } from "../src/lib/receiptVerification";

const ALL = { rollupLayerBinding: true, batchStateRoot: true, anchorOnChain: true, creatorAuthority: true, pqcSignature: true, chainBinding: true };
const expected = { rollupId: "coherence-diana", batchIndex: 1 };
const answer = (result: ChainVerification) => async () => result;

describe("receipt verification (audit #7, item 10)", () => {
  it("VALID only when the chain-mode verifier reproduces every check", async () => {
    const verdict = await verifyReceipt(genuine, expected, answer({ valid: true, mode: "chain", checks: ALL }));
    expect(verdict.state).toBe("valid");
  });

  it("NOT VALID when the chain does not reproduce the receipt", async () => {
    const verdict = await verifyReceipt(alterStateRoot(genuine), expected, answer({
      valid: false, mode: "chain", checks: { ...ALL, batchStateRoot: false }, reason: "the chain's batch does not carry the receipt's state root",
    }));
    expect(verdict).toMatchObject({ state: "invalid", reason: expect.stringContaining("state root") });
  });

  it("never VALID if any check is false, even when valid is claimed", async () => {
    const verdict = await verifyReceipt(genuine, expected, answer({ valid: true, mode: "chain", checks: { ...ALL, pqcSignature: false } }));
    expect(verdict.state).toBe("invalid");
  });

  it("never VALID when the verifier reports no checks (audit #8)", async () => {
    const verdict = await verifyReceipt(genuine, expected, answer({ valid: true, mode: "chain", checks: {} }));
    expect(verdict.state).toBe("invalid");
    expect("reason" in verdict && verdict.reason).toContain("did not report");
  });

  it("never VALID when a core check is missing from the report (audit #8)", async () => {
    const { pqcSignature: _drop, ...partial } = ALL;
    const verdict = await verifyReceipt(genuine, expected, answer({ valid: true, mode: "chain", checks: partial }));
    expect(verdict.state).toBe("invalid");
    expect("reason" in verdict && verdict.reason).toContain("pqcSignature");
  });

  it("signature-only mode is never VALID", async () => {
    const verdict = await verifyReceipt(genuine, expected, answer({ valid: true, mode: "signature-only", checks: ALL }));
    expect(verdict.state).toBe("invalid");
  });

  it("a receipt for another batch or rollup is NOT VALID for this page", async () => {
    const neverCalled = async () => { throw new Error("must not be called"); };
    expect((await verifyReceipt(genuine, { ...expected, batchIndex: 0 }, neverCalled)).state).toBe("invalid");
    expect((await verifyReceipt(genuine, { ...expected, rollupId: "someone-else" }, neverCalled)).state).toBe("invalid");
  });

  it("a network failure is an error, not a verdict", async () => {
    const verdict = await verifyReceipt(genuine, expected, async () => { throw new Error("Failed to fetch"); });
    expect(verdict).toEqual({ state: "error", reason: "could not reach QoreChain: Failed to fetch" });
  });

  it.each([
    [{ mock: true, rollupId: "coherence-demo", batchIndex: 1 }, "mock receipt"],
    [null, "no receipt payload"],
    [{ ...genuine, pqcSignature: "" }, "missing pqcSignature"],
  ])("missing or mock data stays unverified (%#)", async (value, reason) => {
    const verdict = await verifyReceipt(value, expected, async () => { throw new Error("must not be called"); });
    expect(verdict.state).toBe("unverified");
    expect(receiptShapeError(value)).toContain(reason);
  });

  it("refuses chains it cannot verify", async () => {
    const verdict = await verifyReceipt({ ...genuine, chainId: "qorechain-mainnet" }, expected, async () => { throw new Error("must not be called"); });
    expect(verdict.state).toBe("unverified");
  });

  it("the tamper test changes exactly the state root", () => {
    const altered = alterStateRoot(genuine);
    expect(altered.stateRoot).not.toBe(genuine.stateRoot);
    expect({ ...altered, stateRoot: genuine.stateRoot }).toEqual(genuine);
  });
});

// Real RDK against qorechain-diana: run with COHERENCE_LIVE_DIANA=1 (needs network).
describe.runIf(process.env.COHERENCE_LIVE_DIANA === "1")("receipt verification on qorechain-diana", () => {
  it("genuine batch 1 receipt is VALID, altered one is NOT VALID", async () => {
    expect((await verifyReceipt(genuine, expected, rdkVerifier)).state).toBe("valid");
    expect((await verifyReceipt(alterStateRoot(genuine), expected, rdkVerifier)).state).toBe("invalid");
  }, 60_000);
});
