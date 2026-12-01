// Lab live: a visitor of the web Lab plays the lab and sends a REAL job on the testnet.
// Local demo only (see server.ts): off unless COHERENCE_LAB_LIVE=1 and COHERENCE_LAB_TOKEN are set,
// one job at a time, a cap on the number of jobs. The team's testnet keys sign; nothing else changes:
// the job goes through the same Coherence.runJob as the CLI (sealed circuits, Qiskit, ML-DSA
// signatures, the watchtower's verdict, the escrow), then a batch.
//
// Modes:
//   honest-q  Honest Q runs the 8 circuits (Qiskit Aer, FakeTorino noise)
//   lazy-q    Lazy Q returns random bits
//   cheat     "Try to cheat": Lazy Q runs only the 3 circuits the visitor picks and invents the rest.
//             It is paid only if those 3 are exactly the hidden traps (1 chance in 56).
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { TxRef } from "@coherence/chain";
import type { Coherence, ProviderId, Quantum } from "./coherence.ts";

export type LabMode = "honest-q" | "lazy-q" | "cheat";

export interface LabRequest {
  mode: LabMode;
  /** cheat only: the circuit indices (0..7) the provider really runs, exactly 3. */
  execute?: number[];
}

export interface LabStep {
  at: string;
  label: string;
  tx?: TxRef;
}

export interface LabRun {
  runId: string;
  mode: LabMode;
  provider: ProviderId;
  execute?: number[];
  status: "running" | "done" | "failed";
  startedAt: string;
  finishedAt?: string;
  steps: LabStep[];
  jobId?: string;
  /** After the verdict: what the watchtower decided, and where the traps were (revealed on chain). */
  outcome?: {
    settlement: "pay" | "slash";
    reason: string;
    trapHits: number[];
    trapIndices?: number[];
    /** cheat: the traps the visitor did not run. */
    missedTraps?: number[];
  };
  batchIndex?: number;
  error?: string;
}

/**
 * Who may send a live job: a request from this machine (loopback), with the token, and, when a browser
 * sent it, from a page opened on localhost. The web's dev server listens on the network and proxies
 * /api from localhost, so the loopback check alone would let a browser on the same Wi-Fi through;
 * its page origin (the LAN address) is what gives it away.
 */
export function labRequestAllowed(req: { remoteAddress?: string; origin?: string; token?: string | string[] }, expected: string): { ok: boolean; why?: string } {
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.remoteAddress ?? "")) return { ok: false, why: "not from this machine" };
  if (req.origin !== undefined && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(req.origin)) return { ok: false, why: "page not opened on localhost" };
  const a = Buffer.from(typeof req.token === "string" ? req.token : "");
  const b = Buffer.from(expected);
  if (expected.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, why: "token" };
  return { ok: true };
}

export class LabBusy extends Error {}
export class LabLimit extends Error {}
export class LabBadRequest extends Error {}

/** A provider that runs only some circuits for real (Honest Q's simulator) and makes up the others (random bits). */
export function cheatingQuantum(base: Quantum, execute: number[]): Quantum {
  return {
    makeJob: () => base.makeJob(),
    run: async (_provider, bundle) => {
      const real = await base.run("honest-q", { ...bundle, circuits: bundle.circuits });
      const fake = await base.run("lazy-q", bundle);
      return {
        counts: bundle.circuits.map((_, i) => (execute.includes(i) ? real.counts[i] : fake.counts[i])),
        backend: `${real.backend} on ${execute.length} of ${bundle.circuits.length} circuits, the rest made up`,
      };
    },
  };
}

export function parseLabRequest(body: unknown, circuitCount = 8): LabRequest {
  const b = body as { mode?: unknown; execute?: unknown };
  if (b?.mode !== "honest-q" && b?.mode !== "lazy-q" && b?.mode !== "cheat") throw new LabBadRequest("mode must be honest-q, lazy-q or cheat");
  if (b.mode !== "cheat") return { mode: b.mode };
  const e = b.execute;
  if (!Array.isArray(e) || e.length !== 3 || new Set(e).size !== 3 || !e.every((x) => Number.isInteger(x) && x >= 0 && x < circuitCount)) {
    throw new LabBadRequest(`cheat: execute must be 3 distinct circuit indices in 0..${circuitCount - 1}`);
  }
  return { mode: "cheat", execute: [...e].sort((x, y) => x - y) };
}

