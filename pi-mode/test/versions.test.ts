import assert from "node:assert/strict";
import { test } from "node:test";
import { type Entry, type Files, type Layer } from "../steps.ts";
import { type Kept, Versions } from "../versions.ts";

/** Files held in memory. */
function memory(start: Record<string, string> = {}) {
  const held = new Map(Object.entries(start));
  const files: Files = {
    read: (path) => held.get(path) ?? null,
    write: (path, text) => void held.set(path, text),
    remove: (path) => void held.delete(path),
  };
  return { held, files };
}

/** One run in the selected version: each file is touched before it is written. */
function run(versions: Versions, held: Map<string, string>, writes: Record<string, string | null>, asked?: string) {
  for (const [path, text] of Object.entries(writes)) {
    versions.line.touch(path);
    if (text === null) held.delete(path);
    else held.set(path, text);
  }
  return versions.line.end(asked);
}

function made(start: Record<string, string> = { "/a": "a1" }) {
  const { held, files } = memory(start);
  const recorded: Kept[] = [];
  const versions = new Versions(files, [], (entry) => recorded.push(entry));
  return { held, files, recorded, versions };
}

test("a session starts with one version, V1, selected", () => {
  const { versions } = made();
  assert.deepEqual(versions.list, [{ id: 1, name: "V1" }]);
  assert.equal(versions.selected, 1);
});

test("a new version is selected, starts from the files as they are with an empty line, and the one left keeps its own", () => {
  const { held, versions } = made();
  run(versions, held, { "/a": "a2" });
  run(versions, held, { "/a": "a3" });
  versions.line.undo();
  const first = versions.line;
  versions.add();
  assert.deepEqual(versions.list, [{ id: 1, name: "V1" }, { id: 2, name: "V2" }]);
  assert.equal(versions.selected, 2);
  assert.equal(held.get("/a"), "a2", "nothing is written");
  assert.equal(versions.line.undo(), null, "its line is empty");
  assert.equal(versions.line.canRedo, false);
  assert.notEqual(versions.line, first);
  assert.equal(first.canRedo, true, "the version left keeps what it could redo");
});

test("a new version takes the name it is given", () => {
  const { versions } = made();
  versions.add("Bolder");
  assert.deepEqual(versions.list[1], { id: 2, name: "Bolder" });
});

