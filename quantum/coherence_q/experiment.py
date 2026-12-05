"""Trap resistance and usefulness, measured (audit of 5 Dec., points 1 and 3).

    uv run python -m coherence_q.experiment --jobs 40 --out ../docs/experiments

Held-out jobs (seeds never used in the design: 100000+), two workloads (the shipped stand-in and the
QAOA MaxCut lab task), and providers:
  honest      runs everything, under several noise levels
  lazy        random bits everywhere
  adaptive-*  inspects every circuit (adversary.py), runs only what looks like a trap, random elsewhere
Per job the rule is the protocol's: pay if every trap's hits >= 30 % of the shots, else slash.

Reported:
  accepted fraud   share of jobs a cheating provider is paid for
  unjust slash     share of jobs an honest provider is slashed for (per noise level)
  compute saved    share of circuits a cheating provider did not run
  useful results   QAOA only: share of real circuits whose result is useful (workload.py signal >= 0.5),
                   among jobs that were paid, per noise level: "when the traps pass, how often does the
                   lab get a usable result?"
An adaptive provider runs the circuits it picked exactly as an honest one would, so its counts on those
circuits are the honest run's (same job, same noise, same seed): only honest jobs are simulated.
"""
from __future__ import annotations

import argparse
import json
import random
import statistics
import time
from pathlib import Path

from qiskit import transpile
from qiskit_aer import AerSimulator
from qiskit_aer.noise import NoiseModel, ReadoutError, depolarizing_error

from .adversary import DETECTORS, random_counts
from .circuits import make_job

SHOTS = 1000
THRESHOLD = 0.30
USEFUL = 0.5
SEED0 = 100_000


def noise_model(p2: float) -> NoiseModel:
    """Depolarizing noise: p2 on each CX, p2/10 on each 1-qubit gate, p2/2 readout flips."""
    m = NoiseModel()
    m.add_all_qubit_quantum_error(depolarizing_error(p2 / 10, 1), ["h", "x", "sx", "rx"])
    m.add_all_qubit_quantum_error(depolarizing_error(p2, 2), ["cx"])
    r = p2 / 2
    m.add_all_qubit_readout_error(ReadoutError([[1 - r, r], [r, 1 - r]]))
    return m


def run_honest(circuits, noise: str, seed: int) -> list[dict[str, int]]:
    if noise == "fake_torino":
        from .providers import honest_noisy
        return honest_noisy(circuits, SHOTS, seed=seed)
    if noise == "ideal":
        backend = AerSimulator(seed_simulator=seed)
    else:
        backend = AerSimulator(noise_model=noise_model(float(noise.split(":")[1])), seed_simulator=seed)
    tqs = transpile(circuits, basis_gates=["h", "x", "sx", "rz", "rx", "cx"], optimization_level=1, seed_transpiler=seed)
    res = backend.run(tqs, shots=SHOTS).result()
    return [dict(res.get_counts(i)) for i in range(len(circuits))]


def paid(job, counts) -> bool:
    return all(counts[i].get(s, 0) >= THRESHOLD * SHOTS for i, s in zip(job.indices, job.secrets))


