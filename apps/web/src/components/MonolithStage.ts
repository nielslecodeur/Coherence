import type { JobView } from "@coherence/types";
import monolith from "../assets/monolith.jpg";
import { h } from "../lib/dom";
import { PICKS, guessOdds, roundFrom, scoreGuess, togglePick, type TrapRound } from "../lib/trapGame";
import { sendPicksToSim } from "../lib/simHandoff";

/**
 * The sealed machine, laid exactly over the site's backdrop (the same painting without it):
 * a quantum computer nobody can look inside. Scrolling dissolves it, leaving the empty landscape.
 * Its screen is a game on real Diana jobs: "Spot the 3 hidden traps". The visitor guesses like a
 * provider that skips work would have to; then the screen reveals the traps (published on chain),
 * the shots each trap got and the provider's verdict. "Now cheat for real" hands the same 3 picks to
 * the Lab simulation below (a fresh job with new hidden traps, run with the real cryptography).
 */
const PROVIDER_NAMES: Record<string, string> = { "honest-q": "Honest Q", "lazy-q": "Lazy Q" };

function shortId(jobId: string): string {
  return `${jobId.slice(0, 4)}…${jobId.slice(-4)}`;
}

function trapGame(rounds: TrapRound[]): HTMLElement {
  const screen = h("div", { className: "monolith-screen trap-game", attrs: { role: "group", "aria-label": "Game: spot the 3 hidden traps" } });
  let index = 0;
  let picks: number[] = [];
  let revealed = false;

  const render = () => {
    const round = rounds[index];
    const result = revealed ? scoreGuess(round, picks) : undefined;
    const provider = PROVIDER_NAMES[round.providerId] ?? round.providerId;
    const tiles = Array.from({ length: round.circuitCount }, (_, circuit) => {
      const picked = picks.includes(circuit);
      const trap = round.traps.includes(circuit);
      const state = !revealed ? (picked ? "picked" : "") :
        trap && picked ? "found" : trap ? "missed" : picked ? "wrong" : "plain";
      const label = !revealed ? `Circuit ${circuit}${picked ? ", picked" : ""}` :
        `Circuit ${circuit}: ${trap ? `hidden trap, ${round.hits[circuit]} of ${round.shots} shots right` : "real workload"}${picked ? ", you picked it" : ""}`;
      const tile = h("button", {
        className: `trap-tile ${state}`,
        attrs: { type: "button", "aria-pressed": picked ? "true" : "false", "aria-label": label, disabled: revealed },
      },
        h("span", { className: "trap-tile-name", text: `C${circuit}` }),
        revealed && trap ? h("span", { className: "trap-tile-hits", text: String(round.hits[circuit]) }) : null,
      );
      tile.addEventListener("click", () => {
        picks = togglePick(picks, circuit, round.circuitCount);
        if (picks.length === PICKS) revealed = true;
        render();
      });
      return tile;
    });

    const next = h("button", { className: "trap-next", text: "Next job ›", attrs: { type: "button" } });
    const cheat = h("button", { className: "trap-next trap-cta", text: "Now cheat for real ›", attrs: { type: "button", "data-action": "trap-to-sim" } });
    cheat.addEventListener("click", () => sendPicksToSim(picks));
    next.addEventListener("click", () => {
      index = (index + 1) % rounds.length;
      picks = [];
      revealed = false;
      render();
    });

    screen.replaceChildren(h("p", { className: "trap-small", text: "Spot the 3 hidden traps · open on a wider screen" }), h("div", { className: "trap-frame" },
      h("span", { className: "screen-line screen-line--dim trap-head", text: `$ job ${shortId(round.jobId)} · ${round.circuitCount} circuits, sealed` }),
      h("strong", { className: "trap-title", text: revealed ? (result!.found.length === PICKS ? `All 3! Odds: 1 in ${guessOdds(round.circuitCount)}.` : `You found ${result!.found.length} of 3 traps.`) : "Spot the 3 hidden traps" }),
      h("div", { className: "trap-grid" }, ...tiles),
      revealed && result ? h("div", { className: "trap-outcome", attrs: { "aria-live": "polite" } },
        h("span", { className: "screen-line", text: result.wouldBePaid ? "Running only those 3 would get paid." : "Running only those 3 → caught, slashed." }),
        h("span", { className: `screen-line trap-verdict trap-verdict--${round.settlement}` },
          `${provider}: ${round.traps.map((trap) => round.hits[trap]).join(" · ")} /${round.shots} → ${round.settlement === "pay" ? "PAY ✓" : "SLASH ×"}`),
        h("div", { className: "trap-actions" }, cheat, next),
      ) : h("span", { className: "screen-line screen-line--dim trap-foot", text: `${picks.length}/3 picked · all 3 by luck: 1 in ${guessOdds(round.circuitCount)}` }),
    ));
  };

  render();
  return screen;
}

/** 0 at the top of the page, 1 once the reader has scrolled most of a screen. */
export function stageProgress(scrollY: number, viewportHeight: number): number {
  if (viewportHeight <= 0) return 1;
  return Math.min(1, Math.max(0, scrollY / (viewportHeight * 0.6)));
}

export function monolithStage(jobs: JobView[]): HTMLElement {
  // Honest first, then the slashed ones: the contrast is the lesson.
  const rounds = jobs.map(roundFrom).filter((round): round is TrapRound => round !== null)
    .sort((a, b) => (a.settlement === b.settlement ? 0 : a.settlement === "pay" ? -1 : 1));

  const stage = h("div", { className: "monolith-stage" },
    h("div", { className: "scene-art monolith-art" },
      h("img", { className: "scene-media", attrs: { src: monolith, alt: "", decoding: "async", fetchpriority: "high", "aria-hidden": "true" } }),
      rounds.length ? trapGame(rounds) : h("div", { className: "monolith-screen", attrs: { "aria-hidden": "true" } }),
    ),
  );

  let pending = false;
  let mounted = false;
  let waited = 0;
  const update = () => {
    pending = false;
    const root = document.documentElement;
    if (!stage.isConnected) {
      // The Lab is still loading its data: not on the page yet, try again next frame.
      if (!mounted && ++waited < 600) { requestAnimationFrame(update); return; }
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("hashchange", onScroll);
      root.style.removeProperty("--stage-progress");
      return;
    }
    mounted = true;
    const progress = stageProgress(window.scrollY, window.innerHeight);
    root.style.setProperty("--stage-progress", progress.toFixed(3));
    // Once the machine has faded, its screen must not catch clicks or focus behind the content.
    stage.inert = progress > 0.5;
  };
  const onScroll = () => {
    if (!pending) { pending = true; requestAnimationFrame(update); }
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("hashchange", onScroll);
  document.documentElement.style.setProperty("--stage-progress", "0");
  requestAnimationFrame(update);

  return stage;
}
