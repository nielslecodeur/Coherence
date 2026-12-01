"""Bonus (A8): run a Coherence job on real IBM quantum hardware.

The queue can take hours, so it is two steps. Credentials: QISKIT_IBM_TOKEN (+ QISKIT_IBM_INSTANCE),
or an account saved once with QiskitRuntimeService.save_account(...) under the name in
QISKIT_IBM_ACCOUNT (default "coherence"), which stays in ~/.qiskit, outside the repository.
The output file holds the circuits, the traps and the counts, never a credential.

    uv run python -m coherence_q.ibm submit <out.json> [--backend ibm_kingston] [--seed N]
    uv run python -m coherence_q.ibm fetch  <out.json>
    uv run python -m coherence_q.ibm submit <out.json> --fake FakeFez   # rehearsal: same path, local fake backend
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
    if token:
        return QiskitRuntimeService(channel="ibm_quantum_platform", token=token, instance=os.environ.get("QISKIT_IBM_INSTANCE"))
    try:
        return QiskitRuntimeService(name=os.environ.get("QISKIT_IBM_ACCOUNT", "coherence"))
    except Exception as e:  # no saved account
        sys.exit(f"set QISKIT_IBM_TOKEN or save an account (QiskitRuntimeService.save_account): {e}")


def _counts(res, n: int) -> list[dict]:
    return [dict(res[i].data.c.get_counts()) for i in range(n)]


def _hits(rec: dict) -> list[int]:
    return [rec["counts"][i].get(s, 0) for i, s in zip(rec["traps"]["indices"], rec["traps"]["secrets"])]


def submit(out: Path, backend_name: str | None, seed: int | None, fake: str | None = None) -> None:
    from qiskit.transpiler import generate_preset_pass_manager
    from qiskit_ibm_runtime import SamplerV2

    from .circuits import make_job

    if fake:
        from qiskit_ibm_runtime import fake_provider
        backend = getattr(fake_provider, fake)()
    else:
        service = _service()
        backend = service.backend(backend_name) if backend_name else service.least_busy(operational=True, simulator=False)
    job = make_job(seed=seed)
    pm = generate_preset_pass_manager(backend=backend, optimization_level=3)
    isa = pm.run(job.circuits)
    run = SamplerV2(mode=backend).run(isa, shots=SHOTS)
    rec = {
        "provider": "honest-q", "backend": f"{'fake' if fake else 'ibm'}:{backend.name}", "shots": SHOTS, "ibmJobId": None if fake else run.job_id(),
        "transpiled": {"depth": [c.depth() for c in isa], "twoQubitGates": [sum(n for g, n in c.count_ops().items() if g in ("cz", "ecr", "cx")) for c in isa]},
        "traps": {"indices": job.indices, "secrets": job.secrets, "salt": job.salt}, "circuits": job.qasm(), "counts": None,
    }
    if fake:
        rec["counts"] = _counts(run.result(), len(rec["circuits"]))
        out.write_text(json.dumps(rec, indent=1))
        print(f"{rec['backend']} (local rehearsal): traps {rec['traps']['indices']} hits {_hits(rec)}/{SHOTS}; saved {out}")
        return
    out.write_text(json.dumps(rec, indent=1))
    print(f"submitted {run.job_id()} on {backend.name}; status {run.status()}; saved {out}")


def fetch(out: Path) -> None:
    rec = json.loads(out.read_text())
    job = _service().job(rec["ibmJobId"])
    status = str(job.status())
    if status not in ("DONE", "JobStatus.DONE"):
        sys.exit(f"{rec['ibmJobId']}: {status}, try later")
    res = job.result()
    rec["counts"] = _counts(res, len(rec["circuits"]))
    try:
        rec["quantumSeconds"] = job.usage()
    except Exception:
        pass
    out.write_text(json.dumps(rec, indent=1))
    print(f"{rec['backend']}: traps {rec['traps']['indices']} hits {_hits(rec)}/{SHOTS}; saved {out}")


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="coherence_q.ibm")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("submit")
    s.add_argument("out", type=Path)
    s.add_argument("--backend")
    s.add_argument("--seed", type=int)
    s.add_argument("--fake", help="rehearse on a local fake backend, e.g. FakeFez (no IBM time used)")
    f = sub.add_parser("fetch")
    f.add_argument("out", type=Path)
    a = ap.parse_args(argv)
    submit(a.out, a.backend, a.seed, a.fake) if a.cmd == "submit" else fetch(a.out)


if __name__ == "__main__":
    main()
