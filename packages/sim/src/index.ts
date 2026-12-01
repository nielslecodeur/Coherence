// A Coherence job, simulated in the browser. Everything is the real thing except the chain:
//   - the circuits and traps are sealed with ML-KEM-1024 (RDK QoreSeal envelopes) and opened again;
//   - the provider signs its result root with ML-DSA-87, the watchtower signs its verdict with ML-DSA-87;
//   - scoring, Merkle proofs and the re-check are @coherence/verdict, the watchtower's own code;
//   - Honest Q's answers are re-drawn from its real Qiskit run (IBM Torino noise model, FakeTorino),
//     Lazy Q answers random bits, "try to cheat" runs only the 3 circuits the visitor picks.
// Nothing is posted: no transaction, no account, no key leaves the page.
import { hexToBech32, kemKeypairFromSeed, openEnvelope, sealEnvelope } from "@qorechain/rdk";
import { ml_dsa87 } from "@noble/post-quantum/ml-dsa.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { sha3_256 } from "@noble/hashes/sha3.js";
import { merkleProof, recheck, resultMessage, resultRoot, scoreTraps, trapCommitment, verdictMessage } from "@coherence/verdict";
import { DEFAULT_PARAMS, PROTOCOL } from "@coherence/types";
import type { Counts, TrapSecret } from "@coherence/types";
import honestRun from "@coherence/types/fixtures/runs/honest-q.json" with { type: "json" };

export type SimMode = "honest-q" | "lazy-q" | "cheat";

export interface SimStep {
  /** Who acts: lab, provider, watchtower, you (the browser re-check), escrow. */
  actor: "lab" | "provider" | "watchtower" | "escrow" | "you";
  label: string;
  /** What it produced, e.g. "ML-KEM-1024 envelope · 9,812 bytes · 3f2a9c…". */
  detail: string;
}

export interface SimRun {
  mode: SimMode;
  execute?: number[];
  jobId: string;
  steps: SimStep[];
  outcome: {
    settlement: "pay" | "slash";
    reason: string;
    trapHits: number[];
    trapIndices: number[];
    missedTraps?: number[];
    recheckOk: boolean;
  };
}

export interface SimOptions {
  mode: SimMode;
  /** cheat only: the 3 circuit indices (0..7) really run. */
  execute?: number[];
  /** Randomness, injectable for tests. Defaults to crypto.getRandomValues. */
  randomBytes?: (n: number) => Uint8Array;
  /** Called after each step, to animate the page. */
  onStep?: (step: SimStep) => void | Promise<void>;
}

interface Run { circuits: string[]; traps: TrapSecret; counts: Counts[]; shots: number; backend: string }
const RUN = honestRun as unknown as Run;
const W = { chainId: "qorechain-diana", rollupId: "coherence-sim" };
const BITS = 12;

const cryptoBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const short = (b: Uint8Array | string) => `${(typeof b === "string" ? b : bytesToHex(b)).slice(0, 10)}…`;
const kb = (n: number) => `${n.toLocaleString("en-US")} bytes`;

