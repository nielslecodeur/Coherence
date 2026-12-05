// CoherenceEscrow in an in-process EVM, pqcVerify (0x…0a01) emulated with the real ML-DSA-87 verification.
// The acceptance test of the audit (5 Dec.): a compromised watchtower tries to move the money against the
// traps, and the contract refuses before anything is paid. Plus: the watchtower disappears, the provider
// never answers, the lab withholds its traps.
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createEVM } from "@ethereumjs/evm";
import type { EVM } from "@ethereumjs/evm";
import { createAccount, createAddressFromString, createZeroAddress } from "@ethereumjs/util";
import type { Address } from "@ethereumjs/util";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { decodeErrorResult, decodeFunctionData, decodeFunctionResult, encodeDeployData, encodeFunctionData, encodeFunctionResult, hexToBytes, keccak256, parseAbi, toHex } from "viem";
import type { Hex } from "viem";
import { recheck, scoreTraps, trapCommitment, merkleProof, resultRoot } from "@coherence/verdict";
import { outerProofV2, resultMessageV2, resultRootV2, trapCommitmentV2 } from "@coherence/verdict/v2";
import type { Counts, TrapSecret } from "@coherence/types";
import { ESCROW_ABI as ABI, ESCROW_BYTECODE, OUTCOME_WIDTH as W, PQC_VERIFY_ADDRESS, toContractRevealV2 as toContractReveal } from "../src/index.ts";
import type { ContractReveal } from "../src/index.ts";

interface Run { traps: TrapSecret; counts: Counts[]; shots: number }
const run = (f: string): Run => JSON.parse(readFileSync(new URL(`../../types/fixtures/runs/${f}`, import.meta.url), "utf8"));
const HONEST = run("honest-q.json");
const LAZY = run("lazy-q.json");

const PQC_ABI = parseAbi(["function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool valid)"]);
const LAB = createAddressFromString("0x000000000000000000000000000000000000a1ab");
const PROVIDER = createAddressFromString("0x00000000000000000000000000000000000c0de0");
const TOWER = createAddressFromString("0x0000000000000000000000000000000000070e70");
const PRICE = 5n * 10n ** 18n;
const BOND = 5n * 10n ** 18n;
const RESULT_WINDOW = 3600n;
const REVEAL_WINDOW = 3600n;
const providerKey = ml_dsa87.keygen(new Uint8Array(32).fill(3));
const otherKey = ml_dsa87.keygen(new Uint8Array(32).fill(4));

async function deploy() {
  let now = 1_800_000_000n;
  const evm: EVM = await createEVM({
    customPrecompiles: [{
      address: PQC_VERIFY_ADDRESS,
      function: (input) => {
        const { args: [pk, sig, msg] } = decodeFunctionData({ abi: PQC_ABI, data: toHex(input.data) });
        let ok = false;
        try { ok = ml_dsa87.verify(hexToBytes(sig), hexToBytes(msg), hexToBytes(pk)); } catch { ok = false; }
        return { executionGasUsed: 50_000n, returnValue: hexToBytes(encodeFunctionResult({ abi: PQC_ABI, functionName: "pqcVerify", result: ok })) };
      },
    }],
  });
  for (const a of [LAB, PROVIDER, TOWER]) await evm.stateManager.putAccount(a, createAccount({ balance: 100n * 10n ** 18n }));
  const block = () => ({
    header: { number: 1n, coinbase: createZeroAddress(), timestamp: now, difficulty: 0n, prevRandao: new Uint8Array(32), gasLimit: 60_000_000n, baseFeePerGas: 0n, getBlobGasPrice: () => 1n },
  });
  const created = await evm.runCall({ caller: LAB, data: hexToBytes(encodeDeployData({ abi: ABI, bytecode: ESCROW_BYTECODE })), gasLimit: 30_000_000n, block: block() });
  if (created.execResult.exceptionError) throw new Error(`deploy failed: ${created.execResult.exceptionError.error}`);
  const to = created.createdAddress!;
  const call = async (caller: Address, functionName: string, args: unknown[], value = 0n) => {
    const r = await evm.runCall({ caller, to, value, block: block(), data: hexToBytes(encodeFunctionData({ abi: ABI, functionName, args } as never)), gasLimit: 60_000_000n });
    const ret = toHex(r.execResult.returnValue);
    if (r.execResult.exceptionError) {
      let err = r.execResult.exceptionError.error as string;
      try { const d = decodeErrorResult({ abi: ABI, data: ret }); err = `${d.errorName}${d.args?.length ? `(${d.args.join(",")})` : ""}`; } catch { /* raw revert */ }
      return { ok: false as const, err, gas: r.execResult.executionGasUsed };
    }
    return { ok: true as const, err: undefined, value: ret.length > 2 ? decodeFunctionResult({ abi: ABI, functionName, data: ret } as never) : undefined, gas: r.execResult.executionGasUsed };
  };
  const balance = async (a: Address) => (await evm.stateManager.getAccount(a))!.balance;
  return { call, balance, wait: (s: bigint) => { now += s; } };
}
type Chain = Awaited<ReturnType<typeof deploy>>;

