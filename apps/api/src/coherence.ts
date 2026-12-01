// A4 + A5. The Coherence market run end to end on a Chain (mock or diana).
// One process plays every actor for the demo; each step only uses what that
// actor would know (its own keys, the inbox, the KEM registry).
import { QledgerLedger, EMPTY_INBOX_ACC, encodeQledgerTx, qledgerAccumulate, buildQledgerFraudProof, executeQledger, bytesToHex, hexToBytes } from "@qorechain/rdk";
import type { QledgerWithdrawal } from "@qorechain/rdk";
import { DEFAULT_PARAMS, PROTOCOL } from "@coherence/types";
import type { Counts, CircuitBundle, CoherencePost, JobOpenPost, JobResultPost, JobTrapsPost, ProviderRegisterPost, TrapSecret } from "@coherence/types";
import {
  dsaKeypairFromSeed, kemKeyFromSeed, l2KeyFromSeed, escrowKey, fundEscrowTx, bondEscrowTx, settleEscrowTx, withdrawTx,
  settlementAmount, nextNonce, encodePost, readPosts, openJobPosts, answerJob, judgeJob, newJobId,
} from "@coherence/chain";
import type { Account, BatchSubmission, Chain, DsaKeypair, InboxEntry, L2Key, Seeds, TxRef, Judgement } from "@coherence/chain";

export interface Actor {
  name: string;
  account: Account;
  dsa: DsaKeypair;
  kemSeed: Uint8Array;
  l2: L2Key;
  /** The qledger seed; the watchtower's also derives every job's escrow key. */
  l2Seed: Uint8Array;
}

export type ProviderId = "honest-q" | "lazy-q";

/** Lab-side job generation and provider-side execution (Python/Qiskit in real runs, injectable in tests). */
export interface Quantum {
  makeJob(): Promise<{ circuits: string[]; traps: TrapSecret }>;
  run(provider: ProviderId, bundle: CircuitBundle): Promise<{ counts: Counts[]; backend: string }>;
}

export const PROVIDERS: Record<ProviderId, { name: string; priceUqor: string; bondUqor: string }> = {
  "honest-q": { name: "Honest Q", priceUqor: "5000000", bondUqor: "5000000" },
  "lazy-q": { name: "Lazy Q", priceUqor: "4000000", bondUqor: "5000000" },
};

export async function loadActors(chain: Chain, seedsOf: (name: string) => Seeds) {
  const one = async (name: string): Promise<Actor> => {
    const s = seedsOf(name);
    return { name, account: await chain.account(name), dsa: dsaKeypairFromSeed(s.dsa), kemSeed: hexToBytes(s.kem), l2: l2KeyFromSeed(s.l2), l2Seed: hexToBytes(s.l2) };
  };
  return {
    operator: await one("operator"),
    watchtower: await one("watchtower"),
    lab: await one("lab"),
    "honest-q": await one("honest-q"),
    "lazy-q": await one("lazy-q"),
  };
}
export type Actors = Awaited<ReturnType<typeof loadActors>>;

export interface JobRun {
  jobId: string;
  providerId: ProviderId;
  judgement: Judgement;
  txs: Record<string, TxRef>;
}

export class Coherence {
  readonly env: { chainId: string; rollupId: string };
  log: (line: string) => void = () => {};
  /** Called after every post (diana: the CLI keeps a local index of tx hashes for the read model). */
  onPost: (poster: string, payload: Uint8Array, tx: TxRef) => void = () => {};
  /** Called once per logical step (a post, possibly chunked, or a qledger transaction), with its last tx. */
  onStep: (what: string, tx: TxRef) => void = () => {};

  readonly chain: Chain;
  readonly actors: Actors;
  readonly quantum: Quantum;

  constructor(chain: Chain, actors: Actors, quantum: Quantum) {
    this.chain = chain;
    this.actors = actors;
    this.quantum = quantum;
    this.env = { chainId: chain.chainId, rollupId: chain.rollupId };
  }

