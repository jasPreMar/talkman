import { describe, expect, it } from "vitest";
import { centring } from "./centre";

const VIEW = { width: 1000, height: 800 };
const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

describe("where a story's drawing goes to be in the middle", () => {
  it("moves something with a size of its own from the top left to the middle", () => {
    // A card of 300 by 200, where Storybook's padding of 16 puts it.
    expect(centring(box(16, 16, 300, 200), VIEW)).toEqual({ x: 334, y: 284 });
  });

  it("leaves the width of something that fills it to the page, it being responsive, and centres it up and down", () => {
    expect(centring(box(16, 16, 968, 200), VIEW)).toEqual({ x: 0, y: 284 });
    expect(centring(box(0, 0, 1000, 120), VIEW)).toEqual({ x: 0, y: 340 });
  });

  it("leaves something that fills the window alone", () => {
    expect(centring(box(16, 16, 968, 2000), VIEW)).toEqual({ x: 0, y: 0 });
  });

  it("centres across, and leaves it at the top, when it is taller than the window", () => {
    expect(centring(box(16, 16, 300, 1200), VIEW)).toEqual({ x: 334, y: 0 });
  });

  it("leaves a story that draws nothing alone", () => {
    expect(centring(null, VIEW)).toEqual({ x: 0, y: 0 });
    expect(centring(box(16, 16, 0, 0), VIEW)).toEqual({ x: 0, y: 0 });
  });
});
