import assert from "node:assert/strict";
import { test } from "node:test";
import { handoff, siteHandoff } from "../handoff.ts";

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

test("a site's handoff: overrides over the live site said plainly, the diffs with the dials' values in place, and the dials by group", () => {
  const dials = JSON.stringify([{ id: "title", title: "Title", for: "bigger title", controls: { size: { type: "slider", var: "--tm-title-size", value: 44, min: 16, max: 96, unit: "px" } } }]);
  const text = siteHandoff({
    name: "V1",
    trail: [{ name: "V1", asked: [{ words: "bigger title" }] }],
    first: new Map([["/t/www.example.com/tweaks.css", ""], ["/t/www.example.com/dials.json", null], ["/t/www.example.com/changes.json", "[]\n"]]),
    now: (path) => ({ "/t/www.example.com/tweaks.css": "h1.title { font-size: var(--tm-title-size) !important; }\n", "/t/www.example.com/dials.json": dials, "/t/www.example.com/changes.json": "[]\n" })[path] ?? null,
    cwd: "/t",
  });
  assert.equal(
    text,
    [
      `Talkman's handoff for version "V1" of changes made over a live website. Make the site's real code match the design as it is in this version.`,
      "",
      "These are not changes to the site's code. They are overrides that Talkman put over the live site in the browser: a stylesheet put over every page of the site (tweaks.css), whose rules find the site's own elements by CSS selectors, and changes to elements, each found by a CSS selector (changes.json). Find the elements each selector finds in the site's real code, and make the change there, in the way that code is written.",
      "",
      "What was asked, along the versions that led here:",
      `  In "V1" (this version):`,
      `    1. "bigger title"`,
      "",
      "What changed, from the very first state (before any change in any version) to now, with each dial's value in place:",
      "  www.example.com/tweaks.css:",
      "    + h1.title { font-size: 44px !important; }",
      "",
      "Dial values in effect, by group and the request it was made for (each is a CSS variable that tweaks.css reads, already in place above):",
      `  Title (www.example.com), for "bigger title":`,
      "    size: 44px (--tm-title-size)",
      "",
    ].join("\n"),
  );
});
