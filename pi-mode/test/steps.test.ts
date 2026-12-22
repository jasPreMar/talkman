import assert from "node:assert/strict";
import { test } from "node:test";
import { bake } from "../dials/bake.ts";
import { type Baker, type Entry, type Files, History, type Layer, type Values } from "../steps.ts";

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

// A dial layer: dial code added over a step's files after the run, then baked or taken off.

/** A run that changes /a from "a1" to "plain", then a layer that puts dials over it. */
function layered(recorded?: Entry[], takeOut: Baker | null = null) {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files, [], recorded ? (entry) => recorded.push(entry) : undefined, takeOut);
  run(history, held, { "/a": "plain" });
  held.set("/a", "dialled");
  const layer: Layer = { files: [{ path: "/a", plain: "plain", dialled: "dialled" }], first: { box: { size: 1 } }, latest: { box: { size: 1 } } };
  history.setLayer(layer);
  return { held, files, history };
}

/** Writes the values in after the dialled text, so what was baked can be seen. */
const baker = (_plain: string, dialled: string, values: Values) => `${dialled} baked ${JSON.stringify(values)}`;
/** Takes "dialled" out of whatever is around it, writing the values in its place; a file with none is given back as it is. */
const outOf = (_plain: string, now: string, values: Values) => (now.includes("dialled") ? now.replace("dialled", `baked ${JSON.stringify(values)}`) : now);

test("undo takes the layer off first, then the step; redo puts the step forward only, and putOn puts the dials back", () => {
  const { held, history } = layered();
  assert.equal(history.layerOn, true);
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.redo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "plain");
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.putOn(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "dialled");
  assert.equal(history.layerOn, true);
});

test("reset takes the dials off first, then puts every file back; one undo brings the step back with its layer, ready to put on", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  assert.equal(history.canReset, true);
  assert.deepEqual(history.reset(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.layerOn, false);
  // The reset is a step of its own, with no dials.
  const layer = () => history.current?.layer;
  assert.equal(layer(), undefined);
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "plain");
  // The step is back with its layer and the values last moved on it, and putOn puts the dials back.
  assert.deepEqual(layer()?.latest, { box: { size: 2 } });
  assert.deepEqual(history.putOn(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "dialled");
});

test("a reset with nothing to reset leaves the dials on", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "plain" });
  run(history, held, { "/a": "a1" });
  held.set("/a", "dialled");
  history.setLayer({ files: [{ path: "/a", plain: "a1", dialled: "dialled" }], first: {}, latest: {} });
  assert.equal(history.canReset, false);
  assert.equal(history.reset(), null);
  assert.equal(held.get("/a"), "dialled");
  assert.equal(history.layerOn, true);
});

test("takeOff puts the plain text back, and putOn the dialled", () => {
  const { held, history } = layered();
  assert.deepEqual(history.takeOff(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "plain");
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.putOn(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "dialled");
});

test("undo of the step after a layered one leaves that step current with its layer off, ready to put on", () => {
  const { held, history } = layered();
  history.bakeLayer(baker);
  run(history, held, { "/a": "next" });
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "plain");
  assert.deepEqual(history.current?.changes, [{ path: "/a", before: "a1", after: "plain" }]);
  assert.deepEqual(history.current?.layer?.files, [{ path: "/a", plain: "plain", dialled: "dialled" }]);
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.putOn(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "dialled");
});

test("a bake with nothing moved puts each file back as plain, and the step is as it was", () => {
  const { held, history } = layered();
  assert.equal(history.moved, false);
  assert.deepEqual(history.bakeLayer(baker), { kept: [], back: ["/a"], lost: [], beside: [], stuck: [] });
  assert.equal(held.get("/a"), "plain");
  assert.deepEqual(history.current?.changes, [{ path: "/a", before: "a1", after: "plain" }]);
  assert.equal(history.layerOn, false);
});

test("a bake with a value moved writes the baked text, and it becomes what the step left", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  assert.equal(history.moved, true);
  assert.deepEqual(history.bakeLayer(baker), { kept: ["/a"], back: [], lost: [], beside: [], stuck: [] });
  const baked = 'dialled baked {"box":{"size":2}}';
  assert.equal(held.get("/a"), baked);
  assert.deepEqual(history.current?.changes, [{ path: "/a", before: "a1", after: baked }]);
  assert.equal(history.current?.layer?.files[0].plain, baked);
  // The dialled text still starts each dial where it did: first stays so, and what plain now holds is kept beside it.
  assert.deepEqual(history.current?.layer?.first, { box: { size: 1 } });
  assert.deepEqual(history.current?.layer?.baked, { box: { size: 2 } });
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 2 } });
  assert.equal(history.moved, false, "nothing moved since the bake");
  assert.equal(history.layerOn, false);
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
});

