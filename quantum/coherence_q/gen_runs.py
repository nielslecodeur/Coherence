"""Write real runs for the fixtures: python -m coherence_q.gen_runs <out_dir>"""
import json, sys, time
from pathlib import Path

from .circuits import make_job
from .providers import honest_noisy, lazy

SHOTS = 1000
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
for name, run, seed in [("honest-q", honest_noisy, 11), ("lazy-q", lazy, 22)]:
    job = make_job(seed=seed)
    t = time.time()
    counts = run(job.circuits, SHOTS, seed=seed)
    rec = {"provider": name, "backend": "aer:fake_torino" if name == "honest-q" else "lazy:random",
           "shots": SHOTS, "traps": {"indices": job.indices, "secrets": job.secrets, "salt": job.salt},
           "circuits": job.qasm(), "counts": counts}
    (out / f"{name}.json").write_text(json.dumps(rec, indent=1))
    hits = [counts[i].get(s, 0) for i, s in zip(job.indices, job.secrets)]
    print(f"{name}: traps {job.indices} hits {hits}/{SHOTS} in {time.time()-t:.1f}s")
