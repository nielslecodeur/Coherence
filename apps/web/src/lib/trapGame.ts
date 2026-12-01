import type { JobView } from "@coherence/types";

/**
 * "Spot the traps": the monolith's screen challenges the visitor to guess which 3 of a real job's
 * 8 circuits are the hidden traps. A provider that skips work faces the same guess, and loses.
 */
export const PICKS = 3;

export interface TrapRound {
  jobId: string;
  providerId: string;
  circuitCount: number;
  traps: number[];
  /** hits out of shots, per trap index */
  hits: Record<number, number>;
  shots: number;
  settlement: "pay" | "slash";
}

/** A round from a judged job whose traps were revealed on chain; null otherwise. */
export function roundFrom(job: JobView): TrapRound | null {
  if (!job.verdict || !job.reveal) return null;
  const traps = [...job.reveal.traps.indices].sort((a, b) => a - b);
  if (traps.length !== PICKS) return null;
  return {
    jobId: job.jobId,
    providerId: job.providerId,
    circuitCount: job.params.circuitCount,
    traps,
    hits: Object.fromEntries(job.verdict.traps.map((trap) => [trap.index, trap.hits])),
    shots: job.params.shots,
    settlement: job.verdict.settlement,
  };
}

function choose(n: number, k: number): number {
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return Math.round(result);
}

/** Ways to pick 3 of 8 circuits: guessing all traps right is 1 chance in this number (56). */
export function guessOdds(circuitCount: number, picks = PICKS): number {
  return choose(circuitCount, picks);
}

/** Selecting a circuit: at most PICKS, distinct, in range, sorted. */
export function togglePick(picks: number[], index: number, circuitCount: number): number[] {
  if (!Number.isSafeInteger(index) || index < 0 || index >= circuitCount) return picks;
  if (picks.includes(index)) return picks.filter((pick) => pick !== index);
  if (picks.length >= PICKS) return picks;
  return [...picks, index].sort((a, b) => a - b);
}

export interface GuessResult {
  found: number[];
  missed: number[];
  wrong: number[];
  /** What a provider that ran only these circuits would get: paid only if it found every trap. */
  wouldBePaid: boolean;
}

export function scoreGuess(round: TrapRound, picks: number[]): GuessResult {
  const found = picks.filter((pick) => round.traps.includes(pick));
  return {
    found,
    missed: round.traps.filter((trap) => !picks.includes(trap)),
    wrong: picks.filter((pick) => !round.traps.includes(pick)),
    wouldBePaid: found.length === round.traps.length,
  };
}
