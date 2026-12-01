import { describe, expect, it } from "vitest";
import { decodeRecorded, encodeRecordedCall, evmBadge, readRecorded, type FetchLike } from "../src/lib/evmRegistry";

const HONEST = "70c85388dd03e1af54fae5dc1c5a6237";
// Real vectors from the diana EVM (eth_call on 0x55a9…b725, 1 Dec 2026); calldata matches viem's encodeFunctionData.
const CALLDATA = "0x5e159291000000000000000000000000000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000000000000203730633835333838646430336531616635346661653564633163356136323337";
const RESULT = "0x0000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000001aa40000000000000000000000000000000000000000000000000000000000a93e635c4c6a0f9427e6c96001ee684e2d4cee23bd35d1979d52c8619cbb7d1df4d373";
const ABSENT = `0x${"0".repeat(6 * 64)}`;

const trap = (hits: number) => ({ index: 0, hits, shots: 1000, rateBps: hits * 10, pass: hits >= 300 });
const honest = { verdict: { jobId: HONEST, resultRoot: "", thresholdBps: 3000, traps: [trap(682), trap(844), trap(784)], pass: true, settlement: "pay" as const, signature: "" } };
const lazy = { verdict: { ...honest.verdict, traps: [trap(0), trap(0), trap(1)], pass: false, settlement: "slash" as const } };

describe("VerdictRegistry read (EVM badge)", () => {
  it("encodes recorded(string) exactly like viem", () => {
    expect(encodeRecordedCall(HONEST)).toBe(CALLDATA);
  });

  it("decodes the real Honest Q record", () => {
    expect(decodeRecorded(RESULT)).toEqual({ exists: true, pay: true, scored: true, minRateBps: 6820, blockNumber: 11091555, messageHash: "0x5c4c6a0f9427e6c96001ee684e2d4cee23bd35d1979d52c8619cbb7d1df4d373" });
  });

  it("rejects malformed results", () => {
    expect(() => decodeRecorded("0x1234")).toThrow();
    expect(() => decodeRecorded(`0x${"0".repeat(63)}2${"0".repeat(5 * 64)}`)).toThrow();
  });

  it("verified only when the contract agrees with the page's verdict", () => {
    expect(evmBadge(honest, decodeRecorded(RESULT)).state).toBe("verified");
    expect(evmBadge(honest, decodeRecorded(ABSENT)).state).toBe("absent");
  });

  it("a slash on the page against a recorded pay is a mismatch, never verified", () => {
    expect(evmBadge(lazy, decodeRecorded(RESULT))).toMatchObject({ state: "mismatch", reason: expect.stringContaining("recorded pay") });
  });

  it("different trap numbers are a mismatch", () => {
    const inflated = { verdict: { ...honest.verdict, traps: [trap(900), trap(844), trap(784)] } };
    expect(evmBadge(inflated, decodeRecorded(RESULT))).toMatchObject({ state: "mismatch", reason: expect.stringContaining("6820") });
  });

  it("surfaces RPC errors instead of a verdict", async () => {
    const failing: FetchLike = async () => ({ ok: true, status: 200, json: async () => ({ error: { message: "execution reverted" } }) });
    await expect(readRecorded(HONEST, failing)).rejects.toThrow("execution reverted");
    const down: FetchLike = async () => ({ ok: false, status: 503, json: async () => ({}) });
    await expect(readRecorded(HONEST, down)).rejects.toThrow("503");
  });

  it("sends a plain eth_call to the registry", async () => {
    let sent: { params: [{ to: string; data: string }, string] } | undefined;
    const fake: FetchLike = async (_url, init) => { sent = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ result: RESULT }) }; };
    expect((await readRecorded(HONEST, fake)).pay).toBe(true);
    expect(sent?.params[0]).toEqual({ to: "0x55a906e5721a3efaf3d215b842b6b94a7523b725", data: CALLDATA });
  });
});

describe.runIf(process.env.COHERENCE_LIVE_DIANA === "1")("VerdictRegistry on the diana EVM", () => {
  it("Honest Q recorded as pay, Lazy Q as slash", async () => {
    expect(evmBadge(honest, await readRecorded(HONEST)).state).toBe("verified");
    expect((await readRecorded("2e0c8c470f5a46bbe0b2429d0338c25e")).pay).toBe(false);
  }, 30_000);
});
