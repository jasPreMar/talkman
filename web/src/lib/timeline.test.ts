import { describe, expect, it } from "vitest";
import { EMPTY, amend, append, dataOnly, follow, replayFrames, scrubTo, sideFiles, viewed, type DesignState, type Timeline } from "./timeline";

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

describe("a step that changed another file", () => {
  const PANEL = "components/Panel.tsx";
  const side = (n: number, path: string, before: string, code: string): DesignState => ({
    ...state(n),
    code: "page", // the file being worked on is as it was
    side: { path, before, code },
  });
  const steps = (...states: DesignState[]): Timeline => states.reduce(append, EMPTY);

  it("holds that file's new content while the step, or a later one, is on screen", () => {
    const t = steps(state(1), side(2, PANEL, "old", "new"), state(3));
    expect(sideFiles(t)).toEqual({ [PANEL]: "new" });
    expect(sideFiles(scrubTo(t, 1))).toEqual({ [PANEL]: "new" });
  });

  it("puts the file back as it was when the designer goes back before the step", () => {
    const t = steps(state(1), side(2, PANEL, "old", "new"), state(3));
    expect(sideFiles(scrubTo(t, 0))).toEqual({ [PANEL]: "old" });
  });

  it("follows each file through several changes", () => {
    const t = steps(state(1), side(2, PANEL, "a", "b"), side(3, "ui/button.tsx", "x", "y"), side(4, PANEL, "b", "c"));
    expect(sideFiles(t)).toEqual({ [PANEL]: "c", "ui/button.tsx": "y" });
    expect(sideFiles(scrubTo(t, 2))).toEqual({ [PANEL]: "b", "ui/button.tsx": "y" });
    expect(sideFiles(scrubTo(t, 1))).toEqual({ [PANEL]: "b", "ui/button.tsx": "x" });
    expect(sideFiles(scrubTo(t, 0))).toEqual({ [PANEL]: "a", "ui/button.tsx": "x" });
  });

  it("is undone by going back in words, which adds a step that returns to an earlier one", () => {
    // "Undo that": the agent appends a jump whose parent is the state gone back to.
    const jump: DesignState = { ...state(3), code: "page", kind: "jump", parent: "s1" };
    const t = steps(state(1), side(2, PANEL, "old", "new"), jump);
    expect(sideFiles(t)).toEqual({ [PANEL]: "old" });
    // And a change made after going back builds on that.
    expect(sideFiles(append(t, side(4, PANEL, "old", "newer")))).toEqual({ [PANEL]: "newer" });
  });

  it("names nothing when no step touched another file", () => {
    expect(sideFiles(build(3))).toEqual({});
  });
});

describe("dataOnly", () => {
  const STORY = "stories/Card.stories.tsx";
  const step = (n: number, turn: number, path?: string): DesignState => ({
    ...state(n),
    turn,
    ...(path ? { side: { path, before: `before${n}`, code: `after${n}` } } : {}),
  });

  it("is a step that changed a story's data, when its message changed nothing else", () => {
    const states = [state(1), step(2, 1, STORY)];
    expect(dataOnly(states, "s2")).toBe(true);
  });

  it("is not a step that changed the design, in this file or another", () => {
    const states = [state(1), step(2, 1), step(3, 2, "src/Button.tsx")];
    expect(dataOnly(states, "s2")).toBe(false);
    expect(dataOnly(states, "s3")).toBe(false);
  });

  it("is not a change to a story made with a change to the design: that keeps the story working", () => {
    const states = [state(1), step(2, 1), step(3, 1, STORY), step(4, 2, STORY)];
    expect(dataOnly(states, "s3")).toBe(false);
    expect(dataOnly(states, "s4")).toBe(true);
  });

  it("does not become one when the change to the design is gone back from", () => {
    const back: DesignState = { ...state(5), kind: "jump", parent: "s1", turn: 3 };
    const states = [state(1), step(2, 1), step(3, 1, STORY), back];
    expect(dataOnly(states, "s3")).toBe(false);
  });

  it("is every change to the file itself, when that file is a story: a story about no one component", () => {
    const states = [state(1), step(2, 1), step(3, 2, "src/Button.tsx")];
    expect(dataOnly(states, "s2", STORY)).toBe(true);
    expect(dataOnly(states, "s3", STORY)).toBe(false);
    expect(dataOnly(states, "s1", STORY)).toBe(false);
    expect(dataOnly(states, "s2", "src/Card.tsx")).toBe(false);
  });

  it("goes by the step alone when a saved session does not say which message made it", () => {
    const old = { ...step(2, 0, STORY), turn: undefined };
    expect(dataOnly([state(1), { ...step(3, 0), turn: undefined }, old], "s2")).toBe(true);
  });
});
