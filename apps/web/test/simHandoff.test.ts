import { describe, expect, it } from "vitest";
import { parseSimPicks } from "../src/lib/simHandoff";

describe("handing the machine-screen picks to the simulation", () => {
  it("passes 3 distinct circuits, sorted", () => {
    expect(parseSimPicks({ picks: [6, 1, 4] })).toEqual([1, 4, 6]);
  });
  it("drops anything else", () => {
    for (const bad of [undefined, null, {}, { picks: [1, 2] }, { picks: [1, 1, 2] }, { picks: [1, 2, 8] }, { picks: [1, 2, 2.5] }, { picks: ["1", 2, 3] }, { picks: [1, 2, 3, 4] }]) {
      expect(parseSimPicks(bad)).toBeUndefined();
    }
  });
});