test("a layer put on again after a bake that kept values: a file changed beside its dials is baked, taken off and undone with the kept values, not the config's starts", () => {
  for (const act of ["bake", "takeOff", "undo"] as const) {
    const { held, history } = layered(undefined, outOf);
    history.tellValues({ box: { size: 2 } });
    history.bakeLayer(baker);
    history.putOn();
    assert.equal(held.get("/a"), "dialled");
    held.set("/a", "dialled mine");
    if (act === "bake") assert.deepEqual(history.bakeLayer(outOf), { kept: [], back: [], lost: [], beside: ["/a"], stuck: [] });
    if (act === "takeOff") history.takeOff();
    if (act === "undo") history.undo();
    assert.equal(held.get("/a"), 'baked {"box":{"size":2}} mine', act);
  }
});

test("a layer put on again after a bake: a value moved again is moved, and is baked in", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  history.bakeLayer(baker);
  history.putOn();
  assert.equal(history.moved, false);
  history.tellValues({ box: { size: 3 } });
  assert.equal(history.moved, true);
  assert.deepEqual(history.bakeLayer(baker), { kept: ["/a"], back: [], lost: [], beside: [], stuck: [] });
  assert.equal(held.get("/a"), 'dialled baked {"box":{"size":3}}');
});

test("a file changed by something else while the layer is on is left alone by bake, takeOff and undo", () => {
  for (const act of ["bake", "takeOff", "undo"] as const) {
    const { held, history } = layered();
    history.tellValues({ box: { size: 2 } });
    held.set("/a", "someone else's");
    if (act === "bake") assert.deepEqual(history.bakeLayer(outOf), { kept: [], back: [], lost: ["/a"], beside: [], stuck: [] });
    if (act === "takeOff") assert.deepEqual(history.takeOff(), { moved: false, restored: [], left: ["/a"] });
    if (act === "undo") assert.deepEqual(history.undo(), { moved: false, restored: [], left: ["/a"] });
    assert.equal(held.get("/a"), "someone else's", act);
    assert.deepEqual(history.layerOn, false, act);
  }
});

test("a bake whose baker cannot bake a moved file puts it back as plain, and says its values were lost", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  assert.deepEqual(history.bakeLayer(() => null), { kept: [], back: [], lost: ["/a"], beside: [], stuck: [] });
  assert.equal(held.get("/a"), "plain");
  assert.deepEqual(history.current?.changes, [{ path: "/a", before: "a1", after: "plain" }]);
});

test("a history rebuilt from what it recorded has the same layer, values and baked text, with the layer off", () => {
  const recorded: Entry[] = [];
  const { held, files, history } = layered(recorded);
  history.tellValues({ box: { size: 2 } });
  history.bakeLayer(baker);
  history.putOn();
  history.tellValues({ box: { size: 3 } });
  assert.deepEqual(recorded.map((entry) => entry.kind), ["step", "layer", "values", "baked", "values"]);

  const again = new History(files, recorded);
  assert.deepEqual(again.current, history.current);
  assert.equal(again.moved, true);
  assert.equal(again.layerOn, false);
  // What the files hold now is the layer, which a rebuilt history does not know is on; take it off by hand.
  held.set("/a", 'dialled baked {"box":{"size":2}}');
  again.undo();
  assert.equal(held.get("/a"), "a1");
});

test("with no layer, putOn, takeOff and bakeLayer do nothing and say so", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  assert.equal(history.current, null);
  assert.equal(history.putOn(), null);
  run(history, held, { "/a": "a2" });
  assert.equal(history.putOn(), null);
  assert.equal(history.takeOff(), null);
  assert.equal(history.bakeLayer(baker), null);
  assert.equal(history.layerOn, false);
  assert.equal(history.moved, false);
  assert.equal(held.get("/a"), "a2");
});

test("a bake that keeps values while a step could be put forward ends what could be redone, as any new change does", () => {
  const recorded: Entry[] = [];
  const { held, files, history } = layered(recorded);
  history.bakeLayer(baker);
  run(history, held, { "/a": "next" });
  history.undo();
  history.putOn();
  history.tellValues({ box: { size: 2 } });
  assert.equal(history.canRedo, true);
  assert.deepEqual(history.bakeLayer(baker), { kept: ["/a"], back: [], lost: [], beside: [], stuck: [] });
  const baked = 'dialled baked {"box":{"size":2}}';
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), null);
  assert.equal(held.get("/a"), baked);

  const again = new History(files, recorded);
  assert.equal(again.canRedo, false);
  assert.deepEqual(again.current, history.current);

  history.undo();
  assert.equal(held.get("/a"), "a1");
});

