import assert from "node:assert/strict";
import { test } from "node:test";
import { type Entry, type Files, History } from "../steps.ts";

/** Files held in memory, with what is asked of them written down. */
function memory(start: Record<string, string> = {}) {
  const held = new Map(Object.entries(start));
  const files: Files = {
    read: (path) => held.get(path) ?? null,
    write: (path, text) => void held.set(path, text),
    remove: (path) => void held.delete(path),
  };
  return { held, files };
}

/** One run: each file is touched before it is written, as pi's tools are. */
function run(history: History, held: Map<string, string>, writes: Record<string, string>) {
  for (const [path, text] of Object.entries(writes)) {
    history.touch(path);
    held.set(path, text);
  }
  return history.end();
}

test("two files changed in one run are one step, and one undo puts both back", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  const step = run(history, held, { "/a": "a2", "/b": "b2" });
  assert.deepEqual(step, { changes: [{ path: "/a", before: "a1", after: "a2" }, { path: "/b", before: "b1", after: "b2" }] });
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "b1" });
});

test("a file written twice in a run keeps what it held before the first write", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  history.touch("/a");
  held.set("/a", "a2");
  history.touch("/a");
  held.set("/a", "a3");
  assert.deepEqual(history.end(), { changes: [{ path: "/a", before: "a1", after: "a3" }] });
});

test("a file can be touched with what it truly holds, when what is in it is ahead of that", () => {
  // A change drawn while it is typed is in the file before the tool that makes it has run.
  const { held, files } = memory({ "/a": "a1 with part of a2", "/new": "part of a new file" });
  const history = new History(files);
  history.touch("/a", "a1");
  history.touch("/new", null);
  held.set("/a", "a2");
  held.set("/new", "new");
  assert.deepEqual(history.end(), { changes: [{ path: "/a", before: "a1", after: "a2" }, { path: "/new", before: null, after: "new" }] });
});

test("a file touched and left the same is not part of the step", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  history.touch("/a");
  history.touch("/b");
  held.set("/b", "b2");
  assert.deepEqual(history.end(), { changes: [{ path: "/b", before: "b1", after: "b2" }] });
});

test("a run that changes nothing is no step, and there is nothing to undo", () => {
  const { files } = memory({ "/a": "a1" });
  const history = new History(files);
  history.touch("/a");
  assert.equal(history.end(), null);
  assert.equal(history.undo(), null);
});

test("writing is true from the first touch until the run ends", () => {
  const { files } = memory({ "/a": "a1" });
  const history = new History(files);
  assert.equal(history.writing, false);
  history.touch("/a");
  assert.equal(history.writing, true);
  history.end();
  assert.equal(history.writing, false);
});

test("undo removes a file the step made, and redo makes it again", () => {
  const { held, files } = memory();
  const history = new History(files);
  run(history, held, { "/new": "made" });
  assert.deepEqual(history.undo(), { moved: true, restored: ["/new"], left: [] });
  assert.equal(held.has("/new"), false);
  assert.deepEqual(history.redo(), { moved: true, restored: ["/new"], left: [] });
  assert.equal(held.get("/new"), "made");
});

test("undo leaves alone a file changed since, puts the others back, and the step is undone", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2", "/b": "b2" });
  held.set("/b", "someone else's");
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: ["/b"] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "someone else's" });
  assert.equal(history.undo(), null);
});

test("a step whose every file was changed since is passed over, and the one before can still be taken back", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  run(history, held, { "/b": "b2" });
  held.set("/b", "someone else's");
  assert.deepEqual(history.undo(), { moved: false, restored: [], left: ["/b"] });
  assert.equal(held.get("/b"), "someone else's");
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.undo(), null);
});

test("undo leaves alone a file the step made that was changed since", () => {
  const { held, files } = memory();
  const history = new History(files);
  run(history, held, { "/new": "made" });
  held.set("/new", "made and then edited by hand");
  assert.deepEqual(history.undo(), { moved: false, restored: [], left: ["/new"] });
  assert.equal(held.get("/new"), "made and then edited by hand");
  assert.equal(history.undo(), null);
});

test("redo leaves alone a file that is no longer as the undo left it", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2", "/b": "b2" });
  history.undo();
  held.set("/a", "someone else's");
  assert.deepEqual(history.redo(), { moved: true, restored: ["/b"], left: ["/a"] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "someone else's", "/b": "b2" });
});

test("a new step after an undo ends what could be redone", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  history.undo();
  run(history, held, { "/a": "a3" });
  assert.equal(history.redo(), null);
  history.undo();
  assert.equal(held.get("/a"), "a1");
});

test("undo walks back one step at a time, and redo forward", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  run(history, held, { "/a": "a3" });
  history.undo();
  assert.equal(held.get("/a"), "a2");
  history.undo();
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.undo(), null);
  history.redo();
  history.redo();
  assert.equal(held.get("/a"), "a3");
  assert.equal(history.redo(), null);
});

test("an undo while a run is writing first ends the run, and takes back what it wrote", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  history.touch("/a");
  held.set("/a", "half done");
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.writing, false);
});