export interface LabOptions {
  /** A Coherence wired to the chain, for this run's quantum backend. */
  open: (quantum: Quantum) => Promise<Coherence>;
  quantum: Quantum;
  /** Jobs allowed in total, across restarts (with `used` and `persist`). */
  maxJobs: number;
  /** Jobs already used (from a previous run of the server). */
  used?: number;
  /** Store the new count after each job starts. */
  persist?: (used: number) => void;
  /** Submit a batch after the job (needs the operator's bond). */
  batch?: boolean;
  /** Called with every step (logs, tx index...). */
  onStep?: (run: LabRun, step: LabStep) => void;
}

export class Lab {
  private runs = new Map<string, LabRun>();
  private busy = false;
  private started: number;
  readonly opts: LabOptions;

  constructor(opts: LabOptions) {
    this.opts = opts;
    this.started = opts.used ?? 0;
  }

  status() {
    return { enabled: true, busy: this.busy, jobsLeft: Math.max(0, this.opts.maxJobs - this.started) };
  }

  get(runId: string): LabRun | undefined {
    return this.runs.get(runId);
  }

  /** Starts a run and returns at once; follow it with get(runId). */
  start(req: LabRequest): LabRun {
    if (this.busy) throw new LabBusy("a job is already running: one at a time");
    if (this.started >= this.opts.maxJobs) throw new LabLimit(`the live lab is capped at ${this.opts.maxJobs} jobs`);
    this.busy = true;
    this.started++;
    this.opts.persist?.(this.started);
    const run: LabRun = {
      runId: randomBytes(8).toString("hex"), mode: req.mode, provider: req.mode === "honest-q" ? "honest-q" : "lazy-q",
      execute: req.execute, status: "running", startedAt: new Date().toISOString(), steps: [],
    };
    this.runs.set(run.runId, run);
    void this.execute(run).finally(() => { this.busy = false; });
    return run;
  }

  private step(run: LabRun, label: string, tx?: TxRef) {
    const s: LabStep = { at: new Date().toISOString(), label, ...(tx ? { tx } : {}) };
    run.steps.push(s);
    this.opts.onStep?.(run, s);
  }

  private async execute(run: LabRun) {
    try {
      const quantum = run.mode === "cheat" ? cheatingQuantum(this.opts.quantum, run.execute!) : this.opts.quantum;
      const c = await this.opts.open(quantum);
      c.onStep = (what, tx) => this.step(run, what, tx);
      await this.topUp(c, run);
      const r = await c.runJob(run.provider);
      run.jobId = r.jobId;
      const v = r.judgement.verdict;
      const indices = r.judgement.reveal?.traps.indices;
      run.outcome = {
        settlement: v.settlement, reason: r.judgement.reason, trapHits: v.traps.map((t) => t.hits),
        ...(indices ? { trapIndices: indices } : {}),
        ...(indices && run.execute ? { missedTraps: indices.filter((i) => !run.execute!.includes(i)) } : {}),
      };
      if (this.opts.batch) {
        const b = await c.submitBatch();
        run.batchIndex = b.batchIndex;
        this.step(run, `batch ${b.batchIndex} submitted (ML-DSA-87 anchor); final after the 1 h challenge window`, b.tx);
      }
      run.status = "done";
    } catch (e) {
      run.status = "failed";
      run.error = (e as Error).message.slice(0, 500);
    } finally {
      run.finishedAt = new Date().toISOString();
    }
  }

  /** The lab must hold the price and the provider its bond on L2: deposit what is missing from L1. */
  private async topUp(c: Coherence, run: LabRun) {
    const reg = (await c.providers()).get(run.provider);
    if (!reg) throw new Error(`${run.provider} is not registered on this rollup`);
    const ledger = await c.pendingLedger();
    const needs: [keyof Coherence["actors"], bigint][] = [["lab", BigInt(reg.priceUqor)], [run.provider, BigInt(reg.bondUqor)]];
    for (const [who, need] of needs) {
      const a = c.actors[who];
      const have = ledger.get(a.l2.accountId).balance;
      if (have >= need) continue;
      const amount = need * 2n - have;
      if ((await c.chain.balance(a.account.address)) < amount + 1_000_000n) throw new Error(`${who} needs ${Number(amount) / 1e6} QOR on QoreChain to deposit`);
      const tx = await c.chain.deposit(a.account, a.l2.accountId, amount);
      this.step(run, `deposit ${Number(amount) / 1e6} QOR into the rollup for ${who}`, tx);
    }
  }
}
