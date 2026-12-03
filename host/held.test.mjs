import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { changedFiles, commitHeld, git, headText, merge3, status } from "./git.mjs";
import { commitPlan, toCommit } from "./held.mjs";

const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
const STORY = "stories/Card.stories.tsx";
const CARD = "src/Card.tsx";
const story = (title, extra = "") => `import { Card } from '../src/Card';\n\nexport default { component: Card };\n\nexport const Empty = {\n  args: {\n    title: '${title}',\n${extra}  },\n};\n`;

/** A repository with a component and its story committed, as a session's worktree has them. */
async function project() {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pablo-held-")));
  await git(repo, "init", "-q", "-b", "main");
  await git(repo, "config", "user.name", "Test");
  await git(repo, "config", "user.email", "test@example.com");
  write(repo, CARD, "export const Card = ({ title }) => <h2>{title}</h2>;\n");
  write(repo, STORY, story("No projects yet"));
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "first");
  return repo;
}

function write(repo, file, text) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
}

/** A stand-in for a merge: it takes the change from `base` to `theirs` when `ours` still has what was changed. */
const fake = async (base, ours, theirs) => {
  if (ours === base) return { text: theirs, clean: true };
  const [from, to] = [base, theirs].map((text) => text.split("\n"));
  const at = from.findIndex((line, index) => line !== to[index]);
  const lines = ours.split("\n");
  if (lines[at] !== from[at]) return { text: ours, clean: false };
  lines[at] = to[at];
  return { text: lines.join("\n"), clean: true };
};

test("with no change that went with the design, what is committed of a file is what it was", async () => {
  assert.deepEqual(await toCommit("a\nb\n", [], fake), { text: "a\nb\n", clean: true });
});

test("a change that went with the design is committed, and a change to data on other lines is not", async () => {
  // On disk the title was changed first (data), then a prop was added with the design.
  const steps = [{ before: "title: new\nprops: none\n", code: "title: new\nprops: subtitle\n" }];
  assert.deepEqual(await toCommit("title: old\nprops: none\n", steps, fake), { text: "title: old\nprops: subtitle\n", clean: true });
});

test("changes that went with the design are made in the order they were made", async () => {
  const steps = [
    { before: "a\nb\n", code: "A\nb\n" },
    { before: "A\nb\n", code: "A\nB\n" },
  ];
  assert.deepEqual(await toCommit("a\nb\n", steps, fake), { text: "A\nB\n", clean: true });
});

test("a change on the lines a change to data was made on cannot be made cleanly, and is said so", async () => {
  const steps = [{ before: "title: new\n", code: "title: new, subtitle: x\n" }];
  assert.deepEqual(await toCommit("title: old\n", steps, fake), { text: "title: old\n", clean: false });
});

test("three texts are merged as git merges them", async () => {
  const base = story("Welcome back");
  const theirs = story("Welcome back", "    subtitle: 'Start one',\n");
  assert.deepEqual(await merge3(base, story("No projects yet"), theirs), { text: story("No projects yet", "    subtitle: 'Start one',\n"), clean: true });
  assert.equal((await merge3("title: new\n", "title: old\n", "title: newer\n")).clean, false);
  // A change that is there already is not made twice.
  assert.deepEqual(await merge3(base, theirs, theirs), { text: theirs, clean: true });
});

test("the files changed are listed one by one, new folders included", async () => {
  const repo = await project();
  write(repo, CARD, "changed\n");
  write(repo, "src/mocks/users.ts", "export const users = [];\n");
  assert.deepEqual((await changedFiles(repo)).sort(), [CARD, "src/mocks/users.ts"]);
  assert.equal(await headText(repo, CARD), "export const Card = ({ title }) => <h2>{title}</h2>;\n");
  assert.equal(await headText(repo, "src/mocks/users.ts"), null);
});

test("a file held back stays changed on disk and is not in the commit", async () => {
  const repo = await project();
  write(repo, CARD, "export const Card = ({ title }) => <h1>{title}</h1>;\n");
  write(repo, STORY, story("Welcome back"));
  await commitHeld(repo, "bigger title", { [STORY]: null });
  assert.equal(await git(repo, "show", "--name-only", "--format=", "HEAD"), CARD);
  assert.equal(fs.readFileSync(path.join(repo, STORY), "utf8"), story("Welcome back"));
  assert.equal(await headText(repo, STORY), story("No projects yet"));
});