  /** Post raw bytes (a qledger tx) or a Coherence post (split in <= 6 KiB chunks if needed). Returns the last tx. */
  private async post(from: Actor, data: Uint8Array | CoherencePost, what: string): Promise<TxRef> {
    const parts = data instanceof Uint8Array ? [data] : await encodePost(data);
    let t: TxRef | undefined;
    for (const part of parts) {
      t = await this.chain.post(from.account, part);
      this.onPost(from.account.address, part, t);
    }
    this.log(`  ok  ${what.padEnd(46)} block ${t!.height}${parts.length > 1 ? ` (${parts.length} posts)` : ""}  ${t!.explorerUrl}`);
    this.onStep(what, t!);
    return t!;
  }

  async posts() {
    return readPosts(await this.chain.inbox());
  }

  /** Every inbox entry executed in order: the rollup state including posts not batched yet (for nonces). */
  async pendingLedger(): Promise<QledgerLedger> {
    const l = new QledgerLedger();
    executeQledger(this.env, l, await this.chain.inbox());
    return l;
  }

  private recipient(a: Actor) {
    return { member: a.account.address, encapsulationKey: kemKeyFromSeed(a.kemSeed).publicKey };
  }

  /** Register each actor's ML-KEM-1024 key on QoreChain (skipped if already there). Needs no rollup. */
  async registerKeys() {
    const { watchtower, lab } = this.actors;
    for (const a of [watchtower, lab, this.actors["honest-q"], this.actors["lazy-q"]]) {
      const want = bytesToHex(kemKeyFromSeed(a.kemSeed).publicKey);
      const have = await this.chain.kemKey(a.account.address);
      if (have && have.toLowerCase() !== want) throw new Error(`${a.name}: another ML-KEM key is registered on chain`);
      if (have) { this.log(`  ok  ML-KEM-1024 key of ${a.name} already registered`); continue; }
      this.log(`  ok  ML-KEM-1024 key of ${a.name}  ${(await this.chain.registerKem(a.account, kemKeyFromSeed(a.kemSeed).publicKey)).explorerUrl}`);
    }
  }

  /** Rollup, bond, KEM keys, deposits and the two providers' registration. Idempotent enough to re-run on mock. */
  async setup(opts: { createRollup?: boolean; deposits?: boolean } = {}) {
    const { operator, watchtower, lab } = this.actors;
    if (opts.createRollup !== false) {
      this.log(`  ok  createRollup ${this.chain.rollupId}  ${(await this.chain.createRollup(operator.account)).explorerUrl}`);
      this.log(`  ok  bond the submitter  ${(await this.chain.bond(operator.account)).explorerUrl}`);
    }
    await this.registerKeys();
    if (opts.deposits !== false) {
      const dep = async (a: Actor, qor: number) => this.log(`  ok  deposit ${qor} QOR for ${a.name}  ${(await this.chain.deposit(a.account, a.l2.accountId, BigInt(qor * 1_000_000))).explorerUrl}`);
      await dep(lab, 20);
      await dep(this.actors["honest-q"], 6);
      await dep(this.actors["lazy-q"], 6);
    }
    const known = await this.providers();
    for (const id of ["honest-q", "lazy-q"] as const) {
      if (known.has(id)) continue;
      const a = this.actors[id];
      const p = PROVIDERS[id];
      const reg: ProviderRegisterPost = {
        p: PROTOCOL, type: "provider.register", providerId: id, name: p.name, address: a.account.address,
        dsaPublicKey: bytesToHex(a.dsa.publicKey), qledgerAccount: bytesToHex(a.l2.accountId), priceUqor: p.priceUqor, bondUqor: p.bondUqor,
      };
      await this.post(a, reg, `provider.register ${id}`);
    }
  }

  async providers(): Promise<Map<string, ProviderRegisterPost>> {
    const out = new Map<string, ProviderRegisterPost>();
    for (const { post: p, poster } of await this.posts()) {
      // Bound to its poster: only the provider's own address can register (or re-key) it.
      if (p.type === "provider.register" && !out.has(p.providerId) && poster === p.address && p.address === this.actors[p.providerId as ProviderId]?.account.address) out.set(p.providerId, p);
    }
    return out;
  }

