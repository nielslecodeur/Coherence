"""Bonus (A8): run a Coherence job on real IBM quantum hardware.

The queue can take hours, so it is two steps. Needs an IBM Quantum Platform API key
in QISKIT_IBM_TOKEN (and QISKIT_IBM_INSTANCE if the account has several instances).
Never commit the token or the output files with it.

    uv run python -m coherence_q.ibm submit <out.json> [--backend ibm_kingston] [--seed N]
    uv run python -m coherence_q.ibm fetch  <out.json>
`fetch` fills "counts" in the same format as packages/types/fixtures/runs/*.json
(provider "honest-q", backend "ibm:<name>"), so the orchestrator can replay it.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

SHOTS = 1000


def _service():
    from qiskit_ibm_runtime import QiskitRuntimeService

    token = os.environ.get("QISKIT_IBM_TOKEN")
    if not token:
        sys.exit("set QISKIT_IBM_TOKEN (IBM Quantum Platform API key)")
    return QiskitRuntimeService(channel="ibm_quantum_platform", token=token, instance=os.environ.get("QISKIT_IBM_INSTANCE"))


def submit(out: Path, backend_name: str | None, seed: int | None) -> None:
    from qiskit.transpiler import generate_preset_pass_manager
    from qiskit_ibm_runtime import SamplerV2

    from .circuits import make_job

    service = _service()
    backend = service.backend(backend_name) if backend_name else service.least_busy(operational=True, simulator=False)
    job = make_job(seed=seed)
    pm = generate_preset_pass_manager(backend=backend, optimization_level=3)
    isa = pm.run(job.circuits)
    run = SamplerV2(mode=backend).run(isa, shots=SHOTS)
    rec = {
        "provider": "honest-q", "backend": f"ibm:{backend.name}", "shots": SHOTS, "ibmJobId": run.job_id(),
        "traps": {"indices": job.indices, "secrets": job.secrets, "salt": job.salt}, "circuits": job.qasm(), "counts": None,
    }
    out.write_text(json.dumps(rec, indent=1))
    print(f"submitted {run.job_id()} on {backend.name}; status {run.status()}; saved {out}")


def fetch(out: Path) -> None:
    rec = json.loads(out.read_text())
    job = _service().job(rec["ibmJobId"])
    status = str(job.status())
    if status not in ("DONE", "JobStatus.DONE"):
        sys.exit(f"{rec['ibmJobId']}: {status}, try later")
    res = job.result()
    rec["counts"] = [dict(res[i].data.c.get_counts()) for i in range(len(rec["circuits"]))]
    out.write_text(json.dumps(rec, indent=1))
    hits = [rec["counts"][i].get(s, 0) for i, s in zip(rec["traps"]["indices"], rec["traps"]["secrets"])]
    print(f"{rec['backend']}: traps {rec['traps']['indices']} hits {hits}/{SHOTS}; saved {out}")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="coherence_q.ibm")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("submit")
    s.add_argument("out", type=Path)
    s.add_argument("--backend")
    s.add_argument("--seed", type=int)
    f = sub.add_parser("fetch")
    f.add_argument("out", type=Path)
    a = ap.parse_args(argv)
    submit(a.out, a.backend, a.seed) if a.cmd == "submit" else fetch(a.out)


if __name__ == "__main__":
    main()
