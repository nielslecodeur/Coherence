"""Job circuits for Coherence: real circuits and Bernstein-Vazirani traps that look alike.

Every circuit has 13 qubits (12 data + 1 ancilla) and measures the 12 data qubits
into 12 classical bits. Bit order is Qiskit's: classical bit 0 is the rightmost
character of a counts key.

Disguise (decision D3): physical qubits are permuted at random (the measurement
map undoes it, so a trap still answers its secret), and gate pairs that cancel
are sprinkled in. A provider sees valid circuits of the same width, depth range
and gate set; recognising a trap takes analysis, not a glance. Limits are stated
in docs/threat-model.md.
"""
from __future__ import annotations

import random
import secrets as pysecrets
from dataclasses import dataclass

from qiskit import QuantumCircuit, qasm3

N = 12  # data qubits
WIDTH = N + 1


def _noise_pairs(qc: QuantumCircuit, rng: random.Random, count: int) -> None:
    """Insert gate pairs that cancel exactly: RZ(t) RZ(-t), CX CX, X X."""
    for _ in range(count):
        kind = rng.randrange(3)
        if kind == 0:
            q, t = rng.randrange(WIDTH), rng.uniform(0.1, 3.0)
            qc.rz(t, q); qc.rz(-t, q)
        elif kind == 1:
            a, b = rng.sample(range(WIDTH), 2)
            qc.cx(a, b); qc.cx(a, b)
        else:
            q = rng.randrange(WIDTH)
            qc.x(q); qc.x(q)


def _shell(rng: random.Random) -> tuple[QuantumCircuit, list[int]]:
    perm = list(range(WIDTH))
    rng.shuffle(perm)  # logical qubit i lives on physical perm[i]
    return QuantumCircuit(WIDTH, N), perm


def trap(secret: str, rng: random.Random) -> QuantumCircuit:
    """Bernstein-Vazirani: one ideal run returns `secret` (Qiskit order) with certainty."""
    assert len(secret) == N and set(secret) <= {"0", "1"}
    qc, p = _shell(rng)
    anc = p[N]
    qc.x(anc)
    for i in range(WIDTH):
        qc.h(p[i])
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for i, bit in enumerate(reversed(secret)):  # reversed: char -1 is clbit 0
        if bit == "1":
            qc.cx(p[i], anc)
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for i in range(N):
        qc.h(p[i])
    for i in range(N):
        qc.measure(p[i], i)
    return qc


def real(rng: random.Random) -> QuantumCircuit:
    """A stand-in for the lab's workload: same width and gate set, phases instead of a fixed answer."""
    qc, p = _shell(rng)
    for i in range(WIDTH):
        qc.h(p[i])
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for _ in range(rng.randrange(6, 12)):
        a, b = rng.sample(range(N), 2)
        qc.cx(p[a], p[b])
        qc.rz(rng.uniform(0.1, 3.0), p[b])
    _noise_pairs(qc, rng, rng.randrange(4, 9))
    for i in range(N):
        qc.h(p[i])
    for i in range(N):
        qc.measure(p[i], i)
    return qc


@dataclass
class Job:
    circuits: list[QuantumCircuit]
    indices: list[int]
    secrets: list[str]
    salt: str
    task: object | None = None  # workload.Task when the real circuits are a lab task with a reference

    def qasm(self) -> list[str]:
        return [qasm3.dumps(c) for c in self.circuits]


def make_job(circuit_count: int = 8, trap_count: int = 3, seed: int | None = None, workload: str = "standin") -> Job:
    """workload: "standin" (real() circuits, no reference) or "qaoa" (workload.py: MaxCut, brute-force reference)."""
    rng = random.Random(seed) if seed is not None else random.SystemRandom()
    indices = sorted(rng.sample(range(circuit_count), trap_count))
    secrets = []
    circuits = []
    task = None
    if workload == "qaoa":
        from .workload import make_task
        task, qaoa = make_task(rng.getrandbits(32), [i for i in range(circuit_count) if i not in indices], rng)
    elif workload != "standin":
        raise ValueError(f"unknown workload {workload!r}")
    for i in range(circuit_count):
        if i in indices:
            s = "".join(rng.choice("01") for _ in range(N))
            if set(s) == {"0"}:
                s = "1" + s[1:]
            secrets.append(s)
            circuits.append(trap(s, rng))
        else:
            circuits.append(qaoa[i] if task else real(rng))
    salt = pysecrets.token_hex(32) if seed is None else "%064x" % rng.getrandbits(256)
    return Job(circuits, indices, secrets, salt, task)
