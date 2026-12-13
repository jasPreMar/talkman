// What a recorded tool call leaves in its file. Run: node --test (in spikes/stream)
import assert from "node:assert/strict";
import { test } from "node:test";
import { made, mark } from "../made.mjs";

const page = "export default function Page() {\n  return <main className=\"p-8\" />;\n}\n";

test("a write leaves what it was given, whatever was there", () => {
  assert.equal(made({ name: "write", arguments: { path: "a.tsx", content: "new\n" } }, page), "new\n");
  assert.equal(made({ name: "write", arguments: { path: "a.tsx", content: "new\n" } }, null), "new\n");
});

test("an edit by text puts each new text where its old text was", () => {
  const edits = [{ oldText: "p-8", newText: "p-12" }, { oldText: "Page", newText: "Home" }];
  assert.equal(made({ name: "edit", arguments: { path: "a.tsx", edits } }, page), page.replace("p-8", "p-12").replace("Page", "Home"));
});

test("every edit of one call finds its place in the file as it was, not as the edits before it left it", () => {
  const edits = [{ oldText: "p-8", newText: "Page" }, { oldText: "Page", newText: "Home" }];
  assert.equal(made({ name: "edit", arguments: { path: "a.tsx", edits } }, page), "export default function Home() {\n  return <main className=\"Page\" />;\n}\n");
});

test("an edit by line puts its text in place of the lines it names", () => {
  const edits = [{ from: 2, to: 2, text: "  return null;" }];
  assert.equal(made({ name: "edit", arguments: { path: "a.tsx", edits } }, page), "export default function Page() {\n  return null;\n}\n");
});

test("an edit whose old text is not in the file cannot be made again, and says so", () => {
  assert.throws(() => made({ name: "edit", arguments: { path: "a.tsx", edits: [{ oldText: "p-9", newText: "p-12" }] } }, page), /not in the file/);
  assert.throws(() => made({ name: "edit", arguments: { path: "a.tsx", edits: [{ oldText: "p-8", newText: "p-12" }] } }, null), /not in the file/);
});

test("an edit whose old text is there twice cannot be made again", () => {
  assert.throws(() => made({ name: "edit", arguments: { path: "a.tsx", edits: [{ oldText: "a", newText: "b" }] } }, page), /more than once/);
});

test("the mark of a text tells it from any other, and a file that is not there has none", () => {
  assert.equal(mark(null), null);
  assert.match(mark(page), /^[0-9a-f]{16}$/);
  assert.equal(mark(page), mark(`${page}`));
  assert.notEqual(mark(page), mark(`${page} `));
  assert.notEqual(mark(""), null);
});
