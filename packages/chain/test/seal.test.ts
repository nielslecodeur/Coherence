import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { gzipSync, createGzip } from "node:zlib";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { hexToBech32, sealEnvelope } from "@qorechain/rdk";
import { kemKeyFromSeed, sealJson, openJson, gunzip, MAX_JSON_BYTES } from "../src/seal.ts";
import { encodePost, decodePost, readPosts, MAX_POST_BYTES } from "../src/posts.ts";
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

describe("bounded decompression (audit #7, finding 6)", () => {
  const at = (payload: Uint8Array, sequence: number, poster = "qor1a") => ({ sequence: BigInt(sequence), height: sequence, poster, payload });
  /** Chunk any gzip bytes the way encodePost does (what an attacker can post). */
  const chunk = (z: Uint8Array, over: { count?: number; index?: (i: number) => number; size?: number } = {}) => {
    const size = over.size ?? MAX_POST_BYTES - 14;
    const id = sha3_256(z).slice(0, 8);
    const n = Math.ceil(z.length / size);
    return Array.from({ length: n }, (_, i) => {
      const data = z.subarray(i * size, (i + 1) * size);
      const out = new Uint8Array(14 + data.length);
      out.set([0x43, 0x48, 0x4b, 0x31], 0); out.set(id, 4);
      out[12] = over.index ? over.index(i) : i; out[13] = over.count ?? n;
      out.set(data, 14);
      return out;
    });
  };
  /** gzip of `mib` MiB of zeros, built in a stream (no big buffer in the test). */
  const bomb = (mib: number) => new Promise<Uint8Array>((resolve) => {
    const g = createGzip({ level: 9 });
    const parts: Buffer[] = [];
    g.on("data", (b: Buffer) => parts.push(b));
    g.on("end", () => resolve(new Uint8Array(Buffer.concat(parts))));
    const mb = Buffer.alloc(1 << 20);
    for (let i = 0; i < mib; i++) g.write(mb);
    g.end();
  });
  const jsonPost = (bytes: number) => {
    const head = { p: "coherence/v1", type: "job.traps", jobId: "ef".repeat(16), trapsEnvelope: "" };
    const pad = bytes - JSON.stringify(head).length;
    return { ...head, trapsEnvelope: randomBytes(Math.ceil(pad / 2)).toString("hex").slice(0, pad) };
  };

  it("the cap is documented and well above the largest real post (job.result ~58 KB, sealed counts ~121 KB)", () => {
    expect(MAX_JSON_BYTES).toBe(1 << 20);
  });

  it("a chunked gzip bomb (256 MiB of zeros) is skipped promptly, without inflating it", async () => {
    const z = await bomb(256);
    const parts = chunk(z);
    expect(parts.length).toBeLessThanOrEqual(255);
    const [one] = await encodePost({ p: "coherence/v1", type: "job.traps", jobId: "ab".repeat(16), trapsEnvelope: "00" });
    const before = process.memoryUsage().arrayBuffers;
    const t0 = performance.now();
    const got = await readPosts([...parts.map((p, i) => at(p, i + 1)), at(one, 1000)]);
    const ms = performance.now() - t0;
    const grew = process.memoryUsage().arrayBuffers - before;
    expect(got.map((g) => g.post.type)).toEqual(["job.traps"]); // the bomb is dropped, the next post still read
    expect(ms).toBeLessThan(1500);
    expect(grew).toBeLessThan(32 << 20);
  });

  it("gunzip stops at the limit while streaming", async () => {
    const z = await bomb(64);
    await expect(gunzip(z, 1024)).rejects.toThrow(/limit/);
    await expect(gunzip(z)).rejects.toThrow(/limit/);
    expect((await gunzip(gzipSync(Buffer.alloc(1024)), 1024)).length).toBe(1024);
  });

  it("a post exactly at the limit is read, one byte over is not", async () => {
    const ok = jsonPost(MAX_JSON_BYTES);
    expect(JSON.stringify(ok).length).toBe(MAX_JSON_BYTES);
    const okParts = await encodePost(ok as never);
    expect((await readPosts(okParts.map((p, i) => at(p, i + 1)))).length).toBe(1);
    const over = jsonPost(MAX_JSON_BYTES + 1);
    await expect(encodePost(over as never)).rejects.toThrow(/limit|bytes/);
    const overParts = chunk(gzipSync(Buffer.from(JSON.stringify(over))));
    expect(await readPosts(overParts.map((p, i) => at(p, i + 1)))).toEqual([]);
  });

  it("truncated gzip is skipped", async () => {
    const z = gzipSync(Buffer.from(JSON.stringify(jsonPost(20_000))));
    expect(await readPosts(chunk(new Uint8Array(z.subarray(0, z.length - 12))).map((p, i) => at(p, i + 1)))).toEqual([]);
  });

  it("invalid chunk metadata is skipped: count 0, index >= count, inconsistent totals, duplicate index, oversize chunk", async () => {
    const z = new Uint8Array(gzipSync(Buffer.from(JSON.stringify(jsonPost(30_000)))));
    const good = chunk(z);
    expect(good.length).toBeGreaterThan(1);
    const read = async (parts: Uint8Array[]) => readPosts(parts.map((p, i) => at(p, i + 1)));
    expect(await read(chunk(z, { count: 0 }))).toEqual([]);
    expect(await read(chunk(z, { index: (i) => i + good.length }))).toEqual([]);
    expect(await read([...good.slice(0, -1), chunk(z, { count: good.length + 1 }).at(-1)!])).toEqual([]);
    expect(await read([good[0], good[0], ...good.slice(2)])).toEqual([]); // index 0 twice, index 1 missing
    expect(await read(chunk(z, { size: MAX_POST_BYTES }))).toEqual([]); // entries over 6 KiB are not valid qledger posts
    expect((await read(good)).length).toBe(1); // control
  });

  it("a sealed payload that inflates past the limit does not open", async () => {
    const z = await bomb(16);
    const env = sealEnvelope({ ...w, epoch: 0, recipients: [to(lab)], plaintext: z });
    await expect(openJson(Buffer.from(env).toString("hex"), { ...w, member: lab.member, decapsulationKey: lab.seed })).rejects.toThrow(/limit/);
  });
});
