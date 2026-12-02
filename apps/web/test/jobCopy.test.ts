import { describe, expect, it } from "vitest";
import type { JobStatus } from "@coherence/types";
import { jobHeaderCopy, resultLine, verdictCopy, type JobCopyState } from "../src/lib/jobCopy";
import { formatBackend } from "../src/lib/format";

function state(status: JobStatus, pass?: boolean, settled = false): JobCopyState {
  return {
    status,
    verdict: pass === undefined ? undefined : { pass },
    settlementBatch: settled ? { status: "finalized" } : undefined,
  };
}

describe("verdict copy", () => {
  it("orders a verified payment without claiming it was already released", () => {
    const copy = verdictCopy(state("verified", true), "Honest Q", "30 QOR");
    expect(copy.title).toBe("Work verified. Payment ordered.");
    expect(copy.detail).toContain("to be released");
    expect(copy.detail).toContain("not yet in a final settlement batch");
  });

  it("reports a settled payment in the past", () => {
    const copy = verdictCopy(state("final", true, true), "Honest Q", "30 QOR");
    expect(copy.title).toBe("Work verified. Provider paid.");
    expect(copy.detail).toContain("released to the provider");
  });

  it("orders a slash with the actual provider name before settlement", () => {
    const copy = verdictCopy(state("verified", false), "Other Q", "30 QOR");
    expect(copy.title).toBe("Payment refused. Bond slash ordered.");
    expect(copy.detail).toContain("Other Q");
    expect(copy.detail).not.toContain("Lazy Q");
    expect(copy.detail).not.toContain("slashed bond");
    expect(copy.detail).toContain("not yet in a final settlement batch");
  });

  it("reports the actual provider after a settled slash", () => {
    const copy = verdictCopy(state("final", false, true), "Other Q", "30 QOR");
    expect(copy.title).toBe("Payment refused. Bond slashed.");
    expect(copy.detail).toContain("Other Q’s slashed bond");
  });
});

describe("job header copy", () => {
  it("does not describe an open job as answered", () => {
    const copy = jobHeaderCopy(state("open"), "Other Q");
    expect(copy.title).toBe("Other Q job is open.");
    expect(copy.lede).toContain("has not returned results");
  });

  it("does not describe a running job as answered", () => {
    const copy = jobHeaderCopy(state("running"), "Other Q");
    expect(copy.title).toBe("Other Q is running the job.");
    expect(copy.lede).toContain("Results and the watchtower verdict are still pending");
  });

  it("keeps the answered copy only for an answered job", () => {
    const copy = jobHeaderCopy(state("answered"), "Other Q");
    expect(copy.title).toBe("Other Q has answered.");
    expect(copy.lede).toContain("committed to its results");
  });

  it("orders payment without claiming settlement for a verified job", () => {
    const copy = jobHeaderCopy(state("verified", true), "Honest Q");
    expect(copy.lede).toContain("orders the release");
    expect(copy.lede).toContain("settlement is still pending");
    expect(copy.lede).not.toContain("releases the escrowed");
  });
});

describe("settled copy follows finality (audit #7, item 8)", () => {
  it("a batch that is not final yet does not say 'paid'", () => {
    const job = { status: "settled" as const, verdict: { pass: true }, settlementBatch: { status: "pending" } };
    expect(verdictCopy(job, "Honest Q", "10 QOR").title).toBe("Work verified. Payment ordered.");
  });

  it("a rejected batch does not say 'slashed'", () => {
    const job = { status: "settled" as const, verdict: { pass: false }, settlementBatch: { status: "rejected" } };
    expect(verdictCopy(job, "Lazy Q", "10 QOR").title).toBe("Payment refused. Bond slash ordered.");
  });
});

describe("job row result line", () => {
  const base = { status: "final" as JobStatus };
  it("names the backend when the read model knows it", () => {
    expect(resultLine({ ...base, backend: "aer:fake_torino" })).toBe(formatBackend("aer:fake_torino"));
  });
  it("never says pending once the provider has committed its results (diana jobs carry no backend)", () => {
    expect(resultLine({ ...base, resultRoot: "ab".repeat(32) })).toBe("Results sealed with ML-KEM-1024");
    expect(resultLine({ status: "answered", resultRoot: "ab".repeat(32) })).not.toMatch(/pending/i);
  });
  it("says pending only before any result", () => {
    expect(resultLine({ status: "open" })).toBe("Quantum result pending");
    expect(resultLine({ status: "running" })).toBe("Quantum result pending");
  });
});
