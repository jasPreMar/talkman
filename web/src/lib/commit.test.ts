import { describe, expect, it } from "vitest";
import { coupled } from "./commit";
import { EMPTY, append, scrubTo, type DesignState } from "./timeline";

const STORY = "stories/Card.stories.tsx";
const state = (n: number, turn: number, more: Partial<DesignState> = {}): DesignState => ({
  id: `s${n}`,
  parent: n > 1 ? `s${n - 1}` : null,
  code: `code${n}`,
  label: `Label ${n}`,
  cause: "",
  kind: n === 1 ? "start" : "edit",
  at: n,
  turn,
  ...more,
});
const side = (path: string, n: number) => ({ side: { path, before: `before${n}`, code: `after${n}` } });
const history = (...states: DesignState[]) => states.reduce(append, EMPTY);

describe("coupled", () => {
  it("names nothing for a history that never changed a story's data", () => {
    expect(coupled(history(state(1, 0), state(2, 1), state(3, 2, side("src/Button.tsx", 3))))).toEqual({});
  });

  it("names a story's file with no changes when all that was done to it was data", () => {
    expect(coupled(history(state(1, 0), state(2, 1, side(STORY, 2))))).toEqual({ [STORY]: [] });
  });

  it("gives the changes that went with the design, oldest first, and not the data around them", () => {
    const t = history(
      state(1, 0),
      state(2, 1, side(STORY, 2)),
      state(3, 2),
      state(4, 2, side(STORY, 4)),
      state(5, 3, side(STORY, 5)),
      state(6, 4, side("src/mocks/users.ts", 6)),
      state(7, 4),
    );
    expect(coupled(t)).toEqual({
      [STORY]: [{ before: "before4", code: "after4", at: 4 }],
      "src/mocks/users.ts": [{ before: "before6", code: "after6", at: 6 }],
    });
  });

  it("leaves out a change that was gone back from, by going through the history", () => {
    const t = history(state(1, 0), state(2, 1), state(3, 1, side(STORY, 3)));
    expect(coupled(scrubTo(t, 0))).toEqual({ [STORY]: [] });
    expect(coupled(scrubTo(t, 2))[STORY]).toHaveLength(1);
  });

  it("leaves out a change that was gone back from by asking, and keeps what came before it", () => {
    const t = history(
      state(1, 0),
      state(2, 1),
      state(3, 1, side(STORY, 3)),
      state(4, 2),
      state(5, 2, side(STORY, 5)),
      // Back to how it was after the first of the two.
      state(6, 3, { kind: "jump", parent: "s3" }),
    );
    expect(coupled(t)).toEqual({ [STORY]: [{ before: "before3", code: "after3", at: 3 }] });
  });

  it("gives the changes to the open file itself, when that file is a story and they went with the design", () => {
    const t = history(state(1, 0), state(2, 1), state(3, 2), state(4, 2, side("src/Button.tsx", 4)));
    expect(coupled(t, STORY)).toEqual({ [STORY]: [{ before: "code2", code: "code3", at: 3 }] });
    expect(coupled(history(state(1, 0), state(2, 1)), STORY)).toEqual({ [STORY]: [] });
    expect(coupled(t, "src/Card.tsx")).toEqual({});
  });
});
