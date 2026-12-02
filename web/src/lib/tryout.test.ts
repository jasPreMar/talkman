import { describe, expect, it } from "vitest";
import type { Seen } from "./protocol";
import { createTrier, type TrialFrame } from "./tryout";

const STAGE = { layout: "fit" as const, surface: "#ffffff" };

const seen = (id: string, since: string | null): Seen => ({
  id,
  since,
  first: since === null,
  view: [1200, 800],
  layout: "fit",
  elements: [],
  changes: [{ what: "changed", key: "0", tag: "button", line: 1, text: "Go", box: { width: [84, 800] } }],
  more: 0,
  beyond: 0,
});

/** A canvas that draws what it is given and reads it back, unless told otherwise. */
function canvas(over: { fails?: (code: string) => string | null; silent?: boolean } = {}) {
  const applied: { id: string; code: string; validate: boolean }[] = [];
  const stages: string[] = [];
  let last: string | null = null;
  const frame: TrialFrame = {
    onSeen: () => {},
    setStage: (layout) => stages.push(layout),
    apply: async (id, code, validate) => {
      applied.push({ id, code, validate });
      const error = over.fails?.(code) ?? null;
      if (error) return { ok: false, error };
      const since = last;
      last = id;
      if (!over.silent) setTimeout(() => frame.onSeen(seen(id, since)), 1);
      return { ok: true };
    },
  };
  return { frame, applied, stages };
}

describe("trying an edit out of sight", () => {
  it("draws what is on screen, then the edit, and gives what the edit changed", async () => {
    const { frame, applied, stages } = canvas();
    const tried = await createTrier(frame)("<a/>", "<b/>", STAGE);
    expect(applied.map((a) => [a.code, a.validate])).toEqual([
      ["<a/>", false],
      ["<b/>", true],
    ]);
    expect(stages).toEqual(["fit"]);
    expect(tried.ok && tried.seen.since).toBe(applied[0].id);
    expect(tried.ok && tried.seen.id).toBe(applied[1].id);
  });

  it("never draws two things under one name, since the canvas remembers what a name was", async () => {
    const { frame, applied } = canvas();
    const trier = createTrier(frame);
    await trier("<a/>", "<b/>", STAGE);
    await trier("<a/>", "<c/>", STAGE);
    expect(new Set(applied.map((a) => a.id)).size).toBe(4);
  });

  it("says why when the edit does not draw", async () => {
    const { frame } = canvas({ fails: (code) => (code === "<b" ? "SyntaxError: Unexpected token" : null) });
    expect(await createTrier(frame)("<a/>", "<b", STAGE)).toEqual({ ok: false, error: "SyntaxError: Unexpected token" });
  });

  it("does not blame the edit when what is on screen cannot be drawn out of sight", async () => {
    const { frame, applied } = canvas({ fails: (code) => (code === "<a/>" ? "ReferenceError" : null) });
    const tried = await createTrier(frame)("<a/>", "<b/>", STAGE);
    expect(tried).toMatchObject({ ok: false, broken: true });
    expect(applied).toHaveLength(1);
  });

  it("gives up when the canvas does not say what it drew", async () => {
    const { frame } = canvas({ silent: true });
    expect(await createTrier(frame, 20)("<a/>", "<b/>", STAGE)).toMatchObject({ ok: false, broken: true });
  });

  // Every edit is drawn out of sight before it is shown, so each one starts from the edit before
  // it, which the hidden canvas is still showing. Drawing that again would double the wait.
  it("does not draw what is on screen again when the hidden canvas is showing it already", async () => {
    const { frame, applied } = canvas();
    const trier = createTrier(frame);
    await trier("<a/>", "<b/>", STAGE);
    const tried = await trier("<b/>", "<c/>", STAGE);
    expect(applied.map((a) => a.code)).toEqual(["<a/>", "<b/>", "<c/>"]);
    expect(tried.ok && tried.seen.since).toBe(applied[1].id);
  });

  it("is still showing what is on screen after an edit that did not draw", async () => {
    const { frame, applied } = canvas({ fails: (code) => (code === "<b" ? "SyntaxError" : null) });
    const trier = createTrier(frame);
    await trier("<a/>", "<b", STAGE);
    expect(await trier("<a/>", "<c/>", STAGE)).toMatchObject({ ok: true });
    expect(applied.map((a) => a.code)).toEqual(["<a/>", "<b", "<c/>"]);
  });

  it("draws what is on screen again when the stage is another one", async () => {
    const { frame, applied } = canvas();
    const trier = createTrier(frame);
    await trier("<a/>", "<b/>", STAGE);
    await trier("<b/>", "<c/>", { layout: "fill", surface: "#ffffff" });
    expect(applied.map((a) => a.code)).toEqual(["<a/>", "<b/>", "<b/>", "<c/>"]);
  });

  it("draws what is on screen again when the canvas had nothing to measure the edit from", async () => {
    // Its window changed size since, say. A reading with nothing to compare it with says nothing of the edit.
    const { frame, applied } = canvas();
    const trier = createTrier(frame);
    await trier("<a/>", "<b/>", STAGE);
    const heard = frame.onSeen;
    let lost = true;
    frame.onSeen = (reading) => {
      heard(lost ? { ...reading, since: null, first: true, changes: [] } : reading);
      lost = false;
    };
    const tried = await trier("<b/>", "<c/>", STAGE);
    expect(applied.map((a) => a.code)).toEqual(["<a/>", "<b/>", "<c/>", "<b/>", "<c/>"]);
    expect(tried.ok && tried.seen.first).toBe(false);
  });

  it("does not trust what the hidden canvas is showing after it went quiet", async () => {
    const quiet = canvas({ silent: true });
    const trier = createTrier(quiet.frame, 20);
    await trier("<a/>", "<b/>", STAGE);
    await trier("<a/>", "<c/>", STAGE);
    expect(quiet.applied.map((a) => a.code)).toEqual(["<a/>", "<a/>"]);
  });

  it("tries one edit at a time", async () => {
    const { frame, applied } = canvas();
    const trier = createTrier(frame);
    await Promise.all([trier("<a/>", "<b/>", STAGE), trier("<a/>", "<c/>", STAGE)]);
    expect(applied.map((a) => a.code)).toEqual(["<a/>", "<b/>", "<a/>", "<c/>"]);
  });
});
