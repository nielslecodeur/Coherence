// Demo driver.  QORE_MODE=mock (default) | diana ; diana needs QORE_ROLLUP_ID and state/accounts/*.json.
//   node apps/api/src/cli.ts demo                  mock only: the whole demo in one process, real Qiskit runs
//   node apps/api/src/cli.ts keys                  register the actors' ML-KEM-1024 keys (no rollup needed)
//   node apps/api/src/cli.ts setup [--existing]    create the rollup (unless --existing), bond, KEM keys, deposits, providers
//   node apps/api/src/cli.ts job honest-q|lazy-q   one job, verdict and settlement transfer
//   node apps/api/src/cli.ts batch [--tamper]      the operator submits the next batch (--tamper: wrong state root)
//   node apps/api/src/cli.ts watch                 the watchtower re-executes pending batches and challenges wrong ones
//   node apps/api/src/cli.ts withdraw <actor> <QOR>   post an L2 withdrawal to the actor's own qor1 address
//   node apps/api/src/cli.ts payout <batch>        execute the withdrawals of a finalized batch on QoreChain
//   node apps/api/src/cli.ts receipt <batch>       build and verify the settlement receipt
//   node apps/api/src/cli.ts status                batches and balances
import { openChain, seeds, MockChain, loadState, saveState, decodePost } from "@coherence/chain";
import { decodeQledgerTx } from "@qorechain/rdk";
import { recording } from "./proof.ts";
import { txKey } from "./readmodel.ts";
import { Coherence, loadActors } from "./coherence.ts";
import type { ProviderId } from "./coherence.ts";
import { pythonQuantum } from "./python.ts";

const [cmd, ...args] = process.argv.slice(2);
const base = openChain();
const chain = base.mode === "diana" ? recording(base, proofLabel) : base;

function proofLabel(method: string, args: unknown[]): string {
  const who = (args[0] as { name?: string } | undefined)?.name;
  if (method === "registerKem") return `registerKemKey (ML-KEM-1024) ${who}`;
  if (method !== "post") return who ? `${method} by ${who}` : method;
  const payload = args[1] as Uint8Array;
  const post = decodePost(payload);
  if (post) return `post ${post.type}${"jobId" in post ? ` ${post.jobId.slice(0, 8)}` : ""}`;
  if (payload[0] === 0x43 && payload[1] === 0x48) return `post chunk ${payload[12] + 1}/${payload[13]}`;
  const tx = decodeQledgerTx(payload);
  return tx ? `qledger ${tx.to ? "transfer" : `withdraw to ${tx.recipient?.slice(0, 12)}…`} ${Number(tx.amount) / 1e6} QOR` : "post";
}
const c = new Coherence(chain, await loadActors(chain, seeds), pythonQuantum);
c.log = (l) => console.log(l);
if (chain.mode === "diana") {
  const index = loadState<Record<string, string>>(`txindex-${chain.rollupId}`, {});
  c.onPost = (poster, payload, tx) => {
    index[txKey(poster, payload)] = tx.hash;
    saveState(`txindex-${chain.rollupId}`, index);
  };
}
const qor = (u: bigint) => `${(Number(u) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR`;

async function status() {
  console.log(`rollup ${chain.rollupId} (${chain.mode})`);
  for (const b of await chain.batches()) console.log(`  batch ${b.batchIndex}  ${b.status.padEnd(10)} inbox (${b.inboxStart ?? "?"}..${b.inboxEnd ?? "?"}]  root ${b.stateRoot.slice(0, 12)}…`);
  const { ledger } = await c.parentLedger();
  for (const [name, a] of Object.entries(c.actors)) {
    console.log(`  ${name.padEnd(11)} L1 ${qor(await chain.balance(a.account.address)).padEnd(18)} L2 ${qor(ledger.get(a.l2.accountId).balance)}`);
  }
}

const cmds: Record<string, () => Promise<void>> = {
  async demo() {
    if (!(chain instanceof MockChain)) throw new Error("demo runs on the mock chain only (QORE_MODE=mock)");
    console.log("== setup"); await c.setup();
    console.log("== Honest Q"); await c.runJob("honest-q");
    console.log("== Lazy Q"); await c.runJob("lazy-q");
    console.log("== batch"); await c.submitBatch();
    console.log("== Honest Q withdraws"); await c.requestWithdrawal(c.actors["honest-q"], 10_000_000n);
    const b = await c.submitBatch(); await c.executeWithdrawals(b.batchIndex);
    console.log("== a dishonest operator"); chain.challengeWindowSec = 3600;
    await c.requestWithdrawal(c.actors.lab, 1_000_000n); await c.submitBatch({ tamper: true });
    console.log("== watchtower"); await c.watchBatches();
    await status();
  },
  async keys() { await c.registerKeys(); },
  async setup() { await c.setup({ createRollup: !args.includes("--existing") }); },
  async job() {
    const p = args[0] as ProviderId;
    if (p !== "honest-q" && p !== "lazy-q") throw new Error("job honest-q|lazy-q");
    await c.runJob(p);
  },
  async batch() { await c.submitBatch({ tamper: args.includes("--tamper") }); },
  async watch() { const r = await c.watchBatches(); if (!r.length) console.log("  nothing to challenge"); },
  async withdraw() {
    const who = c.actors[args[0] as keyof typeof c.actors];
    if (!who || !args[1]) throw new Error("withdraw <actor> <QOR>");
    await c.requestWithdrawal(who, BigInt(Math.round(Number(args[1]) * 1e6)));
  },
  async payout() { await c.executeWithdrawals(Number(args[0])); },
  async receipt() {
    const r = await chain.receipt(Number(args[0]));
    console.log(JSON.stringify(r.receipt, null, 2));
    console.log(`verified against the chain: ${r.valid ? "VALID" : "NOT VALID"}`, r.checks);
  },
  status,
};

if (!cmd || !cmds[cmd]) {
  console.log("usage: node apps/api/src/cli.ts demo|keys|setup|job|batch|watch|withdraw|payout|receipt|status");
  process.exit(cmd ? 1 : 0);
}
try {
  await cmds[cmd]();
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exit(1);
}
