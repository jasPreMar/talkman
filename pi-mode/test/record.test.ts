// What a file truly holds is written down on disk while a part of a change is in it, so that a pi killed
// outright does not leave the part there for good: the next pi to start in the app puts the file back.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { Records } from "../stream/record.ts";

const OLD = "export const title = 'old';\n";
const PART = "export const title = 'new';\n";

const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0).reverse()) close();
});

/** An app's folder with one file in it, and where its records are kept. */
function folder() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-record-")));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "app", "page.tsx");
  mkdirSync(join(dir, "app"));
  writeFileSync(path, OLD);
  return { dir, path, beside: join(dir, "node_modules", ".cache", "talkman") };
}

/** A process that has ended: what a pi that was killed is known by. It started a moment ago. */
const gone = () => ({ pid: spawnSync(process.execPath, ["-e", ""]).pid, started: Date.now() - 1000 });

/** A process that is running, until the test is over. */
function running() {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const ended = new Promise((done) => child.on("exit", done));
  open.push(() => child.kill("SIGKILL"));
  return { pid: child.pid!, kill: () => (child.kill("SIGKILL"), ended) };
}

/** What is in the folder records are kept in: null when it is not there. */
const kept = (beside: string) => (existsSync(beside) ? readdirSync(beside) : null);

/** A pi writes a part of a change into a file as it does: its record first, then the part. */
function write(records: Records, path: string, truly: string | null, text: string) {
  records.hold(path, truly, text);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

test("while a file holds a part of a change what it truly holds is on disk, and it is gone again when the part is", () => {
  const { dir, path, beside } = folder();
  const records = new Records(beside, dir);
  assert.equal(kept(beside), null, "nothing is made until there is something to keep");
  records.hold(path, OLD, PART);
  const files = kept(beside)!;
  assert.equal(files.length, 1);
  assert.ok(readFileSync(join(beside, files[0]), "utf8").includes(JSON.stringify(OLD)), "the record holds what the file truly holds");
  records.release(path);
  assert.deepEqual(kept(beside), []);
  // Released twice, or never held: nothing happens.
  records.release(path);
  records.release(join(dir, "app", "other.tsx"));
});

test("a pi killed with a part of a change in a file: the next one puts the file back and says which", () => {
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  assert.equal(readFileSync(path, "utf8"), PART);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
  assert.deepEqual(kept(beside), [], "the record is gone, and nothing else is left beside");
  // Asked again there is nothing to do.
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
});

test("every part that was written counts, not only the last", () => {
  for (const left of ["one", "two", "three"]) {
    const { dir, path, beside } = folder();
    const dead = new Records(beside, dir, gone());
    for (const part of ["one", "two", "three"]) dead.hold(path, OLD, `// ${part}\n`);
    writeFileSync(path, `// ${left}\n`);
    assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] }, `the file held part ${left}`);
    assert.equal(readFileSync(path, "utf8"), OLD);
  }
  // A part already on record is not written down a second time.
  const { dir, path, beside } = folder();
  const records = new Records(beside, dir, gone());
  for (const part of ["one", "two"]) records.hold(path, OLD, `// ${part}\n`);
  const record = join(beside, kept(beside)![0]);
  const was = readFileSync(record, "utf8");
  records.hold(path, OLD, "// one\n");
  assert.equal(readFileSync(record, "utf8"), was);
});

test("a file that was not there before is taken away again, with the folders made for it and no others", () => {
  const { dir, beside } = folder();
  const path = join(dir, "parts", "ui", "card.tsx");
  const other = join(dir, "app", "new.tsx");
  const dead = new Records(beside, dir, gone());
  write(dead, path, null, PART);
  write(dead, other, null, PART);
  assert.deepEqual(new Records(beside, dir).recover().back.sort(), [other, path].sort());
  assert.equal(existsSync(join(dir, "parts")), false, "the folders made for it are gone");
  assert.equal(existsSync(other), false);
  assert.equal(existsSync(join(dir, "app", "page.tsx")), true, "a folder that was there stays, with what is in it");
});

