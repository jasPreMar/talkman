import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IDLE_MS, createPresence } from "./presence";

describe("whether the pointer is pointing", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const seen: { pointing: boolean; idle: boolean }[] = [];
    const presence = createPresence((state) => seen.push(state));
    return { presence, seen };
  };

  it("points once the pointer moves over the design", () => {
    const { presence, seen } = setup();
    expect(presence.pointing()).toBe(false);
    presence.moved();
    expect(presence.pointing()).toBe(true);
    expect(seen).toEqual([{ pointing: true, idle: false }]);
  });

  it("stops pointing when the pointer has not moved for a while, and hides", () => {
    const { presence, seen } = setup();
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS - 1);
    expect(presence.pointing()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(presence.pointing()).toBe(false);
    expect(seen.at(-1)).toEqual({ pointing: false, idle: true });
  });

  it("points again the moment the pointer moves", () => {
    const { presence, seen } = setup();
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS);
    presence.moved();
    expect(presence.pointing()).toBe(true);
    expect(seen.at(-1)).toEqual({ pointing: true, idle: false });
  });

  it("each move starts the wait again", () => {
    const { presence } = setup();
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS - 100);
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS - 100);
    expect(presence.pointing()).toBe(true);
  });

  it("is not pointing over Talkman's own toolbar, which is off the design", () => {
    const { presence, seen } = setup();
    presence.moved();
    presence.left();
    expect(presence.pointing()).toBe(false);
    // Off the design the pointer is not hidden: it is in use somewhere else.
    expect(seen.at(-1)).toEqual({ pointing: false, idle: false });
    vi.advanceTimersByTime(IDLE_MS * 2);
    expect(seen).toHaveLength(2);
  });

  it("words keep a showing pointer showing, so it lasts through a long sentence", () => {
    const { presence } = setup();
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS - 500);
    presence.keep(); // a word was heard, or a key typed
    vi.advanceTimersByTime(IDLE_MS - 500);
    expect(presence.pointing()).toBe(true);
  });

  it("words do not bring back a pointer that is hidden or off the design", () => {
    const { presence } = setup();
    presence.moved();
    vi.advanceTimersByTime(IDLE_MS);
    presence.keep();
    expect(presence.pointing()).toBe(false);
    presence.moved();
    presence.left();
    presence.keep();
    expect(presence.pointing()).toBe(false);
  });
});
