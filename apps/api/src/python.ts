// The Python/Qiskit side (quantum/), called through uv: JSON on stdin, JSON on stdout.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { Quantum, ProviderId } from "./coherence.ts";

const QUANTUM_DIR = path.resolve(import.meta.dirname, "../../../quantum");
const PROVIDER_MODE: Record<ProviderId, string> = { "honest-q": "honest", "lazy-q": "lazy" };

function uvCommand(): string[] {
  if (process.env.UV) return process.env.UV.split(" ");
  return spawnSync("uv", ["--version"]).status === 0 ? ["uv"] : ["python", "-m", "uv"];
}

function call<T>(args: string[], input?: unknown): Promise<T> {
  const [cmd, ...pre] = uvCommand();
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, [...pre, "run", "--quiet", "python", "-m", "coherence_q.cli", ...args], { cwd: QUANTUM_DIR });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => {
      if (code !== 0) return reject(new Error(`coherence_q.cli ${args[0]} failed (${code}): ${err.slice(-500)}`));
      try { resolve(JSON.parse(out) as T); } catch (e) { reject(e); }
    });
    if (input !== undefined) p.stdin.end(JSON.stringify(input));
    else p.stdin.end();
  });
}

/**
 * COHERENCE_REPLAY=<run.json> (e.g. a real IBM run fetched with coherence_q.ibm): the lab sends that
 * run's circuits and traps, and Honest Q answers with its recorded counts instead of a simulator.
 */
function replay(): { circuits: string[]; traps: never; counts: never; backend: string } | undefined {
  const f = process.env.COHERENCE_REPLAY;
  if (!f) return undefined;
  const r = JSON.parse(readFileSync(f, "utf8"));
  if (!r.counts) throw new Error(`${f} has no counts yet (coherence_q.ibm fetch)`);
  return r;
}

export const pythonQuantum: Quantum = {
  makeJob: async () => replay() ?? call(["make-job"]),
  run: async (provider, bundle) => {
    const r = replay();
    if (r && provider === "honest-q" && JSON.stringify(r.circuits) === JSON.stringify(bundle.circuits)) return { counts: r.counts, backend: r.backend };
    return call(["run", "--provider", PROVIDER_MODE[provider]], { circuits: bundle.circuits, shots: bundle.shots });
  },
};
