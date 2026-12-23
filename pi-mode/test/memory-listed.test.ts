import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Book, read } from "../memory/book.ts";
import { Shelf } from "../memory/listed.ts";

const made: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-memory-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const body = (title: string, hunch = false, larger = "") => `# ${title}
${title} in one line.
${hunch ? "\nHunch: seen once.\n" : ""}
## When
A screen with much on it.

## Problem
Everything asks to be looked at.

## Solution
Take weight away before adding any.

## Why
What is left is what is read.

${larger ? `## Part of\n- [${larger}](${larger}.md): it is not whole without this.\n\n` : ""}## Seen in
- \`0a1b2c3d\` The border went.
`;

test("what is in the book when first looked at is not new, and each pattern that comes after is counted once", () => {
  const book = new Book(folder());
  book.put([read("quiet-first", body("Quiet first"))], new Map(), "agent");
  const shelf = new Shelf(book);
  assert.equal(shelf.look(), 0);
  assert.equal(shelf.look(), 0);
  // Another Talkman's pattern agent writes two: they are found in the folder, whoever wrote them.
  new Book(join(book.dir, "..")).put([read("one-accent", body("One accent")), read("soft-edges", body("Soft edges", true))], book.texts(), "agent");
  assert.equal(shelf.look(), 2);
  assert.equal(shelf.look(), 2);
  assert.deepEqual(shelf.added, ["one-accent", "soft-edges"]);
  // A page put right is not a pattern that came, and neither is one that comes retired.
  book.put([read("quiet-first", body("Quiet first").replace("Take weight", "Take all weight")), read("old-one", "# Old one\nRetired: it is a case of another.\n")], book.texts(), "agent");
  assert.equal(shelf.look(), 2);
});

test("a book with no folder yet has nothing, and its first pattern is one that came", () => {
  const book = new Book(folder());
  const shelf = new Shelf(book);
  assert.equal(shelf.look(), 0);
  assert.deepEqual(shelf.list(), []);
  book.put([read("quiet-first", body("Quiet first"))], new Map(), "agent");
  assert.equal(shelf.look(), 1);
});

test("the list has every pattern with how it stands, those in use first, and marks the ones that came", () => {
  const book = new Book(folder());
  book.put([read("soft-edges", body("Soft edges", true)), read("quiet-first", body("Quiet first")), read("loud", body("Loud"))], new Map(), "agent");
  book.judge("loud", false);
  const shelf = new Shelf(book);
  shelf.look();
  book.put([read("one-accent", body("One accent", false, "quiet-first"))], book.texts(), "agent");
  shelf.look();
  assert.deepEqual(shelf.list().map((one) => [one.name, one.standing, one.fresh ?? false]), [["one-accent", "used", true], ["quiet-first", "used", false], ["soft-edges", "hunch", false], ["loud", "dropped", false]]);
  assert.deepEqual(shelf.list()[1], { name: "quiet-first", title: "Quiet first", about: "Quiet first in one line.", when: "A screen with much on it.", problem: "Everything asks to be looked at.", solution: "Take weight away before adding any.", why: "What is left is what is read.", larger: [], parts: ["one-accent"], standing: "used" });
  assert.deepEqual(shelf.list()[0].larger, ["quiet-first"]);
});