test("a bake that keeps nothing leaves what could be redone", () => {
  const { held, history } = layered();
  history.bakeLayer(baker);
  run(history, held, { "/a": "next" });
  history.undo();
  history.putOn();
  assert.deepEqual(history.bakeLayer(baker), { kept: [], back: ["/a"], lost: [], beside: [], stuck: [] });
  assert.equal(history.canRedo, true);
  assert.deepEqual(history.redo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "next");
});

test("undo takes off dial code the history did not know was on: a run started over the layer, then two undos", () => {
  const { held, history } = layered();
  run(history, held, { "/a": "next" });
  history.undo();
  assert.equal(held.get("/a"), "dialled");
  history.undo();
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.current, null);
});

test("undo takes off dial code still in the files when the history was rebuilt", () => {
  const recorded: Entry[] = [];
  const { held, files } = layered(recorded);
  const again = new History(files, recorded);
  assert.equal(held.get("/a"), "dialled");
  assert.deepEqual(again.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(again.current, null);
});

test("redo takes off dial code still in the files when the history was rebuilt", () => {
  const recorded: Entry[] = [];
  const { held, files, history } = layered(recorded);
  history.bakeLayer(baker);
  run(history, held, { "/a": "next" });
  history.undo();
  history.putOn();
  const again = new History(files, recorded);
  assert.equal(held.get("/a"), "dialled");
  assert.deepEqual(again.redo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "next");
});

test("setLayer with no step does nothing and records nothing", () => {
  const { files } = memory({ "/a": "a1" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  history.setLayer({ files: [{ path: "/a", plain: "a1", dialled: "dialled" }], first: {}, latest: {} });
  assert.equal(history.current, null);
  assert.equal(history.layerOn, false);
  assert.deepEqual(recorded, []);
});

// The rule for a file something else touched while its dials are in: the dials are taken out of the file as
// it is now, and the step's text is never written over it.


test("a file changed beside its dials: bake takes the dials out of it as it is now with the values last told, keeps the change, and the step stays as it was", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  held.set("/a", "dialled and more");
  assert.deepEqual(history.bakeLayer(outOf), { kept: [], back: [], lost: [], beside: ["/a"], stuck: [] });
  assert.equal(held.get("/a"), 'baked {"box":{"size":2}} and more');
  assert.deepEqual(history.current?.changes, [{ path: "/a", before: "a1", after: "plain" }]);
  assert.equal(history.layerOn, false);
});

test("with nothing moved, a file changed beside its dials is baked with no values told: each dial as the file now starts it", () => {
  const { held, history } = layered();
  held.set("/a", "dialled and more");
  assert.deepEqual(history.bakeLayer(outOf), { kept: [], back: [], lost: [], beside: ["/a"], stuck: [] });
  assert.equal(held.get("/a"), "baked {} and more");
});

test("a file changed beside its dials is baked with only the dials that moved; the others start as the file now says", () => {
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": "plain" });
  held.set("/a", "dialled");
  history.setLayer({ files: [{ path: "/a", plain: "plain", dialled: "dialled" }], first: { box: { size: 1, gap: 4 }, other: { on: true } }, latest: { box: { size: 1, gap: 4 }, other: { on: true } } });
  history.tellValues({ box: { size: 2, gap: 4 }, other: { on: true } });
  held.set("/a", "dialled and more");
  history.bakeLayer(outOf);
  assert.equal(held.get("/a"), 'baked {"box":{"size":2}} and more');
});

test("a file whose dials cannot be taken out is left as it is, and said so", () => {
  const { held, history } = layered();
  history.tellValues({ box: { size: 2 } });
  held.set("/a", "dialled and more");
  assert.deepEqual(history.bakeLayer(() => null), { kept: [], back: [], lost: ["/a"], beside: [], stuck: ["/a"] });
  assert.equal(held.get("/a"), "dialled and more");
});

test("takeOff and undo take the dials out of a file changed beside them, with the dials moved and the rest as the file now starts them, and leave the change", () => {
  for (const act of ["takeOff", "undo"] as const) {
    const { held, files } = memory({ "/a": "a1" });
    const history = new History(files, [], undefined, outOf);
    run(history, held, { "/a": "plain" });
    held.set("/a", "dialled");
    history.setLayer({ files: [{ path: "/a", plain: "plain", dialled: "dialled" }], first: { box: { size: 1 } }, latest: { box: { size: 1 } } });
    history.tellValues({ box: { size: 3 } });
    held.set("/a", "dialled and more");
    const moved = act === "takeOff" ? history.takeOff() : history.undo();
    assert.deepEqual(moved, { moved: false, restored: [], left: ["/a"] }, act);
    assert.equal(held.get("/a"), 'baked {"box":{"size":3}} and more', act);
  }
});

test("a panel with a template in it, unmoved and untouched, bakes to the step's text byte for byte", () => {
  const plain = "export function Box() {\n  return <div style={{ padding: `10px 18px` }} />;\n}\n";
  const dialled = 'import { useDialKit } from "dialkit";\nexport function Box() {\n  const b = useDialKit("Box", { y: [10, 0, 40] }, { id: "talkman:box" });\n  return <div style={{ padding: `${b.y}px 18px` }} />;\n}\n';
  const { held, files } = memory({ "/a": "a1" });
  const history = new History(files);
  run(history, held, { "/a": plain });
  held.set("/a", dialled);
  history.setLayer({ files: [{ path: "/a", plain, dialled }], first: { "talkman:box": { y: 10 } }, latest: { "talkman:box": { y: 10 } } });
  history.bakeLayer((p, now, values) => bake(p, now, values as never));
  assert.equal(held.get("/a"), plain);
});

// A dial move: one telling of the page's that changes a value of the layer that is up, as a step of the line.

test("a dial move is a step: undo takes it back before the change, and redo puts the change and then the move back", () => {
  const { held, history } = layered();
  assert.deepEqual(history.move({ box: { size: 2 } }), { from: { box: { size: 1 } }, to: { box: { size: 2 } } });
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 2 } });
  assert.deepEqual(history.undo(), { moved: true, restored: [], left: [], dial: { from: { box: { size: 2 } }, to: { box: { size: 1 } } } });
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 1 } });
  assert.equal(held.get("/a"), "dialled", "a move writes no file, and its undo none either");
  assert.equal(history.layerOn, true);
  assert.equal(history.canRedo, true);
  // The next undo takes back the change itself.
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
  assert.equal(history.redo()?.moved, true);
  // The layer is off until it is put on again; then the move can be put back.
  assert.equal(history.canRedo, false);
  history.putOn();
  assert.equal(history.canRedo, true);
  assert.deepEqual(history.redo(), { moved: true, restored: [], left: [], dial: { from: { box: { size: 1 } }, to: { box: { size: 2 } } } });
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 2 } });
  assert.equal(history.canRedo, false);
});

