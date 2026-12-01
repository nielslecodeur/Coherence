import io
import json
import sys

from coherence_q import cli


def _call(argv, stdin=None, capsys=None, monkeypatch=None):
    if stdin is not None:
        monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(stdin)))
    cli.main(argv)
    return json.loads(capsys.readouterr().out)


def test_make_job_then_run_ideal_hits_every_trap(capsys, monkeypatch):
    job = _call(["make-job", "--seed", "5"], capsys=capsys)
    assert len(job["circuits"]) == 8 and len(job["traps"]["indices"]) == 3
    res = _call(["run", "--provider", "honest-ideal", "--seed", "1"], {"circuits": job["circuits"], "shots": 100}, capsys, monkeypatch)
    assert res["backend"] == "aer:ideal"
    for i, s in zip(job["traps"]["indices"], job["traps"]["secrets"]):
        assert res["counts"][i] == {s: 100}


def test_lazy_run_returns_noise(capsys, monkeypatch):
    job = _call(["make-job", "--seed", "6"], capsys=capsys)
    res = _call(["run", "--provider", "lazy", "--seed", "2"], {"circuits": job["circuits"], "shots": 200}, capsys, monkeypatch)
    assert all(sum(c.values()) == 200 for c in res["counts"])
    for i, s in zip(job["traps"]["indices"], job["traps"]["secrets"]):
        assert res["counts"][i].get(s, 0) < 10