  /** The escrow account of a job (only the watchtower can derive its key). */
  escrowOf(jobId: string): L2Key {
    return escrowKey(this.actors.watchtower.l2Seed, jobId);
  }

  /** One job from the lab's request to the settlement transfer. The operator batches it afterwards. */
  async runJob(providerId: ProviderId): Promise<JobRun> {
    const { lab, watchtower } = this.actors;
    const provider = this.actors[providerId];
    const reg = (await this.providers()).get(providerId);
    if (!reg) throw new Error(`${providerId} is not registered: run setup`);
    const providerKem = await this.chain.kemKey(reg.address);
    const towerKem = await this.chain.kemKey(watchtower.account.address);
    if (!providerKem || !towerKem) throw new Error("missing ML-KEM key in the registry");
    const txs: Record<string, TxRef> = {};
    const jobId = newJobId();
    this.log(`job ${jobId} -> ${reg.name}`);

    // Lab: circuits with hidden traps, commitment, sealed posts, payment into escrow.
    const job = await this.quantum.makeJob();
    const escrow = this.escrowOf(jobId);
    const { open, traps } = await openJobPosts({
      ...this.env, jobId, labAddress: lab.account.address, providerId, escrowAccount: bytesToHex(escrow.accountId),
      priceUqor: reg.priceUqor, bondUqor: reg.bondUqor, params: DEFAULT_PARAMS, circuits: job.circuits, traps: job.traps,
      provider: { member: reg.address, encapsulationKey: providerKem }, watchtower: { member: watchtower.account.address, encapsulationKey: towerKem },
    });
    txs.open = await this.post(lab, open, "job.open (circuits sealed, traps committed)");
    let ledger = await this.pendingLedger();
    txs.fund = await this.post(lab, encodeQledgerTx(fundEscrowTx({ ...this.env, lab: lab.l2, nonce: nextNonce(ledger, lab.l2.accountId), escrow: escrow.accountId, price: reg.priceUqor })), `L2: lab pays ${Number(reg.priceUqor) / 1e6} QOR into escrow`);
    txs.traps = await this.post(lab, traps, "job.traps (sealed to the watchtower)");

    // Provider: bond, run, sign, seal.
    ledger = await this.pendingLedger();
    txs.bond = await this.post(provider, encodeQledgerTx(bondEscrowTx({ ...this.env, provider: provider.l2, nonce: nextNonce(ledger, provider.l2.accountId), escrow: escrow.accountId, bond: reg.bondUqor })), `L2: ${providerId} bonds ${Number(reg.bondUqor) / 1e6} QOR`);
    const labKem = await this.chain.kemKey(lab.account.address);
    if (!labKem) throw new Error("lab has no ML-KEM key");
    const result = await answerJob({
      ...this.env, open, providerId, providerAddress: provider.account.address, providerKem: provider.kemSeed, dsa: provider.dsa,
      run: (bundle) => this.quantum.run(providerId, bundle),
      recipients: [{ member: lab.account.address, encapsulationKey: labKem }, { member: watchtower.account.address, encapsulationKey: towerKem }],
    });
    txs.result = await this.post(provider, result.post, `job.result (root ${result.post.resultRoot.slice(0, 10)}…, ML-DSA-87)`);

    // Watchtower: judge from the posts, publish, settle the escrow.
    const judgement = await this.judgeFromInbox(jobId);
    const v = judgement.verdict;
    this.log(`  traps ${v.traps.map((t) => `${(t.rateBps / 100).toFixed(1)}%`).join(" ") || "-"} -> ${v.settlement.toUpperCase()} (${judgement.reason})`);
    txs.verdict = await this.post(watchtower, v, `job.verdict ${v.settlement} (ML-DSA-87)`);
    if (judgement.reveal) txs.reveal = await this.post(watchtower, judgement.reveal, "job.reveal (anyone can re-check)");
    ledger = await this.pendingLedger();
    const settle = settleEscrowTx({
      ...this.env, escrow, nonce: nextNonce(ledger, escrow.accountId), settlement: v.settlement,
      provider: hexToBytes(reg.qledgerAccount), lab: lab.l2.accountId, amount: settlementAmount(reg.priceUqor, reg.bondUqor),
    });
    txs.settlement = await this.post(watchtower, encodeQledgerTx(settle), `L2: escrow -> ${v.settlement === "pay" ? providerId : "lab"} ${Number(settlementAmount(reg.priceUqor, reg.bondUqor)) / 1e6} QOR`);
    return { jobId, providerId, judgement, txs };
  }

