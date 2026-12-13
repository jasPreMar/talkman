// The rig's check that a file still compiles after a change. Run: node --test (in spikes/rig)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { broken } from "../broken.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "blank-app");
const ts = createRequire(join(app, "package.json"))("typescript");

const good = `export default function Page() {\n  return (\n    <main>\n      {[1, 2].map((n) => (\n        <p key={n}>{n}</p>\n      ))}\n    </main>\n  );\n}\n`;

test("a file that parses is not broken", () => {
  assert.equal(broken(ts, "app/page.tsx", good), null);
});

test("a stray bracket left by a wrap is found, with its line", () => {
  const bad = good.replace("      ))}\n", "      ))}\n      ))}\n");
  const found = broken(ts, "app/page.tsx", bad);
  assert.equal(found.line, 7);
  assert.match(found.says, /Unexpected token/);
});

test("an element left open is found", () => {
  const found = broken(ts, "app/page.tsx", good.replace("    </main>\n", ""));
  assert.ok(found.line >= 3 && found.says);
});

test("types in a .ts file are not taken for mistakes, and JSX in a .ts file is", () => {
  assert.equal(broken(ts, "lib/a.ts", "export const a = <T,>(x: T): T => x;\n"), null);
  assert.ok(broken(ts, "lib/a.ts", "export const a = <p>hi</p>;\n"));
});

test("a file that is not code is not judged", () => {
  assert.equal(broken(ts, "app/globals.css", "body { color: red"), null);
  assert.equal(broken(ts, "notes.md", "<main>"), null);
});
