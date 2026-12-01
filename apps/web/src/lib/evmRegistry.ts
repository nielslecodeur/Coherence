/**
 * Read-only check of a job's verdict in the VerdictRegistry contract on the diana EVM
 * (packages/registry, deployed by Dev A). The contract recounts the traps and verifies the
 * watchtower's ML-DSA-87 signature with the pqcVerify precompile before recording; the web
 * only reads `recorded(jobId)` with a plain eth_call (no wallet, no transaction, no EVM library).
 *
 * Audit #8: `recorded()` also returns `messageHash`, the keccak256 of the exact bytes the
 * watchtower signed. The page rebuilds those bytes with `verdictMessage` and requires the same
 * hash, so a green badge means "the contract holds THIS verdict" — result root, threshold,
 * trap numbers and signature included — not merely the same pay decision.
 */
import type { JobView } from "@coherence/types";
import { PROTOCOL } from "@coherence/types";
import { verdictMessage } from "@coherence/verdict";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { bytesToHex } from "@noble/hashes/utils.js";

export const VERDICT_REGISTRY = {
  address: (import.meta.env?.VITE_VERDICT_REGISTRY ?? "0x55a906e5721a3efaf3d215b842b6b94a7523b725") as string,
  rpcUrl: (import.meta.env?.VITE_EVM_RPC ?? "https://evm-testnet.qore.host") as string,
  chainId: 9800,
};

/** keccak256("recorded(string)")[0..4], checked against viem in the tests. */
const RECORDED_SELECTOR = "5e159291";

export interface RecordedVerdict {
  exists: boolean;
  pay: boolean;
  scored: boolean;
  minRateBps: number;
  blockNumber: number;
  messageHash: string;
}

function word(n: number | bigint): string {
  return BigInt(n).toString(16).padStart(64, "0");
}

export function encodeRecordedCall(jobId: string): string {
  const bytes = new TextEncoder().encode(jobId);
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, "0");
  return `0x${RECORDED_SELECTOR}${word(32)}${word(bytes.length)}${padded}`;
}

export function decodeRecorded(result: string): RecordedVerdict {
  const hex = result.startsWith("0x") ? result.slice(2) : result;
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length !== 6 * 64) throw new Error("unexpected recorded() result");
  const w = (i: number) => BigInt(`0x${hex.slice(i * 64, (i + 1) * 64)}`);
  const bool = (i: number) => {
    const v = w(i);
    if (v > 1n) throw new Error("unexpected recorded() result");
    return v === 1n;
  };
  return {
    exists: bool(0),
    pay: bool(1),
    scored: bool(2),
    minRateBps: Number(w(3)),
    blockNumber: Number(w(4)),
    messageHash: `0x${hex.slice(5 * 64, 6 * 64)}`,
  };
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export async function readRecorded(jobId: string, fetchFn: FetchLike = (url, init) => fetch(url, init)): Promise<RecordedVerdict> {
  const response = await fetchFn(VERDICT_REGISTRY.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: VERDICT_REGISTRY.address, data: encodeRecordedCall(jobId) }, "latest"] }),
  });
  if (!response.ok) throw new Error(`EVM RPC ${response.status}`);
  const body = await response.json() as { result?: unknown; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message ?? "EVM RPC error");
  if (typeof body.result !== "string") throw new Error("EVM RPC returned no result");
  return decodeRecorded(body.result);
}

export type EvmBadge =
  | { state: "verified"; recorded: RecordedVerdict }
  | { state: "absent" }
  | { state: "mismatch"; reason: string; recorded: RecordedVerdict }
  | { state: "error"; reason: string };

/** Green only when the contract holds this job AND agrees with the verdict the page shows. */
export function evmBadge(job: Pick<JobView, "verdict">, recorded: RecordedVerdict): EvmBadge {
  if (!recorded.exists) return { state: "absent" };
  const verdict = job.verdict;
  if (!verdict) return { state: "mismatch", reason: "the contract holds a verdict the read model does not show", recorded };
  if (recorded.pay !== (verdict.settlement === "pay")) {
    return { state: "mismatch", reason: `the contract recorded ${recorded.pay ? "pay" : "slash"}, the page shows ${verdict.settlement}`, recorded };
  }
  const minRate = verdict.traps.length ? Math.min(...verdict.traps.map((trap) => Math.floor(trap.hits * 10000 / trap.shots))) : 0;
  if (recorded.scored && recorded.minRateBps !== minRate) {
    return { state: "mismatch", reason: `the contract's lowest trap rate is ${recorded.minRateBps} bps, the page's is ${minRate} bps`, recorded };
  }
  let expected: string;
  try {
    expected = verdictMessageHash(verdict);
  } catch (error) {
    return { state: "mismatch", reason: `the verdict cannot be rebuilt for comparison (${error instanceof Error ? error.message : String(error)})`, recorded };
  }
  if (recorded.messageHash.toLowerCase() !== expected) {
    return { state: "mismatch", reason: "the contract recorded a different verdict message (result root, threshold or signature), not this one", recorded };
  }
  return { state: "verified", recorded };
}

/**
 * keccak256 of the exact bytes the watchtower signed — what `VerdictRegistry.recorded()`
 * stores as `messageHash`. Uses the same canonical message as `packages/verdict` and the
 * contract (proven against a real diana record in the tests).
 */
export function verdictMessageHash(verdict: NonNullable<JobView["verdict"]>): string {
  const post = { p: PROTOCOL, type: "job.verdict", ...verdict };
  return `0x${bytesToHex(keccak_256(verdictMessage(post as unknown as Record<string, unknown>)))}`;
}
