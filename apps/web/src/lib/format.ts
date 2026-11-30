// Pure display helpers. No DOM, no side effects.
import type { JobStatus } from "@coherence/types";

const UQOR_PER_QOR = 1_000_000n;
const QOR_DECIMALS = 6;
const UQOR_DIGITS = /^\d+$/;
const EN_US_INT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/**
 * Formats an amount given in uqor (decimal string) as QOR, e.g. "1500000" gives
 * "1.5 QOR". Uses BigInt only, so no digit is lost. Throws TypeError on
 * anything that is not a non-negative decimal integer string.
 */
export function formatUqor(decimalString: string): string {
  if (!UQOR_DIGITS.test(decimalString)) {
    throw new TypeError(`uqor amount must be a non-negative decimal string, got "${decimalString}"`);
  }
  const amount = BigInt(decimalString);
  const whole = amount / UQOR_PER_QOR;
  const fraction = (amount % UQOR_PER_QOR)
    .toString()
    .padStart(QOR_DECIMALS, "0")
    .replace(/0+$/, "");
  const wholeText = EN_US_INT.format(whole);
  return `${fraction === "" ? wholeText : `${wholeText}.${fraction}`} QOR`;
}

/**
 * Formats basis points as an en-US percentage with up to two decimals,
 * e.g. 8090 gives "80.9%" and 1 gives "0.01%". Integer maths only.
 */
export function formatBps(bps: number): string {
  if (!Number.isSafeInteger(bps) || bps < 0) {
    throw new RangeError(`bps must be a non-negative integer, got ${bps}`);
  }
  const whole = Math.trunc(bps / 100);
  const fraction = String(bps % 100).padStart(2, "0").replace(/0+$/, "");
  const wholeText = EN_US_INT.format(whole);
  return `${fraction === "" ? wholeText : `${wholeText}.${fraction}`}%`;
}

/**
 * Shortens a hash to its first `head` and last `tail` characters joined by
 * an ellipsis. Values no longer than head + tail are returned unchanged.
 */
export function shortHash(value: string, head = 8, tail = 6): string {
  if (!Number.isInteger(head) || head < 0 || !Number.isInteger(tail) || tail < 0) {
    throw new RangeError(`head and tail must be non-negative integers, got ${head} and ${tail}`);
  }
  if (value.length <= head + tail) return value;
  // slice(-0) would return the whole string, so a zero tail is handled apart.
  const end = tail === 0 ? "" : value.slice(-tail);
  return `${value.slice(0, head)}…${end}`;
}

const BACKEND_LABELS = new Map<string, string>([
  ["aer:fake_torino", "Aer · FakeTorino"],
  ["lazy:random", "Random answers"],
  ["ibm:ibm_kingston", "IBM Kingston"],
]);

/** Readable label for a provider backend. Unknown backends are returned unchanged. */
export function formatBackend(backend: string): string {
  return BACKEND_LABELS.get(backend) ?? backend;
}

const STATUS_LABELS: Record<JobStatus, string> = {
  open: "Open",
  running: "Running",
  answered: "Answered",
  verified: "Verified",
  settled: "Settled",
  final: "Finalized",
};

/** English label for a job status. */
export function formatStatus(status: JobStatus): string {
  return STATUS_LABELS[status];
}
