// TDD (team-rules §5): the qledger-v1 transactions that move a job's money.
// Executed with the RDK's own qledger engine, the one the chain re-executes in a fraud proof.
import { describe, expect, it } from "vitest";
import { QledgerLedger, encodeQledgerDeposit, encodeQledgerTx, executeQledger, bytesToHex, hexToBech32 } from "@qorechain/rdk";
import type { QledgerEntry } from "@qorechain/rdk";
import {
  escrowKey, l2KeyFromSeed, fundEscrowTx, bondEscrowTx, settleEscrowTx, withdrawTx, settlementAmount, nextNonce,
} from "../src/escrow.ts";
import { fixtureSeed } from "../src/keys.ts";

const env = { chainId: "qorechain-diana", rollupId: "coherence-test" };
const lab = l2KeyFromSeed(fixtureSeed("l2/lab"));
const provider = l2KeyFromSeed(fixtureSeed("l2/provider"));
const watchtowerSeed = fixtureSeed("l2/watchtower-master");
const jobId = "0123456789abcdef0123456789abcdef";
const PRICE = 5_000_000n;
const BOND = 3_000_000n;
const LAB_ADDR = hexToBech32("11".repeat(20), "qor");

let h = 100;
const deposit = (account: Uint8Array, amount: bigint): QledgerEntry =>
  ({ height: h++, poster: "deposit:qor1depositor", payload: encodeQledgerDeposit(account, amount) });
const post = (tx: Parameters<typeof encodeQledgerTx>[0]): QledgerEntry =>
  ({ height: h++, poster: "qor1poster", payload: encodeQledgerTx(tx) });

function run(entries: QledgerEntry[], ledger = new QledgerLedger()) {
  const result = executeQledger(env, ledger, entries);
  return { ledger, result, bal: (id: Uint8Array) => ledger.get(id).balance };
}

describe("escrow key", () => {
  it("is one ML-DSA-44 account per job, derived from the watchtower's seed", () => {
    const a = escrowKey(watchtowerSeed, jobId);
    expect(a.accountId.length).toBe(32);
    expect(bytesToHex(escrowKey(watchtowerSeed, jobId).accountId)).toBe(bytesToHex(a.accountId));
    expect(bytesToHex(escrowKey(watchtowerSeed, "ff".repeat(16)).accountId)).not.toBe(bytesToHex(a.accountId));
    expect(bytesToHex(escrowKey(fixtureSeed("other"), jobId).accountId)).not.toBe(bytesToHex(a.accountId));
  });
  it("refuses a job id that is not 16 bytes of hex", () => {
    expect(() => escrowKey(watchtowerSeed, "xyz")).toThrow();
  });
});

describe("job money flow", () => {
  const escrow = escrowKey(watchtowerSeed, jobId);
  const funded = () => [
    deposit(lab.accountId, 10_000_000n),
    deposit(provider.accountId, 4_000_000n),
    post(fundEscrowTx({ ...env, lab, nonce: 0, escrow: escrow.accountId, price: PRICE })),
    post(bondEscrowTx({ ...env, provider, nonce: 0, escrow: escrow.accountId, bond: BOND })),
  ];

  it("the lab pays the price and the provider its bond into the escrow", () => {
    const { bal } = run(funded());
    expect(bal(escrow.accountId)).toBe(PRICE + BOND);
    expect(bal(lab.accountId)).toBe(10_000_000n - PRICE);
    expect(bal(provider.accountId)).toBe(4_000_000n - BOND);
  });

  it("pay: price and bond go to the provider", () => {
    const tx = settleEscrowTx({ ...env, escrow, nonce: 0, settlement: "pay", provider: provider.accountId, lab: lab.accountId, amount: settlementAmount(PRICE, BOND) });
    const { bal } = run([...funded(), post(tx)]);
    expect(bal(escrow.accountId)).toBe(0n);
    expect(bal(provider.accountId)).toBe(4_000_000n + PRICE);
    expect(bal(lab.accountId)).toBe(10_000_000n - PRICE);
  });

  it("slash: price and bond go back to the lab", () => {
    const tx = settleEscrowTx({ ...env, escrow, nonce: 0, settlement: "slash", provider: provider.accountId, lab: lab.accountId, amount: settlementAmount(PRICE, BOND) });
    const { bal } = run([...funded(), post(tx)]);
    expect(bal(escrow.accountId)).toBe(0n);
    expect(bal(lab.accountId)).toBe(10_000_000n + BOND);
    expect(bal(provider.accountId)).toBe(4_000_000n - BOND);
  });

  it("an escrow settles only once (a replayed settlement is a no-op)", () => {
    const tx = settleEscrowTx({ ...env, escrow, nonce: 0, settlement: "pay", provider: provider.accountId, lab: lab.accountId, amount: settlementAmount(PRICE, BOND) });
    const { bal } = run([...funded(), post(tx), post(tx)]);
    expect(bal(provider.accountId)).toBe(4_000_000n + PRICE);
  });

  it("only the escrow key can move escrow funds (a provider signing for itself moves nothing)", () => {
    const steal = settleEscrowTx({ ...env, escrow: provider, nonce: 1, settlement: "pay", provider: provider.accountId, lab: lab.accountId, amount: PRICE + BOND });
    const { bal } = run([...funded(), post(steal)]);
    expect(bal(escrow.accountId)).toBe(PRICE + BOND);
  });

  it("settlement amount is price + bond", () => {
    expect(settlementAmount(PRICE, BOND)).toBe(8_000_000n);
    expect(settlementAmount("5000000", "3000000")).toBe(8_000_000n);
  });

  it("a withdrawal leaves the rollup to a qor1 address and is listed by the batch", () => {
    const pay = settleEscrowTx({ ...env, escrow, nonce: 0, settlement: "pay", provider: provider.accountId, lab: lab.accountId, amount: PRICE + BOND });
    const first = run([...funded(), post(pay)]);
    const w = withdrawTx({ ...env, key: provider, nonce: nextNonce(first.ledger, provider.accountId), recipient: LAB_ADDR, amount: 2_000_000n });
    const { ledger, result } = run([post(w)], first.ledger);
    expect(ledger.get(provider.accountId).balance).toBe(4_000_000n + PRICE - 2_000_000n);
    expect(result.withdrawals).toHaveLength(1);
    expect(result.withdrawals[0].recipient).toBe(LAB_ADDR);
    expect(result.withdrawals[0].amount).toBe(2_000_000n);
  });

  it("nextNonce reads the account's nonce from the ledger", () => {
    const { ledger } = run(funded());
    expect(nextNonce(ledger, lab.accountId)).toBe(1n);
    expect(nextNonce(ledger, escrow.accountId)).toBe(0n);
  });
});
