import assert from "node:assert/strict";
import { test } from "node:test";
import { dialled, ended, note, recovered, selected, went } from "../outcome.ts";

const cwd = "/work/app";
const changed = (path: string) => ({ path, before: "old", after: "new" });
const made = (path: string) => ({ path, before: null, after: "new" });

test("one file changed is named from the project's folder", () => {
  assert.equal(ended({ step: { changes: [changed("/work/app/src/page.tsx")] }, failed: [], aborted: false, cwd }), "Changed src/page.tsx.");
});

test("a file outside the project's folder is named in full", () => {
  assert.equal(ended({ step: { changes: [changed("/elsewhere/page.tsx")] }, failed: [], aborted: false, cwd }), "Changed /elsewhere/page.tsx.");
});

test("a file the run made is said to be made", () => {
  assert.equal(ended({ step: { changes: [made("/work/app/new.tsx")] }, failed: [], aborted: false, cwd }), "Made new.tsx.");
});

test("a file the run removed is said to be removed", () => {
  assert.equal(ended({ step: { changes: [{ path: "/work/app/old.tsx", before: "x", after: null }] }, failed: [], aborted: false, cwd }), "Removed old.tsx.");
});

test("several files are listed, and changed and made are said apart", () => {
  const step = { changes: [changed("/work/app/a.tsx"), changed("/work/app/b.css"), made("/work/app/c.tsx")] };
  assert.equal(ended({ step, failed: [], aborted: false, cwd }), "Changed a.tsx and b.css. Made c.tsx.");
});

test("more than three files are counted past the third", () => {
  const step = { changes: ["a", "b", "c", "d", "e"].map((name) => changed(`/work/app/${name}.tsx`)) };
  assert.equal(ended({ step, failed: [], aborted: false, cwd }), "Changed a.tsx, b.tsx, c.tsx and 2 more.");
});

test("no step is nothing changed", () => {
  assert.equal(ended({ step: null, failed: [], aborted: false, cwd }), "Nothing changed.");
});

test("nothing changed with an edit that could not be made says so", () => {
  assert.equal(ended({ step: null, failed: ["/work/app/a.tsx"], aborted: false, cwd }), "Nothing changed. An edit to a.tsx could not be made.");
});

test("a change with edits to other files that failed says both", () => {
  const step = { changes: [changed("/work/app/a.tsx")] };
  assert.equal(ended({ step, failed: ["/work/app/b.tsx", "/work/app/c.tsx"], aborted: false, cwd }), "Changed a.tsx. Edits to b.tsx and c.tsx could not be made.");
});

test("an edit that failed is said even when the same file was changed by another", () => {
  const step = { changes: [changed("/work/app/a.tsx")] };
  assert.equal(ended({ step, failed: ["/work/app/a.tsx"], aborted: false, cwd }), "Changed a.tsx. An edit to a.tsx could not be made.");
});

test("an edit that failed before it had a file is said without one", () => {
  assert.equal(ended({ step: null, failed: [""], aborted: false, cwd }), "Nothing changed. An edit could not be made.");
  assert.equal(ended({ step: null, failed: ["", "/work/app/a.tsx"], aborted: false, cwd }), "Nothing changed. An edit to a.tsx could not be made.");
});

test("a stopped run says it was stopped, and what it had changed", () => {
  assert.equal(ended({ step: { changes: [changed("/work/app/a.tsx")] }, failed: [], aborted: true, cwd }), "Stopped. Changed a.tsx.");
  assert.equal(ended({ step: null, failed: [], aborted: true, cwd }), "Stopped. Nothing changed.");
});

test("undo and redo with nothing to move say so", () => {
  assert.equal(went("undo", null, cwd), "Nothing to undo.");
  assert.equal(went("redo", null, cwd), "Nothing to redo.");
});

test("an undo names the files it put back", () => {
  assert.equal(went("undo", { moved: true, restored: ["/work/app/a.tsx", "/work/app/b.css"], left: [] }, cwd), "Took back the last change: a.tsx and b.css.");
});

test("a redo names the files it put forward", () => {
  assert.equal(went("redo", { moved: true, restored: ["/work/app/a.tsx"], left: [] }, cwd), "Put the change back: a.tsx.");
});

test("a file left alone is named, with why", () => {
  assert.equal(went("undo", { moved: true, restored: ["/work/app/a.tsx"], left: ["/work/app/b.css"] }, cwd), "Took back the last change: a.tsx. Left b.css alone: it was changed since.");
  assert.equal(went("redo", { moved: true, restored: ["/work/app/a.tsx"], left: ["/work/app/b.css", "/work/app/c.css"] }, cwd), "Put the change back: a.tsx. Left b.css and c.css alone: they were changed since.");
});

test("when every file was changed since, it says nothing was moved, and why", () => {
  assert.equal(went("undo", { moved: false, restored: [], left: ["/work/app/a.tsx"] }, cwd), "Nothing was taken back. Left a.tsx alone: it was changed since.");
  assert.equal(went("redo", { moved: false, restored: [], left: ["/work/app/a.tsx", "/work/app/b.tsx"] }, cwd), "Nothing was put back. Left a.tsx and b.tsx alone: they were changed since.");
});