test("values the same as those held are no move", () => {
  const recorded: Entry[] = [];
  const { history } = layered(recorded);
  assert.equal(history.move({ box: { size: 1 } }), null);
  assert.equal(history.undo()?.dial, undefined, "the undo is of the change: there was no move");
  assert.ok(!recorded.some((entry) => entry.kind === "move"));
});

test("a move after an undo drops what could be redone: the steps past it and the moves past it", () => {
  const { held, history } = layered();
  history.move({ box: { size: 2 } });
  history.move({ box: { size: 3 } });
  history.undo();
  history.undo();
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 1 } });
  history.move({ box: { size: 5 } });
  assert.equal(history.canRedo, false);
  assert.equal(history.redo(), null);
  // And a move drops a step that could be put forward.
  run(history, held, { "/a": "next" });
  history.undo();
  history.putOn();
  history.move({ box: { size: 6 } });
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.undo()?.dial, { from: { box: { size: 6 } }, to: { box: { size: 5 } } });
});

test("a request's step made after a move was taken back drops that move from what can be redone", () => {
  const { held, history } = layered();
  history.move({ box: { size: 2 } });
  history.undo();
  run(history, held, { "/a": "next" });
  history.undo();
  history.putOn();
  assert.equal(history.canRedo, true, "the step can be put forward");
  assert.equal(history.redo()?.dial, undefined, "and the move taken back before it cannot");
});

test("with the layer off, undo passes over the moves and takes back the step", () => {
  const { held, history } = layered();
  history.move({ box: { size: 2 } });
  history.takeOff();
  assert.deepEqual(history.undo(), { moved: true, restored: ["/a"], left: [] });
  assert.equal(held.get("/a"), "a1");
});

