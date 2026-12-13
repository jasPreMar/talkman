// The check a half-written file must pass before it is written early.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Gate } from "../stream/gate.ts";
import { app, noTypescript } from "./typescript.mjs";

const skip = noTypescript;
const PAGE = `import { Button } from "./button";\n\nexport default function Page() {\n  return <main><h1>Welcome</h1><Button /></main>;\n}\n`;
const BUTTON = `export function Button() {\n  return <button>Start</button>;\n}\n`;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A gate on a small app, having seen the page as it is, and the page's path. */
function project(files: Record<string, string> = {}, options?: { typescript?: boolean }) {
  const dir: string = app({ "app/page.tsx": PAGE, "app/button.tsx": BUTTON, ...files }, options);
  made.push(dir);
  const gate = new Gate(dir);
  const page = join(dir, "app/page.tsx");
  gate.remember(page, PAGE);
  return { gate, page, dir };
}

test("a text that parses and brings in nothing unknown may be written", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, PAGE.replace("<h1>Welcome</h1>", "<h1>Welcome</h1><p>New</p>")), { ok: true, why: "" });
});

test("a text that does not parse may not", { skip }, () => {
  const { gate, page } = project();
  const half = gate.check(page, PAGE.replace("<Button /></main>", "<Button />"));
  assert.equal(half.ok, false);
  assert.match(half.why, /does not parse/);
  // What the parser lets by and the checker calls a mistake of grammar is turned down too.
  assert.match(gate.check(page, PAGE.replace("export default", "const count;\nexport default")).why, /does not parse/);
});

test("a name that is not there yet is waited for, and let through once it is brought in", { skip }, () => {
  const { gate, page } = project({ "app/card.tsx": `export function Card() {\n  return <section />;\n}\n` });
  const used = PAGE.replace("<Button />", "<Button /><Card />");
  assert.deepEqual(gate.check(page, used), { ok: false, why: 'uses "Card", which is not there yet' });
  assert.equal(gate.check(page, `import { Card } from "./card";\n${used}`).ok, true);
  assert.equal(gate.check(page, used.replace("export default", "const Card = () => <section />;\nexport default")).ok, true, "or is written in the file itself");
});

test("a name the browser has, and a name that stands only for a type, are let through", { skip }, () => {
  const { gate, page } = project();
  assert.equal(gate.check(page, PAGE.replace("return", "const wide = window.innerWidth > 600;\n  return")).ok, true);
  assert.equal(gate.check(page, PAGE.replace("return", "const field = null as Whatever | null;\n  return")).ok, true, "a type is gone before the code runs");
  assert.equal(gate.check(page, PAGE.replace("return", "const field = Whatever.make();\n  return")).ok, false, "used as a value it is not");
  // React is no name the browser has: used without being brought in, it is not there when the code runs.
  assert.deepEqual(gate.check(page, PAGE.replace("return", "const [open] = React.useState(false);\n  return")), { ok: false, why: 'uses "React", which is not there yet' });
});

test("an import of something that does not exist yet is waited for", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, `import { Card } from "./card";\n${PAGE}`), { ok: false, why: 'imports "./card", which is not there yet' });
  assert.equal(gate.check(page, `import "./page.css";\n${PAGE}`).ok, false);
});

test("a style or a picture is found by its file, as a bundler finds it", { skip }, () => {
  const { gate, page } = project({ "app/page.css": "main { color: red; }\n" });
  assert.equal(gate.check(page, `import "./page.css";\n${PAGE}`).ok, true);
});

test("a name another file of the app does not give out yet is waited for", { skip }, () => {
  const { gate, page } = project({ "app/card.tsx": `export function Other() {\n  return null;\n}\n` });
  assert.deepEqual(gate.check(page, `import { Card } from "./card";\n${PAGE}`), { ok: false, why: 'takes "Card" from "./card", which does not give it out yet' });
  assert.equal(gate.check(page, `import { Other } from "./card";\n${PAGE}`).ok, true);
  // Taken only as a type, it is gone before the code runs.
  assert.equal(gate.check(page, `import type { Card } from "./card";\n${PAGE}`).ok, true);
  assert.equal(gate.check(page, `import { type Card, Other } from "./card";\n${PAGE}`).ok, true);
});

test("a file that passes on what another gives out is not judged by its own words", { skip }, () => {
  const { gate, page } = project({ "app/parts.tsx": `export * from "./card";\n`, "app/card.tsx": `export function Card() {\n  return null;\n}\n` });
  assert.equal(gate.check(page, `import { Card } from "./parts";\n${PAGE}`).ok, true);
});

test("the file still gives out everything it gave out before", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, PAGE.replace("export default function", "function")), { ok: false, why: 'no longer gives out "default"' });
  // What another file gives out is passed on by its names. Its default is not among them.
  assert.deepEqual(gate.check(page, `export * from "./button";\n`), { ok: false, why: 'no longer gives out "default"' });
});

