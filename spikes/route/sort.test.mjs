import assert from "node:assert/strict";
import { test } from "node:test";
import { changesIn, linesChanged, sizeOf } from "./sort.mjs";

const line = (entry) => JSON.stringify(entry);
const user = (text) => line({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
const model = (output, calls = [], more = {}) => line({ type: "message", message: { role: "assistant", model: "m", usage: { output }, durationMs: 1000, content: calls.map((name) => ({ type: "toolCall", name })), ...more } });
const step = (...changes) => line({ type: "custom", customType: "talkman-history", data: { kind: "step", step: { changes } } });

test("lines changed are those taken away plus those put in", () => {
  assert.equal(linesChanged("a\nb\nc", "a\nB\nc"), 2);
  assert.equal(linesChanged(null, "a\nb"), 3);
  assert.equal(linesChanged("a\nb", "a\nb"), 0);
});

test("a change is everything from the words to the files changing", () => {
  const changes = changesIn([user("make it blue"), model(40, ["edit"]), step({ path: "/a", before: "red\n", after: "blue\n" }), user("redesign the page"), model(100, ["read"]), model(900, ["write"]), step({ path: "/a", before: "blue\n", after: "x\n".repeat(50) })].join("\n"));
  assert.equal(changes.length, 2);
  assert.deepEqual({ ...changes[0], seconds: undefined, diff: undefined, before: undefined, around: undefined }, { diff: undefined, before: undefined, around: undefined, asked: "make it blue", files: 1, lines: 2, whole: false, tokens: 40, seconds: undefined, requests: 1, stopped: 0, looks: 0, thought: false, model: "m", size: "small", tier: "fast" });
  assert.equal(changes[1].size, "middle");
  assert.equal(changes[1].whole, true);
  assert.equal(changes[1].looks, 1);
  assert.equal(changes[1].tokens, 1000);
  assert.equal(changes[1].tier, "deep");
});

test("words that changed nothing belong to the change that came after them", () => {
  const changes = changesIn([user("hmm"), model(5, [], { stopReason: "aborted" }), user("make it blue"), model(40, ["edit"]), step({ path: "/a", before: "red", after: "blue" })].join("\n"));
  assert.equal(changes[0].asked, "hmm make it blue");
  assert.equal(changes[0].stopped, 1);
});

test("a change is small only when everything about it is", () => {
  const small = { files: 1, lines: 4, tokens: 100, looks: 0, whole: false };
  assert.equal(sizeOf(small), "small");
  assert.equal(sizeOf({ ...small, looks: 1 }), "middle");
  assert.equal(sizeOf({ ...small, whole: true }), "middle");
  assert.equal(sizeOf({ ...small, lines: 13 }), "middle");
  assert.equal(sizeOf({ ...small, tokens: 2001 }), "large");
  assert.equal(sizeOf({ ...small, files: 3 }), "large");
  assert.equal(sizeOf({ ...small, lines: 81 }), "large");
});

test("each change carries what the one before it was, for a judge to be shown", async () => {
  const { diffOf } = await import("./sort.mjs");
  assert.equal(diffOf([{ path: "/a", before: "a\nred\nc", after: "a\nblue\nc" }]), "- red\n+ blue");
  assert.match(diffOf([{ path: "/a", before: null, after: "x1\nx2\nx3\nx4" }], 2), /^\+ x1\n\+ x2\n… and 2 more lines$/);
  const changes = changesIn([user("make it blue"), model(40, ["edit"]), step({ path: "/a", before: "red", after: "blue" }), user("no, green"), model(40, ["edit"]), step({ path: "/a", before: "blue", after: "green" })].join("\n"));
  assert.equal(changes[0].before, null);
  assert.deepEqual(changes[1].before, { asked: "make it blue", diff: "- red\n+ blue", around: "blue" });
});

test("what is being worked on is the part of the most-changed file around where it changed", async () => {
  const { aroundOf } = await import("./sort.mjs");
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`);
  const after = lines.map((line, i) => (i === 200 ? "changed" : line));
  const around = aroundOf([{ path: "/small", before: "a", after: "b" }, { path: "/big", before: lines.join("\n"), after: [...after, "x", "y"].join("\n") }], 2, 3);
  assert.equal(around, "line 198\nline 199\nchanged\nline 201\nline 202");
  assert.equal(aroundOf([{ path: "/gone", before: "a", after: null }]), "");
});
