// Audit #7, findings 3 and 4: the read model must fail closed on watchtower authentication
// and rebuild escrow transitions from the job's terms, not from "any transfer".
// Each case starts from a real mock run and forges inbox entries (what anyone can post).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MockChain, fixtureSeed, encodePost, fundEscrowTx, bondEscrowTx, settleEscrowTx, l2KeyFromSeed } from "@coherence/chain";
import type { InboxEntry, BatchInfo } from "@coherence/chain";
import { encodeQledgerTx, decodeQledgerTx } from "@qorechain/rdk";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { CoherencePost, JobVerdictPost } from "@coherence/types";
import { Coherence, loadActors } from "../src/coherence.ts";
import type { ProviderId, Quantum } from "../src/coherence.ts";
import { buildReadModel } from "../src/readmodel.ts";

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/runs/${f}.json`, import.meta.url), "utf8"));
const runs: Record<string, ReturnType<typeof run>> = { "honest-q": run("honest-q"), "lazy-q": run("lazy-q") };
const seedsOf = (name: string) => ({ dsa: bytesToHex(fixtureSeed(`${name}/dsa`)), kem: bytesToHex(fixtureSeed(`${name}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${name}/l2`)) });

async function market(providerId: ProviderId, opts: { batch?: boolean; window?: number } = {}) {
  const chain = new MockChain({ rollupId: `coherence-hostile-${providerId}` });
  const q: Quantum = { makeJob: async () => ({ circuits: runs[providerId].circuits, traps: runs[providerId].traps }), run: async (p) => ({ counts: runs[p].counts, backend: "x" }) };
  const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
  await c.setup();
  const job = await c.runJob(providerId);
  if (opts.window) chain.challengeWindowSec = opts.window;
  if (opts.batch) await c.submitBatch();
  const tower = { address: c.actors.watchtower.account.address, dsaPublicKey: bytesToHex(c.actors.watchtower.dsa.publicKey) };
  const entries = await chain.inbox();
  const at = (k: keyof typeof job.txs) => entries.findIndex((e) => e.txHash === job.txs[k]!.hash);
  const allBatches: BatchInfo[] = opts.batch ? await chain.batches() : [];
  const view = async (es: InboxEntry[] = entries, batches: BatchInfo[] = allBatches, w: typeof tower | undefined = tower) =>
    (await buildReadModel({ rollupId: chain.rollupId, entries: es, batches, watchtower: w as typeof tower })).jobs.find((j) => j.jobId === job.jobId)!;
  const nonceAt = (i: number) => decodeQledgerTx(entries[i].payload)!.nonce;
  return { chain, c, job, tower, entries, at, view, nonceAt, env: { chainId: chain.chainId, rollupId: chain.rollupId } };
}

type M = Awaited<ReturnType<typeof market>>;
let seq = 1_000_000n;
const entry = (poster: string, payload: Uint8Array): InboxEntry => ({ sequence: seq++, height: 1, poster, payload } as InboxEntry);
const replace = (es: InboxEntry[], i: number, ...add: InboxEntry[]) => [...es.slice(0, i), ...add, ...es.slice(i + 1)];
const without = (es: InboxEntry[], i: number) => replace(es, i);
const post = async (poster: string, p: CoherencePost) => (await encodePost(p)).map((x) => entry(poster, x));

describe("watchtower authentication fails closed (finding 3)", () => {
  it("no watchtower configured: the read model refuses to build", async () => {
    const m = await market("lazy-q");
    await expect(buildReadModel({ rollupId: m.chain.rollupId, entries: m.entries, batches: [] } as never)).rejects.toThrow(/watchtower/);
    await expect(m.view(m.entries, [], { address: "", dsaPublicKey: "" })).rejects.toThrow(/watchtower/);
  });

  async function forgedVerdict(m: M, poster: string, change: Partial<JobVerdictPost>) {
    const v = (await m.view()).verdict!;
    const i = m.at("verdict");
    const fake = { p: "coherence/v1", type: "job.verdict", ...v, settlement: "pay", pass: true, ...change } as JobVerdictPost;
    // The forged verdict comes first; the genuine verdict and reveal are dropped (they would win otherwise).
    let es = replace(m.entries, i, ...(await post(poster, fake)));
    es = es.filter((e) => e.txHash !== m.job.txs.reveal?.hash);
    return m.view(es);
  }
  it("a verdict carrying a malformed signature, posted by the watchtower's address: ignored", async () => {
    const m = await market("lazy-q");
    const j = await forgedVerdict(m, m.tower.address, { signature: "not-a-signature" });
    expect(j.verdict).toBeUndefined();
    expect(j.status).toBe("answered");
  });
  it("a verdict posted by another address (even a copy of a valid one): ignored", async () => {
    const m = await market("lazy-q");
    const j = await forgedVerdict(m, m.c.actors.lab.account.address, {});
    expect(j.verdict).toBeUndefined();
  });
  it("a verdict for another result root: ignored", async () => {
    const m = await market("lazy-q");
    const j = await forgedVerdict(m, m.tower.address, { resultRoot: "ab".repeat(32) });
    expect(j.verdict).toBeUndefined();
  });
  it("a valid signature from the wrong key: ignored", async () => {
    const m = await market("lazy-q");
    const j = await m.view(m.entries, [], { ...m.tower, dsaPublicKey: bytesToHex(m.c.actors.lab.dsa.publicKey) });
    expect(j.verdict).toBeUndefined();
  });
  it("a reveal from an unauthorized poster before the genuine one: ignored, the genuine one wins", async () => {
    const m = await market("lazy-q");
    const genuine = (await m.view()).reveal!;
    const fake = { p: "coherence/v1" as const, type: "job.reveal" as const, ...genuine, trapCounts: genuine.trapCounts.map(() => ({ "000000000000": 1000 })) };
    const i = m.at("reveal");
    const es = [...m.entries.slice(0, i), ...(await post(m.c.actors.lab.account.address, fake)), ...m.entries.slice(i)];
    expect((await m.view(es)).reveal).toEqual(genuine);
  });
  it("control: the genuine watchtower's verdict and reveal are accepted", async () => {
    const m = await market("lazy-q");
    const j = await m.view();
    expect(j.verdict?.settlement).toBe("slash");
    expect(j.reveal).toBeDefined();
  });
});

describe("escrow transitions follow the job's terms (finding 4)", () => {
  it("a 1 uqor bond: not running, no settlement", async () => {
    const m = await market("honest-q");
    const i = m.at("bond");
    const a = m.c.actors["honest-q"];
    const bond = encodeQledgerTx(bondEscrowTx({ ...m.env, provider: a.l2, nonce: m.nonceAt(i), escrow: m.c.escrowOf(m.job.jobId).accountId, bond: 1n }));
    const j = await m.view(replace(m.entries, i, entry(a.account.address, bond)));
    expect(j.status).toBe("open");
    expect(j.txs.settlement).toBeUndefined();
  });
  it("missing lab funding: not running, no settlement", async () => {
    const m = await market("honest-q");
    const j = await m.view(without(m.entries, m.at("fund")));
    expect(j.status).toBe("open");
    expect(j.txs.settlement).toBeUndefined();
  });
  it("funding from the wrong funder (posted by someone other than the lab): not funded", async () => {
    const m = await market("honest-q");
    const i = m.at("fund");
    const p = m.c.actors["lazy-q"];
    const fund = encodeQledgerTx(fundEscrowTx({ ...m.env, lab: p.l2, nonce: 0n, escrow: m.c.escrowOf(m.job.jobId).accountId, price: 5_000_000n }));
    const j = await m.view(replace(m.entries, i, entry(p.account.address, fund)));
    expect(j.status).toBe("open");
    expect(j.txs.settlement).toBeUndefined();
  });
  it("the bond from another account than the provider's registered one: not bonded", async () => {
    const m = await market("honest-q");
    const i = m.at("bond");
    const other = m.c.actors["lazy-q"];
    const bond = encodeQledgerTx(bondEscrowTx({ ...m.env, provider: other.l2, nonce: 0n, escrow: m.c.escrowOf(m.job.jobId).accountId, bond: 5_000_000n }));
    const j = await m.view(replace(m.entries, i, entry(other.account.address, bond)));
    expect(j.status).toBe("open");
    expect(j.txs.settlement).toBeUndefined();
  });
  it("under- and over-payment by the lab: not funded", async () => {
    for (const price of [4_999_999n, 5_000_001n]) {
      const m = await market("honest-q");
      const i = m.at("fund");
      const lab = m.c.actors.lab;
      const fund = encodeQledgerTx(fundEscrowTx({ ...m.env, lab: lab.l2, nonce: m.nonceAt(i), escrow: m.c.escrowOf(m.job.jobId).accountId, price }));
      const j = await m.view(replace(m.entries, i, entry(lab.account.address, fund)));
      expect(j.status).toBe("open");
      expect(j.txs.settlement).toBeUndefined();
    }
  });

  async function forgedSettlement(m: M, to: Uint8Array, amount: bigint, where: "replace" | "before-verdict" = "replace") {
    const i = m.at("settlement");
    const tx = encodeQledgerTx(settleEscrowTx({ ...m.env, escrow: m.c.escrowOf(m.job.jobId), nonce: m.nonceAt(i), settlement: "pay", provider: to, lab: to, amount }));
    const e = entry(m.tower.address, tx);
    if (where === "replace") return m.view(replace(m.entries, i, e));
    const v = m.at("verdict");
    return m.view([...without(m.entries, i).slice(0, v), e, ...without(m.entries, i).slice(v)]);
  }
  it("settlement to an attacker's account: ignored", async () => {
    const m = await market("honest-q");
    const attacker = l2KeyFromSeed(fixtureSeed("attacker/l2"));
    const j = await forgedSettlement(m, attacker.accountId, 10_000_000n);
    expect(j.txs.settlement).toBeUndefined();
    expect(j.status).toBe("verified");
  });
  it("settlement of the wrong amount to the right recipient: ignored", async () => {
    const m = await market("honest-q");
    const provider = m.c.actors["honest-q"].l2.accountId;
    for (const amount of [1n, 9_999_999n]) {
      const j = await forgedSettlement(m, provider, amount);
      expect(j.txs.settlement).toBeUndefined();
    }
  });
  it("pay and slash recipients swapped: ignored", async () => {
    const pay = await market("honest-q"); // verdict pay, money sent to the lab
    expect((await forgedSettlement(pay, pay.c.actors.lab.l2.accountId, 10_000_000n)).txs.settlement).toBeUndefined();
    const slash = await market("lazy-q"); // verdict slash, money sent to the provider
    expect((await forgedSettlement(slash, slash.c.actors["lazy-q"].l2.accountId, 9_000_000n)).txs.settlement).toBeUndefined();
  });
  it("a settlement posted before the verdict: ignored", async () => {
    const m = await market("honest-q");
    const j = await forgedSettlement(m, m.c.actors["honest-q"].l2.accountId, 10_000_000n, "before-verdict");
    expect(j.txs.settlement).toBeUndefined();
  });
  it("an unbatched settlement is not settled, a non-final batch is not final", async () => {
    const m = await market("honest-q");
    const unbatched = await m.view();
    expect(unbatched.txs.settlement).toBeDefined();
    expect(unbatched.settlementBatch).toBeUndefined();
    expect(unbatched.status).toBe("verified");
    const pending = await market("honest-q", { batch: true, window: 3600 });
    const j = await pending.view();
    expect(j.settlementBatch?.status).not.toMatch(/final/);
    expect(j.status).toBe("settled");
  });
  it("controls: valid pay and valid slash are final once batched", async () => {
    const pay = await (await market("honest-q", { batch: true })).view();
    expect(pay.status).toBe("final");
    expect(pay.verdict?.settlement).toBe("pay");
    const slash = await (await market("lazy-q", { batch: true })).view();
    expect(slash.status).toBe("final");
    expect(slash.verdict?.settlement).toBe("slash");
  });
});


describe("audit #8 F1: one malformed post never brings the read model down", () => {
  /** Post for real on the mock chain (what anyone can do on diana), then rebuild from the whole inbox. */
  async function hostile(m: M, posts: Record<string, unknown>[], transferTo?: string) {
    const lab = m.c.actors.lab;
    for (const p of posts) for (const x of await encodePost(p as unknown as CoherencePost)) await m.chain.post(lab.account, x);
    if (transferTo) {
      const ledger = await m.c.pendingLedger();
      const tx = encodeQledgerTx(fundEscrowTx({ ...m.env, lab: lab.l2, nonce: ledger.get(lab.l2.accountId).nonce, escrow: Buffer.from(transferTo, "hex"), price: 1n }));
      await m.chain.post(lab.account, tx);
    }
    return buildReadModel({ rollupId: m.chain.rollupId, entries: await m.chain.inbox(), batches: [], watchtower: m.tower });
  }
  const open = (m: M, over: Record<string, unknown>) => ({
    p: "coherence/v1", type: "job.open", jobId: "be".repeat(16), labAddress: m.c.actors.lab.account.address, providerId: "honest-q",
    escrowAccount: "aa".repeat(32), priceUqor: "5000000", bondUqor: "5000000",
    params: { circuitCount: 8, trapCount: 3, trapQubits: 12, shots: 1000, thresholdBps: 3000 }, trapCommitment: "cd".repeat(32), circuitsEnvelope: "00", ...over,
  });

  it("the PoC: a non-numeric price plus a transfer to the announced escrow", async () => {
    const m = await market("honest-q");
    const rm = await hostile(m, [open(m, { priceUqor: "not-a-number" })], "aa".repeat(32));
    expect(rm.jobs.map((j) => j.jobId)).toEqual([m.job.jobId]);
    expect(rm.jobs[0].verdict?.settlement).toBe("pay");
  });
  it("bad amounts, missing or wrong-typed params, bad ids, an injected status: all dropped, the real job kept", async () => {
    const m = await market("honest-q");
    const bad = [
      { priceUqor: "1_000" }, { priceUqor: "" }, { priceUqor: "1.5" }, { priceUqor: 5000000 }, { bondUqor: "-1" },
      { params: undefined }, { params: { circuitCount: 8, trapCount: 3, trapQubits: 12, shots: "1000", thresholdBps: 3000 } },
      { params: { circuitCount: 8, trapCount: 3, trapQubits: 12, shots: 1000, thresholdBps: 20000 } },
      { jobId: "not-hex" }, { escrowAccount: "zz" }, { trapCommitment: 7 }, { providerId: 42 }, { status: "final" },
    ].map((o, i) => open(m, { jobId: i === 8 ? "not-hex" : i.toString(16).padStart(32, "0"), ...o }));
    const rm = await hostile(m, bad, "aa".repeat(32));
    const ids = rm.jobs.map((j) => j.jobId);
    expect(ids).toContain(m.job.jobId);
    expect(ids).toEqual([m.job.jobId, (12).toString(16).padStart(32, "0")]); // only the well-formed one (with a harmless extra field)
    expect(rm.jobs.find((j) => j.jobId !== m.job.jobId)?.status).toBe("open"); // its injected "final" is ignored
  });
  it("a malformed provider.register (bad amounts, non-hex key) is dropped and cannot crash the result check", async () => {
    const m = await market("honest-q");
    const lab = m.c.actors.lab.account.address;
    const rm = await hostile(m, [
      { p: "coherence/v1", type: "provider.register", providerId: "rich-q", name: "Rich Q", address: lab, dsaPublicKey: "zz", qledgerAccount: "11".repeat(32), priceUqor: "x", bondUqor: "1" },
      { p: "coherence/v1", type: "provider.register", providerId: "odd-q", name: "Odd Q", address: lab, dsaPublicKey: "not-hex", qledgerAccount: "11".repeat(32), priceUqor: "1", bondUqor: "1" },
      { p: "coherence/v1", type: "job.result", jobId: m.job.jobId, providerId: "odd-q", resultRoot: "ab".repeat(32), signature: "00", resultsEnvelope: "00" },
    ]);
    expect(rm.providers.map((p) => p.providerId).sort()).toEqual(["honest-q", "lazy-q"]);
    expect(rm.jobs.find((j) => j.jobId === m.job.jobId)?.verdict?.settlement).toBe("pay");
  });
});

describe("audit #8 F2: a reveal must replay against the signed verdict", () => {
  it("a wrong reveal from the watchtower's own address, posted first, is ignored; the genuine one is kept", async () => {
    const m = await market("lazy-q");
    const genuine = (await m.view()).reveal!;
    const wrong = { p: "coherence/v1" as const, type: "job.reveal" as const, ...genuine, trapCounts: genuine.trapCounts.map(() => ({ "000000000000": 1000 })) };
    const i = m.at("reveal");
    const es = [...m.entries.slice(0, i), ...(await post(m.tower.address, wrong)), ...m.entries.slice(i)];
    expect((await m.view(es)).reveal).toEqual(genuine);
  });
  it("a reveal that does not replay and no genuine one: no reveal shown", async () => {
    const m = await market("lazy-q");
    const genuine = (await m.view()).reveal!;
    const wrong = { p: "coherence/v1" as const, type: "job.reveal" as const, ...genuine, traps: { ...genuine.traps, salt: "00".repeat(32) } };
    const i = m.at("reveal");
    const es = replace(m.entries, i, ...(await post(m.tower.address, wrong)));
    expect((await m.view(es)).reveal).toBeUndefined();
  });
});
