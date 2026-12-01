import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hexToBech32 } from "@qorechain/rdk";
import { kemKeyFromSeed, sealJson, openJson } from "../src/seal.ts";
import { encodePost, decodePost } from "../src/posts.ts";
import { fixtureSeed } from "../src/keys.ts";

const w = { chainId: "qorechain-diana", rollupId: "coherence-test" };
const lab = { member: hexToBech32("aa".repeat(20), "qor"), seed: fixtureSeed("kem/lab", 64) };
const tower = { member: hexToBech32("bb".repeat(20), "qor"), seed: fixtureSeed("kem/tower", 64) };
const eve = { member: hexToBech32("cc".repeat(20), "qor"), seed: fixtureSeed("kem/eve", 64) };
const to = (r: typeof lab) => ({ member: r.member, encapsulationKey: kemKeyFromSeed(r.seed).publicKey });

describe("ML-KEM-1024 envelopes", () => {
  const lazy = JSON.parse(readFileSync(new URL("../../types/fixtures/runs/lazy-q.json", import.meta.url), "utf8"));
  const bundle = { jobId: "00".repeat(16), counts: lazy.counts, backend: "lazy:random" };

  it("every recipient opens it, someone else cannot", async () => {
    const env = await sealJson(bundle, { ...w, recipients: [to(lab), to(tower)] });
    expect(await openJson(env, { ...w, member: lab.member, decapsulationKey: lab.seed })).toEqual(bundle);
    expect(await openJson(env, { ...w, member: tower.member, decapsulationKey: tower.seed })).toEqual(bundle);
    await expect(openJson(env, { ...w, member: eve.member, decapsulationKey: eve.seed })).rejects.toThrow();
    await expect(openJson(env, { ...w, member: lab.member, decapsulationKey: eve.seed })).rejects.toThrow();
  });

  it("is bound to the rollup", async () => {
    const env = await sealJson(bundle, { ...w, recipients: [to(lab)] });
    await expect(openJson(env, { ...w, rollupId: "other-rollup", member: lab.member, decapsulationKey: lab.seed })).rejects.toThrow();
  });

  it("a Lazy Q result (the largest payload) fits in one post", async () => {
    const env = await sealJson(bundle, { ...w, recipients: [to(lab), to(tower)] });
    const post = { p: "coherence/v1", type: "job.result", jobId: bundle.jobId, providerId: "lazy-q", resultRoot: "00".repeat(32), signature: "00".repeat(4627), resultsEnvelope: env } as const;
    expect(encodePost(post).length).toBeLessThan(128 * 1024);
  });
});

describe("inbox posts", () => {
  it("round-trips a post and ignores anything else", () => {
    const post = { p: "coherence/v1", type: "job.traps", jobId: "ab".repeat(16), trapsEnvelope: "00" } as const;
    expect(decodePost(encodePost(post))).toEqual(post);
    expect(decodePost(new TextEncoder().encode('{"p":"other/v1","type":"job.traps"}'))).toBeUndefined();
    expect(decodePost(new TextEncoder().encode('{"p":"coherence/v1","type":"nope"}'))).toBeUndefined();
    expect(decodePost(Uint8Array.of(1, 2, 3))).toBeUndefined();
    expect(decodePost(Uint8Array.of(0x7b, 0xff))).toBeUndefined();
  });
});
