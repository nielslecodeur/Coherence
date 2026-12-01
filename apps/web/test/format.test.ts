import { describe, expect, it } from "vitest";
import {
  formatBackend,
  formatBps,
  formatStatus,
  formatUqor,
  shortHash,
} from "../src/lib/format";

describe("formatUqor", () => {
  it("converts uqor to QOR with at most 6 decimals", () => {
    expect(formatUqor("0")).toBe("0 QOR");
    expect(formatUqor("1")).toBe("0.000001 QOR");
    expect(formatUqor("1000000")).toBe("1 QOR");
    expect(formatUqor("1500000")).toBe("1.5 QOR");
    expect(formatUqor("1234567890")).toBe("1,234.56789 QOR");
  });

  it("keeps every digit of large amounts (BigInt, no float loss)", () => {
    expect(formatUqor("12345678901234567890123")).toBe("12,345,678,901,234,567.890123 QOR");
    expect(formatUqor("1000000000000000000")).toBe("1,000,000,000,000 QOR");
  });

  it("accepts leading zeros", () => {
    expect(formatUqor("000001")).toBe("0.000001 QOR");
  });

  it("rejects negative, non-decimal and malformed strings", () => {
    for (const bad of ["-1", "1.5", "", " 1", "1 ", "abc", "1e6", "0x10", "+1", "1_000"]) {
      expect(() => formatUqor(bad)).toThrow(TypeError);
    }
  });
});

describe("formatBps", () => {
  it("formats basis points as a en-US percentage", () => {
    expect(formatBps(8090)).toBe("80.9%");
    expect(formatBps(1)).toBe("0.01%");
    expect(formatBps(3000)).toBe("30%");
    expect(formatBps(10)).toBe("0.1%");
    expect(formatBps(12345)).toBe("123.45%");
    expect(formatBps(0)).toBe("0%");
    expect(formatBps(10000)).toBe("100%");
    expect(formatBps(1000000)).toBe("10,000%");
  });

  it("rejects negative and non-integer values", () => {
    expect(() => formatBps(-1)).toThrow(RangeError);
    expect(() => formatBps(1.5)).toThrow(RangeError);
    expect(() => formatBps(Number.NaN)).toThrow(RangeError);
  });
});

describe("shortHash", () => {
  const hash = "0123456789abcdef0123456789abcdef";

  it("elides the middle with default head 8 and tail 6", () => {
    expect(shortHash(hash)).toBe("01234567…abcdef");
  });

  it("leaves short values intact", () => {
    expect(shortHash("abc")).toBe("abc");
    expect(shortHash("abcdefgh123456")).toBe("abcdefgh123456");
  });

  it("elides values just over the limit", () => {
    expect(shortHash("abcdefgh1234567")).toBe("abcdefgh…234567");
  });

  it("supports custom head and tail, including zero", () => {
    expect(shortHash("abcdefghijkl", 4, 4)).toBe("abcd…ijkl");
    expect(shortHash("abcdefghijkl", 4, 0)).toBe("abcd…");
    expect(shortHash("abcdefghijkl", 0, 4)).toBe("…ijkl");
  });

  it("rejects negative or non-integer head and tail", () => {
    expect(() => shortHash(hash, -1, 6)).toThrow(RangeError);
    expect(() => shortHash(hash, 8, 1.5)).toThrow(RangeError);
  });
});

describe("formatBackend", () => {
  it("maps known backends to readable labels", () => {
    expect(formatBackend("aer:fake_torino")).toBe("Aer · FakeTorino");
    expect(formatBackend("lazy:random")).toBe("Random answers");
    expect(formatBackend("ibm:ibm_kingston")).toBe("IBM Kingston");
  });

  it("returns unknown backends unchanged", () => {
    expect(formatBackend("foo:bar")).toBe("foo:bar");
    expect(formatBackend("constructor")).toBe("constructor");
  });
});

describe("formatStatus", () => {
  it("maps every job status to an English label", () => {
    expect(formatStatus("open")).toBe("Open");
    expect(formatStatus("running")).toBe("Running");
    expect(formatStatus("answered")).toBe("Answered");
    expect(formatStatus("verified")).toBe("Verified");
    expect(formatStatus("settled")).toBe("Settled");
    expect(formatStatus("final")).toBe("Finalized");
  });
});
