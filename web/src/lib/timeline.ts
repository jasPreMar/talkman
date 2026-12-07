// The recording of a session: every state that reached the screen, in order.
// These functions are pure so scrubbing and replay are easy to reason about.
import type { Effect, SideChange, StateFields } from "./protocol";

/** `effect` is what the state did on screen, once the page has measured it. */
export type DesignState = StateFields & { at: number; effect?: Effect };

export type Timeline = {
  states: DesignState[];
  /** Index of the state on screen, or -1 when there are none. */
  view: number;
  /** True while the screen tracks the newest state. */
  following: boolean;
};

export const EMPTY: Timeline = { states: [], view: -1, following: true };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A new state always comes to the screen, wherever the designer had scrubbed. */
export function append(t: Timeline, state: DesignState): Timeline {
  return { states: [...t.states, state], view: t.states.length, following: true };
}

/**
 * More of the same step: the new state takes the place of the last one when
 * that is the state it replaces, so one instruction stays one entry.
 */
export function amend(t: Timeline, state: DesignState, replaces: string): Timeline {
  const last = t.states.at(-1);
  if (!last || last.id !== replaces) return append(t, state);
  const states = [...t.states.slice(0, -1), withSides(state, joinSides(sidesOf(last), sidesOf(state)))];
  return { states, view: states.length - 1, following: true };
}

/** Every other file of the project a step changed. */
export function sidesOf(state: Pick<StateFields, "side" | "sides">): SideChange[] {
  return [...(state.side ? [state.side] : []), ...(state.sides ?? [])];
}

/**
 * What a step did to other files once more of it has arrived: each file from what it was
 * before the step began to what the step has now left in it.
 */
function joinSides(earlier: SideChange[], later: SideChange[]): SideChange[] {
  const joined = earlier.map((change) => ({ ...change }));
  for (const change of later) {
    const same = joined.find((other) => other.path === change.path);
    if (same) same.code = change.code;
    else joined.push({ ...change });
  }
  return joined;
}

function withSides(state: DesignState, changes: SideChange[]): DesignState {
  const next: DesignState = { ...state };
  delete next.side;
  delete next.sides;
  const [first, ...others] = changes;
  if (first) next.side = first;
  if (others.length) next.sides = others;
  return next;
}

export const OUTSIDE_LABEL = "Changed outside Pablo";

/**
 * The file was changed outside Pablo, in an editor or by another tool. What it
 * holds now becomes a step of its own, built on what was on screen, so undo
 * steps back over it and redo brings it back. Its id has a letter of its own,
 * so it never meets an id the agent is giving a change at the same moment.
 */
export function outsideStep(t: Timeline, code: string, at: number): Timeline {
  const highest = Math.max(0, ...t.states.map((s) => Number(s.id.replace(/\D/g, "")) || 0));
  const state: DesignState = {
    id: `o${highest + 1}`,
    parent: viewed(t)?.id ?? null,
    code,
    label: OUTSIDE_LABEL,
    cause: "",
    kind: "outside",
    at,
  };
  return append(t, state);
}

export function scrubTo(t: Timeline, index: number): Timeline {
  if (t.states.length === 0) return t;
  const view = clamp(Math.round(index), 0, t.states.length - 1);
  return { ...t, view, following: view === t.states.length - 1 };
}

/**
 * What the other files of the project should hold for the state on screen.
 *
 * A step can change another file and leave this one alone, when the change
 * belonged to a component this file only uses. Going back before such a step
 * puts that file back as it was, and going forward again restores the change.
 * A step that returns to an earlier state ("undo that") takes the other files
 * back to what they were then. Only files some step changed are named.
 */
export function sideFiles(t: Timeline): Record<string, string> {
  /** Each file as it was before any step touched it. */
  const original: Record<string, string> = {};
  const held: Record<string, string>[] = [];
  const at = new Map<string, number>();
  t.states.forEach((state, index) => {
    // A jump, and a change made outside Pablo, are built on their parent, wherever it is in the history.
    const back = (state.kind === "jump" || state.kind === "outside") && state.parent !== null ? at.get(state.parent) : undefined;
    const now = { ...(back !== undefined ? held[back] : held[index - 1]) };
    for (const change of sidesOf(state)) {
      if (!(change.path in original)) original[change.path] = change.before;
      now[change.path] = change.code;
    }
    held.push(now);
    at.set(state.id, index);
  });
  return { ...original, ...held[t.view] };
}

export function follow(t: Timeline): Timeline {
  return scrubTo(t, t.states.length - 1);
}

export function viewed(t: Timeline): DesignState | null {
  return t.states[t.view] ?? null;
}

export type ReplayFrame = { index: number; atMs: number };

export const REPLAY_MS_PER_STATE = 120;
export const REPLAY_MIN_MS = 2000;
export const REPLAY_MAX_MS = 8000;

export function replayDuration(count: number): number {
  return clamp(count * REPLAY_MS_PER_STATE, REPLAY_MIN_MS, REPLAY_MAX_MS);
}

/** A time-lapse: first state to last in a few seconds, whatever the session's real length. */
export function replayFrames(t: Timeline): ReplayFrame[] {
  const count = t.states.length;
  if (count === 0) return [];
  if (count === 1) return [{ index: 0, atMs: 0 }];
  const total = replayDuration(count);
  return t.states.map((_, index) => ({ index, atMs: Math.round((index * total) / (count - 1)) }));
}
