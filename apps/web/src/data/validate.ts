/**
 * Boundary validation of the read model (audit #8).
 *
 * The API and the static snapshot are untrusted input: anyone can post to the rollup inbox,
 * and the read model is built from those posts. A single malformed `job.open` (a price such as
 * "1_000", a missing field, a trap score that is not a number) used to be enough to make a whole
 * page throw while rendering — one post could blank the public ledger for everyone.
 *
 * These guards keep only records that the views can render, without altering them (no
 * normalisation: the values are passed through unchanged, so mock ↔ API parity still holds).
 * A record with a broken *required* field is dropped; a broken *optional* field (verdict,
 * reveal) is dropped from an otherwise sound record.
 */
import type { Counts, JobParams, JobView, ProviderView, TrapScore, TrapSecret, TxRef } from "@coherence/types";

type Rec = Record<string, unknown>;

const JOB_STATUSES = new Set(["open", "running", "answered", "verified", "settled", "final"]);
const TX_KEYS = ["open", "traps", "result", "verdict", "reveal", "settlement"] as const;
const AMOUNT = /^\d+$/;
const HEX = /^[0-9a-f]+$/;
const BITSTRING = /^[01]+$/;

const isRecord = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isNonEmpty = (v: unknown): v is string => isString(v) && v.length > 0;
const isAmount = (v: unknown): v is string => isString(v) && AMOUNT.test(v);
const isHex = (v: unknown, length?: number): v is string =>
  isString(v) && (length === undefined ? HEX.test(v) : v.length === length && HEX.test(v));
const isInt = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const isCounts = (v: unknown): v is Counts =>
  isRecord(v) && Object.entries(v).every(([outcome, n]) => BITSTRING.test(outcome) && isInt(n));

function txRef(value: unknown): TxRef | undefined {
  if (!isRecord(value)) return undefined;
  if (!isString(value.hash) || !isInt(value.height) || !isString(value.explorerUrl)) return undefined;
  return value as unknown as TxRef;
}

function txRefs(value: unknown): JobView["txs"] | undefined {
  if (!isRecord(value)) return undefined;
  const out: JobView["txs"] = {};
  for (const key of TX_KEYS) {
    const raw = value[key];
    if (raw === undefined) continue;
    const ref = txRef(raw);
    if (!ref) return undefined;
    out[key] = ref;
  }
  return out;
}

export function parseParams(value: unknown): JobParams | undefined {
  if (!isRecord(value)) return undefined;
  const { circuitCount, trapCount, trapQubits, shots, thresholdBps } = value;
  if (!isInt(circuitCount, 1) || !isInt(trapCount, 1) || !isInt(trapQubits, 1)) return undefined;
  if (!isInt(shots, 1) || !isInt(thresholdBps, 0, 10_000)) return undefined;
  return value as unknown as JobParams;
}

export function parseTrapScore(value: unknown): TrapScore | undefined {
  if (!isRecord(value)) return undefined;
  const { index, hits, shots, rateBps, pass } = value;
  if (!isInt(index) || !isInt(hits) || !isInt(shots, 1) || hits > shots) return undefined;
  if (!isInt(rateBps, 0, 10_000) || typeof pass !== "boolean") return undefined;
  return value as unknown as TrapScore;
}

export function parseVerdict(value: unknown, jobId: string): JobView["verdict"] | undefined {
  if (!isRecord(value)) return undefined;
  const { resultRoot, thresholdBps, traps, pass, settlement, signature } = value;
  if (value.jobId !== jobId) return undefined;
  if (!isHex(resultRoot)) return undefined;
  if (!isInt(thresholdBps, 0, 10_000) || typeof pass !== "boolean") return undefined;
  if (settlement !== "pay" && settlement !== "slash") return undefined;
  if (!Array.isArray(traps)) return undefined;
  const scores = traps.map(parseTrapScore);
  if (scores.some((score) => score === undefined)) return undefined;
  if (!isHex(signature)) return undefined;
  return value as unknown as JobView["verdict"];
}

function parseTraps(value: unknown): TrapSecret | undefined {
  if (!isRecord(value)) return undefined;
  const { indices, secrets, salt } = value;
  if (!Array.isArray(indices) || !indices.every((i) => isInt(i))) return undefined;
  if (!Array.isArray(secrets) || !secrets.every((s) => isString(s) && BITSTRING.test(s))) return undefined;
  if (indices.length !== secrets.length || !isHex(salt)) return undefined;
  return value as unknown as TrapSecret;
}

export function parseReveal(value: unknown, jobId: string): JobView["reveal"] | undefined {
  if (!isRecord(value)) return undefined;
  const traps = parseTraps(value.traps);
  if (value.jobId !== jobId || !traps) return undefined;
  const { trapCounts, proofs } = value;
  if (!Array.isArray(trapCounts) || !trapCounts.every(isCounts)) return undefined;
  if (!Array.isArray(proofs) || !proofs.every((proof) => Array.isArray(proof) && proof.every((h) => isHex(h)))) return undefined;
  if (trapCounts.length !== traps.indices.length || proofs.length !== traps.indices.length) return undefined;
  return value as unknown as JobView["reveal"];
}

/** A renderable job, or undefined if a required field is malformed. */
export function parseJob(value: unknown): JobView | undefined {
  if (!isRecord(value)) return undefined;
  const { jobId, providerId, labAddress, status, priceUqor, bondUqor, trapCommitment } = value;
  if (!isHex(jobId, 32) || !isNonEmpty(providerId) || !isNonEmpty(labAddress)) return undefined;
  if (!isString(status) || !JOB_STATUSES.has(status)) return undefined;
  if (!isAmount(priceUqor) || !isAmount(bondUqor)) return undefined;
  const params = parseParams(value.params);
  const txs = txRefs(value.txs);
  if (!params || !txs || !isHex(trapCommitment)) return undefined;
  if (value.resultRoot !== undefined && !isHex(value.resultRoot)) return undefined;
  if (value.backend !== undefined && !isString(value.backend)) return undefined;
  const job = { ...value } as unknown as JobView;
  const verdict = parseVerdict(value.verdict, jobId);
  const reveal = parseReveal(value.reveal, jobId);
  if (verdict === undefined) delete job.verdict;
  if (reveal === undefined) delete job.reveal;
  if (value.settlementBatch !== undefined) {
    const batch = value.settlementBatch;
    const ok = isRecord(batch) && isString(batch.rollupId) && isInt(batch.batchIndex) && isString(batch.status);
    if (ok) job.settlementBatch = value.settlementBatch as JobView["settlementBatch"];
    else delete job.settlementBatch;
  }
  return job;
}

export function parseProvider(value: unknown): ProviderView | undefined {
  if (!isRecord(value)) return undefined;
  const { providerId, name, address, priceUqor, bondUqor, jobsPassed, jobsSlashed } = value;
  if (!isNonEmpty(providerId) || !isString(name) || !isNonEmpty(address)) return undefined;
  if (!isAmount(priceUqor) || !isAmount(bondUqor)) return undefined;
  if (!isInt(jobsPassed) || !isInt(jobsSlashed)) return undefined;
  return value as unknown as ProviderView;
}

export function parseJobs(value: unknown): JobView[] {
  if (!Array.isArray(value)) throw new Error("the read model returned no job list");
  return value.map(parseJob).filter((job): job is JobView => job !== undefined);
}

export function parseProviders(value: unknown): ProviderView[] {
  if (!Array.isArray(value)) throw new Error("the read model returned no provider list");
  return value.map(parseProvider).filter((provider): provider is ProviderView => provider !== undefined);
}
