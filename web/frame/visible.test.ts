import { describe, expect, it } from "vitest";
import { hasNoSize } from "./visible";

describe("hasNoSize", () => {
  it("is true of a box with no width or no height", () => {
    expect(hasNoSize(0, 20, false)).toBe(true);
    expect(hasNoSize(120, 0.2, false)).toBe(true);
    expect(hasNoSize(120, 20, false)).toBe(false);
  });

  it("is not true of a line that is drawn with a stroke: an upright bar of an icon has no width of its own", () => {
    expect(hasNoSize(0, 12, true)).toBe(false);
    expect(hasNoSize(14, 0, true)).toBe(false);
  });

  it("is true of a stroked shape that is a single point", () => {
    expect(hasNoSize(0, 0, true)).toBe(true);
  });
});
