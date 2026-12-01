// Read-only rehearsal of our diana code paths against ANY existing qledger-v1 rollup.
// No transaction can leave: every sending method of the chain throws.
//   node scripts/diana-readcheck.ts <rollupId>
// Checks: batches carry their inbox range; the inbox reads back in full; our watchtower
// re-executes every batch and finds the chain's roots (a false alarm would challenge an
// honest batch); our withdrawal recomputation matches the batch; the settlement receipt
// verifies; the read model replays the real inbox without error.
import { DianaChain, loadAccount, seeds } from "../packages/chain/src/index.ts";
import type { Chain } from "../packages/chain/src/index.ts";
import { Coherence, loadActors } from "../apps/api/src/coherence.ts";
import { buildReadModel } from "../apps/api/src/readmodel.ts";

const rollupId = process.argv[2];
if (!rollupId) throw new Error("usage: node scripts/diana-readcheck.ts <rollupId>");

const SENDS = new Set(["createRollup", "bond", "deposit", "post", "submitBatch", "withdraw", "challenge", "registerKem"]);
const real = new DianaChain(rollupId, loadAccount);
const flagged: string[] = [];
const chain = new Proxy(real, {
  get(t, p, r) {
    const v = Reflect.get(t, p, r);
    if (typeof v !== "function") return v;
    if (p === "challenge") return async (_a: unknown, batchIndex: number) => { flagged.push(`batch ${batchIndex}`); return { hash: "dry-run", height: 0, explorerUrl: "dry-run" }; };
    if (SENDS.has(String(p))) return () => { throw new Error(`read-only check: ${String(p)} refused`); };
    return v.bind(t);
  },
}) as unknown as Chain;

const ok = (cond: boolean, what: string) => { console.log(`${cond ? "PASS" : "FAIL"}  ${what}`); if (!cond) process.exitCode = 1; };

const c = new Coherence(chain, await loadActors(chain, seeds), { makeJob: async () => { throw new Error("no"); }, run: async () => { throw new Error("no"); } });
c.log = (l) => console.log(`      ${l.trim()}`);

const batches = await chain.batches();
const entries = await chain.inbox();
const head = BigInt((await real.rest.getInbox(rollupId)).headSequence);
console.log(`rollup ${rollupId}: ${batches.length} batch(es), ${entries.length} inbox entries (head ${head})`);
ok(BigInt(entries.length) === head, "inbox read back in full (fetchQledgerEntries, accumulator checked by the RDK)");
ok(batches.every((b) => b.inboxStart !== undefined && b.inboxEnd !== undefined), "every batch carries inboxStart / inboxEnd (watchtower and read model need them)");
ok(entries.every((e) => /^(deposit:)?qor1[02-9ac-hj-np-z]+$/.test(e.poster)), `every entry has its poster (${entries.filter((e) => e.poster.startsWith("deposit:")).length} deposits as "deposit:qor1…")`);

// The watchtower on a rollup we did not write: it must re-execute and find the chain's own roots.
// watchBatches only re-checks "submitted" batches; re-check the finalized ones too, as if they were pending.
const asPending = batches.map((b) => ({ ...b, status: "submitted" }));
const saved = chain.batches.bind(chain);
(chain as { batches: () => Promise<unknown> }).batches = async () => asPending;
await c.watchBatches();
(chain as { batches: typeof saved }).batches = saved;
ok(flagged.length === 0, `watchtower re-executed ${batches.length} batch(es): no false alarm${flagged.length ? ` (would challenge ${flagged.join(", ")})` : ""}`);

for (const b of batches) {
  const ws = await c.batchWithdrawals(b.batchIndex);
  console.log(`      batch ${b.batchIndex} ${b.status}: ${ws.length} withdrawal(s), inbox (${b.inboxStart}..${b.inboxEnd}]`);
}

const final = batches.filter((b) => b.status.includes("final")).at(-1);
if (final) {
  try {
    const r = await chain.receipt(final.batchIndex);
    ok(r.valid, `settlement receipt of batch ${final.batchIndex} verifies (verifySettlementReceipt)`);
    if (!r.valid) console.log(r.checks);
    const rec = r.receipt as { stateRoot: string };
    const flip = rec.stateRoot.slice(0, -1) + (rec.stateRoot.endsWith("0") ? "1" : "0");
    const altered = await chain.verifyReceipt({ ...rec, stateRoot: flip });
    ok(!altered.valid, "the same receipt with one digit of the state root changed: NOT VALID");
  } catch (e) {
    console.log(`SKIP  no receipt for batch ${final.batchIndex}: ${(e as Error).message.slice(0, 120)} (a rollup without anchors)`);
  }
} else console.log("SKIP  no finalized batch for a receipt");

const tower = { address: c.actors.watchtower.account.address, dsaPublicKey: Buffer.from(c.actors.watchtower.dsa.publicKey).toString("hex") };
const rm = await buildReadModel({ rollupId, chainId: chain.chainId, entries, batches, watchtower: tower });
ok(Array.isArray(rm.jobs), `read model replays the real inbox (${rm.jobs.length} Coherence jobs, latest batch ${rm.rollup.latestBatch})`);
