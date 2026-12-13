// How much of a change is on the page, going by what the rig reads of it. Run: node --test (in spikes/rig)
import assert from "node:assert/strict";
import { test } from "node:test";
import { share, unplaced } from "../seen.mjs";

/** A line as the rig's page script writes it: the element, where it is, how big, then how it looks and its words. */
const line = (tag, x, y, width, height, rest = "") => `${tag} ${x} ${y} ${width} ${height} ${rest}`;
const heading = line("H1", 40, 40, 1200, 36, "rgb(23, 23, 23) Today");
const card = (y) => line("DIV", 40, y, 384, 100, "rgb(255, 255, 255) shadow");
const item = (n, y) => line("LI", 40, y, 384, 48, `rgb(255, 255, 255) thing ${n}`);
const list = (y, items) => line("UL", 40, y, 384, items * 56 - 8, "");

test("a line without its place is the same line wherever the element stands", () => {
  assert.equal(unplaced(line("LI", 40, 224, 384, 48, "thing 1")), "LI 384 48 thing 1");
  assert.equal(unplaced(line("LI", -12, -3, 384, 48, "thing 1")), "LI 384 48 thing 1");
  // Only the place goes: a size that looks like one stays, and so do numbers in the words.
  assert.equal(unplaced(line("P", 0, 0, 10, 20, "30 40 50")), "P 10 20 30 40 50");
});

test("a list being added: the share is the items that are there, of the items and the list itself", () => {
  const before = [heading, card(100)];
  const after = [...before, list(224, 6), ...[1, 2, 3, 4, 5, 6].map((n) => item(n, 224 + (n - 1) * 56))];
  const with_ = (items) => [...before, list(224, items), ...Array.from({ length: items }, (_, k) => item(k + 1, 224 + k * 56))];
  assert.equal(share(before, after, before), 0);
  assert.equal(share(before, after, with_(1)), 1 / 7);
  assert.equal(share(before, after, with_(3)), 3 / 7);
  assert.equal(share(before, after, with_(4)), 4 / 7);
  assert.equal(share(before, after, after), 1);
});

test("what a change only moves is not part of it", () => {
  const before = [heading, card(100)];
  const row = line("OL", 40, 92, 300, 28, "steps");
  const after = [heading, row, card(144)];
  // The room for the row is there and the card has moved down, but nothing of the row can be seen yet.
  assert.equal(share(before, after, [heading, card(116)]), 0);
  assert.equal(share(before, after, after), 1);
  // A change that moves things and brings nothing new has no share to speak of.
  assert.equal(share(before, [heading, card(144)], [heading, card(120)]), null);
  assert.equal(share(before, before, before), null);
});

test("the same line more than once is counted as often as the change adds it", () => {
  const button = (x) => line("BUTTON", x, 300, 80, 32, "rgb(0, 0, 0) Add");
  const before = [heading, button(40)];
  const after = [heading, button(40), button(130), button(220)];
  assert.equal(share(before, after, [heading, button(40)]), 0);
  // Fewer of them than before the change is none of it, not less than none.
  assert.equal(share(before, after, [heading]), 0);
  assert.equal(share(before, after, [heading, button(40), button(130)]), 1 / 2);
  assert.equal(share(before, after, after), 1);
  // More of them than the change ends with is not more than all of it.
  assert.equal(share(before, after, [...after, button(310)]), 1);
});

test("what is on the page meanwhile and is not in the finished change counts for nothing", () => {
  const before = [heading, card(100), line("P", 64, 124, 336, 20, "Nothing planned yet")];
  const section = (y, words) => line("SECTION", 40, y, 384, 101, words);
  const after = [heading, line("DIV", 40, 100, 384, 302, "rgb(255, 255, 255) shadow"), section(100, "Morning"), section(201, "Afternoon"), section(302, "Evening")];
  // A first section not filled yet, the card without its padding, and the old words still under it.
  const meanwhile = [heading, line("DIV", 40, 100, 384, 109, "rgb(255, 255, 255) shadow"), line("SECTION", 40, 100, 384, 49, ""), line("P", 40, 149, 384, 20, "Nothing planned yet")];
  assert.equal(share(before, after, meanwhile), 0);
  assert.equal(share(before, after, [heading, line("DIV", 40, 100, 384, 210, "rgb(255, 255, 255) shadow"), section(100, "Morning"), section(201, "Afternoon")]), 2 / 4);
  // What the change takes away is not missed when it is gone, nor counted while it is still there.
  assert.equal(share(before, after, [...after, line("P", 64, 124, 336, 20, "Nothing planned yet")]), 1);
});
