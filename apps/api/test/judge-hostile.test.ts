// Audit #7, finding 5: the watchtower judges only from authenticated, role-bound posts.
// An attacker shares the inbox with everyone; each case lets it post at the worst moment.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MockChain, fixtureSeed, encodePost, readPosts, sealJson, kemKeyFromSeed, dsaKeypairFromSeed, signDsa, openJobPosts, answerJob, newJobId } from "@coherence/chain";
import { DEFAULT_PARAMS } from "@coherence/types";
import type { Account } from "@coherence/chain";
import { resultMessage } from "@coherence/verdict";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { CoherencePost, JobOpenPost, JobResultPost, JobTrapsPost, TrapSecret } from "@coherence/types";
import { Coherence, loadActors } from "../src/coherence.ts";
import type { ProviderId, Quantum } from "../src/coherence.ts";

const run = (f: string) => JSON.parse(readFileSync(new URL(`../../../packages/types/fixtures/runs/${f}.json`, import.meta.url), "utf8"));
const runs: Record<string, ReturnType<typeof run>> = { "honest-q": run("honest-q"), "lazy-q": run("lazy-q") };
const seedsOf = (name: string) => ({ dsa: bytesToHex(fixtureSeed(`${name}/dsa`)), kem: bytesToHex(fixtureSeed(`${name}/kem`, 64)), l2: bytesToHex(fixtureSeed(`${name}/l2`)) });

type Hook = (from: Account, post: CoherencePost | undefined) => Promise<void>;

/** A mock chain that lets the attacker post right after any post it sees. */
class Watched extends MockChain {
  hook?: Hook;
  override async post(from: Account, data: Uint8Array) {
    const r = await super.post(from, data);
    if (this.hook) {
      // The post this entry completed, if any (job.open and job.result are chunked).
      const entries = await this.inbox();
      const newest = entries[entries.length - 1];
      const p = (await readPosts(entries)).find((x) => x.last.sequence === newest.sequence)?.post;
      const h = this.hook;
      this.hook = undefined; // one shot, and no recursion on the attacker's own posts
      await h(from, p);
      this.hook = h;
    }
    return r;
  }
}

async function market(opts: { beforeSetup?: (chain: Watched, c: Coherence, attacker: Account) => Promise<void> } = {}) {
  const chain = new Watched({ rollupId: "coherence-judge" });
  let next: ProviderId = "lazy-q";
  const q: Quantum = { makeJob: async () => ({ circuits: runs[next].circuits, traps: runs[next].traps }), run: async (p) => ({ counts: runs[p].counts, backend: "x" }) };
  const c = new Coherence(chain, await loadActors(chain, seedsOf), q);
  const attacker = await chain.account("attacker");
  if (opts.beforeSetup) {
    await chain.createRollup(c.actors.operator.account);
    await chain.bond(c.actors.operator.account);
    await opts.beforeSetup(chain, c, attacker);
    await c.setup({ createRollup: false });
  } else await c.setup();
  const say = async (p: CoherencePost, from = attacker) => { for (const x of await encodePost(p)) await chain.post(from, x); };
  const towerRecipient = { member: c.actors.watchtower.account.address, encapsulationKey: kemKeyFromSeed(c.actors.watchtower.kemSeed).publicKey };
  const sealTraps = (t: TrapSecret) => sealJson(t, { ...c.env, recipients: [towerRecipient] });
  return { chain, c, attacker, say, sealTraps, use: (p: ProviderId) => { next = p; } };
}

const lazyRun = runs["lazy-q"];
const fakeTraps = (): TrapSecret => ({ ...lazyRun.traps, salt: "ee".repeat(32) }); // does not match the lab's commitment

