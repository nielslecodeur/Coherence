// Demo driver.  QORE_MODE=mock (default) | diana ; diana needs QORE_ROLLUP_ID and state/accounts/*.json.
//   node apps/api/src/cli.ts demo                  mock only: the whole demo in one process, real Qiskit runs
//   node apps/api/src/cli.ts bond                  post the operator's submitter bond again (after a slash)
//   node apps/api/src/cli.ts keys                  register the actors' ML-KEM-1024 keys (no rollup needed)
//   node apps/api/src/cli.ts setup [--existing]    create the rollup (unless --existing), bond, KEM keys, deposits, providers
//   node apps/api/src/cli.ts job honest-q|lazy-q   one job, verdict and settlement transfer
//   node apps/api/src/cli.ts batch [--tamper]      the operator submits the next batch (--tamper: wrong state root)
//   node apps/api/src/cli.ts watch                 the watchtower re-executes pending batches and challenges wrong ones
//   node apps/api/src/cli.ts withdraw <actor> <QOR>   post an L2 withdrawal to the actor's own qor1 address
//   node apps/api/src/cli.ts payout <batch>        execute the withdrawals of a finalized batch on QoreChain
//   node apps/api/src/cli.ts receipt <batch>       build and verify the settlement receipt
//   node apps/api/src/cli.ts status                batches and balances
//   node apps/api/src/cli.ts story [--existing]    the whole testnet run, part 1 (resumable: re-run after an error)
//   node apps/api/src/cli.ts story-finish          part 2, once the payout batch is final (1 h later on diana)
//                                                  On mock, `story` runs both parts in one go (1 h window, clock moved)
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

// The testnet run as resumable steps. Done steps are saved in state/story-<rollup>.json.
interface Story { done: string[]; batches: Record<string, number>; finalAfter?: string; log: string[] }
const storyFile = `story-${chain.rollupId}`;
const story: Story = chain.mode === "diana" ? loadState<Story>(storyFile, { done: [], batches: {}, log: [] }) : { done: [], batches: {}, log: [] };
async function step(name: string, fn: () => Promise<void>) {
  if (story.done.includes(name)) { console.log(`== ${name} (done before, skipped)`); return; }
  console.log(`== ${name}`);
  await fn();
  story.done.push(name);
  if (chain.mode === "diana") saveState(storyFile, story);
}
const sayLog = (l: string) => { console.log(`  >> ${l}`); story.log.push(l); };

/** Before spending anything on diana: enough test QOR everywhere (operator: stake + slot + bond + fees). */
async function preflight() {
  if (chain.mode !== "diana" || story.done.includes("setup")) return;
  const need: Record<string, number> = { operator: args.includes("--existing") ? 5 : 12_005, watchtower: 2, lab: 22, "honest-q": 8, "lazy-q": 8 };
  const short: string[] = [];
  for (const [name, min] of Object.entries(need)) {
    const a = c.actors[name as keyof typeof c.actors];
    const have = Number(await chain.balance(a.account.address)) / 1e6;
    console.log(`  ${name.padEnd(11)} ${have.toFixed(2).padStart(10)} QOR (needs ${min})`);
    if (have < min) short.push(`${name} ${a.account.address} has ${have}, needs ${min}`);
  }
  if (short.length) throw new Error(`not enough test QOR: ${short.join("; ")}`);
}

