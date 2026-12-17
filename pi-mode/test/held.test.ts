// While a panel of dials is up, its files hold dial code. A record of each is kept on disk, so that a pi
// killed outright does not leave the dials there: the next pi puts back each file that is provably the step's
// text with Talkman's dials in it, and leaves anything else.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Held, takeOut } from "../dials/held.ts";

const PLAIN = "export function Card() {\n  return <div style={{ borderRadius: 16 }} />;\n}\n";
const DIALLED = 'import { useDialKit } from "dialkit";\nexport function Card() {\n  const d = useDialKit("Card", { radius: [16, 0, 64] }, { id: "talkman:card" });\n  return <div style={{ borderRadius: d.radius }} />;\n}\n';
const HALF = 'import { useDialKit } from "dialkit";\nexport function Card() {\n  return <div style={{ borderRadius: 16 }} />;\n}\n';

const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

/** An app with two files that hold dials, and where records are kept. */
function app() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-held-")));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "node_modules", ".cache", "talkman", "dials"), { recursive: true });
  const a = join(dir, "src", "a.jsx");
  const b = join(dir, "src", "b.jsx");
  writeFileSync(a, DIALLED);
  writeFileSync(b, DIALLED);
  const files = [a, b].map((path) => ({ path, plain: PLAIN, dialled: DIALLED }));
  return { dir, a, b, files, records: join(dir, "node_modules", ".cache", "talkman", "dials") };
}

/** A pi that has ended. */
const gone = () => ({ pid: spawnSync(process.execPath, ["-e", ""]).pid!, started: Date.now() - 1000 });
const read = (path: string) => readFileSync(path, "utf8");
const nothing = { back: [], left: [], lost: false };

/** Talkman's call written so that it cannot be baked. */
const WRONG = DIALLED.replace("const d = useDialKit", "const { radius } = useDialKit");
const ADDED = DIALLED.replace("  return <div", "  // added by hand\n  return <div");

test("dials are taken out of the file as it is now: what else is in it stays, and the step's text is never written over it", () => {
  assert.deepEqual(takeOut(PLAIN, DIALLED, {}), { write: PLAIN });
  assert.deepEqual(takeOut(PLAIN, ADDED, {}), { write: PLAIN.replace("  return <div", "  // added by hand\n  return <div") });
  assert.deepEqual(takeOut(PLAIN, ADDED, { "talkman:card": { radius: 30 } }), { write: PLAIN.replace("  return <div", "  // added by hand\n  return <div").replace("16", "30") });
  assert.deepEqual(takeOut(PLAIN, HALF, {}, HALF), { write: PLAIN }, "exactly what the panel's own text was");
  assert.deepEqual(takeOut(PLAIN, HALF, {}), { keep: true }, "no call of Talkman's left: nothing to take out");
  assert.deepEqual(takeOut(PLAIN, WRONG, {}), { stuck: true }, "a call of Talkman's that cannot be read");
  assert.deepEqual(takeOut(PLAIN, PLAIN, {}), { keep: true });
  assert.deepEqual(takeOut(PLAIN, "changed by hand\n", {}), { keep: true }, "no dials in it");
  assert.deepEqual(takeOut(PLAIN, null, {}), { keep: true });
});

test("a pi that is gone with a panel up, and a line added by hand since: the next pi takes the dials out and keeps the line", () => {
  const { dir, a, files, records } = app();
  new Held(records, dir, gone()).on([files[0]], false, {});
  writeFileSync(a, ADDED);
  assert.deepEqual(new Held(records, dir).recover(), { back: [a], left: [], lost: false });
  assert.equal(read(a), PLAIN.replace("  return <div", "  // added by hand\n  return <div"));
});

test("a pi that is gone with a panel up: each file still holding its dials is put back, one changed since is left, and moved values are said lost", () => {
  const { dir, a, b, files, records } = app();
  new Held(records, dir, gone()).on(files, true, {});
  writeFileSync(b, WRONG);
  const found = new Held(records, dir).recover();
  assert.equal(read(a), PLAIN);
  assert.equal(read(b), WRONG, "dial code that cannot be taken out is left");
  assert.deepEqual(found, { back: [a], left: [b], lost: true });
  assert.deepEqual(readdirSync(records), [], "the records are gone");
});

test("a panel nobody moved is put back without values said lost", () => {
  const { dir, files, records } = app();
  new Held(records, dir, gone()).on(files, false, {});
  assert.equal(new Held(records, dir).recover().lost, false);
});

test("the record of a pi still running is left alone", () => {
  const { dir, a, files, records } = app();
  new Held(records, dir).on(files, true, {});
  assert.deepEqual(new Held(records, dir).recover(), nothing);
  assert.equal(read(a), DIALLED);
});

test("a panel taken down leaves no record", () => {
  const { dir, a, files, records } = app();
  const held = new Held(records, dir, gone());
  held.on(files, true, {});
  held.off();
  assert.deepEqual(new Held(records, dir).recover(), nothing);
  assert.equal(read(a), DIALLED);
});

test("a panel put up again in place of another is recorded as the new one only", () => {
  const { dir, a, b, files, records } = app();
  const held = new Held(records, dir, gone());
  held.on(files, false, {});
  held.on([files[0]], false, {});
  writeFileSync(b, DIALLED.replace("16, 0", "20, 0"));
  assert.deepEqual(new Held(records, dir).recover(), { back: [a], left: [], lost: false });
});

test("a new record that cannot be written leaves the old one in place: there is never a moment with none", () => {
  const { dir, a, files, records } = app();
  const held = new Held(records, dir, gone());
  held.on(files, false, {});
  // A record that cannot be made: what is in it cannot be written down.
  assert.throws(() => held.on([{ ...files[1], plain: 1n as never }], false, {}));
  assert.deepEqual(new Held(records, dir).recover().back.sort(), [a, files[1].path].sort());
});

const TWO = 'import { useDialKit } from "dialkit";\nexport function Card() {\n  const d = useDialKit("Card", { radius: [16, 0, 64], gap: 8 }, { id: "talkman:card" });\n  return <div style={{ borderRadius: d.radius, gap: d.gap }} />;\n}\n';
const TWO_PLAIN = "export function Card() {\n  return <div style={{ borderRadius: 16, gap: 8 }} />;\n}\n";

test("a pi that is gone with a dial moved and another's config changed by hand: each dial is baked with its own right value, and nothing is said lost", () => {
  const { dir, a, records } = app();
  writeFileSync(a, TWO);
  new Held(records, dir, gone()).on([{ path: a, plain: TWO_PLAIN, dialled: TWO }], true, { "talkman:card": { radius: 30 } });
  writeFileSync(a, TWO.replace("gap: 8 }", "gap: 12 }"));
  assert.deepEqual(new Held(records, dir).recover(), { back: [a], left: [], lost: false });
  assert.equal(read(a), TWO_PLAIN.replace("16", "30").replace("gap: 8", "gap: 12"));
});

test("a file whose Talkman call was taken out by hand, with only the app's own useDialKit left, is kept as it is and is not stuck", () => {
  const own = 'import { useDialKit } from "dialkit";\nexport function Card() {\n  const own = useDialKit("Own", { x: 1 });\n  return <div style={{ borderRadius: 16 }} data-x={own.x} />;\n}\n';
  assert.deepEqual(takeOut(own, own.replace("16", "20"), {}), { keep: true });
});
