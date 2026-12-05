import random

from coherence_q.adversary import simulate, structural
from coherence_q.circuits import make_job
from coherence_q.experiment import experiment, markdown
from coherence_q.providers import honest_ideal
from coherence_q.workload import Graph, cut_of, max_cut, random_graph


def test_max_cut_by_brute_force_on_a_known_graph():
    square = Graph(4, ((0, 1), (1, 2), (2, 3), (3, 0)))
    assert max_cut(square) == 4
    triangle = Graph(3, ((0, 1), (1, 2), (0, 2)))
    assert max_cut(triangle) == 2


def test_cut_of_reads_qiskit_bit_order():
    g = Graph(3, ((0, 1),))
    assert cut_of(g, "001") == 1  # node 0 = last character
    assert cut_of(g, "100") == 0


def test_random_graph_is_connected_and_seeded():
    assert random_graph(7) == random_graph(7)
    assert len(random_graph(7).edges) >= 11


def test_qaoa_job_keeps_the_traps_and_its_reference():
    job = make_job(seed=12, workload="qaoa")
    assert len(job.circuits) == 8 and job.task is not None
    assert sorted(job.task.ideal) == [i for i in range(8) if i not in job.indices]
    counts = honest_ideal(job.circuits, shots=2000, seed=1)
    for i, s in zip(job.indices, job.secrets):
        assert counts[i] == {s: 2000}
    signals = [job.task.signal(i, counts[i]) for i in job.task.ideal]
    assert all(0.85 < x < 1.15 for x in signals), signals  # an ideal machine keeps the whole advantage


def test_random_answers_have_no_signal():
    job = make_job(seed=13, workload="qaoa")
    rng = random.Random(0)
    i = next(iter(job.task.ideal))
    noise = {}
    for _ in range(4000):
        k = format(rng.getrandbits(12), "012b")
        noise[k] = noise.get(k, 0) + 1
    assert abs(job.task.signal(i, noise)) < 0.2


def test_detectors_find_the_shipped_traps():
    """The audit's objection, as a test: today a provider that looks can tell the traps apart."""
    for seed in range(3):
        for w in ("standin", "qaoa"):
            job = make_job(seed=seed, workload=w)
            assert [i for i, c in enumerate(job.circuits) if structural(c)] == job.indices
            assert set(job.indices) <= {i for i, c in enumerate(job.circuits) if simulate(c)}


def test_experiment_reports_every_rate():
    r = experiment(1, ["ideal"], ["qaoa"], 0)
    d = r["workloads"]["qaoa"]
    assert d["cheaters"]["lazy"]["accepted_fraud"] == 0
    assert d["cheaters"]["adaptive-structural"]["accepted_fraud"] == 1
    assert d["honest"]["ideal"]["unjust_slash"] == 0
    assert "Accepted fraud" in markdown(r)
