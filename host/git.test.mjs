import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { branches, git, startingPoint, trackedFiles } from "./git.mjs";

const folder = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "talkman-git-")));
const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

/** A repository with one commit on `main`, cloned from a remote that also has `feature/hero` and `main`. */
async function repository() {
  const origin = folder();
  await git(origin, "init", "-q", "-b", "main");
  fs.writeFileSync(path.join(origin, "a.txt"), "one\n");
  await git(origin, "add", "-A");
  await git(origin, ...identity, "commit", "-q", "-m", "first");
  await git(origin, "branch", "feature/hero");
  const repo = folder();
  await git(repo, "clone", "-q", origin, ".");
  await git(repo, "branch", "local-only");
  return repo;
}

test("the branches a session can start from are the local ones, then remote ones with no local copy", async () => {
  const repo = await repository();
  const found = await branches(repo);
  assert.equal(found.current, "main");
  assert.deepEqual(
    found.branches.map((branch) => [branch.name, branch.remote]).sort(),
    [
      ["local-only", false],
      ["main", false],
      ["origin/feature/hero", true],
    ],
  );
});

test("starting from a local branch merges back into it", async () => {
  const repo = await repository();
  assert.deepEqual(await startingPoint(repo, "local-only"), { from: "local-only", target: "local-only" });
});

test("starting from a remote branch makes its local branch, as checking it out would, and merges into that", async () => {
  const repo = await repository();
  assert.deepEqual(await startingPoint(repo, "origin/feature/hero"), { from: "feature/hero", target: "feature/hero" });
  assert.equal(await git(repo, "rev-parse", "--abbrev-ref", "feature/hero@{upstream}"), "origin/feature/hero");
  // Nothing was checked out: the designer's own checkout is where it was.
  assert.equal(await git(repo, "branch", "--show-current"), "main");
});

test("with no branch chosen a session starts from what is checked out", async () => {
  const repo = await repository();
  assert.deepEqual(await startingPoint(repo, null), { from: "HEAD", target: "main" });
});

test("a branch that does not exist is refused", async () => {
  const repo = await repository();
  await assert.rejects(startingPoint(repo, "nope"), /no branch called nope/i);
  // Nothing that could be read as an option to git.
  await assert.rejects(startingPoint(repo, "--force"), /no branch/i);
});

test("a project's files are the ones git tracks or would track, never ignored ones", async () => {
  const repo = await repository();
  fs.writeFileSync(path.join(repo, ".gitignore"), "generated/\n");
  fs.mkdirSync(path.join(repo, "generated"));
  fs.writeFileSync(path.join(repo, "generated/Out.tsx"), "");
  fs.mkdirSync(path.join(repo, "a/very/deep/folder/of/a/big/project/with/many/levels"), { recursive: true });
  fs.writeFileSync(path.join(repo, "a/very/deep/folder/of/a/big/project/with/many/levels/Deep.tsx"), "");
  const files = await trackedFiles(repo);
  assert.ok(files.includes("a.txt"));
  assert.ok(files.includes("a/very/deep/folder/of/a/big/project/with/many/levels/Deep.tsx"));
  assert.ok(!files.includes("generated/Out.tsx"));
  assert.equal(await trackedFiles(folder()), null);
});
