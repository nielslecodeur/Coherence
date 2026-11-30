"""Providers: Honest Q runs the circuits, Lazy Q returns random bits."""
from __future__ import annotations

import random

from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator

from .circuits import N


def honest_noisy(circuits: list[QuantumCircuit], shots: int, seed: int | None = None) -> list[dict[str, int]]:
    """Run on a simulator carrying the noise model of a real IBM Heron processor (FakeTorino)."""
    from qiskit_ibm_runtime.fake_provider import FakeTorino

    backend = AerSimulator.from_backend(FakeTorino(), seed_simulator=seed)
    tqs = transpile(circuits, backend, optimization_level=3, seed_transpiler=seed)
    res = backend.run(tqs, shots=shots).result()
    return [dict(res.get_counts(i)) for i in range(len(circuits))]


def honest_ideal(circuits: list[QuantumCircuit], shots: int, seed: int | None = None) -> list[dict[str, int]]:
    backend = AerSimulator(seed_simulator=seed)
    res = backend.run(transpile(circuits, backend), shots=shots).result()
    return [dict(res.get_counts(i)) for i in range(len(circuits))]


def lazy(circuits: list[QuantumCircuit], shots: int, seed: int | None = None) -> list[dict[str, int]]:
    """Never runs anything: uniform random bitstrings."""
    rng = random.Random(seed)
    out = []
    for _ in circuits:
        c: dict[str, int] = {}
        for _ in range(shots):
            k = format(rng.getrandbits(N), f"0{N}b")
            c[k] = c.get(k, 0) + 1
        out.append(c)
    return out
