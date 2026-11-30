// Coherence shared contract. Frozen once green: changing it means a dedicated
// commit that updates docs/interfaces.md, the fixtures and the tests together.
//
// Conventions
// - Hex strings are lowercase, no 0x prefix.
// - Amounts are uqor (1 QOR = 1_000_000 uqor) as decimal strings, never floats.
// - Bitstrings follow Qiskit's order: qubit 0 is the RIGHTMOST character.
// - Hashes are SHA3-256 over UTF-8 bytes of the canonical form given below.

export const PROTOCOL = "coherence/v1" as const;

/** Qiskit measurement counts for one circuit: bitstring -> number of shots. */
export type Counts = Record<string, number>;

/** Parameters fixed for every job in the demo (decision D3). */
export interface JobParams {
  circuitCount: number; // 8
  trapCount: number; // 3
  trapQubits: number; // 12
  shots: number; // 1000
  /** Minimum share of correct shots on EVERY trap, in basis points (3000 = 30 %). */
  thresholdBps: number;
}

export const DEFAULT_PARAMS: JobParams = {
  circuitCount: 8,
  trapCount: 3,
  trapQubits: 12,
  shots: 1000,
  thresholdBps: 3000,
};

/** What the lab keeps secret until the verdict: which circuits are traps and their answers. */
export interface TrapSecret {
  /** Circuit indices that are traps, ascending, each in [0, circuitCount). */
  indices: number[];
  /** Bernstein-Vazirani secret of each trap, same order as `indices`, Qiskit bit order. */
  secrets: string[];
  /** 32 random bytes, hex. */
  salt: string;
}

// ---------------------------------------------------------------------------
// Inbox posts. Every post is UTF-8 JSON `{ "p": "coherence/v1", "type": ..., ... }`
// posted with postRollupData. It does not parse as a qledger tx, so the chain
// treats it as a no-op (qorechain-core x/rdk/qledger/exec.go) and only stores it.
// ---------------------------------------------------------------------------

export interface PostBase {
  p: typeof PROTOCOL;
  type: string;
}

/** A provider joins the market. Posted once. */
export interface ProviderRegisterPost extends PostBase {
  type: "provider.register";
  providerId: string; // slug, e.g. "honest-q"
  name: string;
  /** Provider's qor1 address (its ML-KEM-1024 key is registered on chain for it). */
  address: string;
  /** ML-DSA-87 public key used to sign results, hex. */
  dsaPublicKey: string;
  /** qledger account id (hex) that receives payments. */
  qledgerAccount: string;
  priceUqor: string;
  bondUqor: string;
}

/** The lab opens a job: sealed circuits for the provider + commitment to its traps. */
export interface JobOpenPost extends PostBase {
  type: "job.open";
  jobId: string; // hex of 16 random bytes
  labAddress: string;
  providerId: string;
  /** qledger account id (hex) of this job's escrow, held by the watchtower (D1). */
  escrowAccount: string;
  priceUqor: string;
  bondUqor: string;
  params: JobParams;
  /** trapCommitment(TrapSecret). */
  trapCommitment: string;
  /** sealEnvelope(CircuitBundle) to the provider, hex. */
  circuitsEnvelope: string;
}

/** Plaintext inside JobOpenPost.circuitsEnvelope. */
export interface CircuitBundle {
  jobId: string;
  /** OpenQASM 3 source of each circuit, index i = circuit i. Traps look like the others. */
  circuits: string[];
  shots: number;
}

/** The lab tells the watchtower which circuits are traps (sealed to the watchtower). */
export interface JobTrapsPost extends PostBase {
  type: "job.traps";
  jobId: string;
  /** sealEnvelope(TrapSecret) to the watchtower, hex. */
  trapsEnvelope: string;
}

/** The provider answers. Results are sealed to the lab and the watchtower. */
export interface JobResultPost extends PostBase {
  type: "job.result";
  jobId: string;
  providerId: string;
  /** resultRoot(counts of every circuit). */
  resultRoot: string;
  /** ML-DSA-87 signature over resultMessage(jobId, resultRoot), hex. */
  signature: string;
  /** sealEnvelope(ResultBundle) to [lab, watchtower], hex. */
  resultsEnvelope: string;
}

/** Plaintext inside JobResultPost.resultsEnvelope. */
export interface ResultBundle {
  jobId: string;
  counts: Counts[]; // index i = circuit i
  backend: string; // "aer:fake_torino" | "ibm:ibm_kingston" | "lazy:random"
}

export interface TrapScore {
  index: number;
  hits: number;
  shots: number;
  rateBps: number; // floor(hits * 10000 / shots)
  pass: boolean;
}

/** The watchtower's verdict, signed with its ML-DSA-87 key. */
export interface JobVerdictPost extends PostBase {
  type: "job.verdict";
  jobId: string;
  resultRoot: string;
  thresholdBps: number;
  traps: TrapScore[];
  pass: boolean;
  /** "pay": escrow -> provider (price + bond). "slash": escrow -> lab (price + bond). */
  settlement: "pay" | "slash";
  /** ML-DSA-87 signature over verdictMessage(verdict without signature), hex. */
  signature: string;
}

/** Published after the verdict so that anyone can re-check it. */
export interface JobRevealPost extends PostBase {
  type: "job.reveal";
  jobId: string;
  traps: TrapSecret;
  /** Counts of the trap circuits only, same order as traps.indices. */
  trapCounts: Counts[];
  /** Merkle proof of each trap's counts against resultRoot, same order. */
  proofs: string[][];
}

export type CoherencePost =
  | ProviderRegisterPost
  | JobOpenPost
  | JobTrapsPost
  | JobResultPost
  | JobVerdictPost
  | JobRevealPost;

// ---------------------------------------------------------------------------
// Read model served by apps/api (Dev A) and consumed by apps/web (Dev B).
// ---------------------------------------------------------------------------

export type JobStatus =
  | "open" // job.open posted, escrow funded
  | "running" // provider acknowledged (escrow holds bond)
  | "answered" // job.result posted
  | "verified" // job.verdict posted
  | "settled" // settlement transfer included in a batch
  | "final"; // that batch is finalized (challenge window over)

export interface TxRef {
  hash: string;
  height: number;
  explorerUrl: string;
}

export interface ProviderView {
  providerId: string;
  name: string;
  address: string;
  priceUqor: string;
  bondUqor: string;
  jobsPassed: number;
  jobsSlashed: number;
}

export interface JobView {
  jobId: string;
  providerId: string;
  labAddress: string;
  status: JobStatus;
  priceUqor: string;
  bondUqor: string;
  params: JobParams;
  trapCommitment: string;
  resultRoot?: string;
  backend?: string;
  verdict?: Omit<JobVerdictPost, "p" | "type">;
  reveal?: Omit<JobRevealPost, "p" | "type">;
  /** Batch that carries the settlement transfer, when settled. */
  settlementBatch?: { rollupId: string; batchIndex: number; status: string };
  txs: Partial<Record<"open" | "traps" | "result" | "verdict" | "reveal" | "settlement", TxRef>>;
}

/** GET /api/... (apps/api). The web uses fixtures with the same shapes in QORE_MODE=mock. */
export interface ApiRoutes {
  "GET /api/providers": ProviderView[];
  "GET /api/jobs": JobView[];
  "GET /api/jobs/:jobId": JobView;
  /** A settlement receipt (RDK buildSettlementReceipt output, passed through). */
  "GET /api/receipts/:batchIndex": unknown;
  "GET /api/rollup": { rollupId: string; latestBatch: number; challengeWindowSec: number };
}
