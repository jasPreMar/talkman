import { describe, expect, it } from "vitest";
import { chooseSurface, contrast, type Rgba } from "./surface";

const WHITE: Rgba = [255, 255, 255, 1];
const NEAR_BLACK: Rgba = [10, 10, 10, 1];
const CLEAR: Rgba = [0, 0, 0, 0];
const hex = ([r, g, b]: Rgba) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, "0")).join("")}`;

describe("the surface a component is shown on by itself", () => {
  it("is the colour the app puts behind it", () => {
    // A dark page: light words, and nothing between the component and the page's own background.
    const page: Rgba = [11, 13, 16, 1];
    const surface = chooseSurface({ behind: [CLEAR, CLEAR, page], canvas: WHITE, text: [232, 234, 237, 1], preferred: WHITE });
    expect(hex(surface)).toBe("#0b0d10");
  });

  it("is the nearest thing with a colour of its own, not the page far behind it", () => {
    const card: Rgba = [30, 41, 59, 1];
    const surface = chooseSurface({ behind: [CLEAR, card, WHITE], canvas: WHITE, text: WHITE, preferred: WHITE });
    expect(hex(surface)).toBe("#1e293b");
  });

  it("is the browser's own page colour when the app sets none", () => {
    const surface = chooseSurface({ behind: [CLEAR, CLEAR], canvas: WHITE, text: [17, 17, 17, 1], preferred: NEAR_BLACK });
    expect(hex(surface)).toBe("#ffffff");
  });

  it("sees through a colour that is partly clear to what is behind it", () => {
    const veil: Rgba = [0, 0, 0, 0.5];
    const surface = chooseSurface({ behind: [veil, WHITE], canvas: WHITE, text: WHITE, preferred: WHITE });
    expect(hex(surface)).toBe("#808080");
  });

  it("never leaves the words unreadable: with no colour to go by it picks one they show on", () => {
    // White words over a picture or a gradient, which has no colour to read. The page behind is white.
    const light = chooseSurface({ behind: [CLEAR, WHITE], canvas: WHITE, text: WHITE, preferred: WHITE });
    expect(contrast(light, WHITE)).toBeGreaterThan(4.5);
    // And the other way round: dark words, when what was found behind them is dark.
    const dark = chooseSurface({ behind: [NEAR_BLACK], canvas: WHITE, text: [20, 20, 20, 1], preferred: NEAR_BLACK });
    expect(contrast(dark, [20, 20, 20, 1])).toBeGreaterThan(4.5);
  });

  it("uses Talkman's own surface for that when the words show on it", () => {
    const mid: Rgba = [120, 120, 120, 1];
    const surface = chooseSurface({ behind: [mid], canvas: WHITE, text: [128, 128, 128, 1], preferred: NEAR_BLACK });
    expect(hex(surface)).toBe("#0a0a0a");
  });

  it("goes by what is behind it when the component has no words to read", () => {
    const page: Rgba = [11, 13, 16, 1];
    expect(hex(chooseSurface({ behind: [page], canvas: WHITE, text: null, preferred: WHITE }))).toBe("#0b0d10");
  });
});

describe("contrast", () => {
  it("is 21 between black and white, and 1 between a colour and itself", () => {
    expect(contrast([0, 0, 0, 1], WHITE)).toBeCloseTo(21, 5);
    expect(contrast(WHITE, WHITE)).toBeCloseTo(1, 5);
  });
});
