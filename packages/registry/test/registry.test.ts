// VerdictRegistry in an in-process EVM. The pqcVerify precompile (0x…0a01) is emulated with the real
// ML-DSA-87 verification (@noble/post-quantum), so a signature that passes here is a real one.
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createEVM } from "@ethereumjs/evm";
import type { EVM } from "@ethereumjs/evm";
import { createAddressFromString } from "@ethereumjs/util";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { decodeFunctionData, decodeFunctionResult, decodeErrorResult, encodeDeployData, encodeFunctionData, encodeFunctionResult, hexToBytes, parseAbi, toHex } from "viem";
import type { Hex } from "viem";
import { verdictMessage } from "@coherence/verdict";
import type { JobVerdictPost, JobView } from "@coherence/types";
import { VERDICT_REGISTRY_ABI as ABI, VERDICT_REGISTRY_BYTECODE, PQC_VERIFY_ADDRESS, toContractVerdict, watchtowerKeyHash } from "../src/index.ts";

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`../../types/fixtures/${f}`, import.meta.url), "utf8"));
const jobs: JobView[] = fixture("jobs.json");
const FIXTURE_TOWER = hexToBytes(`0x${fixture("keys.json").watchtower}`);
const postOf = (j: JobView): JobVerdictPost => ({ p: "coherence/v1", type: "job.verdict", ...j.verdict! });
const [honest, lazy] = jobs.filter((j) => j.verdict).map(postOf);

const PQC_ABI = parseAbi(["function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool valid)"]);
const SENDER = createAddressFromString("0x00000000000000000000000000000000000c0ffe");

async function deploy(towerPk: Uint8Array) {
  let verifyCalls = 0;
  const evm: EVM = await createEVM({
    customPrecompiles: [{
      address: PQC_VERIFY_ADDRESS,
      function: (input) => {
        verifyCalls++;
        const { args: [pk, sig, msg] } = decodeFunctionData({ abi: PQC_ABI, data: toHex(input.data) });
        let ok = false;
        try { ok = ml_dsa87.verify(hexToBytes(sig), hexToBytes(msg), hexToBytes(pk)); } catch { ok = false; }
        return { executionGasUsed: 50_000n, returnValue: hexToBytes(encodeFunctionResult({ abi: PQC_ABI, functionName: "pqcVerify", result: ok })) };
      },
    }],
  });
  const created = await evm.runCall({ caller: SENDER, data: hexToBytes(encodeDeployData({ abi: ABI, bytecode: VERDICT_REGISTRY_BYTECODE, args: [watchtowerKeyHash(towerPk)] })), gasLimit: 30_000_000n });
  if (created.execResult.exceptionError) throw new Error(`deploy failed: ${created.execResult.exceptionError.error}`);
  const to = created.createdAddress!;
  const call = async (functionName: string, args: unknown[]) => {
    const r = await evm.runCall({ caller: SENDER, to, data: hexToBytes(encodeFunctionData({ abi: ABI, functionName, args } as never)), gasLimit: 30_000_000n });
    const ret = toHex(r.execResult.returnValue);
    if (r.execResult.exceptionError) {
      let err = r.execResult.exceptionError.error as string;
      try { const d = decodeErrorResult({ abi: ABI, data: ret }); err = `${d.errorName}${d.args?.length ? `(${d.args.join(",")})` : ""}`; } catch { /* raw revert */ }
      return { ok: false as const, err, gas: r.execResult.executionGasUsed };
    }
    return { ok: true as const, value: ret.length > 2 ? decodeFunctionResult({ abi: ABI, functionName, data: ret } as never) : undefined, gas: r.execResult.executionGasUsed };
  };
  return { call, calls: () => verifyCalls };
}

const record = (c: Awaited<ReturnType<typeof deploy>>, v: JobVerdictPost, pk: Uint8Array) =>
  c.call("record", [toContractVerdict(v), toHex(pk), `0x${v.signature}`]);

/** A watchtower key of our own, to sign verdicts the fixtures do not contain. */
const tower = ml_dsa87.keygen(new Uint8Array(32).fill(7));
const sign = (v: Omit<JobVerdictPost, "signature">): JobVerdictPost => ({
  ...v, signature: Buffer.from(ml_dsa87.sign(verdictMessage(v as unknown as Record<string, unknown>), tower.secretKey)).toString("hex"),
});
const unsigned = (v: JobVerdictPost) => { const { signature: _s, ...rest } = v; return rest; };

describe("verdictMessage on chain = verdictMessage in TypeScript", () => {
  it("byte for byte, for a pay, a slash and an unscored verdict", async () => {
    const c = await deploy(FIXTURE_TOWER);
    const unscored = { ...honest, traps: [], pass: false, settlement: "slash" as const };
    for (const v of [honest, lazy, unscored]) {
      const r = await c.call("verdictMessage", [toContractVerdict(v)]);
      expect(r.ok).toBe(true);
      expect(new TextDecoder().decode(hexToBytes(r.value as Hex))).toBe(new TextDecoder().decode(verdictMessage(v as unknown as Record<string, unknown>)));
    }
  });
});

