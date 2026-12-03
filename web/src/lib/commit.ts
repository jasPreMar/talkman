// What of a history is committed, when some of its steps only changed the data a story is shown with.
//
// The host makes the commit and decides what goes into it (host/held.mjs). What it cannot know
// is which changes to a story's file were made with a change to the design: that is in the
// history, which the page keeps. So the page tells it, whenever the history changes.

import { isMockData } from "./stories";
import { dataOnly, type DesignState, type Timeline } from "./timeline";

/** One change to a file: the file before and after, and when it was made. */
export type CoupledStep = { before: string; code: string; at: number };

/**
 * For each file of mock data this history changed, the changes to it that went with a change
 * to the design and are part of the design as it stands: the step on screen and those it was
 * built on. Oldest first. A file all of whose changes were data, or were gone back from, is
 * named with none.
 *
 * `main` is the file the history is of. When that is itself a story's file, a story about no
 * one component, the changes to it are told the same way.
 */
export function coupled(t: Timeline, main?: string | null): Record<string, CoupledStep[]> {
  const files: Record<string, CoupledStep[]> = {};
  const byId = new Map(t.states.map((state) => [state.id, state]));
  const mainIsData = !!main && isMockData(main);
  /** The file a step changed when that file is mock data, with the file before and after. */
  const change = (state: DesignState): { path: string; before: string; code: string } | null => {
    if (state.side) return isMockData(state.side.path) ? state.side : null;
    if (!mainIsData || (state.kind !== "edit" && state.kind !== "repair")) return null;
    const before = state.parent ? byId.get(state.parent)?.code : undefined;
    return before === undefined || before === state.code ? null : { path: main!, before, code: state.code };
  };
  for (const state of t.states) {
    const changed = change(state);
    if (changed) files[changed.path] = [];
  }
  const seen = new Set<string>();
  for (let state = t.states[t.view]; state && !seen.has(state.id); state = state.parent ? byId.get(state.parent)! : undefined!) {
    seen.add(state.id);
    const changed = change(state);
    if (changed && !dataOnly(t.states, state.id, main)) files[changed.path].unshift({ before: changed.before, code: changed.code, at: state.at });
  }
  return files;
}
