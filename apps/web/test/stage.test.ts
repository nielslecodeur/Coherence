import { describe, expect, it } from "vitest";
import { stageProgress } from "../src/components/MonolithStage";

describe("monolith fade on scroll", () => {
  it("is fully visible at the top and gone after most of a screen", () => {
    expect(stageProgress(0, 900)).toBe(0);
    expect(stageProgress(270, 900)).toBeCloseTo(0.5);
    expect(stageProgress(5000, 900)).toBe(1);
    expect(stageProgress(-40, 900)).toBe(0);
    expect(stageProgress(10, 0)).toBe(1);
  });
});
