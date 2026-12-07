import { describe, expect, it } from "vitest";
import { LEVEL_STEPS, LEVEL_STEP_MS, loudest, type Heard } from "./micLevel";

const at = (ms: number, level: number): Heard => ({ at: ms, level });

describe("loudest", () => {
  it("gives the loudest the microphone was in each short step before now, oldest first", () => {
    const now = 10_000;
    const levels = loudest([at(now - 120, 0.2), at(now - 110, 0.5), at(now - 40, 0.1), at(now - 10, 0.3)], now);
    expect(levels).toHaveLength(LEVEL_STEPS);
    expect(levels.slice(-3)).toEqual([0.5, 0, 0.3]);
  });

  it("leaves out what was heard longer ago than it reports on, and anything after now", () => {
    const now = 10_000;
    const levels = loudest([at(now - LEVEL_STEPS * LEVEL_STEP_MS - 5, 0.9), at(now + 30, 0.9)], now);
    expect(levels.every((level) => level === 0)).toBe(true);
  });

  it("is short enough to send with a message: three places and no more than one", () => {
    expect(loudest([at(9_990, 0.123456), at(9_995, 7)], 10_000).at(-1)).toBe(1);
    expect(loudest([at(9_990, 0.123456)], 10_000).at(-1)).toBe(0.123);
  });
});
