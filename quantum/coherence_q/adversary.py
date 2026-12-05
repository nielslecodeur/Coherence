"""Providers that look before they work, for the trap-resistance experiment (docs/experiments).

An adaptive provider inspects each circuit, runs the ones it believes are traps, and returns random
bits for the rest. Two ways to look:
  - structural: let the compiler cancel the disguise (pairs that undo each other), then call a circuit
    a trap if every rotation left is a multiple of pi/2 (a Clifford circuit: the Bernstein-Vazirani
    shape). No simulation, a few milliseconds per circuit.
  - simulate: compute the circuit's ideal output; a trap answers one bitstring with certainty.
    Works against any trap with a fixed answer, as long as the circuit is small enough to simulate
    (13 qubits here: trivially). A provider that can simulate could also answer the real circuits
    without a quantum computer; that is listed in the results, not counted as caught.
"""
from __future__ import annotations

import math
import random

from qiskit import QuantumCircuit, transpile
from qiskit.quantum_info import Statevector

from .circuits import N

ROTATIONS = {"rz", "rx", "ry", "p", "u", "u1", "u2", "u3", "rzz"}


def _unmeasured(qc: QuantumCircuit) -> tuple[QuantumCircuit, list[int]]:
    """The circuit without measurements, and which qubit feeds each classical bit."""
    body = QuantumCircuit(qc.num_qubits)
    measured = [0] * qc.num_clbits
    for inst in qc.data:
        if inst.operation.name == "measure":
            measured[qc.find_bit(inst.clbits[0]).index] = qc.find_bit(inst.qubits[0]).index
        else:
            body.append(inst.operation, [qc.find_bit(q).index for q in inst.qubits])
    return body, measured


def _clifford_angle(a: float) -> bool:
    k = a / (math.pi / 2)
    return abs(k - round(k)) < 1e-6


def structural(qc: QuantumCircuit) -> bool:
    body, _ = _unmeasured(qc)
    clean = transpile(body, basis_gates=["h", "x", "cx", "rz", "rx"], optimization_level=2)
    for inst in clean.data:
        if inst.operation.name in ROTATIONS and not all(_clifford_angle(float(p)) for p in inst.operation.params):
            return False
    return True


def simulate(qc: QuantumCircuit, threshold: float = 0.5) -> bool:
    body, measured = _unmeasured(qc)
    probs = Statevector(body).probabilities_dict(qargs=measured)
    return max(probs.values()) > threshold


DETECTORS = {"structural": structural, "simulate": simulate}


def random_counts(shots: int, rng: random.Random) -> dict[str, int]:
    c: dict[str, int] = {}
    for _ in range(shots):
        k = format(rng.getrandbits(N), f"0{N}b")
        c[k] = c.get(k, 0) + 1
    return c
