// From the machine's screen ("Spot the 3 hidden traps") to the Lab simulation ("Try to cheat"):
// the visitor's 3 picks travel with a window event, and the page scrolls to the simulation.
export const SIM_PICKS_EVENT = "coherence:sim-picks";
const CIRCUITS = 8;

/** The 3 picks carried by the event, or undefined if they are not 3 distinct circuits in 0..7. */
export function parseSimPicks(detail: unknown): number[] | undefined {
  const picks = (detail as { picks?: unknown } | null)?.picks;
  if (!Array.isArray(picks) || picks.length !== 3 || new Set(picks).size !== 3) return undefined;
  if (!picks.every((p) => Number.isInteger(p) && p >= 0 && p < CIRCUITS)) return undefined;
  return [...picks].sort((a, b) => a - b);
}

export function sendPicksToSim(picks: number[]): void {
  window.dispatchEvent(new CustomEvent(SIM_PICKS_EVENT, { detail: { picks } }));
  document.getElementById("sim-lab")?.scrollIntoView({ behavior: "smooth", block: "start" });
}
