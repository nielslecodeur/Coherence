"""A real lab task in place of the stand-in circuits: QAOA for MaxCut on a 12-node graph.

The question the lab pays for: "sample good cuts of this graph". Each of the job's real circuits is
one point of a QAOA parameter sweep (depth p = 1), the way a lab scans angles before a longer run.
Everything has an independent reference, computed classically at this size:
  - the maximum cut, by brute force over the 4,096 assignments;
  - each circuit's ideal output distribution (statevector), hence its ideal mean cut;
  - the random baseline: a uniform assignment cuts each edge with probability 1/2.
A run's *signal* is the share of the ideal QAOA advantage over random guessing that survives:
    signal = (mean cut measured - |E|/2) / (ideal mean cut - |E|/2)
1.0 is a perfect machine, 0.0 is no better than coin flips. A circuit's result is *useful* at signal >= 0.5.

Circuits keep Coherence's shell (13 qubits, 12 measured, random physical permutation, cancelling pairs),
so they sit in a job next to the Bernstein-Vazirani traps of circuits.py.
"""
from __future__ import annotations

import math
import random
from dataclasses import dataclass

import numpy as np
from qiskit import QuantumCircuit
from qiskit.quantum_info import Statevector

from .circuits import N, WIDTH, _noise_pairs, _shell


@dataclass(frozen=True)
class Graph:
    n: int
    edges: tuple[tuple[int, int], ...]


def random_graph(seed: int, n: int = N, p: float = 0.3) -> Graph:
    """Erdős–Rényi G(n, p), resampled until connected."""
    rng = random.Random(seed)
    while True:
        edges = tuple((a, b) for a in range(n) for b in range(a + 1, n) if rng.random() < p)
        seen, todo = {0}, [0]
        while todo:
            v = todo.pop()
            for a, b in edges:
                for x, y in ((a, b), (b, a)):
                    if x == v and y not in seen:
                        seen.add(y); todo.append(y)
        if len(seen) == n:
            return Graph(n, edges)


def _cut_table(g: Graph) -> np.ndarray:
    """cut[z] for every assignment z (bit i of z = side of node i)."""
    z = np.arange(2 ** g.n)
    cut = np.zeros(2 ** g.n, dtype=np.int64)
    for a, b in g.edges:
        cut += ((z >> a) & 1) ^ ((z >> b) & 1)
    return cut


def max_cut(g: Graph) -> int:
    return int(_cut_table(g).max())


def cut_of(g: Graph, key: str) -> int:
    """Cut of a measured bitstring (Qiskit order: clbit i = node i = key[-1 - i])."""
    return sum(1 for a, b in g.edges if key[-1 - a] != key[-1 - b])


def _qaoa_logical(g: Graph, gamma: float, beta: float) -> QuantumCircuit:
    qc = QuantumCircuit(g.n)
    qc.h(range(g.n))
    for a, b in g.edges:
        qc.cx(a, b); qc.rz(2 * gamma, b); qc.cx(a, b)
    qc.rx(2 * beta, range(g.n))
    return qc


def ideal_mean_cut(g: Graph, gamma: float, beta: float) -> float:
    probs = Statevector(_qaoa_logical(g, gamma, beta)).probabilities()  # index z: bit i = qubit i
    return float(probs @ _cut_table(g))


def best_angles(g: Graph, grid: int = 16) -> tuple[float, float, float]:
    """p = 1 angles maximising the ideal mean cut on a grid: (gamma, beta, mean cut)."""
    best = (0.0, 0.0, -1.0)
    for i in range(1, grid):
        for j in range(1, grid // 2):
            gamma, beta = math.pi * i / grid, math.pi * j / grid
            m = ideal_mean_cut(g, gamma, beta)
            if m > best[2]:
                best = (gamma, beta, m)
    return best


def sweep(g: Graph, count: int, rng: random.Random) -> list[tuple[float, float]]:
    """The lab's scan: the best grid point and `count - 1` points around it."""
    gamma, beta, _ = best_angles(g)
    pts = [(gamma, beta)]
    while len(pts) < count:
        pts.append((gamma + rng.uniform(-0.25, 0.25), beta + rng.uniform(-0.15, 0.15)))
    return pts


def qaoa_circuit(g: Graph, gamma: float, beta: float, rng: random.Random) -> QuantumCircuit:
    """One QAOA point in Coherence's disguise: permuted qubits, cancelling pairs, 13 qubits, 12 measured."""
    assert g.n == N
    qc, p = _shell(rng)
    for i in range(N):
        qc.h(p[i])
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for a, b in g.edges:
        qc.cx(p[a], p[b]); qc.rz(2 * gamma, p[b]); qc.cx(p[a], p[b])
    for i in range(N):
        qc.rx(2 * beta, p[i])
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for i in range(N):
        qc.measure(p[i], i)
    return qc


@dataclass
class Task:
    """The lab's side of the job: the graph and, per real circuit, its angles and ideal mean cut."""
    graph: Graph
    angles: dict[int, tuple[float, float]]  # circuit index -> (gamma, beta)
    ideal: dict[int, float]
    best: int

    def signal(self, index: int, counts: dict[str, int]) -> float:
        shots = sum(counts.values())
        mean = sum(cut_of(self.graph, k) * v for k, v in counts.items()) / shots
        base = len(self.graph.edges) / 2
        return (mean - base) / (self.ideal[index] - base)

    def best_found(self, counts: dict[str, int]) -> int:
        return max(cut_of(self.graph, k) for k in counts)


def make_task(seed: int, real_indices: list[int], rng: random.Random) -> tuple[Task, dict[int, QuantumCircuit]]:
    g = random_graph(seed)
    pts = sweep(g, len(real_indices), rng)
    circuits, angles, ideal = {}, {}, {}
    for idx, (gamma, beta) in zip(real_indices, pts):
        circuits[idx] = qaoa_circuit(g, gamma, beta, rng)
        angles[idx] = (gamma, beta)
        ideal[idx] = ideal_mean_cut(g, gamma, beta)
    return Task(g, angles, ideal, max_cut(g)), circuits


__all__ = ["Graph", "Task", "random_graph", "max_cut", "cut_of", "ideal_mean_cut", "best_angles", "qaoa_circuit", "make_task", "WIDTH"]