  /**
   * The watchtower's view: everything it needs comes from the inbox, its own keys and the provider's
   * registered key. Every post is bound to its role before it is used: job.open to its lab (poster =
   * labAddress), job.traps to that lab, job.result to the registered provider's address. Inbox order
   * picks nothing: conflicting posts from the same role are refused (exact duplicates are harmless).
   */
  async judgeFromInbox(jobId: string): Promise<Judgement> {
    const mine = (await this.posts()).filter((x) => "jobId" in x.post && x.post.jobId === jobId);
    const only = <T extends CoherencePost>(type: T["type"], ok: (x: { post: CoherencePost; poster: string }) => boolean): T => {
      const xs = mine.filter((x) => x.post.type === type && ok(x));
      if (!xs.length) throw new Error(`job ${jobId}: no authenticated ${type} posted yet`);
      if (new Set(xs.map((x) => JSON.stringify(x.post))).size > 1) throw new Error(`job ${jobId}: conflicting ${type} posts from the same author, refusing to judge`);
      return xs[0].post as T;
    };
    const open = only<JobOpenPost>("job.open", (x) => x.post.type === "job.open" && x.poster === x.post.labAddress);
    // audit #8 F6: the escrow must be this job's own account (derived from the watchtower's seed and
    // the job id). Otherwise a lab could announce its own account and keep the provider's bond.
    if (open.escrowAccount !== bytesToHex(this.escrowOf(open.jobId).accountId)) {
      throw new Error(`job ${jobId}: escrow account ${String(open.escrowAccount).slice(0, 16)}… does not belong to this job, refusing to judge`);
    }
    const reg = (await this.providers()).get(open.providerId);
    if (!reg) throw new Error(`unknown provider ${open.providerId}`);
    const traps = only<JobTrapsPost>("job.traps", (x) => x.poster === open.labAddress);
    const result = only<JobResultPost>("job.result", (x) => x.poster === reg.address && x.post.type === "job.result" && x.post.providerId === open.providerId);
    const { watchtower } = this.actors;
    return judgeJob({
      ...this.env, open, traps, result, towerAddress: watchtower.account.address, towerKem: watchtower.kemSeed, towerDsa: watchtower.dsa,
      providerDsaPublicKey: reg.dsaPublicKey,
    });
  }

  /** Post a withdrawal of `amount` uqor from an actor's rollup account to its own qor1 address. */
  async requestWithdrawal(who: Actor, amount: bigint): Promise<TxRef> {
    const ledger = await this.pendingLedger();
    const tx = withdrawTx({ ...this.env, key: who.l2, nonce: nextNonce(ledger, who.l2.accountId), recipient: who.account.address, amount });
    return this.post(who, encodeQledgerTx(tx), `L2: ${who.name} withdraws ${Number(amount) / 1e6} QOR to QoreChain`);
  }

  /** The state after the last batch the chain still holds (rejected batches excluded), and where it ends. */
  async parentLedger(): Promise<{ ledger: QledgerLedger; end: number }> {
    const batches = (await this.chain.batches()).filter((b) => !b.status.includes("reject"));
    const end = batches.reduce((m, b) => Math.max(m, b.inboxEnd ?? 0), 0);
    const ledger = new QledgerLedger();
    executeQledger(this.env, ledger, (await this.chain.inbox()).slice(0, end));
    return { ledger, end };
  }

  async submitBatch(opts: { tamper?: boolean } = {}): Promise<BatchSubmission> {
    const { ledger } = await this.parentLedger();
    const b = await this.chain.submitBatch(this.actors.operator.account, ledger, opts);
    this.log(`  ok  batch ${b.batchIndex}: ${b.entries.length} entries, ${b.withdrawals.length} withdrawal(s)${opts.tamper ? "  WRONG STATE ROOT" : ""}  ${b.tx.explorerUrl}`);
    return b;
  }

