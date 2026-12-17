// Which pi hears, when more than one is listening: the turn, kept in a folder they all share.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Turn } from "../turn.mjs";

const made = [];
afterEach(() => {
  for (const close of made.splice(0)) close();
});
function folder() {
  const dir = join(mkdtempSync(join(tmpdir(), "talkman-turn-")), "not-yet-made");
  made.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
/** A process that stays until it is ended, to stand for another pi. */
function other() {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
  made.push(() => child.kill());
  return child;
}
const gone = (child) => new Promise((done) => (child.on("exit", done), child.kill()));

test("the only one listening hears, and one that is not listening does not", () => {
  const dir = folder();
  const me = new Turn(dir);
  assert.equal(me.mine(), false);
  me.join();
  assert.equal(me.mine(), true);
  me.leave();
  assert.equal(me.mine(), false);
});

test("of two listening, the one that took the turn last hears, and only that one", () => {
  const dir = folder();
  const [me, you] = [new Turn(dir), new Turn(dir, other().pid)];
  me.join();
  me.take();
  you.join();
  you.take();
  assert.deepEqual([me.mine(), you.mine()], [false, true]);
  me.take();
  assert.deepEqual([me.mine(), you.mine()], [true, false]);
});

test("one that stops listening for a while keeps the turn: no other hears because of it, and it hears when it listens again", () => {
  const dir = folder();
  const [me, you] = [new Turn(dir), new Turn(dir, other().pid)];
  you.join();
  me.join();
  me.take();
  me.leave();
  assert.deepEqual([me.mine(), you.mine()], [false, false]);
  me.join();
  assert.deepEqual([me.mine(), you.mine()], [true, false]);
});

test("one that gives the turn up does not get it back by listening again, until it takes it", () => {
  const dir = folder();
  const [me, you] = [new Turn(dir), new Turn(dir, other().pid)];
  you.join();
  me.join();
  me.take();
  me.leave();
  me.release();
  assert.deepEqual([me.mine(), you.mine()], [false, true]);
  you.release();
  assert.deepEqual([me.mine(), you.mine()], [false, true]);
  // The other took nothing: it hears because no one else does. So it is the one named from now on.
  me.join();
  assert.deepEqual([me.mine(), you.mine()], [false, true]);
});

test("when the one that hears is gone, the one that began listening last of those left hears", async () => {
  const dir = folder();
  const [first, second, third] = [other(), other(), other()];
  const turns = [new Turn(dir, first.pid, () => 1), new Turn(dir, second.pid, () => 2), new Turn(dir, third.pid, () => 3)];
  for (const turn of turns) turn.join();
  turns[0].take();
  assert.deepEqual(turns.map((turn) => turn.mine()), [true, false, false]);
  await gone(first);
  assert.deepEqual(turns.slice(1).map((turn) => turn.mine()), [false, true]);
  await gone(third);
  assert.equal(turns[1].mine(), true);
});

test("what is in the folder and is not the turn's is passed over", () => {
  const dir = folder();
  const me = new Turn(dir);
  me.join();
  writeFileSync(join(dir, `${process.pid}.json`), JSON.stringify({ pid: process.pid, cwd: "/work", port: 1, started: 1 }));
  writeFileSync(join(dir, "voice-junk.json"), "not json");
  writeFileSync(join(dir, "hears"), "not a number");
  assert.equal(me.mine(), true);
});
