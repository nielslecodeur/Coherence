import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { JobView } from "@coherence/types";
import { guessOdds, roundFrom, scoreGuess, togglePick, type TrapRound } from "../src/lib/trapGame";

const snapshot = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../public/snapshot.json"), "utf8")) as { jobs: JobView[] };
const round: TrapRound = { jobId: "x", providerId: "honest-q", circuitCount: 8, traps: [2, 5, 6], hits: { 2: 682, 5: 844, 6: 784 }, shots: 1000, settlement: "pay" };

describe("Spot the traps", () => {
  it("guessing 3 traps among 8 circuits is 1 chance in 56", () => {
    expect(guessOdds(8)).toBe(56);
    expect(guessOdds(8, 1)).toBe(8);
  });

  it("builds rounds only from revealed, judged jobs (real Diana data)", () => {
    const rounds = snapshot.jobs.map(roundFrom).filter((r) => r !== null);
    expect(rounds.length).toBeGreaterThan(0);
    for (const r of rounds) {
      expect(r.traps).toHaveLength(3);
      expect(r.traps.every((t) => t >= 0 && t < r.circuitCount)).toBe(true);
      expect(Object.keys(r.hits).map(Number).sort((a, b) => a - b)).toEqual(r.traps);
    }
    expect(roundFrom({ ...snapshot.jobs[0], reveal: undefined })).toBeNull();
  });

  it("caps the picks at 3, distinct and in range", () => {
    let picks: number[] = [];
    for (const i of [6, 2, 2, 9, -1, 7, 0]) picks = togglePick(picks, i, 8);
    expect(picks).toEqual([0, 6, 7]);
  });

  it("scores a guess like the watchtower scores a lazy provider", () => {
    expect(scoreGuess(round, [2, 5, 6])).toEqual({ found: [2, 5, 6], missed: [], wrong: [], wouldBePaid: true });
    expect(scoreGuess(round, [0, 1, 2])).toEqual({ found: [2], missed: [5, 6], wrong: [0, 1], wouldBePaid: false });
  });
});