test("a file with a version to commit is committed as that version, and the disk keeps its own", async () => {
  const repo = await project();
  const onDisk = story("Welcome back", "    subtitle: 'Start one',\n");
  const wanted = story("No projects yet", "    subtitle: 'Start one',\n");
  write(repo, CARD, "export const Card = ({ title, subtitle }) => <h2>{title}{subtitle}</h2>;\n");
  write(repo, STORY, onDisk);
  await commitHeld(repo, "subtitle", { [STORY]: wanted });
  assert.equal(await headText(repo, STORY), wanted);
  assert.equal(fs.readFileSync(path.join(repo, STORY), "utf8"), onDisk);
});

test("a new file of mock data is neither committed nor deleted", async () => {
  const repo = await project();
  write(repo, CARD, "changed\n");
  write(repo, "src/mocks/users.ts", "export const users = [];\n");
  await commitHeld(repo, "change", { "src/mocks/users.ts": null });
  assert.equal(await headText(repo, "src/mocks/users.ts"), null);
  assert.equal(fs.existsSync(path.join(repo, "src/mocks/users.ts")), true);
});

test("a commit of nothing but files held back is refused in words", async () => {
  const repo = await project();
  write(repo, STORY, story("Welcome back"));
  await assert.rejects(commitHeld(repo, "nothing", { [STORY]: null }), /nothing to commit/i);
});

test("what will be committed leaves out data, and takes a story's change that went with the design", async () => {
  const repo = await project();
  write(repo, CARD, "export const Card = ({ title, subtitle }) => <h2>{title}{subtitle}</h2>;\n");
  write(repo, "src/mocks/users.ts", "export const users = [];\n");
  write(repo, STORY, story("Welcome back", "    subtitle: 'Start one',\n"));
  // Nothing is known of the story's changes: all of it is data.
  let plan = await commitPlan(repo, {});
  assert.deepEqual(plan, { commit: [CARD], files: { [STORY]: null, "src/mocks/users.ts": null }, unprepared: [] });
  // One of them went with the design.
  const steps = [{ before: story("Welcome back"), code: story("Welcome back", "    subtitle: 'Start one',\n") }];
  plan = await commitPlan(repo, { [STORY]: steps });
  assert.deepEqual(plan.commit.sort(), [CARD, STORY]);
  assert.equal(plan.files[STORY], story("No projects yet", "    subtitle: 'Start one',\n"));
  assert.equal((await status(repo, "main", plan.commit)).changed, 2);
  // Once committed, the data left on disk is not counted as something to commit.
  await commitHeld(repo, "subtitle", plan.files);
  plan = await commitPlan(repo, { [STORY]: steps }, { done: { [STORY]: steps } });
  assert.deepEqual(plan, { commit: [], files: { [STORY]: null, "src/mocks/users.ts": null }, unprepared: [] });
  // And when that change is gone back from afterwards, the story goes back with the design.
  write(repo, CARD, "export const Card = ({ title }) => <h2>{title}</h2>;\n");
  write(repo, STORY, story("Welcome back"));
  plan = await commitPlan(repo, { [STORY]: [] }, { done: { [STORY]: steps } });
  assert.deepEqual([plan.commit.sort(), plan.files[STORY]], [[CARD, STORY], story("No projects yet")]);
});

test("a story's change that cannot be made cleanly is left out and named, unless a version of it was prepared", async () => {
  const repo = await project();
  write(repo, CARD, "changed\n");
  write(repo, STORY, "title: 'Welcome back', subtitle: 'x'\n");
  const steps = [{ before: "title: 'Welcome back'\n", code: "title: 'Welcome back', subtitle: 'x'\n" }];
  let plan = await commitPlan(repo, { [STORY]: steps });
  assert.deepEqual(plan, { commit: [CARD], files: { [STORY]: null }, unprepared: [STORY] });
  // A version prepared for other changes than these is not used.
  plan = await commitPlan(repo, { [STORY]: steps }, { prepared: { [STORY]: { text: "prepared\n", steps: [] } } });
  assert.deepEqual(plan.unprepared, [STORY]);
  plan = await commitPlan(repo, { [STORY]: steps }, { prepared: { [STORY]: { text: "prepared\n", steps } } });
  assert.deepEqual([plan.commit.sort(), plan.files[STORY], plan.unprepared], [[CARD, STORY], "prepared\n", []]);
});
