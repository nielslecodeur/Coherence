import type { JobView } from "@coherence/types";
import monolithVideo from "../assets/monolith.mp4";
import monolithPoster from "../assets/monolith.jpg";
import { h } from "../lib/dom";

/**
 * The sealed machine: a quantum computer nobody can look inside. Its screen shows what Coherence
 * lets anyone do — re-count the hidden traps and get the verdict — using the real jobs' numbers.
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

export function monolithStage(honest: JobView, lazy: JobView, title: HTMLElement): HTMLElement {
  const frames = [frameFor(honest, "honest-q"), frameFor(lazy, "lazy-q")].filter((frame): frame is ScreenFrame => frame !== null);
  const screen = h("div", { className: "monolith-screen", attrs: { role: "img", "aria-label": frames.map((f) => `${f.provider}: traps ${f.traps} of 1000, ${f.verdict}`).join("; ") } });
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let index = 0;
  const show = () => screen.replaceChildren(h("div", { className: "screen-frame", attrs: { "aria-hidden": "true" } }, ...screenContent(frames[index])));
  if (frames.length) show();
  if (frames.length > 1 && !reduced) {
    const timer = setInterval(() => {
      if (!screen.isConnected) { clearInterval(timer); return; }
      index = (index + 1) % frames.length;
      show();
    }, 3200);
  }

  const video = h("video", {
    className: "monolith-media",
    attrs: { src: monolithVideo, poster: monolithPoster, muted: true, loop: true, playsinline: true, autoplay: !reduced, preload: reduced ? "none" : "auto", "aria-hidden": "true", tabindex: "-1" },
  });
  video.muted = true;

  return h("figure", { className: "monolith-stage" },
    h("div", { className: "monolith-frame" }, video, screen),
    title,
    h("figcaption", { className: "monolith-credit" },
      "The sealed machine. You can’t look inside, so Coherence re-counts its hidden traps. Art: ",
      h("a", { text: "Krzysztof Deptula", attrs: { href: "https://x.com/deptulaaa/status/2095518773985874223", target: "_blank", rel: "noopener noreferrer" } }),
      ", used with permission.",
    ),
  );
}
