"""JSON-in, JSON-out entry points for the orchestrator (apps/api, scripts).

    python -m coherence_q.cli make-job [--seed N]
        -> {"circuits": [qasm3...], "traps": {"indices", "secrets", "salt"}}
    python -m coherence_q.cli run --provider honest|honest-ideal|lazy [--seed N]  < {"circuits": [...], "shots": 1000}
        -> {"counts": [{bitstring: shots}...], "backend": "..."}
"""
from __future__ import annotations

import argparse
import json
import sys

from qiskit import qasm3

from .circuits import make_job
from .providers import honest_ideal, honest_noisy, lazy

PROVIDERS = {
    "honest": (honest_noisy, "aer:fake_torino"),
    "honest-ideal": (honest_ideal, "aer:ideal"),
    "lazy": (lazy, "lazy:random"),
}


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="coherence_q.cli")
    sub = ap.add_subparsers(dest="cmd", required=True)
    mk = sub.add_parser("make-job")
    mk.add_argument("--seed", type=int)
    rn = sub.add_parser("run")
    rn.add_argument("--provider", choices=sorted(PROVIDERS), required=True)
    rn.add_argument("--seed", type=int)
    a = ap.parse_args(argv)

    if a.cmd == "make-job":
        job = make_job(seed=a.seed)
        out = {"circuits": job.qasm(), "traps": {"indices": job.indices, "secrets": job.secrets, "salt": job.salt}}
    else:
        req = json.load(sys.stdin)
        circuits = [qasm3.loads(q) for q in req["circuits"]]
        run, backend = PROVIDERS[a.provider]
        counts = run(circuits, int(req["shots"]), seed=a.seed)
        out = {"counts": counts, "backend": backend}
    json.dump(out, sys.stdout)


if __name__ == "__main__":
    main()
