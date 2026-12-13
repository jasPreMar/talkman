// What a tool call's arguments hold while only the start of their text has arrived. Run: node --test (in spikes/stream)
import assert from "node:assert/strict";
import { test } from "node:test";
import { partial } from "../partial.mjs";

const whole = JSON.stringify({ path: "app/page.tsx", edits: [{ oldText: 'a "b"\n', newText: "c\\d" }, { from: 12, to: 14, text: "é\u0001" }] });

test("the whole text is what it says", () => {
  assert.deepEqual(partial(whole), JSON.parse(whole));
});

test("nothing yet is an empty object", () => {
  assert.deepEqual(partial(""), {});
  assert.deepEqual(partial("  "), {});
  assert.deepEqual(partial("{"), {});
});

test("a text cut short is the text so far", () => {
  assert.deepEqual(partial('{"path":"app/pa'), { path: "app/pa" });
  assert.deepEqual(partial('{"path":"'), { path: "" });
});

test("spaces at the very end of what has arrived are not yet part of a text: pi reads it so", () => {
  assert.deepEqual(partial('{"a":"x  '), { a: "x" });
  assert.deepEqual(partial('{"a":"  '), { a: "" });
  assert.deepEqual(partial('{"a":"x\\n  '), { a: "x\n" });
  assert.deepEqual(partial('{"a":"x  y'), { a: "x  y" });
});

test("a name is not there until its value has begun", () => {
  assert.deepEqual(partial('{"path":"a","ed'), { path: "a" });
  assert.deepEqual(partial('{"path":"a","edits"'), { path: "a" });
  assert.deepEqual(partial('{"path":"a","edits":'), { path: "a" });
  assert.deepEqual(partial('{"path":"a","edits":['), { path: "a", edits: [] });
  assert.deepEqual(partial('{"path":"a","edits":[{'), { path: "a", edits: [{}] });
  assert.deepEqual(partial('{"path":"a","edits":[{"oldText":"x","newText":"y"},'), { path: "a", edits: [{ oldText: "x", newText: "y" }] });
});

test("a cut in the middle of an escaped letter leaves the letter out", () => {
  assert.deepEqual(partial('{"a":"x\\'), { a: "x" });
  assert.deepEqual(partial('{"a":"x\\n'), { a: "x\n" });
  assert.deepEqual(partial('{"a":"x\\\\'), { a: "x\\" });
  assert.deepEqual(partial('{"a":"x\\"'), { a: 'x"' });
  assert.deepEqual(partial('{"a":"x\\u00'), { a: "x" });
  assert.deepEqual(partial('{"a":"x\\u00e9'), { a: "xé" });
});

test("a number cut short is the number so far, which may not be the number meant", () => {
  assert.deepEqual(partial('{"from":1'), { from: 1 });
  assert.deepEqual(partial('{"from":12,"to":1'), { from: 12, to: 1 });
  assert.deepEqual(partial('{"from":-'), {});
  assert.deepEqual(partial('{"from":1.'), {});
});

test("a word cut short is the word", () => {
  assert.deepEqual(partial('{"a":tr'), { a: true });
  assert.deepEqual(partial('{"a":fal'), { a: false });
  assert.deepEqual(partial('{"a":n'), { a: null });
});

test("every start of a text gives something, and grows into the whole", () => {
  for (let n = 0; n <= whole.length; n += 1) {
    const read = partial(whole.slice(0, n));
    assert.equal(typeof read, "object");
    if (typeof read.path === "string") assert.ok("app/page.tsx".startsWith(read.path));
  }
});

test("text that is not JSON at all is an empty object", () => {
  assert.deepEqual(partial("]"), {});
  assert.deepEqual(partial('{"a" "b"}'), {});
});
