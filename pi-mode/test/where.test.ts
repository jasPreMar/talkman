// Where in a file an edit is: the lines to be replaced as the model types them, and the lines that changed.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changed, found, pathOf } from "../where.ts";

const FILE = ["export default function Page() {", "  return (", "    <main>", "      <h1>Welcome</h1>", "      <button>Start</button>", "      <button>Stop</button>", "    </main>", "  );", "}", ""].join("\n");

test("text to be replaced is found by its lines", () => {
  assert.deepEqual(found(FILE, [{ oldText: "Welcome" }]), [[4, 4]]);
  assert.deepEqual(found(FILE, [{ oldText: "<h1>Welcome</h1>\n      <button>Start</button>" }]), [[4, 5]]);
});

test("several edits in one call are each found, in the order of the file", () => {
  assert.deepEqual(found(FILE, [{ oldText: "Stop" }, { oldText: "Welcome" }]), [[4, 4], [6, 6]]);
});

test("text still being typed is found once it can only be in one place", () => {
  // "<button>S" is in two places; "<button>Sta" in one.
  assert.deepEqual(found(FILE, [{ oldText: "<button>S" }]), []);
  assert.deepEqual(found(FILE, [{ oldText: "<button>Sta" }]), [[5, 5]]);
});

test("text that is not in the file, and an edit with no text yet, are not found", () => {
  assert.deepEqual(found(FILE, [{ oldText: "Goodbye" }, {}, { oldText: "" }]), []);
});

test("a line break at the end of the text does not count the next line in", () => {
  assert.deepEqual(found(FILE, [{ oldText: "      <h1>Welcome</h1>\n" }]), [[4, 4]]);
});

test("what changed is the lines of the file as it now is that differ", () => {
  assert.deepEqual(changed(FILE, FILE.replace("Welcome", "Hello")), [[4, 4]]);
  assert.deepEqual(changed(FILE, FILE.replace("<h1>Welcome</h1>", "<h1>Welcome</h1>\n      <p>\n        New\n      </p>")), [[5, 7]]);
});

test("changes in two places far apart are two ranges, with nothing between them counted", () => {
  const after = FILE.replace("Welcome", "Hello").replace("<button>Stop</button>", "<button>Stop</button>\n      <p>New</p>");
  assert.deepEqual(changed(FILE, after), [[4, 4], [7, 7]]);
  assert.deepEqual(changed(FILE, FILE.replace("Welcome", "Hello").replace("      <button>Stop</button>\n", "")), [[4, 4], [6, 6]]);
});

test("lines taken out leave the line where they were", () => {
  assert.deepEqual(changed(FILE, FILE.replace("      <button>Start</button>\n", "")), [[5, 5]]);
});

test("a file that did not change, changed nowhere", () => {
  assert.deepEqual(changed(FILE, FILE), []);
});

test("a new file changed everywhere", () => {
  assert.deepEqual(changed(null, "a\nb\nc\n"), [[1, 3]]);
});

test("a path is known once something follows it, or the call is whole", () => {
  assert.equal(pathOf({ path: "src/page.js" }, false), "");
  assert.equal(pathOf({ path: "src/page.jsx", edits: [] }, false), "src/page.jsx");
  assert.equal(pathOf({ path: "src/page.jsx" }, true), "src/page.jsx");
  assert.equal(pathOf({ edits: [] }, true), "");
});