async function storyPart1() {
  await preflight();
  await step("setup", () => c.setup({ createRollup: !args.includes("--existing") }));
  await step("job honest-q", async () => { await c.runJob("honest-q"); });
  await step("job lazy-q", async () => { await c.runJob("lazy-q"); });
  await step("batch: both jobs", async () => { story.batches.jobs = (await c.submitBatch()).batchIndex; });
  await step("honest-q withdraws 10 QOR", async () => { await c.requestWithdrawal(c.actors["honest-q"], 10_000_000n); });
  await step("batch: the withdrawal", async () => {
    story.batches.payout = (await c.submitBatch()).batchIndex;
    story.finalAfter = new Date(Date.now() + 3600_000 + 60_000).toISOString();
  });
  await step("lab withdraws 1 QOR (goes into the dishonest batch)", async () => { await c.requestWithdrawal(c.actors.lab, 1_000_000n); });
  await step("dishonest operator: a batch with a wrong state root", async () => { story.batches.tampered = (await c.submitBatch({ tamper: true })).batchIndex; });
  await step("watchtower challenges it", async () => {
    const r = await c.watchBatches();
    if (!r.some((x) => x.batchIndex === story.batches.tampered)) throw new Error("the watchtower did not challenge the wrong batch");
    const b = (await chain.batches()).find((x) => x.batchIndex === story.batches.tampered);
    sayLog(`batch ${story.batches.tampered} after the challenge: ${b?.status ?? "rejected (the chain no longer lists it)"}`);
  });
  const at = story.finalAfter ? new Date(story.finalAfter) : undefined;
  console.log(`\npart 1 done. Batch ${story.batches.payout} is final after ${at?.toLocaleTimeString("fr-FR") ?? "?"}; then: node apps/api/src/cli.ts story-finish`);
}

async function storyPart2() {
  const pb = story.batches.payout;
  if (pb === undefined) throw new Error("run `story` first");
  const b = (await chain.batches()).find((x) => x.batchIndex === pb);
  if (!b?.status.includes("final")) throw new Error(`batch ${pb} is ${b?.status}: final after ${story.finalAfter}`);
  await step(`payout of batch ${pb} on QoreChain`, async () => { await c.executeWithdrawals(pb); });
  await step("the same withdrawal again", async () => {
    try {
      await c.executeWithdrawals(pb);
      throw new Error("PAID TWICE: this must never happen");
    } catch (e) {
      if ((e as Error).message.startsWith("PAID TWICE")) throw e;
      sayLog(`the same withdrawal again: REFUSED (${(e as Error).message.split("\n")[0].slice(0, 140)})`);
    }
  });
  await step(`settlement receipt of batch ${pb}`, async () => {
    const r = await chain.receipt(pb);
    sayLog(`receipt of batch ${pb} verified against the chain: ${r.valid ? "VALID" : "NOT VALID"}`);
    if (!r.valid) throw new Error(`receipt not valid: ${JSON.stringify(r.checks)}`);
    const rec = r.receipt as { stateRoot: string };
    const flip = rec.stateRoot.slice(0, -1) + (rec.stateRoot.endsWith("0") ? "1" : "0");
    const altered = await chain.verifyReceipt({ ...rec, stateRoot: flip });
    sayLog(`same receipt, one digit of the state root changed: ${altered.valid ? "VALID (WRONG!)" : "NOT VALID"}`);
    if (altered.valid) throw new Error("an altered receipt verified");
  });
  await status();
  console.log("\nstory done. Summary:");
  for (const l of story.log) console.log(`  ${l}`);
}

const cmds: Record<string, () => Promise<void>> = {
  async story() {
    if (chain instanceof MockChain) {
      chain.challengeWindowSec = 3600;
      await storyPart1();
      const t = chain.now();
      chain.now = () => t + 3601; // an hour later
      console.log("\n(mock: the clock moves one hour)\n");
      await storyPart2();
      return;
    }
    await storyPart1();
  },
  async "story-finish"() { await storyPart2(); },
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
  async bond() { console.log(`  ok  operator bonds again  ${(await chain.bond(c.actors.operator.account)).explorerUrl}`); },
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
  console.log("usage: node apps/api/src/cli.ts demo|story|story-finish|keys|setup|job|batch|watch|withdraw|payout|receipt|status");
  process.exit(cmd ? 1 : 0);
}
try {
  await cmds[cmd]();
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exit(1);
}