test("a bake writes in the values in effect: a move taken back is not baked", () => {
  const { held, history } = layered();
  history.move({ box: { size: 2 } });
  history.move({ box: { size: 3 } });
  history.undo();
  history.bakeLayer(baker);
  assert.equal(held.get("/a"), 'dialled baked {"box":{"size":2}}');
});

test("a history rebuilt from what it recorded has the same moves, and walks them once its layer is on", () => {
  const recorded: Entry[] = [];
  const { files, history } = layered(recorded);
  history.move({ box: { size: 2 } });
  history.move({ box: { size: 3 } });
  history.undo();
  const again = new History(files, recorded);
  assert.deepEqual(again.current?.layer?.latest, { box: { size: 2 } });
  assert.equal(again.layerOn, false);
  again.putOn();
  assert.equal(again.layerOn, true, "the dialled text is already there: the layer is on");
  assert.deepEqual(again.redo()?.dial, { from: { box: { size: 2 } }, to: { box: { size: 3 } } });
  assert.deepEqual(again.undo()?.dial, { from: { box: { size: 3 } }, to: { box: { size: 2 } } });
  assert.deepEqual(again.undo()?.dial, { from: { box: { size: 2 } }, to: { box: { size: 1 } } });
});

test("reset takes back the moves with the change, and one undo brings both back", () => {
  const { held, history } = layered();
  history.move({ box: { size: 2 } });
  assert.equal(history.reset()?.moved, true);
  assert.equal(held.get("/a"), "a1");
  history.undo();
  history.putOn();
  assert.deepEqual(history.current?.layer?.latest, { box: { size: 2 } });
  assert.deepEqual(history.undo()?.dial, { from: { box: { size: 2 } }, to: { box: { size: 1 } } });
});

// A site's dials are a file: a dial move is an ordinary step of it, said by its values, and the dials the dial
// agent adds go into the step they were made for.

test("a step of a dial move carries the move: its undo and redo say the values, and the files move as for any step", () => {
  const { held, files } = memory({ "/s/dials.json": "40" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  history.touch("/s/dials.json");
  held.set("/s/dials.json", "44");
  const move = { from: { title: { size: 40 } }, to: { title: { size: 44 } } };
  const step = history.end(undefined, move);
  assert.deepEqual(step, { changes: [{ path: "/s/dials.json", before: "40", after: "44" }], dial: move });
  assert.deepEqual(history.undo(), { moved: true, restored: ["/s/dials.json"], left: [], dial: { from: move.to, to: move.from } });
  assert.equal(held.get("/s/dials.json"), "40");
  assert.deepEqual(history.redo(), { moved: true, restored: ["/s/dials.json"], left: [], dial: move });
  assert.equal(held.get("/s/dials.json"), "44");
  // Read back, the step still carries its move.
  const again = new History(files, recorded);
  assert.deepEqual(again.undo()?.dial, { from: move.to, to: move.from });
});

test("files amended into the step that is current become part of it: one undo takes the request and what was added to it back", () => {
  const { held, files } = memory({ "/s/tweaks.css": "h1 { font-size: 40px; }" });
  const recorded: Entry[] = [];
  const history = new History(files, [], (entry) => recorded.push(entry));
  run(history, held, { "/s/tweaks.css": "h1 { font-size: 48px; }" });
  const turn = history.turn;
  assert.equal(history.amend([{ path: "/s/tweaks.css", text: "h1 { font-size: var(--tm-size); }" }, { path: "/s/dials.json", text: "[48]" }]), true);
  assert.equal(history.turn, turn, "the same change, still current");
  assert.deepEqual(Object.fromEntries(held), { "/s/tweaks.css": "h1 { font-size: var(--tm-size); }", "/s/dials.json": "[48]" });
  assert.deepEqual(history.current?.changes, [
    { path: "/s/tweaks.css", before: "h1 { font-size: 40px; }", after: "h1 { font-size: var(--tm-size); }" },
    { path: "/s/dials.json", before: null, after: "[48]" },
  ]);
  // Read back, the step is the amended one.
  const again = new History(files, recorded);
  assert.deepEqual(again.current, history.current);
  history.undo();
  assert.deepEqual(Object.fromEntries(held), { "/s/tweaks.css": "h1 { font-size: 40px; }" });
  // With no step, nothing is amended.
  assert.equal(new History(files).amend([{ path: "/s/x", text: "x" }]), false);
});

test("the files a run has touched so far are known", () => {
  const { files } = memory({ "/a": "a" });
  const history = new History(files);
  history.touch("/a");
  history.touch("/b");
  assert.deepEqual(history.touching, ["/a", "/b"]);
});
