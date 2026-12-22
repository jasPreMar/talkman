import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { changeOf, Record, told } from "../memory/record.ts";

const made: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-memory-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("a decision is one line: the words, what was pointed at, and what changed, from the app's folder", () => {
  const record = new Record(folder(), "s1");
  const at = new Date("2030-01-02T03:04:05Z");
  const one = record.add("/app", { kind: "change", asked: " tighter ", pointed: "the card", changes: [{ path: "/app/src/a.css", before: "a\nb\nc\n", after: "a\nB\nc\n" }] }, at)!;
  assert.match(one.id, /^[0-9a-f]{8}$/);
  assert.deepEqual(JSON.parse(readFileSync(record.file, "utf8")), { id: one.id, at: at.toISOString(), app: "/app", session: "s1", kind: "change", asked: "tighter", pointed: "the card", changes: [{ file: "src/a.css", diff: one.changes![0].diff }] });
  assert.match(one.changes![0].diff, /- b\n\+ B/);
});

test("a run that changed no file is no decision", () => {
  const record = new Record(folder());
  assert.equal(record.add("/app", { kind: "change", asked: "what do you think?", changes: [] }), null);
  assert.deepEqual(record.after(), []);
});

test("the record is read from where it was read to, and a line that is not whole or cannot be read is passed over", () => {
  const record = new Record(folder());
  record.add("/app", { kind: "undo", what: "Took back é." });
  const [first] = record.after();
  appendFileSync(record.file, "not json\n");
  const second = record.add("/app", { kind: "redo", what: "Put back." })!;
  appendFileSync(record.file, '{"id":"half');
  assert.deepEqual(record.after(first.end).map((one) => one.decision.id), [second.id]);
  assert.deepEqual(record.after(1_000_000), []);
});

test("a small change to a large file is shown by itself, and a large change is cut", () => {
  const lines = Array.from({ length: 20_000 }, (_, i) => `line ${i}`);
  const after = [...lines];
  after[10_000] = "other";
  const from = performance.now();
  const small = changeOf(lines.join("\n"), after.join("\n"));
  assert.match(small, /- line 10000\n\+ other/);
  assert.ok(small.length < 200, small);
  const large = changeOf(lines.join("\n"), lines.map((line) => `${line}!`).join("\n"));
  assert.ok(large.length < 3_100);
  assert.ok(performance.now() - from < 2_000);
});

test("a decision is told to the pattern agent with its id, its words and its change", () => {
  const text = told({ id: "0a1b2c3d", at: "2030-01-02T03:04:05.000Z", app: "/x/shop", session: "s1", kind: "change", asked: "less", changes: [{ file: "a.css", diff: "- 2\n+ 1" }] });
  assert.equal(text, "### 0a1b2c3d\nAsked for a change, in shop, sitting s1, 2030-01-02 03:04.\nSaid: less\na.css:\n    - 2\n    + 1");
});
