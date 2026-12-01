// TDD (team-rules §5): trap commitment and reveal, and the watchtower's decision.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hexToBech32 } from "@qorechain/rdk";
import { recheck, verdictMessage, resultMessage } from "@coherence/verdict";
import { DEFAULT_PARAMS } from "@coherence/types";
import type { Counts, TrapSecret } from "@coherence/types";
import { openJobPosts, answerJob, judgeJob, verifyVerdict, newJobId, newSalt } from "../src/protocol.ts";
import { dsaKeypairFromSeed, fixtureSeed, signDsa, verifyDsa } from "../src/keys.ts";
import { kemKeyFromSeed, sealJson } from "../src/seal.ts";

const w = { chainId: "qorechain-diana", rollupId: "coherence-test" };
const actor = (name: string, byte: string) => ({
  address: hexToBech32(byte.repeat(20), "qor"),
  kemSeed: fixtureSeed(`kem/${name}`, 64),
  dsa: dsaKeypairFromSeed(fixtureSeed(`dsa/${name}`)),
});
const lab = actor("lab", "a1");
const provider = actor("provider", "b2");
const tower = actor("tower", "c3");
const recip = (a: typeof lab) => ({ member: a.address, encapsulationKey: kemKeyFromSeed(a.kemSeed).publicKey });

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../types/fixtures/runs/${f}.json`, import.meta.url), "utf8")) as {
  circuits: string[]; traps: TrapSecret; counts: Counts[]; backend: string; shots: number;
};
const honest = run("honest-q");
const lazy = run("lazy-q");

async function flow(r = honest, opts: { badSig?: boolean; tamperCounts?: boolean; lieTraps?: boolean } = {}) {
  const jobId = newJobId();
  const { open, traps } = await openJobPosts({
    ...w, jobId, labAddress: lab.address, providerId: "p", escrowAccount: "ee".repeat(32), priceUqor: "5000000", bondUqor: "3000000",
    params: DEFAULT_PARAMS, circuits: r.circuits, traps: r.traps, provider: recip(provider), watchtower: recip(tower),
  });
  const result = await answerJob({
    ...w, open, providerId: "p", providerAddress: provider.address, providerKem: provider.kemSeed, dsa: opts.badSig ? lab.dsa : provider.dsa,
    run: async (bundle) => {
      expect(bundle.circuits).toEqual(r.circuits);
      return { counts: r.counts, backend: r.backend };
    },
    recipients: [recip(lab), recip(tower)],
  });
  if (opts.tamperCounts) {
    // The provider signs one root but seals other counts.
    const other = await answerJob({ ...w, open, providerId: "p", providerAddress: provider.address, providerKem: provider.kemSeed, dsa: provider.dsa,
      run: async () => ({ counts: r.counts.map(() => ({ "000000000000": r.shots })), backend: r.backend }), recipients: [recip(lab), recip(tower)] });
    result.post.resultsEnvelope = other.post.resultsEnvelope;
  }
  const lied = opts.lieTraps ? { ...traps, trapsEnvelope: (await openJobPosts({
    ...w, jobId, labAddress: lab.address, providerId: "p", escrowAccount: "ee".repeat(32), priceUqor: "5000000", bondUqor: "3000000",
    params: DEFAULT_PARAMS, circuits: r.circuits, traps: { ...r.traps, indices: r.traps.indices.map((x) => 7 - x).sort((a, b) => a - b) }, provider: recip(provider), watchtower: recip(tower),
  })).traps.trapsEnvelope } : traps;
  const judged = await judgeJob({ ...w, open, traps: lied, result: result.post, towerAddress: tower.address, towerKem: tower.kemSeed, towerDsa: tower.dsa, providerDsaPublicKey: provider.dsa.publicKey });
  return { jobId, open, traps, result, judged };
}

describe("opening a job", () => {
  it("commits to the traps without revealing them; circuits are sealed to the provider only", async () => {
    const { open, traps } = await flow();
    const posted = JSON.stringify([open, traps]);
    for (const s of honest.traps.secrets) expect(posted).not.toContain(s);
    expect(posted).not.toContain(honest.traps.salt);
    expect(posted).not.toContain("OPENQASM");
    expect(open.trapCommitment).toMatch(/^[0-9a-f]{64}$/);
  });
  it("refuses traps that are not one per index, or out of range", async () => {
    const base = { ...w, jobId: newJobId(), labAddress: lab.address, providerId: "p", escrowAccount: "ee".repeat(32), priceUqor: "1", bondUqor: "1",
      params: DEFAULT_PARAMS, circuits: honest.circuits, provider: recip(provider), watchtower: recip(tower) };
    await expect(openJobPosts({ ...base, traps: { ...honest.traps, indices: [0, 1] } })).rejects.toThrow();
    await expect(openJobPosts({ ...base, traps: { ...honest.traps, indices: [0, 1, 8] } })).rejects.toThrow();
    await expect(openJobPosts({ ...base, traps: honest.traps, circuits: honest.circuits.slice(0, 7) })).rejects.toThrow();
  });
  it("new ids and salts are fresh 16 / 32 random bytes", () => {
    expect(newJobId()).toMatch(/^[0-9a-f]{32}$/);
    expect(newJobId()).not.toBe(newJobId());
    expect(newSalt()).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("the provider's answer", () => {
  it("is signed with ML-DSA-87 over (jobId, resultRoot)", async () => {
    const { jobId, result } = await flow();
    expect(verifyDsa(result.post.signature, resultMessage(jobId, result.post.resultRoot), provider.dsa.publicKey)).toBe(true);
  });
});

describe("the watchtower's decision", () => {
  it("honest provider: pay, and the reveal re-checks from public posts only", async () => {
    const { open, judged } = await flow(honest);
    expect(judged.verdict.settlement).toBe("pay");
    expect(judged.verdict.pass).toBe(true);
    expect(judged.verdict.traps.map((t) => t.hits)).toEqual([809, 771, 761]);
    const { p: _p, type: _t, ...verdict } = judged.verdict;
    const r = recheck({ trapCommitment: open.trapCommitment, resultRoot: judged.verdict.resultRoot, shots: open.params.shots, verdict, reveal: judged.reveal! });
    expect(r).toEqual({ ok: true, pass: true, reasons: [] });
  });

  it("lazy provider: slash, with the scores that prove it", async () => {
    const { judged } = await flow(lazy);
    expect(judged.verdict.settlement).toBe("slash");
    expect(judged.verdict.traps.map((t) => t.hits)).toEqual([1, 0, 0]);
    expect(judged.reason).toBe("traps");
  });

  it("a result not signed by the registered provider key: slash", async () => {
    const { judged } = await flow(honest, { badSig: true });
    expect(judged.verdict.settlement).toBe("slash");
    expect(judged.reason).toBe("signature");
  });

  it("sealed counts that do not match the signed root: slash", async () => {
    const { judged } = await flow(honest, { tamperCounts: true });
    expect(judged.verdict.settlement).toBe("slash");
    expect(judged.reason).toBe("root");
  });

  it("a lab whose traps do not match its commitment cannot get a slash: pay, no reveal", async () => {
    const { judged } = await flow(lazy, { lieTraps: true });
    expect(judged.verdict.settlement).toBe("pay");
    expect(judged.reason).toBe("lab-commitment");
    expect(judged.reveal).toBeUndefined();
  });

  it("the verdict is signed with ML-DSA-87 over the whole post", async () => {
    const { judged } = await flow(lazy);
    expect(verifyVerdict(judged.verdict, tower.dsa.publicKey)).toBe(true);
    expect(verifyVerdict({ ...judged.verdict, settlement: "pay" }, tower.dsa.publicKey)).toBe(false);
    expect(verifyDsa(judged.verdict.signature, verdictMessage(judged.verdict as unknown as Record<string, unknown>), tower.dsa.publicKey)).toBe(true);
  });
});

describe("the watchtower and malformed evidence (audit #7, finding 2)", () => {
  async function openJob(traps: TrapSecret, params = DEFAULT_PARAMS) {
    const jobId = newJobId();
    const posts = await openJobPosts({
      ...w, jobId, labAddress: lab.address, providerId: "p", escrowAccount: "ee".repeat(32), priceUqor: "5000000", bondUqor: "3000000",
      params: DEFAULT_PARAMS, circuits: honest.circuits, traps: honest.traps, provider: recip(provider), watchtower: recip(tower),
    });
    // A lab that bypasses openJobPosts' checks: commits to whatever it wants.
    const { trapCommitment } = await import("@coherence/verdict");
    const traps_ = { ...posts.traps, trapsEnvelope: await sealJson(traps, { ...w, recipients: [recip(tower)] }) };
    return { jobId, open: { ...posts.open, params, trapCommitment: trapCommitment(traps) }, traps: traps_ };
  }
  async function forgedResult(jobId: string, counts: Counts[]) {
    const root = "ab".repeat(32); // the provider can sign any root it likes
    return {
      p: "coherence/v1" as const, type: "job.result" as const, jobId, providerId: "p", resultRoot: root,
      signature: signDsa(resultMessage(jobId, root), provider.dsa.secretKey),
      resultsEnvelope: await sealJson({ jobId, counts, backend: "x" }, { ...w, recipients: [recip(lab), recip(tower)] }),
    };
  }
  const judge = (j: Awaited<ReturnType<typeof openJob>>, result: Awaited<ReturnType<typeof forgedResult>>) =>
    judgeJob({ ...w, open: j.open, traps: j.traps, result, towerAddress: tower.address, towerKem: tower.kemSeed, towerDsa: tower.dsa, providerDsaPublicKey: provider.dsa.publicKey });

  it("signed counts with a negative offset: slash, no crash, no reveal", async () => {
    const j = await openJob(honest.traps);
    const counts = honest.counts.map((c) => ({ ...c }));
    const [i0] = honest.traps.indices;
    counts[i0] = { [honest.traps.secrets[0]]: 1_000_000, "000000000000": -999_000 };
    const judged = await judge(j, await forgedResult(j.jobId, counts));
    expect(judged.verdict.settlement).toBe("slash");
    expect(judged.reason).toBe("counts");
    expect(judged.reveal).toBeUndefined();
  });
  it("fractional counts, or outcomes that are not 12-bit strings, in any circuit: slash", async () => {
    for (const bad of [{ "000000000000": 0.5 }, { "0101": 3 }, [7] as unknown as Counts]) {
      const j = await openJob(honest.traps);
      const counts = honest.counts.map((c) => ({ ...c }));
      counts[0] = bad;
      const judged = await judge(j, await forgedResult(j.jobId, counts));
      expect(judged.verdict.settlement).toBe("slash");
      expect(judged.reason).toBe("counts");
    }
  });
  it("a lab committed to traps that cannot be scored cannot get the provider slashed: pay", async () => {
    for (const bad of [
      { ...honest.traps, secrets: ["x", "y", "z"] },
      { ...honest.traps, secrets: honest.traps.secrets.map((s) => s + "0") },
      { ...honest.traps, indices: [0, 0, 9] },
      { ...honest.traps, indices: [0, 1] },
    ]) {
      const j = await openJob(bad);
      const answer = await answerJob({ ...w, open: j.open, providerId: "p", providerAddress: provider.address, providerKem: provider.kemSeed, dsa: provider.dsa,
        run: async () => ({ counts: lazy.counts, backend: "x" }), recipients: [recip(lab), recip(tower)] });
      const judged = await judge(j, answer.post);
      expect(judged.verdict.settlement).toBe("pay");
      expect(judged.reason).toBe("lab-traps");
    }
  });
  it("job parameters that cannot be scored (lab's fault): pay", async () => {
    const j = await openJob(honest.traps, { ...DEFAULT_PARAMS, shots: -1 });
    const answer = await answerJob({ ...w, open: j.open, providerId: "p", providerAddress: provider.address, providerKem: provider.kemSeed, dsa: provider.dsa,
      run: async () => ({ counts: lazy.counts, backend: "x" }), recipients: [recip(lab), recip(tower)] });
    const judged = await judge(j, answer.post);
    expect(judged.verdict.settlement).toBe("pay");
    expect(judged.reason).toBe("lab-traps");
  });
});