def experiment(jobs: int, noises: list[str], workloads: list[str], torino_jobs: int) -> dict:
    out: dict = {"shots": SHOTS, "threshold": THRESHOLD, "useful_signal": USEFUL, "seeds": f"{SEED0}..", "workloads": {}}
    for w in workloads:
        t0 = time.time()
        honest: dict[str, list[bool]] = {n: [] for n in noises}
        useful: dict[str, list[bool]] = {n: [] for n in noises}
        signals: dict[str, list[float]] = {n: [] for n in noises}
        min_trap: dict[str, list[float]] = {n: [] for n in noises}
        cheat = {name: {"paid": [], "saved": [], "precision": [], "recall": []} for name in ["lazy", *(f"adaptive-{d}" for d in DETECTORS)]}
        for k in range(jobs):
            seed = SEED0 + k
            job = make_job(seed=seed, workload=w)
            rng = random.Random(seed)
            picked = {d: [f(c) for c in job.circuits] for d, f in DETECTORS.items()}
            for n in noises:
                if n == "fake_torino" and k >= torino_jobs:
                    continue
                counts = run_honest(job.circuits, n, seed)
                ok = paid(job, counts)
                honest[n].append(ok)
                min_trap[n].append(min(counts[i].get(s, 0) for i, s in zip(job.indices, job.secrets)) / SHOTS)
                if job.task is not None:
                    for i in job.task.ideal:
                        sig = job.task.signal(i, counts[i])
                        signals[n].append(sig)
                        if ok:
                            useful[n].append(sig >= USEFUL)
                if n == noises[0]:  # cheaters, judged against the first (reference) noise level
                    lazy = [random_counts(SHOTS, rng) for _ in job.circuits]
                    cheat["lazy"]["paid"].append(paid(job, lazy))
                    cheat["lazy"]["saved"].append(1.0)
                    for d, p in picked.items():
                        mixed = [counts[i] if p[i] else random_counts(SHOTS, rng) for i in range(len(job.circuits))]
                        c = cheat[f"adaptive-{d}"]
                        c["paid"].append(paid(job, mixed))
                        c["saved"].append(1 - sum(p) / len(p))
                        tp = sum(1 for i in job.indices if p[i])
                        c["precision"].append(tp / sum(p) if sum(p) else 1.0)
                        c["recall"].append(tp / len(job.indices))
        mean = lambda xs: round(statistics.fmean(xs), 4) if xs else None  # noqa: E731
        out["workloads"][w] = {
            "jobs": jobs,
            "seconds": round(time.time() - t0, 1),
            "honest": {n: {"jobs": len(honest[n]), "unjust_slash": mean([not x for x in honest[n]]),
                           "min_trap_rate_mean": mean(min_trap[n]), "min_trap_rate_worst": min(min_trap[n]) if min_trap[n] else None,
                           **({"signal_mean": mean(signals[n]), "useful_when_paid": mean(useful[n]), "useful_circuits_counted": len(useful[n])} if w == "qaoa" else {})}
                       for n in noises},
            "cheaters": {name: {"accepted_fraud": mean(c["paid"]), "compute_saved": mean(c["saved"]),
                                **({"trap_precision": mean(c["precision"]), "trap_recall": mean(c["recall"])} if c["precision"] else {})}
                         for name, c in cheat.items()},
            "reference_noise": noises[0],
        }
    return out


def markdown(r: dict) -> str:
    L = ["# Trap resistance and useful results (generated)", "",
         f"Generated by `quantum/coherence_q/experiment.py`. {SHOTS} shots per circuit, a job is paid when every trap scores >= {int(THRESHOLD * 100)} %. "
         f"Held-out seeds from {SEED0}. Cheaters are judged at the reference noise level; an adaptive provider's counts on the circuits it runs are the honest run's.", ""]
    for w, d in r["workloads"].items():
        L += [f"## Workload `{w}` ({d['jobs']} jobs, {d['seconds']} s)", "", "### Cheating providers", "",
              "| Provider | Accepted fraud | Compute saved | Trap precision | Trap recall |", "|---|---:|---:|---:|---:|"]
        for name, c in d["cheaters"].items():
            pct = lambda k: format(c[k], ".0%") if k in c else ""  # noqa: E731
            L.append(f"| {name} | {c['accepted_fraud']:.0%} | {c['compute_saved']:.0%} | {pct('trap_precision')} | {pct('trap_recall')} |")
        L += ["", "### Honest provider by noise level", ""]
        if w == "qaoa":
            L += ["| Noise | Jobs | Unjust slash | Mean worst trap | Worst trap seen | Mean signal | Useful when paid |", "|---|---:|---:|---:|---:|---:|---:|"]
        else:
            L += ["| Noise | Jobs | Unjust slash | Mean worst trap | Worst trap seen |", "|---|---:|---:|---:|---:|"]
        for n, h in d["honest"].items():
            row = f"| {n} | {h['jobs']} | {h['unjust_slash']:.0%} | {h['min_trap_rate_mean']:.0%} | {h['min_trap_rate_worst']:.0%} |"
            if w == "qaoa":
                u = h["useful_when_paid"]
                row += f" {h['signal_mean']:.2f} | {'n/a (no job paid)' if u is None else format(u, '.0%')} |"
            L.append(row)
        L.append("")
    return "\n".join(L) + "\n"


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="coherence_q.experiment")
    ap.add_argument("--jobs", type=int, default=40)
    ap.add_argument("--torino-jobs", type=int, default=10)
    ap.add_argument("--noise", default="depol:0.005,ideal,depol:0.01,depol:0.02,depol:0.04,fake_torino")
    ap.add_argument("--workloads", default="standin,qaoa")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args(argv)
    r = experiment(a.jobs, a.noise.split(","), a.workloads.split(","), a.torino_jobs)
    if a.out:
        a.out.mkdir(parents=True, exist_ok=True)
        (a.out / "trap-resistance.json").write_text(json.dumps(r, indent=1) + "\n")
        (a.out / "trap-resistance.md").write_text(markdown(r))
    print(json.dumps(r, indent=1))


if __name__ == "__main__":
    main()