test("a folder made for the file stays when something else has been put in it since", () => {
  const { dir, beside } = folder();
  const path = join(dir, "parts", "ui", "card.tsx");
  write(new Records(beside, dir, gone()), path, null, PART);
  writeFileSync(join(dir, "parts", "theirs.txt"), "theirs\n");
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(existsSync(join(dir, "parts", "ui")), false);
  assert.equal(readFileSync(join(dir, "parts", "theirs.txt"), "utf8"), "theirs\n");
});

test("a file someone else has changed since is theirs: it is left as it is, and that is said", () => {
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  writeFileSync(path, "theirs\n");
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [path] });
  assert.equal(readFileSync(path, "utf8"), "theirs\n");
  assert.deepEqual(kept(beside), [], "it is not asked about again");
});

test("a file someone else has taken away since is left away", () => {
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  rmSync(path);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [path] });
  assert.equal(existsSync(path), false);
});

test("a file that already holds what it truly held is not spoken of", () => {
  // The pi was killed after it took the part back, or someone has put the file back by hand.
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  writeFileSync(path, OLD);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.deepEqual(kept(beside), []);
  // The same for a file that was not there and is not there.
  const made = join(dir, "app", "made.tsx");
  new Records(beside, dir, gone()).hold(made, null, PART);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.equal(existsSync(made), false);
});

test("the record of a pi that is still running is its own: neither it nor the file is touched", async () => {
  const { dir, path, beside } = folder();
  const other = running();
  write(new Records(beside, dir, { pid: other.pid, started: Date.now() }), path, OLD, PART);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.equal(readFileSync(path, "utf8"), PART);
  assert.equal(kept(beside)!.length, 1);
  // Once that pi is gone the file is put back.
  await other.kill();
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("this pi's own records are left alone: it is at work on those files", () => {
  const { dir, path, beside } = folder();
  const records = new Records(beside, dir);
  write(records, path, OLD, PART);
  assert.deepEqual(records.recover(), { back: [], left: [] });
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] }, "another part of the same process leaves it too");
  assert.equal(readFileSync(path, "utf8"), PART);
  assert.equal(kept(beside)!.length, 1);
  // However its start compares with the machine's: a clock that was set, or a machine that slept, does not make this pi one that is gone.
  const other = folder();
  write(new Records(other.beside, other.dir, { pid: process.pid, started: 0 }), other.path, OLD, PART);
  assert.deepEqual(new Records(other.beside, other.dir).recover(), { back: [], left: [] });
  assert.equal(readFileSync(other.path, "utf8"), PART);
});