  /** The withdrawals a batch committed, recomputed from the inbox (what any reader can do). */
  async batchWithdrawals(batchIndex: number): Promise<QledgerWithdrawal[]> {
    const all = await this.chain.batches();
    const b = all.find((x) => x.batchIndex === batchIndex);
    if (!b || b.inboxStart === undefined || b.inboxEnd === undefined) throw new Error(`batch ${batchIndex}: no inbox range`);
    const entries = await this.chain.inbox();
    const parent = this.ledgerUpTo(entries, all, b.inboxStart);
    return executeQledger(this.env, parent, entries.slice(b.inboxStart, b.inboxEnd)).withdrawals;
  }

  private ledgerUpTo(entries: InboxEntry[], batches: { status: string; inboxStart?: number; inboxEnd?: number }[], start: number): QledgerLedger {
    const l = new QledgerLedger();
    // Only ranges of accepted batches before `start` count (a rejected batch's range is consumed again later).
    const ok = batches.filter((x) => !x.status.includes("reject") && (x.inboxEnd ?? 0) <= start);
    const end = ok.reduce((m, x) => Math.max(m, x.inboxEnd ?? 0), 0);
    if (end !== start) throw new Error(`no accepted batch ends at ${start}`);
    executeQledger(this.env, l, entries.slice(0, end));
    return l;
  }

  /**
   * A5. The settlement watchtower: re-execute every pending batch from the inbox and
   * challenge any whose roots differ. Returns the batches it challenged.
   */
  async watchBatches(): Promise<{ batchIndex: number; tx: TxRef }[]> {
    const out: { batchIndex: number; tx: TxRef }[] = [];
    const batches = await this.chain.batches();
    const entries = await this.chain.inbox();
    for (const b of batches) {
      if (b.status !== "submitted" || b.inboxStart === undefined || b.inboxEnd === undefined) continue;
      const parent = this.ledgerUpTo(entries, batches, b.inboxStart);
      const range = entries.slice(b.inboxStart, b.inboxEnd);
      const accFrom = b.inboxStart === 0 ? EMPTY_INBOX_ACC : qledgerAccumulate({ ...this.env, from: 0n, accFrom: EMPTY_INBOX_ACC, entries: entries.slice(0, b.inboxStart) });
      const { proof, honest } = buildQledgerFraudProof(this.env, parent, accFrom, range);
      const same = bytesToHex(honest.stateRoot) === b.stateRoot.replace(/^0x/, "") && (b.withdrawalsRoot === "" || bytesToHex(honest.withdrawalsRoot) === b.withdrawalsRoot.replace(/^0x/, ""));
      this.log(`  watchtower: batch ${b.batchIndex} re-executed (${range.length} entries): ${same ? "roots match" : `WRONG root …${b.stateRoot.slice(-12)}, honest …${bytesToHex(honest.stateRoot).slice(-12)}`}`);
      if (same) continue;
      const tx = await this.chain.challenge(this.actors.watchtower.account, b.batchIndex, proof);
      this.log(`  ok  challengeBatch ${b.batchIndex}: the chain re-executes it and slashes the bond  ${tx.explorerUrl}`);
      out.push({ batchIndex: b.batchIndex, tx });
    }
    return out;
  }

  /** Pay out every withdrawal of a finalized batch on QoreChain. */
  async executeWithdrawals(batchIndex: number, payer: Actor = this.actors.operator): Promise<TxRef[]> {
    const ws = await this.batchWithdrawals(batchIndex);
    const out: TxRef[] = [];
    for (let i = 0; i < ws.length; i++) {
      const t = await this.chain.withdraw(payer.account, batchIndex, ws, i);
      this.log(`  ok  withdrawal #${ws[i].index}: ${Number(ws[i].amount) / 1e6} QOR to ${ws[i].recipient.slice(0, 14)}…  ${t.explorerUrl}`);
      out.push(t);
    }
    return out;
  }
}
