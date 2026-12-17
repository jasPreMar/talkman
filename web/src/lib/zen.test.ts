import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createZen } from "./zen";

describe("Talkman's controls getting out of the way", () => {
  let hidden: boolean[];
  let busy: boolean;
  const make = () => createZen((now) => hidden.push(now), { idleMs: 4000, settleMs: 500, busy: () => busy });

  beforeEach(() => {
    vi.useFakeTimers();
    hidden = [];
    busy = false;
  });
  afterEach(() => vi.useRealTimers());

  it("hides them once the pointer has rested, and brings them back when it moves", () => {
    const zen = make();
    vi.advanceTimersByTime(3999);
    expect(hidden).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(hidden).toEqual([true]);
    zen.moved();
    expect(hidden).toEqual([true, false]);
  });

  it("starts the wait again each time the pointer moves", () => {
    const zen = make();
    vi.advanceTimersByTime(3000);
    zen.moved();
    vi.advanceTimersByTime(3000);
    expect(hidden).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(hidden).toEqual([true]);
  });

  it("hides and shows them at once when asked to", () => {
    const zen = make();
    zen.toggle();
    expect(hidden).toEqual([true]);
    zen.toggle();
    expect(hidden).toEqual([true, false]);
    // Shown on purpose, they still go again when the pointer rests.
    vi.advanceTimersByTime(4000);
    expect(hidden).toEqual([true, false, true]);
  });

  it("does not take the hand settling after the keys for the pointer moving", () => {
    const zen = make();
    zen.toggle();
    vi.advanceTimersByTime(200);
    zen.moved();
    expect(hidden).toEqual([true]);
    vi.advanceTimersByTime(400);
    zen.moved();
    expect(hidden).toEqual([true, false]);
  });

  it("leaves them be while they are in use, and looks again a moment later", () => {
    const zen = make();
    busy = true;
    vi.advanceTimersByTime(4000);
    expect(hidden).toEqual([]);
    busy = false;
    vi.advanceTimersByTime(4000);
    expect(hidden).toEqual([true]);
    zen.dispose();
  });
});
