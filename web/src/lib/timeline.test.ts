import { describe, expect, it } from "vitest";
import { EMPTY, amend, append, follow, replayFrames, scrubTo, viewed, type DesignState, type Timeline } from "./timeline";

const state = (n: number): DesignState => ({
  id: `s${n}`,
  parent: n > 1 ? `s${n - 1}` : null,
  code: `code${n}`,
  label: `Label ${n}`,
  cause: "",
  kind: n === 1 ? "start" : "edit",
  at: n,
});

const build = (n: number): Timeline =>
  Array.from({ length: n }, (_, i) => state(i + 1)).reduce(append, EMPTY);

describe("append", () => {
  it("moves the view to the new state while following", () => {
    const t = build(3);
    expect(t.view).toBe(2);
    expect(t.following).toBe(true);
    expect(viewed(t)?.id).toBe("s3");
  });

  it("after scrubbing back, shows the new state and keeps every earlier one", () => {
    const t = append(scrubTo(build(5), 1), state(6));
    expect(t.states.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
    expect(t.view).toBe(5);
    expect(t.following).toBe(true);
  });
});

describe("scrubTo", () => {
  it("clamps to the range", () => {
    expect(scrubTo(build(3), -4).view).toBe(0);
    expect(scrubTo(build(3), 99).view).toBe(2);
  });

  it("stops following unless it lands on the last state", () => {
    expect(scrubTo(build(3), 0).following).toBe(false);
    expect(scrubTo(build(3), 2).following).toBe(true);
    expect(follow(scrubTo(build(3), 0)).view).toBe(2);
  });

  it("leaves an empty timeline alone", () => {
    expect(scrubTo(EMPTY, 3)).toBe(EMPTY);
  });
});

describe("replayFrames", () => {
  it("starts on the first state and ends on the last", () => {
    const frames = replayFrames(build(10));
    expect(frames[0]).toEqual({ index: 0, atMs: 0 });
    expect(frames.at(-1)?.index).toBe(9);
    expect(frames.map((f) => f.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("spans clamp(n * 120, 2000, 8000) ms", () => {
    expect(replayFrames(build(3)).at(-1)?.atMs).toBe(2000);
    expect(replayFrames(build(40)).at(-1)?.atMs).toBe(4800);
    expect(replayFrames(build(200)).at(-1)?.atMs).toBe(8000);
  });

  it("handles one state and none", () => {
    expect(replayFrames(build(1))).toEqual([{ index: 0, atMs: 0 }]);
    expect(replayFrames(EMPTY)).toEqual([]);
  });
});

describe("amend", () => {
  it("replaces the last state when that is the one being replaced", () => {
    const t = amend(build(3), state(4), "s3");
    expect(t.states.map((s) => s.id)).toEqual(["s1", "s2", "s4"]);
    expect(t.view).toBe(2);
    expect(t.following).toBe(true);
  });

  it("appends when the state to replace is not the last one", () => {
    const t = amend(build(3), state(4), "s2");
    expect(t.states.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4"]);
  });

  it("shows the amended state even after scrubbing back", () => {
    const t = amend(scrubTo(build(3), 0), state(4), "s3");
    expect(t.view).toBe(2);
  });
});