describe("judgeFromInbox binds every post to its role (finding 5)", () => {
  it("control: the genuine, ordered posts are judged (lazy: slash on the traps)", async () => {
    const m = await market();
    const r = await m.c.runJob("lazy-q");
    expect(r.judgement.reason).toBe("traps");
    expect(r.judgement.verdict.settlement).toBe("slash");
  });

  it("attacker traps posted before the lab's genuine traps: ignored", async () => {
    const m = await market();
    m.chain.hook = async (_from, p) => {
      if (p?.type !== "job.open") return;
      // Without binding, these (not matching the commitment) would turn a slash into "lab-commitment": pay.
      await m.say({ p: "coherence/v1", type: "job.traps", jobId: p.jobId, trapsEnvelope: await m.sealTraps(fakeTraps()) } as JobTrapsPost);
    };
    const r = await m.c.runJob("lazy-q");
    expect(r.judgement.reason).toBe("traps");
    expect(r.judgement.verdict.settlement).toBe("slash");
  });

  it("the lab's traps of another job, replayed by an attacker: ignored", async () => {
    const m = await market();
    m.use("honest-q"); // another job, other traps: its commitment differs from the lazy job's
    const first = await m.c.runJob("honest-q");
    m.use("lazy-q");
    const old = (await m.c.posts()).find((x) => x.post.type === "job.traps" && x.post.jobId === first.jobId)!.post as JobTrapsPost;
    m.chain.hook = async (_from, p) => {
      if (p?.type === "job.open") await m.say({ ...old, jobId: p.jobId });
    };
    const r = await m.c.runJob("lazy-q");
    expect(r.judgement.reason).toBe("traps");
  });

  it("a job.open whose poster is not its lab: not a job", async () => {
    const m = await market();
    const r = await m.c.runJob("lazy-q");
    const open = (await m.c.posts()).find((x) => x.post.type === "job.open" && x.post.jobId === r.jobId)!.post as JobOpenPost;
    // Same job id, the lab's address claimed, posted by the attacker: a conflicting open must not be picked.
    await m.say({ ...open, priceUqor: "1" });
    expect((await m.c.judgeFromInbox(r.jobId)).reason).toBe("traps");
  });

  it("a result posted by someone other than the registered provider: ignored", async () => {
    const m = await market();
    const forger = dsaKeypairFromSeed(fixtureSeed("attacker/dsa"));
    m.chain.hook = async (_from, p) => {
      if (p?.type !== "job.traps") return;
      const root = "ab".repeat(32);
      await m.say({ p: "coherence/v1", type: "job.result", jobId: p.jobId, providerId: "lazy-q", resultRoot: root,
        signature: signDsa(resultMessage(p.jobId, root), forger.secretKey), resultsEnvelope: "00" } as JobResultPost);
    };
    const r = await m.c.runJob("lazy-q");
    expect(r.judgement.reason).toBe("traps"); // not "signature": the forged result was never considered
  });

  it("conflicting duplicates from the same lab: refused explicitly, not first-wins", async () => {
    const m = await market();
    const r = await m.c.runJob("lazy-q");
    await m.say({ p: "coherence/v1", type: "job.traps", jobId: r.jobId, trapsEnvelope: await m.sealTraps(fakeTraps()) } as JobTrapsPost, m.c.actors.lab.account);
    await expect(m.c.judgeFromInbox(r.jobId)).rejects.toThrow(/conflicting job.traps/);
  });

  it("an exact duplicate of a genuine post is harmless", async () => {
    const m = await market();
    const r = await m.c.runJob("lazy-q");
    const traps = (await m.c.posts()).find((x) => x.post.type === "job.traps" && x.post.jobId === r.jobId)!.post;
    await m.say(traps, m.c.actors.lab.account);
    expect((await m.c.judgeFromInbox(r.jobId)).reason).toBe("traps");
  });

  it("a provider.register for honest-q posted by an attacker before the real one: ignored", async () => {
    const forger = dsaKeypairFromSeed(fixtureSeed("attacker/dsa"));
    const m = await market({
      beforeSetup: async (chain, c, attacker) => {
        const real = c.actors["honest-q"];
        for (const x of await encodePost({
          p: "coherence/v1", type: "provider.register", providerId: "honest-q", name: "Honest Q", address: real.account.address,
          dsaPublicKey: bytesToHex(forger.publicKey), qledgerAccount: bytesToHex(real.l2.accountId), priceUqor: "5000000", bondUqor: "5000000",
        } as CoherencePost)) await chain.post(attacker, x);
      },
    });
    m.use("honest-q");
    const r = await m.c.runJob("honest-q");
    expect(r.judgement.reason).toBe("ok"); // with the forged key the genuine signature would fail: "signature" slash
    expect(r.judgement.verdict.settlement).toBe("pay");
  });
});

describe("audit #8 F6: the escrow account must be the job's own", () => {
  it("a lab that announces its own account as the escrow (to keep the provider's bond): the watchtower refuses to judge", async () => {
    const m = await market();
    const { lab, watchtower } = m.c.actors;
    const prov = m.c.actors["lazy-q"];
    const recipient = (a: typeof lab) => ({ member: a.account.address, encapsulationKey: kemKeyFromSeed(a.kemSeed).publicKey });
    const jobId = newJobId();
    const { open, traps } = await openJobPosts({
      ...m.c.env, jobId, labAddress: lab.account.address, providerId: "lazy-q", escrowAccount: bytesToHex(lab.l2.accountId),
      priceUqor: "4000000", bondUqor: "5000000", params: DEFAULT_PARAMS, circuits: lazyRun.circuits, traps: lazyRun.traps,
      provider: recipient(prov), watchtower: recipient(watchtower),
    });
    await m.say(open, lab.account);
    await m.say(traps, lab.account);
    const result = await answerJob({ ...m.c.env, open, providerId: "lazy-q", providerAddress: prov.account.address, providerKem: prov.kemSeed, dsa: prov.dsa,
      run: async () => ({ counts: lazyRun.counts, backend: "x" }), recipients: [recipient(lab), recipient(watchtower)] });
    await m.say(result.post, prov.account);
    await expect(m.c.judgeFromInbox(jobId)).rejects.toThrow(/escrow/);
  });
});