const JOB = `0x${"ab".repeat(16)}` as Hex;
const credit = async (c: Chain, a: Address) => (await c.call(LAB, "credit", [a.toString()])).value as bigint;
const state = async (c: Chain) => ((await c.call(LAB, "jobs", [JOB])).value as unknown[])[0];

async function openAndBond(c: Chain, r: Run, opts: { commitment?: string } = {}) {
  const commitment = `0x${opts.commitment ?? trapCommitmentV2(r.traps)}`;
  expect(await c.call(LAB, "open", [JOB, PROVIDER.toString(), BOND, commitment, r.shots, 3000, r.counts.length, r.traps.indices.length, W, RESULT_WINDOW, REVEAL_WINDOW], PRICE)).toMatchObject({ ok: true });
  expect(await c.call(PROVIDER, "bond", [JOB, keccak256(toHex(providerKey.publicKey))], BOND)).toMatchObject({ ok: true });
}

async function answer(c: Chain, counts: Counts[], key = providerKey, caller = TOWER) {
  const root = resultRootV2(counts, W);
  const sig = ml_dsa87.sign(resultMessageV2(JOB.slice(2), root), key.secretKey);
  return c.call(caller, "answer", [JOB, `0x${root}`, toHex(key.publicKey), toHex(sig)]);
}

const settle = (c: Chain, reveal: ContractReveal, caller = TOWER) => c.call(caller, "settle", [JOB, reveal]);

describe("signed bytes", () => {
  it("the result message the provider signs, byte for byte", async () => {
    const c = await deploy();
    const root = "cd".repeat(32);
    const r = await c.call(LAB, "resultMessage", [JOB, `0x${root}`]);
    expect(r.value).toBe(toHex(resultMessageV2(JOB.slice(2), root)));
  });
});

describe("the evidence decides, the same way as the off-chain Re-check", () => {
  let c: Chain;
  beforeEach(async () => { c = await deploy(); });

  it("Honest Q (real FakeTorino counts): pay, provider gets price + bond, and can withdraw", async () => {
    await openAndBond(c, HONEST);
    expect(await answer(c, HONEST.counts)).toMatchObject({ ok: true });
    const s = await settle(c, toContractReveal(HONEST.traps, HONEST.counts));
    expect(s).toMatchObject({ ok: true });
    console.log(`settle gas, Honest Q: ${s.gas}`);
    expect(scoreTraps(HONEST.traps, HONEST.traps.indices.map((i) => HONEST.counts[i]), HONEST.shots, 3000).pass).toBe(true);
    expect(await credit(c, PROVIDER)).toBe(PRICE + BOND);
    expect(await credit(c, LAB)).toBe(0n);
    const before = await c.balance(PROVIDER);
    expect(await c.call(PROVIDER, "withdraw", [])).toMatchObject({ ok: true });
    expect(await c.balance(PROVIDER)).toBe(before + PRICE + BOND);
    expect(await credit(c, PROVIDER)).toBe(0n);
  });

  it("Lazy Q (random bits): slash, lab gets price + the provider's bond", async () => {
    await openAndBond(c, LAZY);
    expect(await answer(c, LAZY.counts)).toMatchObject({ ok: true });
    const s = await settle(c, toContractReveal(LAZY.traps, LAZY.counts));
    expect(s).toMatchObject({ ok: true });
    console.log(`settle gas, Lazy Q (~1,000 outcomes per trap, same proof size): ${s.gas}`);
    expect(await credit(c, LAB)).toBe(PRICE + BOND);
    expect(await credit(c, PROVIDER)).toBe(0n);
  });

  it("the provider who ran only 3 circuits that were not all traps is slashed", async () => {
    const counts = HONEST.counts.map((x, i) => (i === HONEST.traps.indices[0] ? LAZY.counts[i] : x));
    await openAndBond(c, HONEST);
    await answer(c, counts);
    expect(await settle(c, toContractReveal(HONEST.traps, counts))).toMatchObject({ ok: true });
    expect(await credit(c, LAB)).toBe(PRICE + BOND);
  });

  it("inflated counts (more than shots, to hit any secret) score zero: slash, as scoreTraps refuses them", async () => {
    const t = HONEST.traps.indices[0];
    const inflated = HONEST.counts.map((x, i) => (i === t ? { ...x, "000000000000": HONEST.shots } : x));
    expect(() => scoreTraps(HONEST.traps, HONEST.traps.indices.map((i) => inflated[i]), HONEST.shots, 3000)).toThrow();
    await openAndBond(c, HONEST);
    await answer(c, inflated);
    expect(await settle(c, toContractReveal(HONEST.traps, inflated))).toMatchObject({ ok: true });
    expect(await credit(c, LAB)).toBe(PRICE + BOND);
  });
});