test("what the file gives out by default keeps its name: under another name the page would be loaded afresh", { skip }, () => {
  const { gate, page } = project();
  const why = { ok: false, why: 'gives out by default "Home" in place of "Page"' };
  assert.deepEqual(gate.check(page, PAGE.replace("function Page()", "function Home()")), why);
  assert.deepEqual(gate.check(page, PAGE.replace("export default function Page()", "function Home()").concat("export default Home;\n")), why, "named on a line of its own");
  assert.deepEqual(gate.check(page, PAGE.replace("export default function Page()", "function Home()").concat("export { Home as default };\n")), why, "or given out under that word");
  assert.deepEqual(gate.check(page, `export default class Home {\n  render() {\n    return null;\n  }\n}\n`), why, "a class too");
  assert.deepEqual(gate.check(page, PAGE.replace("function Page()", "function ()")), { ok: false, why: 'gives out by default something with no name in place of "Page"' });
  // The same name, however else the line has changed, is the same thing.
  assert.equal(gate.check(page, PAGE.replace("function Page()", "async function Page({ tab }: { tab: string })")).ok, true);
  assert.equal(gate.check(page, PAGE.replace("export default function Page()", "function Page()").concat("export default Page;\n")).ok, true);
  assert.equal(gate.check(page, PAGE.replace("export default function Page()", "function Page()").concat("export { Page as default };\n")).ok, true);
  // A file that gave out nothing by default, or was not there, may give out anything.
  const button = join(page, "..", "button.tsx");
  gate.remember(button, BUTTON);
  assert.equal(gate.check(button, `${BUTTON}export default function Other() {\n  return null;\n}\n`).ok, true);
  const fresh = join(page, "..", "fresh.tsx");
  gate.remember(fresh, null);
  assert.equal(gate.check(fresh, `export default function Fresh() {\n  return null;\n}\n`).ok, true);
  // And one whose default had no name may come to have one, or stay without.
  const bare = join(page, "..", "bare.tsx");
  gate.remember(bare, `export default function () {\n  return null;\n}\n`);
  assert.equal(gate.check(bare, `export default function () {\n  return <p />;\n}\n`).ok, true);
  assert.deepEqual(gate.check(bare, `export default function Named() {\n  return null;\n}\n`), { ok: false, why: 'gives out by default "Named" in place of something with no name' });
});

test("the same thing is not declared twice", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, PAGE.replace("export default", "const a = 1;\nconst a = 2;\nexport default")), { ok: false, why: 'declares "a" twice' });
});

test("an element a page has one of is not drawn twice", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, PAGE.replace("</main>", "</main><main />").replace("return ", "return <>").replace(";\n}", "</>;\n}")), { ok: false, why: "would draw <main> twice" });
});

/** The page with a new return typed above its own: what stood there is kept below until the new text gets to it. */
const ABOVE = PAGE.replace("  return <main>", "  return (\n    <main>\n      <h1>New</h1>\n    </main>\n  )\n  return <main>");

test("what stands after a return can never run: an element there is not one drawn twice", { skip }, () => {
  const { gate, page } = project();
  assert.deepEqual(gate.check(page, ABOVE), { ok: true, why: "" });
  // After a throw it is the same.
  assert.equal(gate.check(page, PAGE.replace("  return <main>", `  throw new Error("not yet");\n  return <><main /><main /></>;\n  return <main>`)).ok, true);
});

test("a name used only where the code can never get to is not waited for", { skip }, () => {
  const { gate, page } = project();
  // The import the kept line needed is gone: the new text did not type it again. Nothing asks for the name.
  assert.deepEqual(gate.check(page, ABOVE.replace(`import { Button } from "./button";\n\n`, "")), { ok: true, why: "" });
  // Where the code does get to, it is waited for as before.
  assert.deepEqual(gate.check(page, PAGE.replace(`import { Button } from "./button";\n\n`, "")), { ok: false, why: 'uses "Button", which is not there yet' });
});

test("what can still run is held against the text as before", { skip }, () => {
  const { gate, page } = project();
  // A return taken only sometimes ends nothing.
  assert.deepEqual(gate.check(page, PAGE.replace("  return <main>", "  if (window.innerWidth > 600) return <main />;\n  return <main>")), { ok: false, why: "would draw <main> twice" });
  // A function below a return is called from above it.
  const called = PAGE.replace("  return <main><h1>Welcome</h1><Button /></main>;", "  return <><main /><Extra /></>;\n  function Extra() {\n    return <main />;\n  }");
  assert.deepEqual(gate.check(page, called), { ok: false, why: "would draw <main> twice" });
  assert.deepEqual(gate.check(page, called.replace("return <main />;", "return <Missing />;")), { ok: false, why: 'uses "Missing", which is not there yet' });
  // What a bundler stops at, it stops at wherever it stands.
  assert.deepEqual(gate.check(page, PAGE.replace(";\n}", ";\n  const a = 1;\n  const a = 2;\n}")), { ok: false, why: 'declares "a" twice' });
  assert.match(gate.check(page, PAGE.replace(";\n}", ";\n  return <main>;\n}")).why, /does not parse/);
});

test("what the file already lacked before is not held against it", { skip }, () => {
  const { gate, page, dir } = project();
  const other = join(dir, "app/other.tsx");
  const lacking = `import { Gone } from "./gone";\nexport default function Other() {\n  return <Missing><Gone /></Missing>;\n}\n`;
  assert.equal(gate.check(other, lacking).ok, false, "new to a file, it is turned down");
  gate.remember(other, lacking);
  assert.equal(gate.check(other, lacking.replace("<Gone />", "<Gone /><p>More</p>")).ok, true);
  assert.equal(gate.check(page, PAGE).ok, true);
});

test("only code is judged: a file of another kind is never written early", { skip }, () => {
  const { gate, dir } = project();
  assert.equal(gate.judges(join(dir, "app/page.tsx")), true);
  assert.equal(gate.judges(join(dir, "app/page.jsx")), true);
  assert.equal(gate.judges(join(dir, "app/util.ts")), true);
  assert.equal(gate.judges(join(dir, "app/globals.css")), false);
  assert.equal(gate.judges(join(dir, "README.md")), false);
  assert.equal(gate.check(join(dir, "app/globals.css"), "body {}").ok, false);
});

test("in an app whose TypeScript cannot be loaded nothing can be judged", () => {
  const { gate, page } = project({}, { typescript: false });
  assert.equal(gate.available, false);
  assert.equal(gate.judges(page), false);
  assert.equal(gate.check(page, PAGE).ok, false);
});
