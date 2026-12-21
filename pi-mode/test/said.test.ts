// What a page says, checked where it arrives: each kind with exactly what goes with it, or nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PAGE_KINDS, saidOf } from "../said.ts";

test("each kind a page says is taken with exactly what goes with it", () => {
  const good: Record<string, unknown>[] = [
    { type: "hello", url: "http://localhost:3400/" },
    { type: "hello", url: "http://localhost:3400/", failing: true },
    { type: "page", failing: false },
    { type: "front" },
    { type: "error", message: "Cannot read properties of undefined" },
    { type: "drawn", piece: 3 },
    { type: "ink", on: true },
    { type: "ask", text: "make it blue" },
    { type: "model", id: "p/small" },
    { type: "mic", id: "usb-1" },
    { type: "effort", level: "auto" },
    { type: "voice" },
    { type: "computer" },
    { type: "undo" },
    { type: "redo" },
    { type: "reset" },
    { type: "dials" },
    { type: "end" },
    { type: "stop" },
    { type: "start" },
    { type: "version" },
    { type: "version", name: "Bolder" },
    { type: "select", id: 2 },
    { type: "remove", id: 2 },
    { type: "rename", id: 1, name: "Start" },
  ];
  for (const one of good) assert.deepEqual(saidOf(one), one, JSON.stringify(one));
  // Every kind a page may say is among those, or is what is pointed at, below.
  assert.deepEqual([...new Set([...good.map((one) => one.type), "pointed"])].sort(), [...PAGE_KINDS].sort());
});

test("what is pointed at is taken as a list of elements, and whether it is kept", () => {
  assert.deepEqual(saidOf({ type: "pointed", all: [{ tag: "button", text: "Choose" }, { nonsense: 1 }, "x", { tag: "p", hover: true }] }), { type: "pointed", all: [{ tag: "button", text: "Choose" }, { tag: "p", hover: true }], kept: false });
  assert.deepEqual(saidOf({ type: "pointed", tag: "h1" }), { type: "pointed", all: [{ tag: "h1" }], kept: false });
  assert.deepEqual(saidOf({ type: "pointed", none: true, kept: true }), { type: "pointed", all: [], kept: true });
});

test("anything more than a kind has is left out", () => {
  assert.deepEqual(saidOf({ type: "undo", extra: 1 }), { type: "undo" });
  assert.deepEqual(saidOf({ type: "ask", text: "hi", url: "x" }), { type: "ask", text: "hi" });
});

test("a kind with what goes with it missing, or of the wrong sort, is not taken", () => {
  for (const one of [
    { type: "hello" },
    { type: "hello", url: "x", failing: "yes" },
    { type: "page" },
    { type: "error", message: 7 },
    { type: "drawn", piece: "3" },
    { type: "drawn", piece: Number.NaN },
    { type: "ink" },
    { type: "ask", text: 7 },
    { type: "model" },
    { type: "mic", id: null },
    { type: "effort", level: 3 },
    { type: "effort" },
    { type: "version", name: 3 },
    { type: "select", id: "2" },
    { type: "remove" },
    { type: "rename", id: 1 },
    { type: "pointed", kept: "yes" },
  ]) {
    assert.equal(saidOf(one), null, JSON.stringify(one));
  }
});

test("a kind nobody knows, what the channel says for itself, and what is no kind at all, are not taken", () => {
  for (const one of [{ type: "nonsense" }, { type: "keys", keys: [["AltLeft"]] }, { type: "point", on: true }, { type: "drawing" }, { type: "comments", comments: [] }, { type: "dialValues", values: {} }, { url: "x" }, "words", null, [], 3]) {
    assert.equal(saidOf(one), null, JSON.stringify(one));
  }
});
