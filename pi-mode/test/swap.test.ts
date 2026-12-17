// How an early write reaches the disk: in one step, so that the app's dev server never reads half a file.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { swapIn, swapping } from "../stream/swap.ts";

/** A folder with a file in it, and a second folder to write beside in. */
function folder() {
  const dir = mkdtempSync(join(tmpdir(), "talkman-swap-"));
  const path = join(dir, "app", "page.tsx");
  mkdirSync(join(dir, "app"));
  writeFileSync(path, "old\n");
  return { dir, path, beside: join(dir, "node_modules", ".cache", "beside") };
}

test("the new text is in the file, and nothing is left beside it", () => {
  const { path, beside } = folder();
  swapIn(path, "new\n", beside);
  assert.equal(readFileSync(path, "utf8"), "new\n");
  assert.deepEqual(readdirSync(beside), []);
});

test("the file is put in place whole: it is another file under the same name, not the old one written over", () => {
  // Written over, a file is empty for a moment, and a dev server that reads it then shows an error.
  const { path, beside } = folder();
  const was = statSync(path).ino;
  swapIn(path, "new\n", beside);
  assert.notEqual(statSync(path).ino, was);
});

test("the file keeps who may read, write and run it", () => {
  const { path, beside } = folder();
  chmodSync(path, 0o754);
  swapIn(path, "new\n", beside);
  assert.equal(statSync(path).mode & 0o777, 0o754);
});

test("a file that may not be written is not replaced: the write fails, as a plain one would", { skip: process.getuid?.() === 0 && "run as root, which may write any file" }, () => {
  // Putting another file under the same name asks nothing of the file itself, only of its folder.
  const { path, beside } = folder();
  chmodSync(path, 0o444);
  assert.throws(() => swapIn(path, "new\n", beside), { code: "EACCES" });
  assert.equal(readFileSync(path, "utf8"), "old\n");
  assert.deepEqual(readdirSync(beside), []);
});

test("a file that is not there yet is made, with the folders it needs", () => {
  const { dir, beside } = folder();
  const path = join(dir, "components", "ui", "card.tsx");
  swapIn(path, "new\n", beside);
  assert.equal(readFileSync(path, "utf8"), "new\n");
});

test("where nothing can be written beside, the file is written the plain way", () => {
  const { dir, path } = folder();
  // A folder cannot be made inside a file.
  swapIn(path, "new\n", join(dir, "app", "page.tsx", "beside"));
  assert.equal(readFileSync(path, "utf8"), "new\n");
});

test("a file made early is taken away again with the folders made for it, and no others", () => {
  const { dir, beside } = folder();
  const files = swapping(beside);
  const card = join(dir, "app", "parts", "ui", "card.tsx");
  assert.equal(files.read(card), null);
  files.write(card, "one\n");
  files.write(card, "two\n");
  assert.equal(files.read(card), "two\n");
  files.remove(card);
  assert.equal(existsSync(join(dir, "app", "parts")), false, "the folders made for it are gone");
  assert.equal(existsSync(join(dir, "app", "page.tsx")), true, "the folder that was there is not");
});

test("a folder made early stays when something else has been put in it", () => {
  const { dir, beside } = folder();
  const files = swapping(beside);
  const card = join(dir, "app", "parts", "card.tsx");
  files.write(card, "one\n");
  writeFileSync(join(dir, "app", "parts", "other.tsx"), "other\n");
  files.remove(card);
  assert.equal(existsSync(card), false);
  assert.equal(readFileSync(join(dir, "app", "parts", "other.tsx"), "utf8"), "other\n");
});

test("once a write is to stay, the folders made for the file stay too", () => {
  const { dir, beside } = folder();
  const files = swapping(beside);
  const card = join(dir, "app", "parts", "card.tsx");
  files.write(card, "half\n");
  files.keep(card, "whole\n");
  assert.equal(files.read(card), "whole\n");
  files.remove(card);
  assert.equal(existsSync(join(dir, "app", "parts")), true);
});

test("a write that is to stay is not made a second time when the file already holds it", () => {
  // The last early write is often the whole change. Written again, the app would draw the same thing twice.
  const { path, beside } = folder();
  const files = swapping(beside);
  files.write(path, "new\n");
  const was = statSync(path).ino;
  files.keep(path, "new\n");
  assert.equal(statSync(path).ino, was, "not written again");
  files.keep(path, "newer\n");
  assert.equal(readFileSync(path, "utf8"), "newer\n");
  assert.notEqual(statSync(path).ino, was);
});
