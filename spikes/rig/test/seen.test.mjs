// How much of a change is on the page, going by what the rig reads of it. Run: node --test (in spikes/rig)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gained, middle, share, unplaced } from "../seen.mjs";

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

// What drawing early gained over a whole run of the rig.
const run = (fileWritten, firstShown, halfShown, more = {}) => ({ ms: { fileWritten, firstShown, halfShown }, pieces: 2, pageFailed: [], ...more });

test("the middle of some numbers, and of none", () => {
  assert.equal(middle([300, 100, 200]), 200);
  assert.equal(middle([100, 200, 300, 401]), 250);
  // What is not there is left out, and is not nought.
  assert.equal(middle([null, 5, null, undefined, 7, 9]), 7);
  assert.equal(middle([]), null);
});

test("a change counts as shown early by how long before its edit was made something of it, and half of it, was there", () => {
  const got = gained([run(3000, 1000, 2500), run(2000, 1500, null), run(5000, 2000, 4000)]);
  assert.equal(got.changes, 3);
  assert.equal(got.seen, 3);
  // 2000, 500 and 3000 ms before the edit: the middle one.
  assert.equal(got.middleMsSeen, 2000);
  // The second brought nothing new that could be seen (it took something away, say): there is nothing to have half of.
  assert.equal(got.brought, 2);
  assert.equal(got.half, 2);
  // 500 and 1000 ms before the edit.
  assert.equal(got.middleMsHalf, 750);
});

test("what did not show before its edit was made is not counted, and neither is what was taken back", () => {
  const got = gained([
    run(3000, 1000, 2000),
    // Pieces were written and nothing of them could be seen.
    run(3000, null, 3100),
    // Half was there only once the edit was made.
    run(3000, 2000, 3000),
    // It showed, and was then taken back because the page failed on a piece.
    run(3000, 1000, 2000, { pageFailed: ["Uncaught TypeError"] }),
    // Nothing was written early at all.
    run(3000, null, 3050, { pieces: 0 }),
    // Nothing was written early, and the page was still catching up with the change before this one.
    run(3000, null, 2500, { pieces: 0 }),
    // Something was taken away, and was seen to go before the edit was made.
    run(3000, 500, null),
    // No file was written: not a change.
    run(null, null, null),
  ]);
  assert.equal(got.changes, 7);
  assert.equal(got.brought, 6);
  assert.equal(got.seen, 3);
  // 2000, 1000 and 2500 ms before the edit.
  assert.equal(got.middleMsSeen, 2000);
  assert.equal(got.half, 1);
  assert.equal(got.middleMsHalf, 1000);
  const none = { changes: 0, brought: 0, seen: 0, middleMsSeen: null, half: 0, middleMsHalf: null };
  assert.deepEqual(gained([]), { ...none, long: { ms: 4000, ...none, seenUnder: 0, halfUnder: 0 } });
});

test("the long waits: the same of the edits made four seconds or more after the words, and how many showed sooner than that", () => {
  const got = gained([
    // Made at 6 s: something at 3 s, half at 5 s.
    run(6000, 3000, 5000),
    // Made at 4 s: something and half before 4 s.
    run(4000, 2000, 3999),
    // Made at 7 s, and nothing before 4 s.
    run(7000, 4000, 6000),
    // Made at 9 s, shown at 2 s, and taken back: a long wait all the same.
    run(9000, 2000, 3000, { pageFailed: ["boom"] }),
    // Not a long wait.
    run(3999, 1000, 2000),
    // Made at 8 s: something before 4 s, and half at 4 s to the millisecond, which is not sooner.
    run(8000, 3500, 4000),
    // Made at 5 s, and only took something away, which was seen to go at 1 s.
    run(5000, 1000, null),
  ]);
  // Before their edits: something 3000, 2000, 3000, 4500 and 4000 ms, half 1000, 1, 1000 and 4000 ms.
  // In under 4 s: something of four, half of one.
  assert.deepEqual(got.long, { ms: 4000, changes: 6, brought: 5, seen: 5, middleMsSeen: 3000, half: 4, middleMsHalf: 1000, seenUnder: 4, halfUnder: 1 });
  // All seven are counted above the long ones.
  assert.equal(got.changes, 7);
  assert.equal(got.seen, 6);
  assert.deepEqual(gained([run(2500, 1000, 2000), run(3500, 3200, null)], 3000).long, { ms: 3000, changes: 1, brought: 0, seen: 1, middleMsSeen: 300, half: 0, middleMsHalf: null, seenUnder: 0, halfUnder: 0 });
});

test("asked by itself of a run the rig saved, it says what that run gained", () => {
  const dir = mkdtempSync(join(tmpdir(), "rig-seen-"));
  try {
    const saved = join(dir, "results.json");
    writeFileSync(saved, JSON.stringify({ summary: {}, runs: [run(3000, 1000, 2500), run(5000, 2000, 4500), run(null, null, null)] }));
    const ask = (...more) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(new URL("../seen.mjs", import.meta.url)), saved, ...more], { encoding: "utf8" }));
    const all = { changes: 2, brought: 2, seen: 2, middleMsSeen: 2500, half: 2, middleMsHalf: 500 };
    assert.deepEqual(ask(), { ...all, long: { ms: 4000, changes: 1, brought: 1, seen: 1, middleMsSeen: 3000, half: 1, middleMsHalf: 500, seenUnder: 1, halfUnder: 0 } });
    // A long wait can be asked for in seconds.
    assert.deepEqual(ask("3"), { ...all, long: { ms: 3000, ...all, seenUnder: 2, halfUnder: 1 } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
