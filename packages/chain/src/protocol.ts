// The Coherence job protocol, one pure step per actor (docs/interfaces.md):
//   lab        openJobPosts -> job.open (trap commitment, circuits sealed to the provider)
//                              job.traps (trap secret sealed to the watchtower)
//   provider   answerJob    -> job.result (resultRoot signed ML-DSA-87, counts sealed to lab + watchtower)
//   watchtower judgeJob     -> job.verdict (signed ML-DSA-87: pay or slash) + job.reveal (anyone re-checks)
// The chain client posts them; the escrow transactions (escrow.ts) move the money.
import { randomBytes } from "node:crypto";
import { PROTOCOL } from "@coherence/types";
import type {
  CircuitBundle, Counts, JobOpenPost, JobParams, JobResultPost, JobRevealPost, JobTrapsPost, JobVerdictPost,
  ResultBundle, TrapScore, TrapSecret,
} from "@coherence/types";
import { countsProblem, merkleProof, paramsProblem, resultMessage, resultRoot, scoreTraps, trapCommitment, verdictMessage } from "@coherence/verdict";
import { sealJson, openJson } from "./seal.ts";
import type { Recipient } from "./seal.ts";
import { signDsa, verifyDsa } from "./keys.ts";
import type { DsaKeypair } from "./keys.ts";

interface Where {
  chainId: string;
  rollupId: string;
}

export const newJobId = () => randomBytes(16).toString("hex");
export const newSalt = () => randomBytes(32).toString("hex");

function checkJobShape(params: JobParams, circuits: string[], t: TrapSecret) {
  if (circuits.length !== params.circuitCount) throw new Error(`${circuits.length} circuits, the job takes ${params.circuitCount}`);
  checkTraps(params, t);
}

/** Parameters and trap secrets a watchtower can score; throws otherwise. */
function checkTraps(params: JobParams, t: TrapSecret) {
  const p = paramsProblem(params?.shots, params?.thresholdBps);
  if (p) throw new Error(p);
  const posInt = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
  if (!posInt(params.circuitCount) || !posInt(params.trapCount) || !posInt(params.trapQubits)) throw new Error("malformed job parameters");
  if (!t || !Array.isArray(t.indices) || !Array.isArray(t.secrets) || typeof t.salt !== "string") throw new Error("malformed traps");
  if (t.indices.length !== params.trapCount || t.secrets.length !== params.trapCount) throw new Error(`the job takes ${params.trapCount} traps, one secret each`);
  const sorted = t.indices.every((v, i) => Number.isInteger(v) && v >= 0 && v < params.circuitCount && (i === 0 || v > t.indices[i - 1]));
  if (!sorted) throw new Error("trap indices must be ascending, distinct and in range");
  const bits = new RegExp(`^[01]{${params.trapQubits}}$`);
  if (!t.secrets.every((s) => typeof s === "string" && bits.test(s))) throw new Error(`each trap secret is ${params.trapQubits} bits`);
  if (!/^[0-9a-f]{64}$/.test(t.salt)) throw new Error("salt is 32 bytes of lowercase hex");
}

/** The lab's two posts. Nothing in them reveals which circuits are traps. */
export async function openJobPosts(i: Where & {
  jobId: string;
  labAddress: string;
  providerId: string;
  escrowAccount: string;
  priceUqor: string;
  bondUqor: string;
  params: JobParams;
  circuits: string[];
  traps: TrapSecret;
  provider: Recipient;
  watchtower: Recipient;
}): Promise<{ open: JobOpenPost; traps: JobTrapsPost }> {
  checkJobShape(i.params, i.circuits, i.traps);
  const bundle: CircuitBundle = { jobId: i.jobId, circuits: i.circuits, shots: i.params.shots };
  const open: JobOpenPost = {
    p: PROTOCOL, type: "job.open", jobId: i.jobId, labAddress: i.labAddress, providerId: i.providerId, escrowAccount: i.escrowAccount,
    priceUqor: i.priceUqor, bondUqor: i.bondUqor, params: i.params, trapCommitment: trapCommitment(i.traps),
    circuitsEnvelope: await sealJson(bundle, { ...i, recipients: [i.provider] }),
  };
  const traps: JobTrapsPost = {
    p: PROTOCOL, type: "job.traps", jobId: i.jobId, trapsEnvelope: await sealJson(i.traps, { ...i, recipients: [i.watchtower] }),
  };
  return { open, traps };
}