/** A uniform float in [0, 1) from the random source. */
function uniform(rand: (n: number) => Uint8Array): () => number {
  return () => {
    const b = rand(4);
    return (((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0) / 2 ** 32;
  };
}

/** `shots` draws from a measured distribution (the real Qiskit counts of one circuit). */
export function resample(counts: Counts, shots: number, u: () => number): Counts {
  const keys = Object.keys(counts);
  const cum: number[] = [];
  let total = 0;
  for (const k of keys) { total += counts[k]; cum.push(total); }
  const out: Counts = {};
  for (let s = 0; s < shots; s++) {
    const x = u() * total;
    let lo = 0;
    let hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1; }
    out[keys[lo]] = (out[keys[lo]] ?? 0) + 1;
  }
  return out;
}

/** `shots` random 12-bit answers: what a provider that never ran the circuit returns. */
export function randomCounts(shots: number, u: () => number): Counts {
  const out: Counts = {};
  for (let s = 0; s < shots; s++) {
    const k = Math.floor(u() * 2 ** BITS).toString(2).padStart(BITS, "0");
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

export function validExecute(execute: unknown): execute is number[] {
  return Array.isArray(execute) && execute.length === 3 && new Set(execute).size === 3 &&
    execute.every((x) => Number.isInteger(x) && x >= 0 && x < DEFAULT_PARAMS.circuitCount);
}

export async function simulateJob(opts: SimOptions): Promise<SimRun> {
  const rand = opts.randomBytes ?? cryptoBytes;
  const u = uniform(rand);
  if (opts.mode === "cheat" && !validExecute(opts.execute)) throw new Error("try to cheat: pick exactly 3 different circuits");
  const execute = opts.mode === "cheat" ? [...opts.execute!].sort((a, b) => a - b) : undefined;
  const steps: SimStep[] = [];
  const step = async (s: SimStep) => { steps.push(s); await opts.onStep?.(s); };
  const shots = DEFAULT_PARAMS.shots;

  // Actors: fresh keys for this page only.
  const addr = () => hexToBech32(bytesToHex(rand(20)), "qor");
  const providerAddr = addr();
  const towerAddr = addr();
  const providerKem = kemKeypairFromSeed(rand(64));
  const towerKem = kemKeypairFromSeed(rand(64));
  const providerDsa = ml_dsa87.keygen(rand(32));
  const towerDsa = ml_dsa87.keygen(rand(32));

  // 1. The lab shuffles the 8 circuits (the traps land somewhere new) and commits to the traps.
  const order = Array.from({ length: RUN.circuits.length }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(u() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const circuits = order.map((i) => RUN.circuits[i]);
  const trapPairs = RUN.traps.indices.map((orig, k) => ({ at: order.indexOf(orig), secret: RUN.traps.secrets[k] })).sort((a, b) => a.at - b.at);
  const traps: TrapSecret = { indices: trapPairs.map((t) => t.at), secrets: trapPairs.map((t) => t.secret), salt: bytesToHex(rand(32)) };
  const commitment = trapCommitment(traps);
  const jobId = bytesToHex(rand(16));
  await step({ actor: "lab", label: "Hides 3 traps among 8 circuits and commits to them", detail: `trap commitment (SHA3-256) ${short(commitment)} · the traps stay secret` });

  // 2. Seal: circuits for the provider, traps for the watchtower (real ML-KEM-1024).
  const circuitsEnvelope = sealEnvelope({ ...W, epoch: 0, recipients: [{ member: providerAddr, encapsulationKey: providerKem.publicKey }], plaintext: utf8ToBytes(JSON.stringify({ jobId, circuits, shots })) });
  await step({ actor: "lab", label: "Seals the circuits for the provider", detail: `ML-KEM-1024 envelope · ${kb(circuitsEnvelope.length)} · sha3 ${short(sha3_256(circuitsEnvelope))}` });
  const trapsEnvelope = sealEnvelope({ ...W, epoch: 0, recipients: [{ member: towerAddr, encapsulationKey: towerKem.publicKey }], plaintext: utf8ToBytes(JSON.stringify(traps)) });
  await step({ actor: "lab", label: "Seals the traps for the watchtower only", detail: `ML-KEM-1024 envelope · ${kb(trapsEnvelope.length)} · sha3 ${short(sha3_256(trapsEnvelope))}` });
  await step({ actor: "escrow", label: "Lab pays the price, the provider posts its bond", detail: "escrow 5 QOR + 5 QOR · simulated, nothing is sent" });

  // 3. The provider opens its circuits and answers.
  const opened = JSON.parse(new TextDecoder().decode(openEnvelope({ ...W, envelope: circuitsEnvelope, member: providerAddr, decapsulationKey: providerKem.secretKey }))) as { circuits: string[] };
  const ran = (i: number) => resample(RUN.counts[order[i]], shots, u);
  const counts: Counts[] = opened.circuits.map((_, i) =>
    opts.mode === "honest-q" ? ran(i) : opts.mode === "lazy-q" ? randomCounts(shots, u) : execute!.includes(i) ? ran(i) : randomCounts(shots, u));
  const how = opts.mode === "honest-q" ? "runs the 8 circuits (shots re-drawn from its real Qiskit run, IBM Torino noise)"
    : opts.mode === "lazy-q" ? "returns random bits for all 8 circuits"
    : `runs C${execute!.join(", C")} for real and makes up the other 5`;
  await step({ actor: "provider", label: `Opens the circuits and ${how}`, detail: `${opened.circuits.length} circuits × ${shots.toLocaleString("en-US")} shots` });
  const root = resultRoot(counts);
  const resultSig = ml_dsa87.sign(resultMessage(jobId, root), providerDsa.secretKey);
  await step({ actor: "provider", label: "Signs the Merkle root of all its results", detail: `root ${short(root)} · ML-DSA-87 signature ${kb(resultSig.length)}` });

  // 4. The watchtower: opens the traps, checks the commitment and the signature, scores, signs.
  const openedTraps = JSON.parse(new TextDecoder().decode(openEnvelope({ ...W, envelope: trapsEnvelope, member: towerAddr, decapsulationKey: towerKem.secretKey }))) as TrapSecret;
  const commitOk = trapCommitment(openedTraps) === commitment;
  const sigOk = ml_dsa87.verify(resultSig, resultMessage(jobId, root), providerDsa.publicKey);
  await step({ actor: "watchtower", label: "Opens the traps and checks the provider", detail: `commitment ${commitOk ? "matches" : "DOES NOT match"} · provider signature ${sigOk ? "valid" : "INVALID"}` });
  const trapCounts = openedTraps.indices.map((i) => counts[i]);
  const score = scoreTraps(openedTraps, trapCounts, shots, DEFAULT_PARAMS.thresholdBps);
  const settlement: "pay" | "slash" = score.pass ? "pay" : "slash";
  const verdict = { p: PROTOCOL, type: "job.verdict" as const, jobId, resultRoot: root, thresholdBps: DEFAULT_PARAMS.thresholdBps, traps: score.traps, pass: score.pass, settlement };
  const verdictSig = ml_dsa87.sign(verdictMessage(verdict as unknown as Record<string, unknown>), towerDsa.secretKey);
  await step({
    actor: "watchtower",
    label: `Scores the traps: ${settlement === "pay" ? "PAY" : "SLASH"}`,
    detail: `${score.traps.map((t) => `C${t.index} ${t.hits}/${t.shots}`).join(" · ")} (needs ${DEFAULT_PARAMS.thresholdBps / 100} % on each) · verdict signed ML-DSA-87`,
  });
  const reveal = { traps: openedTraps, trapCounts, proofs: openedTraps.indices.map((i) => merkleProof(counts, i)) };
  await step({ actor: "watchtower", label: "Reveals the traps with Merkle proofs", detail: `traps were C${openedTraps.indices.join(", C")} · proofs against the signed root` });
  await step({ actor: "escrow", label: settlement === "pay" ? "Escrow pays the provider: price + bond" : "Escrow pays the lab: price + the provider's bond", detail: "10 QOR · simulated, nothing is sent" });

  // 5. Anyone re-checks from the public data only.
  const check = recheck({ trapCommitment: commitment, resultRoot: root, shots, verdict, reveal });
  const towerOk = ml_dsa87.verify(verdictSig, verdictMessage(verdict as unknown as Record<string, unknown>), towerDsa.publicKey);
  await step({ actor: "you", label: "Your browser re-checks the verdict", detail: `${check.ok ? "commitment, Merkle proofs and scores reproduced" : `mismatch: ${check.reasons.join(", ")}`} · watchtower signature ${towerOk ? "valid" : "INVALID"}` });

  const missedTraps = execute ? openedTraps.indices.filter((i) => !execute.includes(i)) : undefined;
  const reason = opts.mode === "cheat"
    ? (missedTraps!.length === 1 ? `You skipped trap C${missedTraps![0]}: its answers were made up, so it fell below the threshold.`
      : missedTraps!.length > 1 ? `You skipped traps C${missedTraps!.join(", C")}: their answers were made up, so they fell below the threshold.`
      : "Lucky: your 3 circuits were exactly the 3 traps (1 chance in 56).")
    : opts.mode === "honest-q" ? "Every trap is well above the threshold: the work was done." : "Random answers almost never hit a 12-bit trap answer.";
  return {
    mode: opts.mode, ...(execute ? { execute } : {}), jobId, steps,
    outcome: { settlement, reason, trapHits: score.traps.map((t) => t.hits), trapIndices: openedTraps.indices, ...(missedTraps ? { missedTraps } : {}), recheckOk: check.ok && towerOk && commitOk && sigOk },
  };
}
