import assert from "node:assert/strict";
import { test } from "node:test";
import { handoff } from "../handoff.ts";

test("the handoff: the words along the versions, taken back and reset named, each file's diff from the first state, and the dials", () => {
  const text = handoff({
    name: "V2",
    trail: [
      { name: "V1", asked: [{ words: "bigger" }, { words: "red", back: true }] },
      { name: "V2", asked: [{ words: "", reset: true }, { words: "rounder" }] },
    ],
    first: new Map([["/p/a.css", "a {\n  r: 1;\n}\n"], ["/p/new.css", null], ["/p/same.css", "x"]]),
    now: (path) => ({ "/p/a.css": "a {\n  r: 2;\n}\n", "/p/new.css": "b {}\n", "/p/same.css": "x" })[path] ?? null,
    dials: [{ id: "talkman:card", name: "Card", asked: "rounder", values: { radius: 20, tint: "#fff" } }],
    cwd: "/p",
  });
  assert.equal(
    text,
    [
      `Talkman's handoff for version "V2". Make the real code match the design as it is in this version.`,
      "",
      "What was asked, along the versions that led here:",
      `  In "V1":`,
      `    1. "bigger"`,
      `    2. "red" (taken back, and left out)`,
      `  In "V2" (this version):`,
      `    3. Reset to where "V2" started.`,
      `    4. "rounder"`,
      "",
      "What changed in the files, from the very first state (before any change in any version) to now:",
      "  a.css:",
      "      a {",
      "    -   r: 1;",
      "    +   r: 2;",
      "      }",
      "  new.css (new):",
      "    + b {}",
      "",
      "Dial values in effect, by panel and the request it was made for (make them the values in the code):",
      `  Card (talkman:card), for "rounder":`,
      "    radius: 20",
      `    tint: "#fff"`,
      "",
    ].join("\n"),
  );
});

test("a handoff with nothing asked, no file changed and no dials says so", () => {
  const text = handoff({ name: "V1", trail: [{ name: "V1", asked: [] }], first: new Map(), now: () => null, dials: [], cwd: "/p" });
  assert.ok(text.includes("  Nothing yet.\n"), text);
  assert.ok(text.includes("  No file differs.\n"), text);
  assert.ok(text.endsWith("  No dials.\n"), text);
});
