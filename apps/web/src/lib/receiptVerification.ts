/**
 * Settlement receipt verification in the browser (audit #7, item 10).
 *
 * A receipt is a claim: the RDK's `verifySettlementReceipt` re-reads the
 * rollup's layer, the batch's state root, the anchor and the creator's
 * ML-DSA-87 key from QoreChain itself. Only that `chain` mode can yield VALID.
 * Mock receipts, incomplete receipts, unsupported chains and network failures
 * are reported as unverified / error, never as VALID.
 */

export type ReceiptVerdict =
  | { state: "valid"; checks: Record<string, boolean> }
  | { state: "invalid"; reason: string; checks: Record<string, boolean> }
  | { state: "unverified"; reason: string }
  | { state: "error"; reason: string };

export interface ChainVerification {
  valid: boolean;
  mode?: string;
  checks?: Record<string, boolean>;
  reason?: string;
}

/** Verifies a receipt against a chain. Injected so tests never need the network. */
export type ReceiptVerifier = (receipt: Record<string, unknown>, network: "testnet") => Promise<ChainVerification>;

export interface ExpectedReceipt {
  rollupId?: string;
  batchIndex: number;
}

const REQUIRED = ["version", "chainId", "rollupId", "batchIndex", "creator", "algorithm", "stateRoot", "pqcSignature"] as const;
/**
 * Audit #8: a chain-mode result with no checks (`checks: {}`) used to count as VALID, because
 * "every value is true" is vacuously true. These are the checks that must be present *and*
 * true before the page may show a green VALID; a verifier that returns fewer proves less.
 */
const CORE_CHECKS = ["pqcSignature", "anchorOnChain", "batchStateRoot"] as const;
const NETWORKS: Record<string, "testnet"> = { "qorechain-diana": "testnet" };

export function receiptShapeError(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "no receipt payload";
  const receipt = value as Record<string, unknown>;
  if (receipt.mock === true) return "mock receipt: nothing was anchored on QoreChain";
  const missing = REQUIRED.filter((key) => receipt[key] === undefined || receipt[key] === null || receipt[key] === "");
  if (missing.length) return `incomplete receipt (missing ${missing.join(", ")})`;
  return undefined;
}

/** Lazily loads the RDK so mock mode never downloads it. */
export const rdkVerifier: ReceiptVerifier = async (receipt, network) => {
  const rdk = await import("@qorechain/rdk");
  const client = rdk.createRdkClient({ network });
  return await rdk.verifySettlementReceipt(receipt as unknown as Parameters<typeof rdk.verifySettlementReceipt>[0], { client }) as ChainVerification;
};

export async function verifyReceipt(value: unknown, expected: ExpectedReceipt, verifier: ReceiptVerifier = rdkVerifier): Promise<ReceiptVerdict> {
  const shape = receiptShapeError(value);
  if (shape) return { state: "unverified", reason: shape };
  const receipt = value as Record<string, unknown>;

  const network = NETWORKS[String(receipt.chainId)];
  if (!network) return { state: "unverified", reason: `unsupported chain ${String(receipt.chainId)}: only qorechain-diana is verified here` };

  // The page asked for one batch of one rollup: a receipt for anything else is not this receipt.
  if (receipt.batchIndex !== expected.batchIndex) {
    return { state: "invalid", reason: `receipt is for batch #${String(receipt.batchIndex)}, not batch #${expected.batchIndex}`, checks: {} };
  }
  if (expected.rollupId !== undefined && receipt.rollupId !== expected.rollupId) {
    return { state: "invalid", reason: `receipt is for rollup ${String(receipt.rollupId)}, not ${expected.rollupId}`, checks: {} };
  }

  let result: ChainVerification;
  try {
    result = await verifier(receipt, network);
  } catch (error) {
    return { state: "error", reason: `could not reach QoreChain: ${error instanceof Error ? error.message : String(error)}` };
  }
  const checks = result.checks ?? {};
  if (result.mode !== "chain") {
    return { state: "invalid", reason: result.reason ?? `verification ran in ${String(result.mode)} mode, not against chain state`, checks };
  }
  const missing = CORE_CHECKS.filter((key) => typeof checks[key] !== "boolean");
  if (missing.length) {
    return { state: "invalid", reason: `the verifier did not report ${missing.join(", ")}: nothing proves this receipt`, checks };
  }
  if (result.valid === true && Object.values(checks).every(Boolean)) return { state: "valid", checks };
  return { state: "invalid", reason: result.reason ?? "the chain does not reproduce this receipt", checks };
}

/** A copy of the receipt with one hex digit of its state root changed: the tamper test. */
export function alterStateRoot(value: Record<string, unknown>): Record<string, unknown> {
  const copy = structuredClone(value);
  const root = String(copy.stateRoot ?? "");
  copy.stateRoot = (root[0] === "0" ? "1" : "0") + root.slice(1);
  return copy;
}
