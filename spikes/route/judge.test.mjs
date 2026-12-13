import assert from "node:assert/strict";
import { test } from "node:test";
import { question, sample, score } from "./judge.mjs";

const change = (size, i) => ({ size, asked: `${size} ${i}`, before: null });
const all = [...Array.from({ length: 300 }, (_, i) => change("small", i)), ...Array.from({ length: 300 }, (_, i) => change("middle", i)), ...Array.from({ length: 30 }, (_, i) => change("large", i))];

test("the sample is the same each time, with as many small as middle and the large ones up to a fifth", () => {
  const drawn = sample(all, 200);
  const count = (size) => drawn.filter((row) => row.size === size).length;
  assert.deepEqual([count("small"), count("middle"), count("large")], [85, 85, 30]);
  assert.deepEqual(sample(all, 200), drawn);
  assert.notDeepEqual(drawn.slice(0, 5).map((row) => row.asked), all.slice(0, 5).map((row) => row.asked));
});

test("a change with nothing asked in words is left out", () => {
  assert.equal(sample([{ size: "small", asked: "" }, change("small", 1)], 10).length, 1);
});

test("the change before is shown only when asked for", () => {
  const one = { asked: "no, inside", before: { asked: "add a label", diff: "+ <label>" } };
  assert.doesNotMatch(question(one, false), /label/);
  assert.match(question(one, true), /add a label[\s\S]*\+ <label>[\s\S]*no, inside/);
  assert.match(question({ asked: "a button", before: null }, true), /first thought/);
});

test("a judge is scored by what the things it called each size turned out to be", () => {
  const rows = [{ size: "small", said: "small" }, { size: "small", said: "middle" }, { size: "middle", said: "small" }, { size: "large", said: "small" }, { size: "large", said: "large" }];
  const got = score(rows, (row) => row.said);
  assert.equal(got.right, 40);
  assert.equal(got.smallFound, 50);
  assert.equal(got.calledSmallWasSmall, 33);
  assert.equal(got.largeCalledSmall, 50);
  assert.equal(got.largeFound, 50);
});
