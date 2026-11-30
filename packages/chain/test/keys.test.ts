import { describe, expect, it } from "vitest";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { dsaKeypairFromSeed, fixtureSeed, signDsa, verifyDsa } from "../src/keys.ts";

describe("ML-DSA-87 keys", () => {
  const k = dsaKeypairFromSeed(fixtureSeed("test"));
  const msg = utf8ToBytes("coherence/v1/result|00|ff");
  it("has the FIPS 204 sizes", () => {
    expect(k.publicKey.length).toBe(2592);
    expect(signDsa(msg, k.secretKey).length).toBe(4627 * 2);
  });
  it("verifies its own signature and refuses another message or key", () => {
    const sig = signDsa(msg, k.secretKey);
    expect(verifyDsa(sig, msg, k.publicKey)).toBe(true);
    expect(verifyDsa(sig, utf8ToBytes("other"), k.publicKey)).toBe(false);
    expect(verifyDsa(sig, msg, dsaKeypairFromSeed(fixtureSeed("other")).publicKey)).toBe(false);
    expect(verifyDsa("00", msg, k.publicKey)).toBe(false);
  });
  it("signs deterministically on request", () => {
    expect(signDsa(msg, k.secretKey, true)).toBe(signDsa(msg, k.secretKey, true));
  });
});