describe("record()", () => {
  let c: Awaited<ReturnType<typeof deploy>>;
  beforeEach(async () => { c = await deploy(FIXTURE_TOWER); });

  it("accepts the fixtures' signed verdicts (pay and slash) and stores them once", async () => {
    for (const v of [honest, lazy]) {
      const r = await record(c, v, FIXTURE_TOWER);
      expect(r).toMatchObject({ ok: true });
      const got = await c.call("recorded", [v.jobId]);
      expect(got.value).toMatchObject({ exists: true, pay: v.settlement === "pay", scored: true });
    }
    expect((await record(c, honest, FIXTURE_TOWER)).err).toBe("AlreadyRecorded");
  });
  it("refuses another watchtower key", async () => {
    expect((await record(c, honest, tower.publicKey)).err).toBe("NotTheWatchtowerKey");
  });
  it("refuses a verdict whose numbers were changed after signing (signature checked by pqcVerify)", async () => {
    const before = c.calls();
    const r = await record(c, { ...honest, traps: honest.traps.map((t, i) => (i === 0 ? { ...t, hits: t.hits - 1 } : t)) }, FIXTURE_TOWER);
    expect(r.err).toBe("BadSignature");
    expect(c.calls()).toBe(before + 1);
  });
  it("refuses a signature from another key over the right message", async () => {
    const forged = { ...honest, signature: sign(unsigned(honest)).signature };
    expect((await record(c, forged, FIXTURE_TOWER)).err).toBe("BadSignature");
  });
  it("refuses a malformed job id or root before any signature check", async () => {
    const before = c.calls();
    expect((await record(c, { ...honest, jobId: honest.jobId.toUpperCase() }, FIXTURE_TOWER)).err).toBe("MalformedVerdict(jobId)");
    expect((await record(c, { ...honest, resultRoot: `${honest.resultRoot}"` }, FIXTURE_TOWER)).err).toBe("MalformedVerdict(resultRoot)");
    expect(c.calls()).toBe(before);
  });
});

describe("a watchtower that signs a verdict the traps do not support is refused", () => {
  let c: Awaited<ReturnType<typeof deploy>>;
  beforeEach(async () => { c = await deploy(tower.publicKey); });
  const scored = (hits: number[], pass: boolean, settlement: "pay" | "slash") => sign({
    p: "coherence/v1", type: "job.verdict", jobId: "ab".repeat(16), resultRoot: "cd".repeat(32), thresholdBps: 3000,
    traps: hits.map((h, i) => ({ index: i, hits: h, shots: 1000, rateBps: Math.floor((h * 10000) / 1000), pass: h * 10 >= 3000 })),
    pass, settlement,
  });

  it("control: a consistent pay is recorded", async () => {
    expect(await record(c, scored([800, 700, 900], true, "pay"), tower.publicKey)).toMatchObject({ ok: true });
  });
  it("pay for a provider that missed a trap (Lazy Q paid)", async () => {
    expect((await record(c, scored([1, 0, 0], true, "pay"), tower.publicKey)).err).toMatch(/^InconsistentVerdict/);
    expect((await record(c, scored([800, 700, 299], true, "pay"), tower.publicKey)).err).toMatch(/^InconsistentVerdict/);
  });
  it("slash for a provider that passed every trap (Honest Q slashed)", async () => {
    expect((await record(c, scored([800, 700, 900], false, "slash"), tower.publicKey)).err).toMatch(/^InconsistentVerdict/);
  });
  it("pay with pass: false, or slash with pass: true", async () => {
    expect((await record(c, scored([1, 0, 0], false, "pay"), tower.publicKey)).err).toMatch(/^InconsistentVerdict/);
    expect((await record(c, scored([800, 700, 900], true, "slash"), tower.publicKey)).err).toMatch(/^InconsistentVerdict/);
  });
  it("more hits than shots, or zero shots", async () => {
    const v = scored([800, 700, 900], true, "pay");
    expect((await record(c, { ...v, traps: [{ ...v.traps[0], hits: 1001 }] }, tower.publicKey)).err).toBe("MalformedVerdict(hits/shots)");
    expect((await record(c, { ...v, traps: [{ ...v.traps[0], shots: 0 }] }, tower.publicKey)).err).toBe("MalformedVerdict(hits/shots)");
  });
  it("an unscored decision (no traps) is recorded as unscored, pay or slash", async () => {
    const v = sign({ p: "coherence/v1", type: "job.verdict", jobId: "ef".repeat(16), resultRoot: "cd".repeat(32), thresholdBps: 3000, traps: [], pass: false, settlement: "slash" });
    expect(await record(c, v, tower.publicKey)).toMatchObject({ ok: true });
    expect((await c.call("recorded", [v.jobId])).value).toMatchObject({ exists: true, pay: false, scored: false });
  });
});

