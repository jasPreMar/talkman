// Sound that arrives as bytes, in lumps of any size, cut into the even pieces the model is given.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pieces } from "../pieces.mjs";

/** Samples counting up from `from`, as the bytes a program would write. */
const bytes = (from, count) => {
  const samples = Int16Array.from({ length: count }, (_, i) => from + i);
  return Buffer.from(samples.buffer);
};

test("bytes are handed on as pieces of one size, in order, whatever size they came in", () => {
  const got = [];
  const take = pieces(4, (piece) => got.push([...piece]));
  take(bytes(0, 3));
  assert.deepEqual(got, []);
  take(bytes(3, 7));
  assert.deepEqual(got, [[0, 1, 2, 3], [4, 5, 6, 7]]);
  take(bytes(10, 2));
  assert.deepEqual(got, [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11]]);
});

test("a sample cut in half between two lumps is put together again", () => {
  const got = [];
  const take = pieces(2, (piece) => got.push([...piece]));
  const all = bytes(1000, 4);
  take(all.subarray(0, 3));
  take(all.subarray(3, 5));
  take(all.subarray(5));
  assert.deepEqual(got, [[1000, 1001], [1002, 1003]]);
});

test("a piece handed on is not changed by what arrives after it", () => {
  const got = [];
  const take = pieces(2, (piece) => got.push(piece));
  take(bytes(1, 2));
  take(bytes(50, 2));
  assert.deepEqual([...got[0]], [1, 2]);
});
