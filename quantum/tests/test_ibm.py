"""The IBM path, rehearsed on a local fake backend (no account, no IBM time)."""
import json

from coherence_q import ibm


def test_fake_rehearsal_writes_a_replayable_run(tmp_path):
    out = tmp_path / "run.json"
    ibm.submit(out, None, seed=7, fake="FakeKingston")
    rec = json.loads(out.read_text())
    assert rec["backend"] == "fake:fake_kingston" and rec["ibmJobId"] is None
    assert len(rec["circuits"]) == len(rec["counts"]) == 8
    assert all(sum(c.values()) == ibm.SHOTS for c in rec["counts"])
    assert all(len(k) == 12 and set(k) <= {"0", "1"} for c in rec["counts"] for k in c)
    # an honest run on a Heron noise model clears the 30 % threshold on every trap
    assert min(ibm._hits(rec)) > 300
    assert "token" not in out.read_text().lower()
