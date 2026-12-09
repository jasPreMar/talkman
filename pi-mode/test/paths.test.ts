import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileOf } from "../paths.ts";

const cwd = "/work/app";

test("a path is read from the project's folder, and a full one is kept", () => {
  assert.equal(fileOf("src/page.tsx", cwd), "/work/app/src/page.tsx");
  assert.equal(fileOf("./src/../src/page.tsx", cwd), "/work/app/src/page.tsx");
  assert.equal(fileOf("/elsewhere/page.tsx", cwd), "/elsewhere/page.tsx");
});

test("a leading @ is dropped, and ~ is the home folder", () => {
  assert.equal(fileOf("@src/page.tsx", cwd), "/work/app/src/page.tsx");
  assert.equal(fileOf("~/notes.md", cwd), join(homedir(), "notes.md"));
  assert.equal(fileOf("~", cwd), homedir());
});

test("a file: address is the file it names", () => {
  assert.equal(fileOf("file:///work/app/src/page.tsx", cwd), "/work/app/src/page.tsx");
});

test("the other kinds of space are a plain space, as pi writes them", () => {
  assert.equal(fileOf("src/my card.tsx", cwd), "/work/app/src/my card.tsx");
  assert.equal(fileOf("src/my card.tsx", cwd), "/work/app/src/my card.tsx");
});

test("what it gives is read the same way again", () => {
  for (const path of ["@src/a b.tsx", "~/x", "file:///work/app/y", "src/z"]) {
    const once = fileOf(path, cwd);
    assert.equal(fileOf(once, cwd), once);
  }
});