/** The provider opens the circuits, runs them (`run`), signs the root and seals the counts. */
export async function answerJob(i: Where & {
  open: JobOpenPost;
  providerId: string;
  providerAddress: string;
  providerKem: Uint8Array | string;
  dsa: DsaKeypair;
  run: (bundle: CircuitBundle) => Promise<{ counts: Counts[]; backend: string }>;
  recipients: Recipient[];
}): Promise<{ post: JobResultPost; bundle: ResultBundle }> {
  const circuits = await openJson<CircuitBundle>(i.open.circuitsEnvelope, { ...i, member: i.providerAddress, decapsulationKey: i.providerKem });
  const { counts, backend } = await i.run(circuits);
  const root = resultRoot(counts);
  const bundle: ResultBundle = { jobId: i.open.jobId, counts, backend };
  const post: JobResultPost = {
    p: PROTOCOL, type: "job.result", jobId: i.open.jobId, providerId: i.providerId, resultRoot: root,
    signature: signDsa(resultMessage(i.open.jobId, root), i.dsa.secretKey),
    resultsEnvelope: await sealJson(bundle, { ...i, recipients: i.recipients }),
  };
  return { post, bundle };
}

export type JudgeReason = "ok" | "traps" | "signature" | "root" | "counts" | "lab-commitment" | "lab-traps";

export interface Judgement {
  verdict: JobVerdictPost;
  /** Only when the traps were scored: what makes the verdict re-checkable by anyone. */
  reveal?: JobRevealPost;
  reason: JudgeReason;
  /** Opened results, for the watchtower's own records. */
  bundle?: ResultBundle;
}

function signVerdict(v: Omit<JobVerdictPost, "signature">, dsa: DsaKeypair): JobVerdictPost {
  return { ...v, signature: signDsa(verdictMessage(v as unknown as Record<string, unknown>), dsa.secretKey) };
}

export function verifyVerdict(v: JobVerdictPost, watchtowerPublicKey: Uint8Array | string): boolean {
  return verifyDsa(v.signature, verdictMessage(v as unknown as Record<string, unknown>), watchtowerPublicKey);
}

/**
 * The watchtower's decision, in this order:
 * 1. the lab's traps must open, match its commitment and be scorable (valid parameters, one
 *    in-range index and one trapQubits-bit secret per trap), otherwise the provider is paid
 *    (a lab cannot frame it): "lab-commitment" / "lab-traps";
 * 2. the result must be signed by the provider's registered ML-DSA-87 key: "signature";
 * 3. the sealed results must open and every circuit's counts must be valid (non-negative
 *    integers on trapQubits-bit outcomes, at most `shots` in total): "counts";
 * 4. the sealed counts must hash to the signed root: "root";
 * 5. every trap must reach the threshold: "traps" (or "ok").
 */
export async function judgeJob(i: Where & {
  open: JobOpenPost;
  traps: JobTrapsPost;
  result: JobResultPost;
  towerAddress: string;
  towerKem: Uint8Array | string;
  towerDsa: DsaKeypair;
  providerDsaPublicKey: Uint8Array | string;
}): Promise<Judgement> {
  const { open, result } = i;
  const base = { p: PROTOCOL, type: "job.verdict" as const, jobId: open.jobId, resultRoot: result.resultRoot, thresholdBps: open.params.thresholdBps };
  const decide = (reason: JudgeReason, settlement: "pay" | "slash", traps: TrapScore[] = []): Judgement => ({
    reason, verdict: signVerdict({ ...base, traps, pass: settlement === "pay", settlement }, i.towerDsa),
  });
  const open_ = <T>(hex: string) => openJson<T>(hex, { ...i, member: i.towerAddress, decapsulationKey: i.towerKem });

  let secret: TrapSecret;
  try {
    secret = await open_<TrapSecret>(i.traps.trapsEnvelope);
    if (trapCommitment(secret) !== open.trapCommitment) return decide("lab-commitment", "pay");
  } catch {
    return decide("lab-commitment", "pay");
  }
  try {
    checkTraps(open.params, secret);
  } catch {
    return decide("lab-traps", "pay");
  }
  if (result.jobId !== open.jobId || !verifyDsa(result.signature, resultMessage(open.jobId, result.resultRoot), i.providerDsaPublicKey)) {
    return decide("signature", "slash");
  }
  let bundle: ResultBundle;
  try {
    bundle = await open_<ResultBundle>(result.resultsEnvelope);
  } catch {
    return decide("counts", "slash");
  }
  if (!Array.isArray(bundle?.counts) || bundle.counts.some((c) => countsProblem(c, open.params.shots, open.params.trapQubits))) {
    return decide("counts", "slash");
  }
  if (bundle.counts.length !== open.params.circuitCount || resultRoot(bundle.counts) !== result.resultRoot) return decide("root", "slash");

  const trapCounts = secret.indices.map((idx) => bundle.counts[idx]);
  let score;
  try {
    score = scoreTraps(secret, trapCounts, open.params.shots, open.params.thresholdBps);
  } catch {
    return { ...decide("counts", "slash"), bundle };
  }
  const settlement = score.pass ? "pay" : "slash";
  const verdict = signVerdict({ ...base, traps: score.traps, pass: score.pass, settlement }, i.towerDsa);
  const reveal: JobRevealPost = {
    p: PROTOCOL, type: "job.reveal", jobId: open.jobId, traps: secret, trapCounts,
    proofs: secret.indices.map((idx) => merkleProof(bundle.counts, idx)),
  };
  return { verdict, reveal, reason: score.pass ? "ok" : "traps", bundle };
}