describe("a compromised watchtower cannot move the money against the traps", () => {
  let c: Chain;
  beforeEach(async () => {
    c = await deploy();
    await openAndBond(c, LAZY);
    expect(await answer(c, LAZY.counts)).toMatchObject({ ok: true });
  });
  const honestReveal = () => toContractReveal(LAZY.traps, LAZY.counts);
  const nothingMoved = async () => {
    expect(await credit(c, PROVIDER)).toBe(0n);
    expect(await credit(c, LAB)).toBe(0n);
    expect(await state(c)).toBe(3); // Answered: still waiting for a true reveal
  };

  it("fake trap counts that would pass (not in the provider's signed root): refused", async () => {
    const r = honestReveal();
    r.hits = r.hits.map(() => BigInt(LAZY.shots)); // claims every shot hit the trap's answer
    expect((await settle(c, r)).err).toBe("NotInResult(0)");
    await nothingMoved();
  });
  it("other circuits passed off as the traps, with answers the lazy provider happened to return: refused", async () => {
    const indices = [3, 4, 5];
    const secrets = indices.map((i) => Object.entries(LAZY.counts[i]).sort((a, b) => b[1] - a[1])[0][0]);
    const r = toContractReveal({ indices, secrets, salt: LAZY.traps.salt }, LAZY.counts);
    expect((await settle(c, r)).err).toBe("CommitmentMismatch");
    await nothingMoved();
  });
  it("the right traps with another salt, or a trap dropped: refused", async () => {
    expect((await settle(c, { ...honestReveal(), salt: "00".repeat(32) })).err).toBe("CommitmentMismatch");
    const r = honestReveal();
    expect((await settle(c, { ...r, indices: r.indices.slice(1), secrets: r.secrets.slice(1), hits: r.hits.slice(1), sumProofs: r.sumProofs.slice(1), outerProofs: r.outerProofs.slice(1) })).err).toMatch(/^BadReveal/);
    await nothingMoved();
  });
  it("a Merkle proof for another position: refused", async () => {
    const r = honestReveal();
    r.outerProofs[0] = outerProofV2(LAZY.counts, W, (LAZY.traps.indices[0] + 1) % 8).map((x) => `0x${x}` as Hex);
    expect((await settle(c, r)).err).toBe("NotInResult(0)");
    await nothingMoved();
  });
  it("and there is no function that names a recipient: the true reveal still slashes, once", async () => {
    expect(ABI.filter((x) => x.type === "function").map((x) => x.name).sort()).toEqual(
      ["answer", "bond", "cancel", "credit", "jobs", "open", "resultMessage", "settle", "timeout", "withdraw"]);
    expect(await settle(c, honestReveal())).toMatchObject({ ok: true });
    expect(await credit(c, LAB)).toBe(PRICE + BOND);
    expect((await settle(c, honestReveal())).err).toBe("BadState");
  });
  it("the off-chain Re-check agrees on every case above", () => {
    const root = resultRoot(LAZY.counts);
    const base = { trapCommitment: trapCommitment(LAZY.traps), resultRoot: root, shots: LAZY.shots };
    const tc = LAZY.traps.indices.map((i) => LAZY.counts[i]);
    const s = scoreTraps(LAZY.traps, tc, LAZY.shots, 3000);
    const verdict = { thresholdBps: 3000, traps: s.traps, pass: s.pass, settlement: "slash" as const };
    const proofs = LAZY.traps.indices.map((i) => merkleProof(LAZY.counts, i));
    expect(recheck({ ...base, verdict, reveal: { traps: LAZY.traps, trapCounts: tc, proofs } }).ok).toBe(true);
    const fake = LAZY.traps.secrets.map((x) => ({ [x]: LAZY.shots }));
    expect(recheck({ ...base, verdict, reveal: { traps: LAZY.traps, trapCounts: fake, proofs } }).reasons).toContain("merkle");
  });
});