test("select moves the files to where the other version was left, both ways, and each keeps its redo", () => {
  const { held, versions } = made();
  run(versions, held, { "/a": "a2" });
  run(versions, held, { "/a": "a3" });
  versions.line.undo();
  versions.add();
  run(versions, held, { "/b": "b made" });
  assert.deepEqual(versions.select(1), { moved: true, restored: ["/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a2" });
  assert.equal(versions.line.canRedo, true);
  versions.line.redo();
  assert.equal(held.get("/a"), "a3");
  assert.deepEqual(versions.select(2), { moved: true, restored: ["/a", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a2", "/b": "b made" });
  versions.line.undo();
  assert.deepEqual(Object.fromEntries(held), { "/a": "a2" });
  versions.select(1);
  assert.deepEqual(Object.fromEntries(held), { "/a": "a3" });
  assert.equal(versions.select(1), null, "already there");
});

test("a file something else changed since is left alone by select, and said so", () => {
  const { held, versions } = made({ "/a": "a1", "/c": "c1" });
  run(versions, held, { "/a": "a2", "/c": "c2" });
  versions.add();
  run(versions, held, { "/a": "a3", "/c": "c3" });
  held.set("/a", "by hand");
  assert.deepEqual(versions.select(1), { moved: true, restored: ["/c"], left: ["/a"] });
  assert.equal(held.get("/a"), "by hand");
  assert.equal(held.get("/c"), "c2");
});

test("the first version cannot be removed; removing the selected one selects the one before it", () => {
  const { held, versions } = made();
  run(versions, held, { "/a": "a2" });
  versions.add();
  run(versions, held, { "/a": "a3" });
  versions.add();
  run(versions, held, { "/a": "a4" });
  assert.equal(versions.remove(1), null);
  assert.equal(versions.list.length, 3);
  const removed = versions.remove(3);
  assert.deepEqual(removed, { moved: true, restored: ["/a"], left: [] });
  assert.deepEqual(versions.list, [{ id: 1, name: "V1" }, { id: 2, name: "V2" }]);
  assert.equal(versions.selected, 2);
  assert.equal(held.get("/a"), "a3");
  // One not selected goes with no file moved.
  versions.add();
  versions.select(1);
  assert.deepEqual(versions.remove(2), { moved: false, restored: [], left: [] });
  assert.deepEqual(versions.list.map((one) => one.name), ["V1", "V4"], "numbers are not used again");
  assert.equal(held.get("/a"), "a2");
});

test("rename changes the name only", () => {
  const { versions } = made();
  versions.add();
  assert.equal(versions.rename(2, "Softer"), true);
  assert.equal(versions.rename(9, "None"), false);
  assert.deepEqual(versions.list, [{ id: 1, name: "V1" }, { id: 2, name: "Softer" }]);
});

test("reset goes back to where the selected version started, and one undo brings it all back", () => {
  const { held, versions } = made();
  run(versions, held, { "/a": "a2" });
  versions.add();
  run(versions, held, { "/a": "a3", "/b": "b made" });
  run(versions, held, { "/a": "a4" });
  assert.equal(versions.line.canReset, true);
  assert.deepEqual(versions.line.reset(), { moved: true, restored: ["/a", "/b"], left: [] });
  assert.deepEqual(Object.fromEntries(held), { "/a": "a2" });
  versions.line.undo();
  assert.deepEqual(Object.fromEntries(held), { "/a": "a4", "/b": "b made" });
  // In the first version reset is the session's start.
  versions.select(1);
  versions.line.reset();
  assert.deepEqual(Object.fromEntries(held), { "/a": "a1" });
});

test("versions rebuilt from what was recorded have the same versions, names, lines and selection", () => {
  const { held, files, recorded, versions } = made();
  run(versions, held, { "/a": "a2" }, "bigger");
  versions.add();
  run(versions, held, { "/a": "a3" }, "rounder");
  versions.add("Third");
  versions.rename(2, "Second");
  versions.select(2);
  const again = new Versions(files, recorded);
  assert.deepEqual(again.list, [{ id: 1, name: "V1" }, { id: 2, name: "Second" }, { id: 3, name: "Third" }]);
  assert.equal(again.selected, 2);
  assert.deepEqual(again.line.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a2");
  again.select(1);
  again.line.undo();
  assert.equal(held.get("/a"), "a1");
  // A version made after the rebuild is given the next number.
  again.add();
  assert.deepEqual(again.list.at(-1), { id: 4, name: "V4" });
});

test("a session from before versions loads as one version with its whole line", () => {
  const { held, files } = memory({ "/a": "a2" });
  const old: Entry[] = [{ kind: "step", step: { changes: [{ path: "/a", before: "a1", after: "a2" }] } }];
  const versions = new Versions(files, old);
  assert.deepEqual(versions.list, [{ id: 1, name: "V1" }]);
  versions.line.undo();
  assert.equal(held.get("/a"), "a1");
});

test("the very first state of each file is kept, whichever version first changed it", () => {
  const { held, versions } = made({ "/a": "a1", "/b": "b1" });
  run(versions, held, { "/a": "a2" });
  versions.add();
  run(versions, held, { "/b": "b2", "/new": "made" });
  assert.deepEqual(Object.fromEntries(versions.first), { "/a": "a1", "/b": "b1", "/new": null });
});

test("the words asked along the versions that led here, and which were taken back", () => {
  const { held, versions } = made();
  run(versions, held, { "/a": "a2" }, "bigger");
  run(versions, held, { "/a": "a3" }, "red");
  versions.line.undo();
  versions.add();
  run(versions, held, { "/a": "a4" }, "rounder");
  assert.deepEqual(versions.trail(), [
    { name: "V1", asked: [{ words: "bigger" }, { words: "red", back: true }] },
    { name: "V2", asked: [{ words: "rounder" }] },
  ]);
});

/** V1 with a step whose dials are up, and a dial moved. */
function dialled() {
  const { held, files, recorded, versions } = made();
  run(versions, held, { "/a": "plain" }, "bigger");
  held.set("/a", "dialled");
  const layer: Layer = { files: [{ path: "/a", plain: "plain", dialled: "dialled" }], first: { box: { size: 1 } }, latest: { box: { size: 1 } } };
  versions.line.setLayer(layer);
  versions.line.move({ box: { size: 2 } });
  return { held, files, recorded, versions };
}
/** The base a new version is given: the layer that is up, its plain text baked with the values in effect. */
const based = (versions: Versions): Layer => {
  const layer = versions.line.current!.layer!;
  return { ...layer, files: layer.files.map((file) => ({ ...file, plain: `plain at ${JSON.stringify(layer.latest)}` })), baked: layer.latest, moves: [] };
};

test("a new version made with a panel up has its dials up at the same values, nothing written, and the old one keeps its moves", () => {
  const { held, versions } = dialled();
  versions.add(undefined, based(versions));
  assert.equal(held.get("/a"), "dialled");
  assert.equal(versions.line.layerOn, true);
  assert.deepEqual(versions.line.current?.layer?.latest, { box: { size: 2 } });
  assert.equal(versions.line.undo(), null, "no move is in its line");
  versions.line.move({ box: { size: 3 } });
  // Back in V1: its plain text, then its dials put on with its values, and its move can be taken back.
  versions.select(1);
  assert.equal(held.get("/a"), "plain");
  versions.line.putOn();
  assert.equal(held.get("/a"), "dialled");
  assert.deepEqual(versions.line.current?.layer?.latest, { box: { size: 2 } });
  assert.deepEqual(versions.line.undo()?.dial, { from: { box: { size: 2 } }, to: { box: { size: 1 } } });
  // And in V2 again, its own.
  versions.select(2);
  versions.line.putOn();
  assert.deepEqual(versions.line.current?.layer?.latest, { box: { size: 3 } });
});

test("reset in a version made with a panel up: only a move since, one move back to where its dials started", () => {
  const { versions } = dialled();
  versions.add(undefined, based(versions));
  assert.equal(versions.line.canReset, false);
  versions.line.move({ box: { size: 3 } });
  assert.equal(versions.line.canReset, true);
  assert.deepEqual(versions.line.reset()?.dial, { from: { box: { size: 3 } }, to: { box: { size: 2 } } });
  assert.deepEqual(versions.line.undo()?.dial, { from: { box: { size: 2 } }, to: { box: { size: 3 } } });
});

test("reset in a version made with a panel up, after a change: the files at its start, and its dials as they started, to be put on", () => {
  const { held, versions } = dialled();
  const base = based(versions);
  versions.add(undefined, base);
  versions.line.move({ box: { size: 3 } });
  // The next request bakes the base, then changes the file.
  versions.line.bakeLayer((_plain, _dialled, values) => `plain at ${JSON.stringify(values)}`);
  run(versions, held, { "/a": "changed" });
  assert.deepEqual(versions.line.reset(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), base.files[0].plain);
  assert.deepEqual(versions.line.current?.layer?.latest, { box: { size: 2 } });
  versions.line.putOn();
  assert.equal(held.get("/a"), "dialled");
  // One undo brings the change back.
  versions.line.undo();
  assert.equal(held.get("/a"), "changed");
});

test("a version made with a panel up is rebuilt with its base, its layer off", () => {
  const { held, files, recorded, versions } = dialled();
  versions.add(undefined, based(versions));
  const again = new Versions(files, recorded);
  assert.equal(again.selected, 2);
  assert.equal(again.line.layerOn, false);
  assert.deepEqual(again.line.current?.layer?.latest, { box: { size: 2 } });
  again.line.putOn();
  assert.equal(again.line.layerOn, true);
  assert.equal(held.get("/a"), "dialled");
});

test("a file first written by an amend is known from then: another version selected takes it back to what it first was", () => {
  const { held, versions, recorded, files } = made({ "/s/tweaks.css": "a" });
  run(versions, held, { "/s/tweaks.css": "b" }, "bigger");
  versions.add();
  // In V2 a request, and the dials made for it, which make the dials file.
  run(versions, held, { "/s/tweaks.css": "c" }, "smaller");
  versions.line.amend([{ path: "/s/dials.json", text: "[1]" }]);
  assert.deepEqual(versions.first.get("/s/dials.json"), null);
  versions.select(1);
  assert.deepEqual(Object.fromEntries(held), { "/s/tweaks.css": "b" });
  versions.select(2);
  assert.deepEqual(Object.fromEntries(held), { "/s/tweaks.css": "c", "/s/dials.json": "[1]" });
  // Read back, the same.
  assert.deepEqual(new Versions(files, recorded).first.get("/s/dials.json"), null);
});