test("a history rebuilt from what it recorded undoes and redoes the same way", () => {
  const { held, files } = memory({ "/a": "a1" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  run(history, held, { "/a": "a2" });
  run(history, held, { "/a": "a3" });
  history.undo();
  assert.deepEqual(recorded.map((entry) => entry.kind), ["step", "step", "undo"]);

  const again = new History(files, recorded);
  assert.deepEqual(again.redo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a3");
  again.undo();
  again.undo();
  assert.equal(held.get("/a"), "a1");
});

test("an undo that passed a step over is recorded, so a rebuilt history is at the same place", () => {
  const { held, files } = memory({ "/a": "a1" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  run(history, held, { "/a": "a2" });
  held.set("/a", "someone else's");
  history.undo();
  assert.deepEqual(recorded.map((entry) => entry.kind), ["step", "undo"]);
  assert.equal(new History(files, recorded).undo(), null);
});

test("a redo passes over a step whose files are no longer as the undo left them", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  history.undo();
  held.set("/a", "someone else's");
  assert.deepEqual(history.redo(), { moved: false, restored: [], left: ["/a"] });
  assert.equal(history.redo(), null);
  assert.equal(held.get("/a"), "someone else's");
});

test("it says whether a change can be put back: only after one is taken back, and until it is put back or another is made", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  assert.equal(history.canRedo, false);
  run(history, held, { "/a": "a2" });
  assert.equal(history.canRedo, false);
  history.undo();
  assert.equal(history.canRedo, true);
  history.redo();
  assert.equal(history.canRedo, false);
  history.undo();
  run(history, held, { "/a": "a3" });
  assert.equal(history.canRedo, false);
});

test("reset puts every file back as it was before the first change, in one go: changed, made and removed", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1", "/gone": "kept" });
  const history = new History(files);
  run(history, held, { "/a": "a2", "/new": "made" });
  run(history, held, { "/a": "a3", "/b": "b2" });
  history.touch("/gone");
  held.delete("/gone");
  history.end();
  assert.equal(history.canReset, true);
  assert.deepEqual(history.reset(), { moved: true, restored: ["/a", "/new", "/b", "/gone"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "b1", "/gone": "kept" });
  assert.equal(history.canReset, false);
});

test("reset is one step: one undo brings every change back, and redo resets again", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2", "/new": "made" });
  run(history, held, { "/a": "a3", "/b": "b2" });
  history.reset();
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a", "/new", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a3", "/b": "b2", "/new": "made" });
  assert.equal(history.canReset, true);
  assert.deepEqual(history.redo(), { moved: true, restored: ["/a", "/new", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "b1" });
  // Undo twice more after the reset is undone walks the changes back one at a time, as before it.
  history.undo();
  history.undo();
  assert.deepEqual(Object.fromEntries(held), { "/a": "a2", "/b": "b1", "/new": "made" });
});

test("reset leaves alone a file changed since Talkman last wrote it, and that file is not part of the reset", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  run(history, held, { "/b": "b2" });
  held.set("/b", "someone else's");
  assert.deepEqual(history.reset(), { moved: true, restored: ["/a"], left: ["/b"] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "someone else's" });
  // The undo of the reset puts back /a alone: /b was never part of it.
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/b"), "someone else's");
});

test("reset with every file changed since writes nothing and adds no step", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  held.set("/a", "someone else's");
  assert.deepEqual(history.reset(), { moved: false, restored: [], left: ["/a"] });
  assert.equal(held.get("/a"), "someone else's");
  // What is undone next is still the change itself, which leaves the file alone too.
  assert.deepEqual(history.undo(), { moved: false, restored: [], left: ["/a"] });
});

test("with nothing to reset, reset is null and adds nothing", () => {
  const { held, files } = memory({ "/a": "a1" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  assert.equal(history.canReset, false);
  assert.equal(history.reset(), null);
  // A file changed and changed back is no change to reset.
  run(history, held, { "/a": "a2" });
  run(history, held, { "/a": "a1" });
  assert.equal(history.canReset, false);
  assert.equal(history.reset(), null);
  assert.deepEqual(recorded.map((entry) => entry.kind), ["step", "step"]);
  // Every change taken back: nothing is left to reset.
  history.undo();
  history.undo();
  assert.equal(history.canReset, false);
  assert.equal(history.reset(), null);
});

test("reset goes back over the changes in the files only, and ends what could be redone", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  run(history, held, { "/b": "b2" });
  history.undo();
  assert.deepEqual(history.reset(), { moved: true, restored: ["/a"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "b1" });
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), null);
});

test("a reset while a run is writing ends the run first, and puts back what it wrote too", () => {
  const { held, files } = memory({ "/a": "a1", "/b": "b1" });
  const history = new History(files);
  run(history, held, { "/a": "a2" });
  history.touch("/b");
  held.set("/b", "half done");
  assert.deepEqual(history.reset(), { moved: true, restored: ["/a", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1", "/b": "b1" });
  assert.equal(history.writing, false);
});

test("a reset is recorded as a step, so a history rebuilt from what it recorded is at the same place", () => {
  const { held, files } = memory({ "/a": "a1" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  run(history, held, { "/a": "a2", "/new": "made" });
  run(history, held, { "/a": "a3" });
  history.reset();
  assert.deepEqual(recorded.map((entry) => entry.kind), ["step", "step", "step"]);

  const again = new History(files, recorded);
  assert.equal(again.canReset, false);
  assert.deepEqual(again.undo(), { moved: true, restored: ["/a", "/new"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a3", "/new": "made" });
  assert.equal(again.canReset, true);
  again.undo();
  again.undo();
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1" });
});
