// Trying an edit out of sight.
//
// When a change did not do what was asked, the agent goes over it again and
// wants to know what another edit would do before the designer sees anything.
// A second canvas, the same as the one on screen and hidden behind it, draws
// it: first what is on screen now, then the edit. What that canvas reads back
// (see frame/look.ts) is what the edit would change.

import type { ApplyResult } from "./frame";
import type { Seen } from "./protocol";

/** The part of a canvas that trying needs. */
export type TrialFrame = {
  apply(id: string, code: string, validate: boolean): Promise<ApplyResult>;
  setStage(layout: "fill" | "fit", surface: string): void;
  onSeen: (seen: Seen) => void;
};

export type Tried =
  /** The edit drew. `seen` is what differs from what is on screen. */
  | { ok: true; seen: Seen }
  /** The edit did not draw, and why. With `broken`, the trying itself failed and says nothing about the edit. */
  | { ok: false; error: string; broken?: true };

const SEEN_WAIT_MS = 4000;

export function createTrier(frame: TrialFrame, waitMs = SEEN_WAIT_MS) {
  const waiting = new Map<string, (seen: Seen | null) => void>();
  frame.onSeen = (seen) => waiting.get(seen.id)?.(seen);

  /** What the canvas reads back for `id`, or null when it never says. Ask before drawing. */
  const seenFor = (id: string) => {
    let settle: (seen: Seen | null) => void = () => {};
    const promise = new Promise<Seen | null>((resolve) => {
      const timer = setTimeout(() => settle(null), waitMs);
      settle = (seen) => {
        clearTimeout(timer);
        waiting.delete(id);
        resolve(seen);
      };
      waiting.set(id, settle);
    });
    return { promise, forget: () => settle(null) };
  };

  let count = 0;
  let queue: Promise<unknown> = Promise.resolve();
  /** What the canvas has drawn and read back, and on which stage: the next edit to it is measured from that reading. */
  let showing: { code: string; stage: string } | null = null;

  async function once(
    base: string,
    code: string,
    stage: { layout: "fill" | "fit"; surface: string },
    afresh = false,
  ): Promise<Tried> {
    // The canvas keeps what it compiled under each name, so every drawing gets its own.
    count += 1;
    const baseId = `base-${count}`;
    const tryId = `try-${count}`;
    const on = `${stage.layout} ${stage.surface}`;

    // What is on screen now has to be drawn and read back before the edit is: the edit is
    // measured from the last thing the canvas looked at. When every edit is tried before it
    // is shown, that is most often what the canvas is showing already, from the edit before.
    const reuse = !afresh && showing !== null && showing.code === base && showing.stage === on;
    if (!reuse) {
      showing = null;
      // The same stage as the canvas on screen, or sizes would not mean the same.
      frame.setStage(stage.layout, stage.surface);
      const before = seenFor(baseId);
      const first = await frame.apply(baseId, base, false);
      if (!first.ok) {
        before.forget();
        return { ok: false, broken: true, error: `What is on screen could not be drawn out of sight: ${first.error ?? ""}` };
      }
      if (!(await before.promise)) return { ok: false, broken: true, error: "The hidden canvas did not say what it drew." };
      showing = { code: base, stage: on };
    }

    const after = seenFor(tryId);
    const second = await frame.apply(tryId, code, true);
    if (!second.ok) {
      // The canvas keeps showing what it showed.
      after.forget();
      return { ok: false, error: second.error ?? "It did not draw." };
    }
    const seen = await after.promise;
    if (!seen) {
      showing = null;
      return { ok: false, broken: true, error: "The hidden canvas did not say what it drew." };
    }
    showing = { code, stage: on };
    // The canvas had nothing to measure from after all (its window changed size since, say).
    // That says nothing of the edit, so it is drawn again from what is on screen.
    if (seen.first && reuse) return once(base, code, stage, true);
    return { ok: true, seen };
  }

  /** Draw `base`, then `code`, out of sight, and say what `code` changes. One at a time. */
  return (base: string, code: string, stage: { layout: "fill" | "fit"; surface: string }): Promise<Tried> => {
    const run = queue.then(() => once(base, code, stage));
    queue = run.catch(() => {});
    return run;
  };
}
