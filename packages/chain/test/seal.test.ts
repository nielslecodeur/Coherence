import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { hexToBech32 } from "@qorechain/rdk";
import { kemKeyFromSeed, sealJson, openJson } from "../src/seal.ts";
import { encodePost, decodePost, readPosts } from "../src/posts.ts";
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

  it("a Lazy Q result (the largest payload) is posted in chunks of at most 6 KiB and read back", async () => {
    const env = await sealJson(bundle, { ...w, recipients: [to(lab), to(tower)] });
    const post = { p: "coherence/v1", type: "job.result", jobId: bundle.jobId, providerId: "lazy-q", resultRoot: "00".repeat(32), signature: "11".repeat(4627), resultsEnvelope: env } as const;
    const parts = await encodePost(post);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 6 * 1024)).toBe(true);
    const entries = parts.map((payload, i) => ({ sequence: BigInt(i + 1), height: 10 + i, poster: "qor1x", payload }));
    const [got] = await readPosts(entries);
    expect(got.post).toEqual(post);
    expect(got.last.sequence).toBe(BigInt(parts.length));
  });
});

describe("inbox posts", () => {
  const small = { p: "coherence/v1", type: "job.traps", jobId: "ab".repeat(16), trapsEnvelope: "00" } as const;
  const big = { p: "coherence/v1", type: "job.traps", jobId: "cd".repeat(16), trapsEnvelope: randomBytes(9000).toString("hex") } as const;
  const at = (payload: Uint8Array, sequence: number, poster = "qor1a") => ({ sequence: BigInt(sequence), height: sequence, poster, payload });

  it("a small post is one plain JSON entry", async () => {
    const parts = await encodePost(small);
    expect(parts).toHaveLength(1);
    expect(decodePost(parts[0])).toEqual(small);
  });

  it("ignores foreign JSON, qledger bytes and broken chunks", async () => {
    expect(decodePost(new TextEncoder().encode('{"p":"other/v1","type":"job.traps"}'))).toBeUndefined();
    expect(decodePost(new TextEncoder().encode('{"p":"coherence/v1","type":"nope"}'))).toBeUndefined();
    expect(decodePost(Uint8Array.of(1, 2, 3))).toBeUndefined();
    expect(decodePost(Uint8Array.of(0x7b, 0xff))).toBeUndefined();
    const parts = await encodePost(big);
    const broken = parts.map((p) => p.slice());
    broken[0][20] ^= 1;
    expect(await readPosts(broken.map((p, i) => at(p, i + 1)))).toEqual([]);
  });

  it("reassembles chunks out of order and interleaved with other entries, per poster", async () => {
    const parts = await encodePost(big);
    const [one] = await encodePost(small);
    const entries = [at(parts[1], 1), at(Uint8Array.of(9, 9), 2), at(one, 3), at(parts[0], 4, "qor1other"), ...parts.map((p, i) => at(p, 10 + i))];
    const got = await readPosts(entries);
    expect(got.map((g) => (g.post as { jobId: string }).jobId)).toEqual([small.jobId, big.jobId]);
    expect(got[1].poster).toBe("qor1a");
  });
});
