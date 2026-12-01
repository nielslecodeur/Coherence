import type { JobView } from "@coherence/types";
import monolith from "../assets/monolith.jpg";
import { h } from "../lib/dom";

/**
 * The sealed machine, laid exactly over the site's backdrop (the same painting without it):
 * a quantum computer nobody can look inside. Scrolling dissolves it, leaving the empty landscape. Its screen shows what Coherence lets anyone do: re-count the hidden traps.
 * Art: Krzysztof Deptula (@deptulaaa), used with permission.
 */
interface ScreenFrame {
  provider: string;
  jobId: string;
  traps: string;
  verdict: "PAY" | "SLASH";
}

function frameFor(job: JobView, provider: string): ScreenFrame | null {
  if (!job.verdict) return null;
  return {
    provider,
    jobId: `${job.jobId.slice(0, 4)}…${job.jobId.slice(-4)}`,
    traps: job.verdict.traps.map((trap) => trap.hits).join(" · "),
    verdict: job.verdict.settlement === "pay" ? "PAY" : "SLASH",
  };
}

function screenContent(frame: ScreenFrame): HTMLElement[] {
  return [
    h("span", { className: "screen-line screen-line--dim", text: "$ coherence recheck" }),
    h("span", { className: "screen-line screen-line--detail", text: `${frame.provider} · ${frame.jobId}` }),
    h("span", { className: "screen-line screen-line--detail", text: `traps ${frame.traps} /1000` }),
    h("span", { className: `screen-verdict screen-verdict--${frame.verdict === "PAY" ? "pay" : "slash"}`, text: `${frame.verdict} ${frame.verdict === "PAY" ? "✓" : "×"}` }),
  ];
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** 0 at the top of the page, 1 once the reader has scrolled most of a screen. */
export function stageProgress(scrollY: number, viewportHeight: number): number {
  if (viewportHeight <= 0) return 1;
  return Math.min(1, Math.max(0, scrollY / (viewportHeight * 0.6)));
}

export function monolithStage(honest: JobView, lazy: JobView): HTMLElement {
  const frames = [frameFor(honest, "honest-q"), frameFor(lazy, "lazy-q")].filter((frame): frame is ScreenFrame => frame !== null);
  const screen = h("div", { className: "monolith-screen" });
  let index = 0;
  const show = () => screen.replaceChildren(h("div", { className: "screen-frame" }, ...screenContent(frames[index])));
  if (frames.length) show();

  const stage = h("div", { className: "monolith-stage", attrs: { "aria-hidden": "true" } },
    h("div", { className: "scene-art monolith-art" },
      h("img", { className: "scene-media", attrs: { src: monolith, alt: "", decoding: "async", fetchpriority: "high" } }),
      screen,
    ),
  );

  if (frames.length > 1 && !reducedMotion()) {
    const timer = setInterval(() => {
      if (!stage.isConnected) { clearInterval(timer); return; }
      index = (index + 1) % frames.length;
      show();
    }, 3200);
  }

  let pending = false;
  const update = () => {
    pending = false;
    const root = document.documentElement;
    if (!stage.isConnected) {
      window.removeEventListener("scroll", onScroll);
      root.style.removeProperty("--stage-progress");
      return;
    }
    root.style.setProperty("--stage-progress", stageProgress(window.scrollY, window.innerHeight).toFixed(3));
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