test("a record from before the machine was last started is of a pi that is gone, whatever runs under its number now", () => {
  const { dir, path, beside } = folder();
  const other = running();
  // Long before this machine was started: the process with that number now cannot be the pi that wrote it.
  write(new Records(beside, dir, { pid: other.pid, started: 0 }), path, OLD, PART);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("the record goes with the app's folder: in a copy of the app it is the copy's file that is put back", () => {
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  const copy = realpathSync(mkdtempSync(join(tmpdir(), "talkman-record-copy-")));
  open.push(() => rmSync(copy, { recursive: true, force: true }));
  cpSync(dir, copy, { recursive: true });
  const copied = join(copy, "app", "page.tsx");
  assert.deepEqual(new Records(join(copy, "node_modules", ".cache", "talkman"), copy).recover(), { back: [copied], left: [] });
  assert.equal(readFileSync(copied, "utf8"), OLD);
  assert.equal(readFileSync(path, "utf8"), PART, "the file it was copied from is for its own app's pi");
  assert.equal(kept(beside)!.length, 1);
});

test("a file outside the app's folder is known by its whole path", () => {
  const { dir, beside } = folder();
  const outside = realpathSync(mkdtempSync(join(tmpdir(), "talkman-record-outside-")));
  open.push(() => rmSync(outside, { recursive: true, force: true }));
  const path = join(outside, "notes.ts");
  writeFileSync(path, OLD);
  write(new Records(beside, dir, gone()), path, OLD, PART);
  // Its place is not said from the app's folder: in a copy of the app it is still that one file.
  assert.equal(JSON.parse(readFileSync(join(beside, kept(beside)![0]), "utf8").split("\n")[0]).path, path);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("the same file held again keeps what it first truly held", () => {
  // A part that could not be taken back is still in the file when the next change to it is drawn, and looks
  // like what the file holds. What it truly held is what the record first said.
  const { dir, path, beside } = folder();
  const dead = new Records(beside, dir, gone());
  write(dead, path, OLD, PART);
  write(dead, path, PART, "// later\n");
  assert.equal(kept(beside)!.length, 1, "one record for one file");
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("a record that was taken away while its file still holds a part is written again with the next part", () => {
  const { dir, path, beside } = folder();
  const dead = new Records(beside, dir, gone());
  write(dead, path, OLD, PART);
  for (const name of kept(beside)!) rmSync(join(beside, name));
  write(dead, path, OLD, "// later\n");
  writeFileSync(path, PART);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] }, "the part written before it was taken away is still known");
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("a record that cannot be read is cleared away, and no file is touched for it", () => {
  const { dir, path, beside } = folder();
  mkdirSync(beside, { recursive: true });
  writeFileSync(join(beside, "1-ab-1.held"), '{"pid":1,"started":');
  writeFileSync(join(beside, "1-ab-2.held"), "");
  writeFileSync(join(beside, "1-ab-3.held"), `${JSON.stringify({ pid: "one", started: 0, path: "app/page.tsx", truly: OLD, made: [] })}\n`);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.deepEqual(kept(beside), []);
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("a record whose last part was cut short as it was written still counts for the parts before it", () => {
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  const [name] = kept(beside)!;
  writeFileSync(join(beside, name), `${readFileSync(join(beside, name), "utf8")}"ab12`);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});

test("a text written beside by a pi that is gone, and never put in place, is cleared away; a running pi's is not", () => {
  const { dir, beside } = folder();
  const other = running();
  mkdirSync(beside, { recursive: true });
  writeFileSync(join(beside, `${gone().pid}-4.tmp`), PART);
  writeFileSync(join(beside, `${other.pid}-4.tmp`), PART);
  writeFileSync(join(beside, "notes.txt"), "not of this\n");
  new Records(beside, dir).recover();
  assert.deepEqual(kept(beside)!.sort(), [`${other.pid}-4.tmp`, "notes.txt"].sort());
});

test("where the record cannot be written, holding fails: nothing is to be written early without it", () => {
  const { dir, path } = folder();
  // A folder cannot be made inside a file.
  const records = new Records(join(path, "beside"), dir);
  assert.throws(() => records.hold(path, OLD, PART));
  assert.equal(readFileSync(path, "utf8"), OLD);
  // And nothing is taken to be held: a later release has nothing to do.
  records.release(path);
});

test("looking for records makes nothing: an app no change was ever drawn in is left without a trace", () => {
  const { dir, beside } = folder();
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.equal(existsSync(join(dir, "node_modules")), false);
  assert.equal(kept(beside), null);
});

test("a file that cannot be put back keeps its record, for the next start to try again", { skip: process.getuid?.() === 0 && "run as root, which may write any file" }, async () => {
  const { chmodSync } = await import("node:fs");
  const { dir, path, beside } = folder();
  write(new Records(beside, dir, gone()), path, OLD, PART);
  chmodSync(path, 0o444);
  chmodSync(dirname(path), 0o555);
  open.push(() => chmodSync(dirname(path), 0o755));
  assert.deepEqual(new Records(beside, dir).recover(), { back: [], left: [] });
  assert.equal(readFileSync(path, "utf8"), PART);
  assert.equal(kept(beside)!.length, 1);
  chmodSync(dirname(path), 0o755);
  chmodSync(path, 0o644);
  assert.deepEqual(new Records(beside, dir).recover(), { back: [path], left: [] });
  assert.equal(readFileSync(path, "utf8"), OLD);
});