describe("deadlines: nobody can hold the money hostage", () => {
  let c: Chain;
  beforeEach(async () => { c = await deploy(); await openAndBond(c, HONEST); });

  it("the watchtower disappears: the lab reveals its own traps and settles", async () => {
    await answer(c, HONEST.counts);
    expect(await settle(c, toContractReveal(HONEST.traps, HONEST.counts), LAB)).toMatchObject({ ok: true });
    expect(await credit(c, PROVIDER)).toBe(PRICE + BOND);
  });
  it("nobody reveals: the provider is paid after the reveal deadline, not before", async () => {
    await answer(c, HONEST.counts);
    expect((await c.call(TOWER, "timeout", [JOB])).err).toBe("TooEarly");
    c.wait(REVEAL_WINDOW + 1n);
    expect(await c.call(TOWER, "timeout", [JOB])).toMatchObject({ ok: true });
    expect(await credit(c, PROVIDER)).toBe(PRICE + BOND);
    expect((await settle(c, toContractReveal(HONEST.traps, HONEST.counts))).err).toBe("BadState");
  });
  it("the provider never answers: the lab gets price and bond after the result deadline; a late answer is refused", async () => {
    expect((await c.call(LAB, "timeout", [JOB])).err).toBe("TooEarly");
    c.wait(RESULT_WINDOW + 1n);
    expect((await answer(c, HONEST.counts)).err).toBe("TooLate");
    expect(await c.call(LAB, "timeout", [JOB])).toMatchObject({ ok: true });
    expect(await credit(c, LAB)).toBe(PRICE + BOND);
  });
});

describe("who may do what", () => {
  let c: Chain;
  beforeEach(async () => { c = await deploy(); });

  it("only the named provider bonds, with exactly the bond", async () => {
    await c.call(LAB, "open", [JOB, PROVIDER.toString(), BOND, `0x${trapCommitmentV2(HONEST.traps)}`, 1000, 3000, 8, 3, W, RESULT_WINDOW, REVEAL_WINDOW], PRICE);
    expect((await c.call(TOWER, "bond", [JOB, keccak256(toHex(providerKey.publicKey))], BOND)).err).toBe("NotAllowed");
    expect((await c.call(PROVIDER, "bond", [JOB, keccak256(toHex(providerKey.publicKey))], BOND - 1n)).err).toBe("BadValue");
  });
  it("the result must be signed by the key named at bond time", async () => {
    await openAndBond(c, HONEST);
    expect((await answer(c, HONEST.counts, otherKey)).err).toBe("NotTheProviderKey");
    const root = resultRootV2(HONEST.counts, W);
    const wrong = ml_dsa87.sign(resultMessageV2(JOB.slice(2), "00".repeat(32)), providerKey.secretKey);
    expect((await c.call(TOWER, "answer", [JOB, `0x${root}`, toHex(providerKey.publicKey), toHex(wrong)])).err).toBe("BadSignature");
  });
  it("the lab cancels only before the bond, and only its own job", async () => {
    await c.call(LAB, "open", [JOB, PROVIDER.toString(), BOND, `0x${trapCommitmentV2(HONEST.traps)}`, 1000, 3000, 8, 3, W, RESULT_WINDOW, REVEAL_WINDOW], PRICE);
    expect((await c.call(TOWER, "cancel", [JOB])).err).toBe("NotAllowed");
    expect(await c.call(LAB, "cancel", [JOB])).toMatchObject({ ok: true });
    expect(await credit(c, LAB)).toBe(PRICE);
    expect((await c.call(PROVIDER, "bond", [JOB, keccak256(toHex(providerKey.publicKey))], BOND)).err).toBe("BadState");
  });
});
