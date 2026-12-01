import { DEFAULT_PARAMS, type Counts, type JobStatus, type JobView, type TrapSecret, type TxRef } from "@coherence/types";
import { merkleProof, resultRoot, scoreTraps, trapCommitment } from "@coherence/verdict";

export interface RunFixture {
  provider: string;
  backend: string;
  shots: number;
  traps: TrapSecret;
  counts: Counts[];
}

export function parseRunFixture(value: unknown): RunFixture {
  if (!value || typeof value !== "object") throw new Error("Invalid run fixture");
  const run = value as RunFixture;
  if (
    typeof run.provider !== "string" ||
    typeof run.backend !== "string" ||
    !Number.isSafeInteger(run.shots) ||
    !run.traps ||
    !Array.isArray(run.traps.indices) ||
    !Array.isArray(run.traps.secrets) ||
    typeof run.traps.salt !== "string" ||
    !Array.isArray(run.counts) ||
    !run.counts.every((counts) => counts && typeof counts === "object" &&
      Object.values(counts).every((count) => Number.isSafeInteger(count) && count >= 0))
  ) {
    throw new Error("Invalid run fixture");
  }
  return run;
}

export interface JobMeta {
  jobId: string;
  status: JobStatus;
  final: boolean;
  batchIndex?: number;
}

const MOCK_ROLLUP_ID = "mock-qledger-v1";

function mockTx(hash: string, height: number): TxRef {
  return { hash: `mock-${hash}`, height, explorerUrl: "" };
}

/** Derive every cryptographic read-model field from a real run; never hand-write a verdict. */
export function deriveJob(run: RunFixture, meta: JobMeta): JobView {
  if (run.shots !== DEFAULT_PARAMS.shots || run.counts.length !== DEFAULT_PARAMS.circuitCount) {
    throw new Error("Run fixture does not match the v1 job parameters");
  }

  const root = resultRoot(run.counts);
  const commitment = trapCommitment(run.traps);
  const trapCounts = run.traps.indices.map((index) => run.counts[index]);
  const proofs = run.traps.indices.map((index) => merkleProof(run.counts, index));
  const score = scoreTraps(run.traps, trapCounts, run.shots, DEFAULT_PARAMS.thresholdBps);
  const hasVerdict = meta.final || meta.status === "verified" || meta.status === "settled";
  const priceUqor = "25000000";
  const bondUqor = "5000000";

  const job: JobView = {
    jobId: meta.jobId,
    providerId: run.provider,
    labAddress: "mock:coherence-lab",
    status: meta.status,
    priceUqor,
    bondUqor,
    params: { ...DEFAULT_PARAMS },
    trapCommitment: commitment,
    resultRoot: root,
    backend: run.backend,
    txs: {
      open: mockTx(`${meta.jobId}-open`, 100),
      traps: mockTx(`${meta.jobId}-traps`, 101),
      result: mockTx(`${meta.jobId}-result`, 110),
    },
  };

  if (hasVerdict) {
    job.verdict = {
      jobId: meta.jobId,
      resultRoot: root,
      thresholdBps: DEFAULT_PARAMS.thresholdBps,
      traps: score.traps,
      pass: score.pass,
      settlement: score.pass ? "pay" : "slash",
      signature: "mock-not-an-ml-dsa-signature",
    };
    job.reveal = {
      jobId: meta.jobId,
      traps: structuredClone(run.traps),
      trapCounts: structuredClone(trapCounts),
      proofs,
    };
    job.txs.verdict = mockTx(`${meta.jobId}-verdict`, 120);
    job.txs.reveal = mockTx(`${meta.jobId}-reveal`, 121);
  }

  if (meta.final) {
    if (meta.batchIndex === undefined) throw new Error("A final mock job needs a batch index");
    job.settlementBatch = {
      rollupId: MOCK_ROLLUP_ID,
      batchIndex: meta.batchIndex,
      status: "final",
    };
    job.txs.settlement = mockTx(`${meta.jobId}-settlement`, 130);
  }

  return job;
}

export function mockReceipt(job: JobView): unknown {
  if (!job.settlementBatch || !job.verdict) throw new Error("Job has no mock settlement receipt");
  return {
    mock: true,
    chainVerified: false,
    protocol: "coherence/v1",
    rollupId: job.settlementBatch.rollupId,
    batchIndex: job.settlementBatch.batchIndex,
    batchStatus: job.settlementBatch.status,
    jobId: job.jobId,
    providerId: job.providerId,
    settlement: job.verdict.settlement,
    amountUqor: (BigInt(job.priceUqor) + BigInt(job.bondUqor)).toString(),
    recipient: job.verdict.pass ? `mock:${job.providerId}` : job.labAddress,
    note: "Mock read model only. No Diana receipt or ML-DSA verification is claimed.",
  };
}
