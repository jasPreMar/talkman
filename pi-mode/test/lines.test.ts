// Editing by line: how a file is shown with its lines numbered, and how edits that name lines are made.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, numbered, rangesOf } from "../lines.ts";

const FILE = "one\ntwo\nthree\nfour\nfive\n";

test("a file is shown with each line's number in front of it", () => {
  assert.equal(numbered("a\n  b\n"), "1│a\n2│  b");
  assert.equal(numbered("x\ny\n", 40), "40│x\n41│y");
});

test("lines are replaced by number, and only those lines", () => {
  assert.equal(apply(FILE, [{ from: 2, to: 3, text: "TWO\nTHREE\nAND A HALF" }]), "one\nTWO\nTHREE\nAND A HALF\nfour\nfive\n");
  assert.equal(apply(FILE, [{ from: 5, to: 5, text: "FIVE\n" }]), "one\ntwo\nthree\nfour\nFIVE\n", "a line break at the end of the text adds no empty line");
});

test("with `to` one less than `from`, the text goes in before that line and nothing is taken out", () => {
  assert.equal(apply(FILE, [{ from: 3, to: 2, text: "new" }]), "one\ntwo\nnew\nthree\nfour\nfive\n");
  assert.equal(apply(FILE, [{ from: 6, to: 5, text: "six" }]), "one\ntwo\nthree\nfour\nfive\nsix\n", "after the last line");
});

test("empty text takes the lines out", () => {
  assert.equal(apply(FILE, [{ from: 2, to: 4, text: "" }]), "one\nfive\n");
});

test("several edits all count lines as the file was, whichever order they come in", () => {
  const edits = [{ from: 4, to: 4, text: "FOUR" }, { from: 1, to: 1, text: "ONE\nONE AND A HALF" }, { from: 3, to: 2, text: "in" }];
  const want = "ONE\nONE AND A HALF\ntwo\nin\nthree\nFOUR\nfive\n";
  assert.equal(apply(FILE, edits), want);
  assert.equal(apply(FILE, [...edits].reverse()), want);
});

test("edits that overlap, or name lines the file does not have, are refused", () => {
  assert.throws(() => apply(FILE, [{ from: 2, to: 3, text: "x" }, { from: 3, to: 4, text: "y" }]), /overlap/);
  assert.throws(() => apply(FILE, [{ from: 2, to: 9, text: "x" }]), /5 lines/);
  assert.throws(() => apply(FILE, [{ from: 0, to: 1, text: "x" }]), /5 lines/);
  assert.throws(() => apply(FILE, [{ from: 4, to: 2, text: "x" }]), /from/);
  assert.throws(() => apply(FILE, [{ from: 1.5, to: 2, text: "x" }]), /whole numbers/);
  assert.throws(() => apply(FILE, []), /No edits/);
});

test("line numbers copied into the text are taken off, when every line has one", () => {
  assert.equal(apply(FILE, [{ from: 2, to: 3, text: "2│TWO\n3│  THREE" }]), "one\nTWO\n  THREE\nfour\nfive\n");
  assert.equal(apply(FILE, [{ from: 2, to: 2, text: "2│TWO\nplain" }]), "one\n2│TWO\nplain\nthree\nfour\nfive\n", "not when only some do: then it is the text");
});

test("a file with no line break at its end keeps none", () => {
  assert.equal(apply("a\nb", [{ from: 2, to: 2, text: "B" }]), "a\nB");
  assert.equal(apply("", [{ from: 1, to: 0, text: "first" }]), "first\n", "an empty file gains a line");
});

test("the lines being edited are known as soon as the numbers have arrived", () => {
  assert.deepEqual(rangesOf([{ from: 4, to: 6 }, { from: 2, to: 1 }, { from: 9 }, {}]), [[2, 2], [4, 6]]);
});