test("the model is told what an undo took back, and to read before editing", () => {
  const told = note("undo", { moved: true, restored: ["/work/app/a.tsx"], left: ["/work/app/b.css"] }, cwd);
  assert.match(told, /took back your last change/);
  assert.match(told, /as they were before it: a\.tsx\./);
  assert.match(told, /b\.css was left as it is/);
  assert.match(told, /Read a file again before you edit it/);
  assert.match(told, /Do not make that change again unless they ask/);
});

test("the model is told what a redo put back", () => {
  const told = note("redo", { moved: true, restored: ["/work/app/a.tsx"], left: [] }, cwd);
  assert.match(told, /put back the change they had taken back/);
  assert.match(told, /hold it again: a\.tsx\./);
  assert.doesNotMatch(told, /left as it is/);
});

test("a change that a pi which was stopped left half drawn is said to be taken back, with its files", () => {
  assert.equal(recovered({ back: ["/work/app/src/page.tsx"], left: [] }, cwd), "Took back a change pi was stopped in the middle of: src/page.tsx.");
  assert.equal(recovered({ back: ["/work/app/a.tsx", "/elsewhere/b.tsx"], left: [] }, cwd), "Took back a change pi was stopped in the middle of: a.tsx and /elsewhere/b.tsx.");
});

test("a file of it that was changed since is said to be left alone", () => {
  assert.equal(recovered({ back: ["/work/app/a.tsx"], left: ["/work/app/b.tsx"] }, cwd), "Took back a change pi was stopped in the middle of: a.tsx. Left b.tsx alone: it was changed since.");
  assert.equal(recovered({ back: [], left: ["/work/app/a.tsx", "/work/app/b.tsx"] }, cwd), "Nothing was taken back of a change pi was stopped in the middle of. Left a.tsx and b.tsx alone: they were changed since.");
});

test("when nothing was left half drawn there is nothing to say", () => {
  assert.equal(recovered({ back: [], left: [] }, cwd), "");
});

test("a reset names the files it put back as they were at the start, and any it left alone", () => {
  assert.equal(went("reset", null, cwd), "Nothing to reset.");
  assert.equal(went("reset", { moved: true, restored: ["/work/app/a.tsx", "/work/app/b.css"], left: [] }, cwd), "Put everything back as it was at the start: a.tsx and b.css.");
  assert.equal(went("reset", { moved: true, restored: ["/work/app/a.tsx"], left: ["/work/app/b.css"] }, cwd), "Put everything back as it was at the start: a.tsx. Left b.css alone: it was changed since.");
  assert.equal(went("reset", { moved: false, restored: [], left: ["/work/app/a.tsx"] }, cwd), "Nothing was reset. Left a.tsx alone: it was changed since.");
});

test("the model is told that a reset took back every change, and to read before editing", () => {
  const told = note("reset", { moved: true, restored: ["/work/app/a.tsx", "/work/app/b.css"], left: ["/work/app/c.css"] }, cwd);
  assert.match(told, /took back every change you made/);
  assert.match(told, /as they were at the start: a\.tsx, b\.css\./);
  assert.match(told, /c\.css was left as it is/);
  assert.match(told, /Do not make those changes again unless they ask/);
  assert.match(told, /Read a file again before you edit it/);
});

test("a dial move is said from its values: each dial that changed, by the name DialKit shows it with", () => {
  const move = { from: { "talkman:card": { radius: 20, cornerTint: "#1a7f37", "inner.gap": 8 } }, to: { "talkman:card": { radius: 36, cornerTint: "#8250df", "inner.gap": 8 } } };
  assert.equal(dialled(move), "Radius 20 → 36, Corner Tint #1a7f37 → #8250df");
  assert.equal(dialled({ from: { "talkman:a": { on: false } }, to: { "talkman:a": { on: true } } }), "On off → on");
});

test("an undo, a redo and a reset of a dial move say its values", () => {
  const dial = { from: { "talkman:card": { radius: 36 } }, to: { "talkman:card": { radius: 20 } } };
  assert.equal(went("undo", { moved: true, restored: [], left: [], dial }, "/p"), "Took back: Radius 36 → 20");
  assert.equal(went("redo", { moved: true, restored: [], left: [], dial }, "/p"), "Put back: Radius 36 → 20");
  assert.equal(went("reset", { moved: true, restored: [], left: [], dial }, "/p"), "Put the dials back as they were at the start: Radius 36 → 20");
});

test("selecting a version names it and the files moved, and any left alone", () => {
  assert.equal(selected("V2", { moved: true, restored: ["/p/a.css"], left: [] }, "/p"), "Went to V2: a.css.");
  assert.equal(selected("V1", { moved: false, restored: [], left: [] }, "/p"), "Went to V1.");
  assert.equal(selected("V1", { moved: false, restored: [], left: ["/p/a.css"] }, "/p"), "Went to V1. Left a.css alone: it was changed since.");
});

test("after another version is selected, the model is told which files are now as that version has them", () => {
  assert.equal(note("select", { moved: true, restored: ["/p/a.css"], left: [] }, "/p"), "The designer went to another version of the design. These files are as that version has them: a.css. Read a file again before you edit it.");
});
