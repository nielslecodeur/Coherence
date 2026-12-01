// The recording proxy (diana): it must log sending methods only and leave everything else untouched.
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const file = path.join(mkdtempSync(path.join(tmpdir(), "proof-")), "PROOF.md");
process.env.COHERENCE_PROOF = file;
const { recording } = await import("../src/proof.ts");

class FakeChain {
  mode = "diana";
  private files = { operator: { mnemonic: "words" } } as Record<string, { mnemonic: string }>;
  // A synchronous internal, called from inside a method (DianaChain.account calls loadAccount like this).
  loadAccount(name: string) { return this.files[name]; }
  async account(name: string) { return { name, mnemonic: this.loadAccount(name).mnemonic }; }
  async post() { return { hash: "ab".repeat(32), height: 7, explorerUrl: "https://x/tx/ab" }; }
  async balance() { return 5n; }
}

describe("recording()", () => {
  it("leaves internals synchronous: account() still reads the mnemonic", async () => {
    const chain = recording(new FakeChain() as never, (m) => m) as unknown as FakeChain;
    expect(await chain.account("operator")).toEqual({ name: "operator", mnemonic: "words" });
    expect(await chain.balance()).toBe(5n);
  });
  it("logs a transaction-sending method in the proof journal", async () => {
    const chain = recording(new FakeChain() as never, (m) => `step ${m}`) as unknown as FakeChain;
    await chain.post();
    expect(readFileSync(file, "utf8")).toMatch(/\| step post \| 7 \| \[abababababab…\]\(https:\/\/x\/tx\/ab\) \|/);
  });
});
