import random

from coherence_q.circuits import N, WIDTH, make_job, trap
from coherence_q.providers import honest_ideal, lazy


def test_disguised_trap_returns_its_secret_on_an_ideal_machine():
    rng = random.Random(1)
    for _ in range(5):
        s = "".join(rng.choice("01") for _ in range(N))
        counts = honest_ideal([trap(s, rng)], shots=200, seed=1)[0]
        assert counts == {s: 200}


def test_traps_and_real_circuits_have_the_same_shape():
    job = make_job(seed=3)
    assert len(job.circuits) == 8 and len(job.indices) == 3
    assert all(c.num_qubits == WIDTH and c.num_clbits == N for c in job.circuits)
    gates = [set(c.count_ops()) for c in job.circuits]
    assert all({"h", "cx", "measure"} <= g for g in gates)


def test_lazy_provider_misses_traps():
    job = make_job(seed=4)
    counts = lazy(job.circuits, 1000, seed=4)
    for i, s in zip(job.indices, job.secrets):
        assert counts[i].get(s, 0) < 20
