// Carrying dials over a change: what the dials added to a file laid over what a run then did to it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../dials/bake.ts";
import { merge } from "../dials/carry.ts";

const PLAIN = `export default function Page() {\n  return (\n    <main className="page">\n      <h1 style={{ fontSize: 40 }}>Hello</h1>\n      <p>One</p>\n    </main>\n  );\n}\n`;
const DIALLED = `import { useDialKit } from "dialkit";\nexport default function Page() {\n  const d = useDialKit("Page", { size: [32, 8, 96] }, { id: "talkman:page" });\n  return (\n    <main className="page">\n      <h1 style={{ fontSize: d.size }}>Hello</h1>\n      <p>One</p>\n    </main>\n  );\n}\n`;

test("a file the run did not touch gets its dials back exactly", () => {
  assert.equal(merge(PLAIN, DIALLED, PLAIN), DIALLED);
});

test("a run that changed other lines: its change and the dials are both there, and the shape holds", () => {
  const theirs = PLAIN.replace("<p>One</p>", "<p>Two</p>\n      <p>Three</p>");
  const merged = merge(PLAIN, DIALLED, theirs);
  assert.equal(merged, DIALLED.replace("<p>One</p>", "<p>Two</p>\n      <p>Three</p>"));
  const checked = check(theirs, merged!);
  assert.equal(checked.ok && checked.dials[0].id, "talkman:page");
});

test("a run that changed a line a dial is read on: nothing is carried", () => {
  assert.equal(merge(PLAIN, DIALLED, PLAIN.replace(">Hello<", ">Hi<")), null);
});

test("a run that added a line where the dials added theirs: nothing is carried", () => {
  assert.equal(merge(PLAIN, DIALLED, `"use client";\n${PLAIN}`), null);
  assert.equal(merge(PLAIN, DIALLED, PLAIN.replace("  return (", "  const n = 1;\n  return (")), null);
});

test("a run that took lines away below the dials, and one that added a last line with no newline", () => {
  assert.equal(merge(PLAIN, DIALLED, PLAIN.replace("      <p>One</p>\n", "")), DIALLED.replace("      <p>One</p>\n", ""));
  assert.equal(merge(PLAIN, DIALLED, `${PLAIN}// end`), `${DIALLED}// end`);
});

test("a run that left nothing of the file's lines: nothing is carried", () => {
  assert.equal(merge(PLAIN, DIALLED, "export default function Page() {\n  return null;\n}\n"), null);
});

test("line endings stay as each line has them", () => {
  const crlf = (text: string) => text.replaceAll("\n", "\r\n");
  assert.equal(merge(crlf(PLAIN), crlf(DIALLED), crlf(PLAIN).replace("One", "Two")), crlf(DIALLED).replace("One", "Two"));
});
