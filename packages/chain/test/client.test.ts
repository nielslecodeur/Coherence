// The mock chain behaves like diana on the paths the demo uses.
import { describe, expect, it } from "vitest";
import { QledgerLedger, encodeQledgerTx, buildQledgerFraudProof } from "@qorechain/rdk";
import { MockChain } from "../src/client.ts";
import { l2KeyFromSeed, withdrawTx, nextNonce } from "../src/escrow.ts";
import { fixtureSeed } from "../src/keys.ts";
import { encodePost, decodePost } from "../src/posts.ts";

async function setup() {
  const chain = new MockChain({ rollupId: "coherence-t" });
  const op = await chain.account("operator");
  const tower = await chain.account("watchtower");
  await chain.createRollup(op);
  await chain.bond(op);
  return { chain, op, tower };
}

describe("MockChain", () => {
  it("deposit, post, batch, withdraw once", async () => {
    const { chain, op } = await setup();
    const k = l2KeyFromSeed(fixtureSeed("l2/a"));
    await chain.deposit(op, k.accountId, 3_000_000n);
    const post = { p: "coherence/v1", type: "job.traps", jobId: "ab".repeat(16), trapsEnvelope: "00" } as const;
    await chain.post(op, (await encodePost(post))[0]);
    const env = { chainId: chain.chainId, rollupId: chain.rollupId };
    const recipient = op.address;
    await chain.post(op, encodeQledgerTx(withdrawTx({ ...env, key: k, nonce: 0, recipient, amount: 1_000_000n })));
    const inbox = await chain.inbox();
    expect(inbox.map((e) => e.sequence)).toEqual([1n, 2n, 3n]);
    expect(decodePost(inbox[1].payload)).toEqual(post);

    const b = await chain.submitBatch(op, new QledgerLedger());
    expect(b.withdrawals).toHaveLength(1);
    expect(nextNonce(b.ledger, k.accountId)).toBe(1n);
    expect((await chain.batches())[0].status).toBe("finalized");
    const before = await chain.balance(recipient);
    await chain.withdraw(op, 0, b.withdrawals, 0);
    expect(await chain.balance(recipient)).toBe(before + 1_000_000n);
    await expect(chain.withdraw(op, 0, b.withdrawals, 0)).rejects.toThrow(/already/);
  });

  it("refuses a withdrawal before the challenge window ends", async () => {
    const { chain, op } = await setup();
    chain.challengeWindowSec = 3600;
    const k = l2KeyFromSeed(fixtureSeed("l2/b"));
    await chain.deposit(op, k.accountId, 2_000_000n);
    await chain.post(op, encodeQledgerTx(withdrawTx({ chainId: chain.chainId, rollupId: chain.rollupId, key: k, nonce: 0, recipient: op.address, amount: 1_000_000n })));
    const b = await chain.submitBatch(op, new QledgerLedger());
    await expect(chain.withdraw(op, b.batchIndex, b.withdrawals, 0)).rejects.toThrow(/challenge window/);
  });

  it("a tampered batch is proven wrong and rejected; an honest one cannot be challenged", async () => {
    const { chain, op, tower } = await setup();
    chain.challengeWindowSec = 3600;
    const k = l2KeyFromSeed(fixtureSeed("l2/c"));
    await chain.deposit(op, k.accountId, 2_000_000n);
    const honest = await chain.submitBatch(op, new QledgerLedger());
    const env = { chainId: chain.chainId, rollupId: chain.rollupId };
    const p0 = buildQledgerFraudProof(env, new QledgerLedger(), honest.accFrom, honest.entries);
    await expect(chain.challenge(tower, 0, p0.proof)).rejects.toThrow(/refused/);

    await chain.deposit(op, k.accountId, 1_000_000n);
    const bad = await chain.submitBatch(op, honest.ledger, { tamper: true });
    const { proof } = buildQledgerFraudProof(env, honest.ledger, bad.accFrom, bad.entries);
    const before = await chain.balance(tower.address);
    await chain.challenge(tower, bad.batchIndex, proof);
    expect((await chain.batches())[1].status).toBe("rejected");
    expect(await chain.balance(tower.address)).toBe(before + 500_000_000n);
    expect(chain.txBackend.calls.some((c) => c.messages[0].typeUrl.endsWith("MsgChallengeBatch"))).toBe(true);
  });
});
