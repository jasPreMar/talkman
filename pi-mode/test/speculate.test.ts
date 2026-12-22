// A change is written into the app's files while it is still being typed, and when the reply is over the
// files hold exactly what the tools left there.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { disk } from "../steps.ts";
import { type Early, Speculator } from "../stream/speculate.ts";
import { app, noTypescript } from "./typescript.mjs";

const skip = noTypescript;

const PAGE = `export default function Page() {\n  return (\n    <main className="p-8">\n      <h1>Welcome</h1>\n    </main>\n  );\n}\n`;
const TITLE = `      <h1>Welcome</h1>`;
const WITH_LIST = `      <h1>Welcome</h1>\n      <ul className="mt-4">\n        <li>First</li>\n        <li>Second</li>\n        <li>Third</li>\n      </ul>`;
const LISTED = PAGE.replace(TITLE, WITH_LIST);
/** The page with the list as far as its first item, closed. */
const ONE_ITEM = PAGE.replace(TITLE, `${TITLE}\n      <ul className="mt-4">\n        <li>First</li>\n</ul>`);

const squash = (text: string) => text.replace(/\s+/g, "");
const CARD = `export function Card() {\n  return (\n    <div className="card">\n      <p>Hello</p>\n    </div>\n  );\n}\n`;
/** The new text as far as it is typed when `mark` has just been typed. */
const upTo = (text: string, mark: string) => text.slice(0, text.indexOf(mark) + mark.length);
/** The arguments of an edit while its new text is typed as far as `typed`. */
const edit = (path: string, oldText: string, typed: string) => ({ path, edits: [{ oldText, newText: typed }] });

/** What an early write put in the file. None of those looked at here is a taking back, which has no text. */
function textOf(write: Early): string {
  assert.ok(write.text !== null, `${write.path} was taken back, not written`);
  return write.text;
}

/** An app, and the one who writes early into it. `seen` is every early write. */
function setup(files: Record<string, string> = { "app/page.tsx": PAGE }, { typescript = true, ...more }: { typescript?: boolean; hold?: number; watched?: boolean; clock?: () => number } = {}) {
  const dir = app(files, { typescript });
  const seen: Early[] = [];
  const at = (path: string) => join(dir, path);
  const early = new Speculator({ appDir: dir, files: disk, resolve: at, clock: () => 0, wrote: (write) => seen.push(write), ...more });
  const read = (path: string) => disk.read(at(path));
  /** What a tool that runs now would take the file to hold. */
  const truly = (path: string) => {
    const held = early.held(at(path));
    return held ? held.text : read(path);
  };
  const ts = typescript ? createRequire(join(dir, "package.json"))("typescript") : null;
  const parses = (text: string) => ts.createSourceFile("page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).parseDiagnostics.length === 0;
  /** Types the new text of an edit a few characters at a time, slowly enough for each piece to be tried. */
  const type = (id: string, path: string, oldText: string, newText: string, from = 0, to = newText.length) => {
    for (let n = from; n < to; n += 3) early.update(id, "edit", edit(path, oldText, newText.slice(0, n)), false, (clock += 200));
    early.update(id, "edit", edit(path, oldText, newText.slice(0, to)), false, (clock += 200));
  };
  let clock = 0;
  return { dir, at, early, seen, read, truly, parses, type };
}

test("an edit is written into the file while it is typed, a piece at a time, and each piece is code that parses", { skip }, () => {
  const { at, early, seen, read, parses, type } = setup();
  type("c1", "app/page.tsx", TITLE, WITH_LIST);
  const texts = seen.map(textOf);
  assert.ok(texts.length >= 4, `the list, and each of its items as it came: ${texts.length} writes`);
  for (const text of texts) assert.ok(parses(text), `this was written, and does not parse:\n${text}`);
  assert.ok(texts.some((text) => squash(text) === squash(ONE_ITEM)), "the list with its first item, closed, was one of them");
  assert.equal(new Set(texts).size, texts.length, "nothing was written twice");
  for (const write of seen) assert.deepEqual([write.path, write.truly], [at("app/page.tsx"), PAGE]);
  // The whole call: the file is what the tool will make it.
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 100_000);
  assert.equal(read("app/page.tsx"), LISTED);
});

test("an indent or a line break typed is no reason to write the file again", { skip }, () => {
  const { seen, type } = setup();
  type("c1", "app/page.tsx", TITLE, WITH_LIST);
  const squashed = seen.map((write) => squash(textOf(write)));
  assert.equal(new Set(squashed).size, squashed.length);
});

test("it is not written more often than the gap between writes allows, and what came too soon is written when its time comes", { skip }, () => {
  const { early, read } = setup();
  assert.equal(early.due(0), null, "nothing is waiting");
  assert.ok(early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000));
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>Second</li>\n")), false, 1050), null, "too soon after the last");
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.equal(early.due(1050), 70, "the gap is 120 ms");
  assert.equal(early.flush(1100), null, "still too soon");
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  const late = early.flush(1120);
  assert.ok(late?.text?.includes("<li>Second</li>"));
  assert.equal(read("app/page.tsx"), late?.text);
  assert.equal(early.due(1130), null, "nothing is waiting any more");
});

test("the end of a call is not held back by the gap", { skip }, () => {
  const { early, read } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 1001);
  assert.equal(read("app/page.tsx"), LISTED);
});

test("a path that may still be growing is not acted on", { skip }, () => {
  // Where the path comes last it grows while the rest is whole: `app/card.js` on the way to `app/card.jsx`.
  const { at, early, seen } = setup();
  early.update("c1", "write", { content: CARD, path: "app/card.js" }, false, 1000);
  assert.equal(seen.length, 0);
  assert.equal(existsSync(at("app/card.js")), false);
  early.update("c1", "write", { content: CARD, path: "app/card.jsx" }, true, 2000);
  assert.deepEqual(seen.map((write) => write.path), [at("app/card.jsx")]);
});

test("nothing is drawn while the old text is still being typed", { skip }, () => {
  const { early, seen } = setup();
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ oldText: "      <h1>Wel" }] }, false, 1000);
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ oldText: TITLE }] }, false, 2000);
  assert.deepEqual(seen, []);
});

test("where the new text comes first, nothing is drawn until the old text is whole", { skip }, () => {
  // What is there of the old text is in the file, and is not yet the place of the edit: here it will be two lines.
  const two = PAGE.replace(TITLE, `${TITLE}\n      <p>Hello there</p>`);
  const { early, seen, read } = setup({ "app/page.tsx": two });
  const newText = `      <h1>Hello</h1>\n      <p>More</p>\n      <p>Even more</p>`;
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ newText, oldText: TITLE }] }, false, 1000);
  assert.deepEqual(seen, []);
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ newText, oldText: `${TITLE}\n      <p>Hello there</p>` }] }, true, 2000);
  assert.equal(read("app/page.tsx"), PAGE.replace(TITLE, newText));
});

test("a tool that runs is given the file as it truly is, not as it is drawn", { skip }, () => {
  const { at, early, read } = setup();
  const path = at("app/page.tsx");
  assert.equal(early.held(path), null, "nothing was written early: the disk is the truth");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.deepEqual(early.held(path), { text: PAGE });
  assert.equal(early.showing(), true);
  assert.equal(early.showing(path), true);
  assert.equal(early.showing(at("app/other.tsx")), false);
  // The tool has run and written the file.
  writeFileSync(path, LISTED);
  early.ran("c1", path, LISTED);
  assert.deepEqual(early.held(path), { text: LISTED });
  assert.equal(early.showing(), false);
  assert.deepEqual(early.takeBack(), [], "nothing is taken back: the tool made the change");
  assert.equal(read("app/page.tsx"), LISTED);
});

test("when the reply is stopped the file goes back to what it was", { skip }, () => {
  const { at, early, read } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.deepEqual(early.takeBack(), [at("app/page.tsx")]);
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(early.showing(), false);
  assert.deepEqual(early.takeBack(), []);
});

test("an edit that fails puts the file back", { skip }, () => {
  const { at, early, read, truly } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 1000);
  assert.equal(read("app/page.tsx"), LISTED);
  early.failed("c1", at("app/page.tsx"));
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(truly("app/page.tsx"), PAGE);
  assert.equal(early.showing(), false);
});

test("a new file is never made empty, and it is taken away again when the reply is stopped", { skip }, () => {
  const { at, early, seen, read, parses } = setup();
  const path = at("app/card.tsx");
  let now = 0;
  for (let n = 0; n <= CARD.length; n += 2) {
    early.update("c1", "write", { path: "app/card.tsx", content: CARD.slice(0, n) }, false, (now += 200));
    const text = read("app/card.tsx");
    if (text !== null) assert.ok(text.trim() && parses(text), `the new file held this:\n${text}`);
  }
  assert.ok(seen.length >= 2, "it was written as it grew");
  assert.deepEqual(seen[0].truly, null);
  // Nor is it made empty when it begins with an empty line.
  for (let n = 0; n <= 12; n += 1) {
    early.update("c2", "write", { path: "app/other.tsx", content: `\n\n${CARD}`.slice(0, n) }, false, (now += 200));
    assert.notEqual(read("app/other.tsx")?.trim(), "");
  }
  assert.deepEqual(early.held(path), { text: null }, "truly there is no such file yet");
  assert.deepEqual(early.takeBack(), [path]);
  assert.equal(existsSync(path), false);
  assert.equal(existsSync(at("app/other.tsx")), false);
  // Nor by a call that is whole and has no content at all.
  early.update("c3", "write", { path: "app/none.tsx" }, true, (now += 200));
  assert.equal(existsSync(at("app/none.tsx")), false);
});

test("a whole file written again builds up from the top, and what is not reached yet stays", { skip }, () => {
  const { early, seen, read, parses } = setup();
  const again = LISTED.replace("Welcome", "Hello");
  let now = 0;
  for (let n = 0; n < again.length; n += 3) early.update("c1", "write", { path: "app/page.tsx", content: again.slice(0, n) }, false, (now += 200));
  assert.ok(seen.length >= 3);
  for (const text of seen.map(textOf)) {
    assert.ok(parses(text));
    assert.ok(text.includes("</main>") && text.trimEnd().endsWith("}"), `the end of the page was lost on the way:\n${text}`);
  }
  assert.ok(seen.map(textOf).some((text) => text.includes("<h1>Hello</h1>") && !text.includes("Third")), "the new title was there before the list was whole");
  early.update("c1", "write", { path: "app/page.tsx", content: again }, true, (now += 200));
  assert.equal(read("app/page.tsx"), again);
});

/** A page with nothing on it yet, as a new app has it. */
const EMPTY = `export default function Page() {\n  return <main className="min-h-screen" />;\n}\n`;
/** A whole page, as it is written when one is asked for from nothing: what it draws from first, then its parts, then the page. */
const WHOLE = `const TABS = [
  { label: "All", count: 12 },
  { label: "Open", count: 5 },
  { label: "Done", count: 7 },
];

function Badge({ children }: { children: React.ReactNode }) {
  return <span className="rounded bg-stone-100 px-2">{children}</span>;
}

export default function Page({ tab }: { tab: string }) {
  return (
    <main className="min-h-screen p-8">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl">Tasks</h1>
        <nav className="flex gap-2">
          {[
            { label: "Home", icon: <path d="M1 1" /> },
            { label: "Search", icon: <path d="M2 2" /> },
          ].map((item) => (
            <button key={item.label}>
              <svg>{item.icon}</svg>
              {item.label}
            </button>
          ))}
        </nav>
      </header>
      <section className="mt-6">
        {TABS.map((each) => (
          <button key={each.label} onClick={() => console.log(each.label)}>
            {each.label} <Badge>{each.count}</Badge>
          </button>
        ))}
      </section>
      {tab === "All" ? (
        <ul className="mt-4">
          <li>First thing</li>
          <li>Second thing</li>
        </ul>
      ) : (
        <p>Nothing to show</p>
      )}
      <footer className="mt-8">Made today</footer>
    </main>
  );
}
`;

test("a whole page written over one with nothing on it is drawn as it is typed, from the top down, and never with something half written out", { skip }, () => {
  const { early, seen, read, truly, parses } = setup({ "app/page.tsx": EMPTY });
  let now = 0;
  for (let n = 0; n < WHOLE.length; n += 3) early.update("c1", "write", { path: "app/page.tsx", content: WHOLE.slice(0, n) }, false, (now += 200));
  const texts = seen.map((write) => write.text!);
  assert.ok(texts.length >= 20, `it was drawn in ${texts.length} parts`);
  for (const text of texts) {
    assert.ok(parses(text), `this was written, and does not parse:\n${text}`);
    // The one line the page had is not typed again. It stays below the new page until that is whole, where the code never gets to it.
    assert.ok(text.includes(`return <main className="min-h-screen" />;`), `the line the page had was lost on the way:\n${text}`);
    // What is written out to be drawn from is never there without what draws it, and a list with a name is there by whole rows only.
    assert.ok(!text.includes(`label: "Home"`) || text.includes("].map((item) => ("), `rows were written without what draws them:\n${text}`);
    const rows = /const TABS = \[\n([^\]]*)\]/.exec(text)?.[1];
    assert.ok(rows === undefined || /^(  \{ label: "\w+", count: \d+ \},\n?)+$/.test(rows), `a row of the list was written cut short:\n${text}`);
  }
  const has = (part: string, not: string) => texts.some((text) => text.includes(part) && !text.includes(not));
  assert.ok(has(`<h1 className="text-2xl">Tasks</h1>`, "<nav"), "the heading was on the page before what comes after it was typed");
  assert.ok(has("{item.label}", "<section"), "the bar was there, drawn from its rows, before the part below it");
  assert.ok(has("<li>First thing</li>", "Nothing to show"), "of the either-or the first half was there before the second was typed");
  assert.ok(texts.some((text) => /<li>Second thing<\/li>\s*<\/ul>\) : null\}/.test(text) && !text.includes("<footer")), "and was closed with nothing for the second");
  // Until the tool runs the file is truly what it was, and then it is the new page.
  assert.equal(truly("app/page.tsx"), EMPTY);
  early.update("c1", "write", { path: "app/page.tsx", content: WHOLE }, true, (now += 200));
  assert.equal(read("app/page.tsx"), WHOLE);
});

/** A title, and under it something the page has not brought in, with more rows in it than are ever tried at once. */
const ROWS = Array.from({ length: 12 }, (_, row) => `        <p>Row ${row + 1}</p>`).join("\n");
const WITH_CARD = `${TITLE}\n      <h2>New</h2>\n      <Card>\n${ROWS}\n      </Card>`;

test("a piece that uses something the file does not have yet is left out, and what is drawn already stays", { skip }, () => {
  const { early, seen, read, type } = setup();
  type("c1", "app/page.tsx", TITLE, WITH_CARD);
  const texts = seen.map(textOf);
  assert.ok(texts.some((text) => text.includes("<h2>New</h2>")), "the part before it was drawn");
  for (const text of texts) assert.ok(!text.includes("<Card"), `this would not build, and was written:\n${text}`);
  assert.ok(texts.slice(texts.findIndex((text) => text.includes("<h2"))).every((text) => text.includes("<h2")), "what was drawn was taken away again");
  // Whole, the call is still not shown: the file would not build. The tool writes it, and the app says so.
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_CARD), true, 100_000);
  assert.ok(read("app/page.tsx")?.includes("<h2>New</h2>") && !read("app/page.tsx")?.includes("<Card"));
});

test("the same holds for a whole file written again", { skip }, () => {
  const { early, seen } = setup();
  const again = PAGE.replace(TITLE, WITH_CARD.replace("Welcome", "Hello"));
  let now = 0;
  for (let n = 0; n < again.length; n += 3) early.update("c1", "write", { path: "app/page.tsx", content: again.slice(0, n) }, false, (now += 200));
  const texts = seen.map(textOf);
  assert.ok(texts.length >= 1);
  for (const text of texts) assert.ok(text.includes("<h1>Hello</h1>") && !text.includes("<Card"), `this was written:\n${text}`);
});

test("a new file that cannot be shown yet is not made", { skip }, () => {
  const { at, early, seen } = setup();
  const content = `import { Thing } from "./thing";\n\nexport function Card() {\n  return <Thing />;\n}\n`;
  let now = 0;
  for (let n = 0; n < content.length; n += 2) early.update("c1", "write", { path: "app/card.tsx", content: content.slice(0, n) }, false, (now += 200));
  assert.deepEqual(seen, []);
  assert.equal(existsSync(at("app/card.tsx")), false);
});

const USES_CARD = `import { Card } from "./card";\n\nexport default function Page() {\n  return (\n    <main className="p-8">\n      <h1>Welcome</h1>\n      <Card />\n    </main>\n  );\n}\n`;

test("a page that takes something from a new file waits until that file gives it out", { skip }, () => {
  const { at, early, seen, read } = setup();
  // The page is written first, whole. The file it now imports is not there yet.
  early.update("c1", "write", { path: "app/page.tsx", content: USES_CARD }, true, 1000);
  assert.equal(read("app/page.tsx"), PAGE, "not shown: it would not build");
  // The new file arrives. Once it gives out what the page takes, both are there.
  let now = 2000;
  for (let n = 0; n <= CARD.length; n += 4) early.update("c2", "write", { path: "app/card.tsx", content: CARD.slice(0, n) }, false, (now += 200));
  assert.equal(read("app/page.tsx"), USES_CARD);
  const page = seen.findIndex((write) => write.path === at("app/page.tsx"));
  const card = seen.findIndex((write) => write.path === at("app/card.tsx"));
  assert.ok(card >= 0 && card < page, "the new file first, then the page");
  assert.deepEqual(early.takeBack().sort(), [at("app/card.tsx"), at("app/page.tsx")]);
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(read("app/card.tsx"), null);
});

test("the second edit of a call is drawn on top of the first", { skip }, () => {
  const { early, read } = setup();
  const first = { oldText: `<main className="p-8">`, newText: `<main className="p-12">` };
  early.update("c1", "edit", { path: "app/page.tsx", edits: [first, { oldText: TITLE, newText: upTo(WITH_LIST, "<li>First</li>\n") }] }, false, 1000);
  assert.equal(read("app/page.tsx"), ONE_ITEM.replace("p-8", "p-12"));
  early.update("c1", "edit", { path: "app/page.tsx", edits: [first, { oldText: TITLE, newText: WITH_LIST }] }, true, 2000);
  assert.equal(read("app/page.tsx"), LISTED.replace("p-8", "p-12"));
});

test("a second call on the same file is drawn on top of the first, and each tool is given the file as the one before left it", { skip }, () => {
  const { at, early, read } = setup();
  const path = at("app/page.tsx");
  const wider = PAGE.replace("p-8", "p-12");
  early.update("c1", "edit", edit("app/page.tsx", `<main className="p-8">`, `<main className="p-12">`), true, 1000);
  early.update("c2", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 2000);
  assert.equal(read("app/page.tsx"), ONE_ITEM.replace("p-8", "p-12"));
  assert.deepEqual(early.held(path), { text: PAGE }, "the first tool reads the file as it was");
  writeFileSync(path, wider);
  early.ran("c1", path, wider);
  assert.deepEqual(early.held(path), { text: wider }, "the second reads what the first left");
});

test("an edit by line is placed by its numbers, once they are whole", { skip }, () => {
  const { early, read, seen } = setup();
  const typed = `${upTo(WITH_LIST, "<li>First</li>\n")}`;
  // A number still arriving reads as a smaller one: nothing is done until the text is what is being typed.
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ from: 4 }] }, false, 1000);
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ from: 4, to: 4 }] }, false, 2000);
  early.update("c2", "edit", { path: "app/page.tsx", edits: [{ from: 4, text: typed, to: 4 }] }, false, 2500);
  assert.deepEqual(seen, []);
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ from: 4, to: 4, text: typed }] }, false, 3000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  early.update("c1", "edit", { path: "app/page.tsx", edits: [{ from: 4, to: 4, text: `${WITH_LIST}\n` }] }, true, 4000);
  assert.equal(read("app/page.tsx"), LISTED);
});

test("an edit by line counts lines as the file was before the call, whatever the edits above it add", { skip }, () => {
  const { early, read, seen } = setup();
  // The line above becomes three lines: the title is then on line 6, and is still named as line 4.
  const above = { from: 3, to: 3, text: `    <main\n      className="p-12"\n    >\n` };
  early.update("c1", "edit", { path: "app/page.tsx", edits: [above, { from: 4, to: 4, text: upTo(WITH_LIST, "<li>First</li>\n") }] }, false, 1000);
  assert.equal(read("app/page.tsx"), ONE_ITEM.replace(`    <main className="p-8">`, `    <main\n      className="p-12"\n    >`));
  // Two edits of the same lines cannot both be made: the tool will refuse the call, and nothing of it is drawn.
  early.takeBack();
  assert.equal(read("app/page.tsx"), PAGE);
  const before = seen.length;
  early.update("c2", "edit", { path: "app/page.tsx", edits: [{ from: 4, to: 4, text: `      <h1>Hello</h1>\n` }, { from: 4, to: 4, text: upTo(WITH_LIST, "<li>First</li>\n") }] }, false, 2000);
  assert.equal(seen.length, before);
});

test("an edit of a file that is not there is not drawn, and makes no file", { skip }, () => {
  const { at, early, seen } = setup();
  early.update("c1", "edit", edit("app/other.tsx", TITLE, WITH_LIST), true, 1000);
  assert.deepEqual(seen, []);
  assert.equal(existsSync(at("app/other.tsx")), false);
  assert.equal(early.held(at("app/other.tsx")), null);
});

test("an edit whose old text is not in the file, or is there twice, is not drawn", { skip }, () => {
  const { early, seen } = setup();
  early.update("c1", "edit", edit("app/page.tsx", `      <h2>Welcome</h2>`, WITH_LIST), true, 1000);
  early.update("c2", "edit", edit("app/page.tsx", `main`, `section`), true, 2000);
  assert.deepEqual(seen, []);
});

test("nothing of a call is drawn when one of its edits has no place: the tool will refuse them all", { skip }, () => {
  const { early, seen } = setup();
  const good = { oldText: `<main className="p-8">`, newText: `<main className="p-12">` };
  early.update("c1", "edit", { path: "app/page.tsx", edits: [good, { oldText: `      <h2>Welcome</h2>`, newText: WITH_LIST }] }, true, 1000);
  assert.deepEqual(seen, []);
  // Two that overlap are refused too.
  early.takeBack();
  early.update("c2", "edit", { path: "app/page.tsx", edits: [{ oldText: `Welcome`, newText: `Hello` }, { oldText: `come`, newText: `go` }] }, true, 2000);
  assert.deepEqual(seen, []);
  // And one still being typed that overlaps a whole one.
  early.takeBack();
  early.update("c3", "edit", { path: "app/page.tsx", edits: [{ oldText: `<h1>Welcome</h1>`, newText: `<h1>Hello</h1>` }, { oldText: TITLE, newText: upTo(WITH_LIST, "<li>First</li>\n") }] }, false, 3000);
  assert.deepEqual(seen, []);
});

test("typed one after the other, a first edit is drawn before the next is known to have no place: it is then taken away again", { skip }, () => {
  const { at, early, seen, read } = setup();
  const good = { oldText: `<main className="p-8">`, newText: `<main className="p-12">` };
  early.update("c1", "edit", { path: "app/page.tsx", edits: [good, { oldText: `      <h2>Wel` }] }, false, 1000);
  assert.equal(read("app/page.tsx"), PAGE.replace("p-8", "p-12"));
  early.update("c1", "edit", { path: "app/page.tsx", edits: [good, { oldText: `      <h2>Welcome</h2>`, newText: "" }] }, false, 2000);
  assert.equal(read("app/page.tsx"), PAGE);
  // The one listening is told the file is as it truly is again.
  assert.deepEqual(seen.at(-1), { path: at("app/page.tsx"), truly: PAGE, text: PAGE });
});

test("old text typed with the other kind of line break is found all the same, as the tool finds it", { skip }, () => {
  const { early, read } = setup();
  early.update("c1", "edit", edit("app/page.tsx", `      <h1>Welcome</h1>\r\n    </main>`, `      <h1>Hello</h1>\r\n      <p>More</p>\r\n    </main>`), true, 1000);
  assert.equal(read("app/page.tsx"), PAGE.replace(TITLE, `      <h1>Hello</h1>\n      <p>More</p>`));
});

test("a file that is not code is never written early", { skip }, () => {
  const { early, seen, read } = setup({ "app/page.tsx": PAGE, "app/page.css": "main { color: red; }\n" });
  early.update("c1", "edit", edit("app/page.css", "red", "blue"), true, 1000);
  assert.deepEqual(seen, []);
  assert.equal(read("app/page.css"), "main { color: red; }\n");
});

test("when someone else changes the file it is left alone for the rest of the reply", { skip }, () => {
  const { at, early, read } = setup();
  const path = at("app/page.tsx");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  const theirs = PAGE.replace("Welcome", "Saved by hand");
  writeFileSync(path, theirs);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>Second</li>\n")), false, 2000), null);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 3000), null);
  assert.equal(read("app/page.tsx"), theirs);
  assert.equal(early.held(path), null, "a tool reads what is on the disk");
  assert.deepEqual(early.takeBack(), []);
  assert.equal(read("app/page.tsx"), theirs);
});

test("a reply that also calls another kind of tool is not drawn early: what was written is taken back at once", { skip }, () => {
  const { early, read } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  // A tool that reads would read what is drawn, not what is true.
  early.update("c2", "read", { path: "app/page.tsx" }, false, 2000);
  assert.equal(read("app/page.tsx"), PAGE);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 3000);
  assert.equal(read("app/page.tsx"), PAGE, "and nothing more is written in this reply");
  // The next reply is drawn early again.
  early.takeBack();
  early.update("c3", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 4000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
});

test("told to stand down, it takes back what it wrote and writes no more until the reply is over", { skip }, () => {
  const { at, early, read, truly } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>Second</li>\n")), false, 1001);
  assert.equal(early.due(1001), 119, "a piece is waiting for its time");
  assert.deepEqual(early.standDown(), [at("app/page.tsx")]);
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(early.showing(), false);
  assert.equal(early.due(1001), null, "and waits no longer");
  assert.equal(early.flush(2000), null);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 3000), null);
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(truly("app/page.tsx"), PAGE);
});

/** The edit as far as each item of the list, one after another. */
const ITEMS = ["<li>First</li>\n", "<li>Second</li>\n", "<li>Third</li>\n"].map((mark) => upTo(WITH_LIST, mark));

test("each part written early has a number, and the next part waits until the last is said to be drawn", { skip }, () => {
  const { early, seen, read } = setup(undefined, { hold: 400 });
  const first = early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  assert.equal(first?.piece, 1);
  // The gap between writes is long past. The page has not said that it drew the first part: it may yet fail on it.
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1200), null);
  assert.equal(read("app/page.tsx"), ONE_ITEM, "the file holds the first part still");
  assert.equal(early.flush(1250), null, "nor when asked again");
  early.drawn(1, 1260);
  const second = early.flush(1260);
  assert.equal(second?.piece, 2, "said to be drawn, the next part is written at once");
  assert.ok(read("app/page.tsx")?.includes("<li>Second</li>"));
  // What is taken back is no part, and has no number.
  early.takeBack();
  assert.deepEqual(seen.map((write) => write.piece), [1, 2, undefined]);
});

test("it does not wait for ever: a part that changes nothing on the page is never said to be drawn", { skip }, () => {
  const { early, read } = setup(undefined, { hold: 400 });
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1200), null);
  assert.equal(early.due(1200), 200, "the wait is over 400 ms after the part was written");
  assert.equal(early.flush(1399), null);
  assert.ok(early.flush(1400), "then the next part is written, with no word of the last");
  assert.ok(read("app/page.tsx")?.includes("<li>Second</li>"));
});

test("the wait counts from when the part was put in the file: the time it took to check it first takes nothing off the wait", { skip }, () => {
  // The clock a try's own work is timed by. Each look at it here is 50 ms after the last, so a part is in
  // the file 50 ms after the try for it began.
  let work = 0;
  const { early } = setup(undefined, { hold: 400, clock: () => (work += 50) });
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1200);
  assert.equal(early.due(1200), 250, "the first part was in the file at 1050, and the wait for it is over at 1450");
  // How long the page took to draw a part is counted from then as well: 700 ms here, so the next is waited for 1400 ms.
  early.drawn(1, 1750);
  assert.equal(early.flush(1750)?.piece, 2);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[2]), false, 2000);
  assert.equal(early.due(2000), 1200, "the second part was in the file at 1800, and the wait for it is over at 3200");
});

test("word of an older part is not word of the last one", { skip }, () => {
  const { early, read } = setup(undefined, { hold: 400 });
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1400);
  assert.ok(read("app/page.tsx")?.includes("<li>Second</li>"), "the second part, written when the wait for the first was over");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[2]), false, 1600);
  early.drawn(1, 1610);
  assert.equal(early.flush(1610), null, "the first is drawn: the second may still fail");
  early.drawn(2, 1620);
  assert.ok(early.flush(1620));
  assert.ok(read("app/page.tsx")?.includes("<li>Third</li>"));
});

test("a page that is slow to draw is waited for longer: twice as long as it has lately taken", { skip }, () => {
  const { early } = setup(undefined, { hold: 400 });
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  // The first part took 700 ms to be drawn. By then the second was written, 400 ms after the first.
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1400);
  early.drawn(1, 1700);
  early.drawn(2, 2050);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[2]), false, 2100);
  // The third part is waited for 1400 ms, not 400.
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST.slice(0, -3)), false, 2600);
  assert.equal(early.due(2600), 900);
});

test("the end of a call does not wait for the page", { skip }, () => {
  const { early, read } = setup(undefined, { hold: 400 });
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 1010);
  assert.equal(read("app/page.tsx"), LISTED, "the whole edit is what the tool is about to write");
});

test("without a wait set, parts follow each other as fast as the gap between writes allows", { skip }, () => {
  const { early, read } = setup();
  early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000);
  assert.ok(early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 1120));
  assert.ok(read("app/page.tsx")?.includes("<li>Second</li>"));
});

test("while no one is there who would say that the page failed, nothing is written early", { skip }, () => {
  const { early, seen, read } = setup(undefined, { hold: 400, watched: false });
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[0]), false, 1000), null);
  assert.equal(early.due(1000), null, "and nothing is waited for");
  assert.equal(early.flush(5000), null);
  assert.deepEqual(seen, []);
  // Someone is there now: what is typed so far is written when next asked.
  early.watch(true);
  assert.equal(early.due(5000), 0);
  assert.ok(early.flush(5000));
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  // And gone again: what is drawn stays as it is, and no more is added to it.
  early.watch(false);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, ITEMS[1]), false, 9000), null);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  // Not the whole of a call either: the tool writes that itself a moment later.
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 9500), null);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.deepEqual(early.takeBack().length, 1, "what was drawn is taken back when the reply is over, as ever");
  assert.equal(read("app/page.tsx"), PAGE);
});

test("a call that has no id yet is not drawn: two such calls could not be told apart", { skip }, () => {
  const { early, seen, read } = setup();
  assert.equal(early.update("", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 1000), null);
  assert.deepEqual(seen, []);
  // Its kind still counts: a reply with another kind of tool in it is not drawn.
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 2000);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  early.update("", "read", { path: "app/page.tsx" }, false, 3000);
  assert.equal(read("app/page.tsx"), PAGE);
});

test("the one listening is told when what was written early is taken back: the file is then as it truly is", { skip }, () => {
  const { at, early, seen } = setup();
  const page = at("app/page.tsx");
  const part = edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n"));
  const back = { path: page, truly: PAGE, text: PAGE };
  // A tool that failed.
  early.update("c1", "edit", part, false, 1000);
  early.failed("c1", page);
  assert.deepEqual(seen.at(-1), back);
  early.takeBack();
  assert.equal(seen.length, 2, "nothing more is said when nothing more is taken back");
  // Told to stand down.
  early.update("c2", "edit", part, false, 2000);
  early.standDown();
  assert.deepEqual(seen.slice(2), [{ path: page, truly: PAGE, text: ONE_ITEM, piece: 2 }, back]);
  early.takeBack();
  // The reply over, and its tool never run.
  early.update("c3", "edit", part, false, 3000);
  early.takeBack();
  assert.deepEqual(seen.slice(4), [{ path: page, truly: PAGE, text: ONE_ITEM, piece: 3 }, back]);
  // A new file is taken away: there is truly none.
  early.update("c4", "write", { path: "app/card.tsx", content: upTo(CARD, "<p>Hello</p>\n") }, false, 4000);
  assert.equal(seen.length, 7);
  early.takeBack();
  assert.deepEqual(seen.at(-1), { path: at("app/card.tsx"), truly: null, text: null });
  // What a tool made true is not taken back, and nothing is said of it.
  early.update("c5", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 5000);
  early.ran("c5", page, LISTED);
  early.takeBack();
  assert.deepEqual(seen.at(-1), { path: page, truly: PAGE, text: LISTED, piece: 5 });
});

test("in an app without TypeScript nothing is written early", () => {
  const { early, seen, read } = setup({ "app/page.tsx": PAGE }, { typescript: false });
  assert.equal(early.available, false);
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 1000), null);
  assert.deepEqual(seen, []);
  assert.equal(read("app/page.tsx"), PAGE);
});

// What a file truly holds is put on record before a part of a change is written to it, and taken off the
// record when the file is true again (record.ts keeps it on disk, for a pi that is killed in between).

/**
 * An app and the one who writes early into it, with a record that only remembers. `did` is what was done to
 * the record and to the files, in order. `on` is what is on record now. With `broken.record` the record
 * cannot be kept, and with `broken.back` a file cannot be put back to `PAGE`.
 */
function recorded(files: Record<string, string> = { "app/page.tsx": PAGE }) {
  const dir = app(files);
  const at = (path: string) => join(dir, path);
  const did: unknown[][] = [];
  const on = new Map<string, string | null>();
  const broken = { record: false, back: false };
  const early = new Speculator({
    appDir: dir,
    resolve: at,
    clock: () => 0,
    files: {
      read: disk.read,
      write(path, text) {
        if (broken.back && text === PAGE) throw new Error("cannot be written");
        did.push(["write", path, text]);
        disk.write(path, text);
      },
      remove(path) {
        did.push(["remove", path]);
        disk.remove(path);
      },
    },
    record: {
      hold(path, truly, text) {
        if (broken.record) throw new Error("cannot be kept");
        did.push(["hold", path, truly, text]);
        if (!on.has(path)) on.set(path, truly);
      },
      release(path) {
        if (on.delete(path)) did.push(["release", path]);
      },
    },
  });
  let clock = 0;
  /** Types the new text of an edit a few characters at a time. */
  const type = (id: string, path: string, oldText: string, newText: string) => {
    for (let n = 0; n <= newText.length; n += 3) early.update(id, "edit", edit(path, oldText, newText.slice(0, n)), false, (clock += 200));
  };
  return { dir, at, early, did, on, broken, type, read: (path: string) => disk.read(at(path)) };
}

test("what a file truly holds is on record before each part of a change is written to it", { skip }, () => {
  const { at, early, did, on, type } = recorded();
  const page = at("app/page.tsx");
  type("c1", "app/page.tsx", TITLE, WITH_LIST);
  const writes = did.flatMap((entry, n) => (entry[0] === "write" ? [n] : []));
  assert.ok(writes.length >= 3, `${writes.length} parts were written`);
  for (const n of writes) assert.deepEqual(did[n - 1], ["hold", page, PAGE, did[n][2]], "a part was written that was not put on record first");
  assert.deepEqual([...on], [[page, PAGE]]);
  // The tool runs and writes the change: the file is true again, and off the record.
  disk.write(page, LISTED);
  early.ran("c1", page, LISTED);
  assert.deepEqual(did.at(-1), ["release", page]);
  assert.equal(on.size, 0);
});

test("a file is put back first and then taken off the record, however it comes to be put back", { skip }, () => {
  const { at, early, did, on } = recorded();
  const page = at("app/page.tsx");
  const part = edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n"));
  const ways: [string, () => unknown][] = [
    ["the reply is over and its tool never ran", () => early.takeBack()],
    ["the tool failed", () => early.failed("c1", page)],
    ["told to stand down", () => early.standDown()],
    ["the reply calls a tool that only looks", () => early.update("c2", "read", { path: "app/page.tsx" }, false, 5000)],
  ];
  for (const [way, put] of ways) {
    did.length = 0;
    early.update("c1", "edit", part, false, 1000);
    assert.equal(on.get(page), PAGE, way);
    put();
    assert.deepEqual(did.slice(-2), [["write", page, PAGE], ["release", page]], way);
    assert.equal(on.size, 0, way);
    early.takeBack();
  }
});

test("a new file drawn early is on record as a file that was not there", { skip }, () => {
  const { at, early, did, on } = recorded();
  const card = at("app/card.tsx");
  early.update("c1", "write", { path: "app/card.tsx", content: upTo(CARD, "<p>Hello</p>\n") }, false, 1000);
  assert.deepEqual(did[0].slice(0, 3), ["hold", card, null]);
  assert.equal(did[1][0], "write");
  early.takeBack();
  assert.deepEqual(did.slice(-2), [["remove", card], ["release", card]]);
  assert.equal(on.size, 0);
});

test("a file someone else changes is theirs, and goes off the record at once", { skip }, () => {
  const { at, early, did, on, read } = recorded();
  const page = at("app/page.tsx");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  const theirs = PAGE.replace("Welcome", "Saved by hand");
  writeFileSync(page, theirs);
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>Second</li>\n")), false, 2000);
  assert.deepEqual(did.at(-1), ["release", page]);
  assert.equal(on.size, 0);
  early.takeBack();
  assert.equal(read("app/page.tsx"), theirs);
});

test("a file someone else changed is taken off the record when the reply is over, if it was not noticed before", { skip }, () => {
  const { at, early, did, on, read } = recorded();
  const page = at("app/page.tsx");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  const theirs = PAGE.replace("Welcome", "Saved by hand");
  writeFileSync(page, theirs);
  assert.deepEqual(early.takeBack(), []);
  assert.deepEqual(did.at(-1), ["release", page]);
  assert.equal(on.size, 0);
  assert.equal(read("app/page.tsx"), theirs);
});

test("where the record cannot be kept nothing is written early: no part of a change is in a file without one", { skip }, () => {
  const { at, early, did, on, broken, read } = recorded();
  const page = at("app/page.tsx");
  broken.record = true;
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000), null);
  assert.equal(read("app/page.tsx"), PAGE);
  assert.deepEqual(did, []);
  // Nothing more is tried in that reply, though the record could be kept again.
  broken.record = false;
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, WITH_LIST), true, 2000), null);
  assert.equal(read("app/page.tsx"), PAGE);
  early.takeBack();
  // The next reply is drawn as usual.
  assert.ok(early.update("c2", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 3000));
  assert.equal(on.get(page), PAGE);
  // A part already in the file stays on record when the next cannot be put there.
  broken.record = true;
  assert.equal(early.update("c2", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>Second</li>\n")), false, 4000), null);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.equal(on.get(page), PAGE);
  early.takeBack();
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(on.size, 0);
});

test("a part that could not be written leaves nothing on record", { skip }, () => {
  const dir = app({ "app/page.tsx": PAGE });
  const at = (path: string) => join(dir, path);
  const on = new Set<string>();
  const early = new Speculator({
    appDir: dir,
    resolve: at,
    clock: () => 0,
    files: {
      read: disk.read,
      write() {
        throw new Error("cannot be written");
      },
      remove: disk.remove,
    },
    record: { hold: (path) => void on.add(path), release: (path) => void on.delete(path) },
  });
  assert.equal(early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000), null);
  assert.equal(disk.read(at("app/page.tsx")), PAGE);
  assert.equal(on.size, 0);
});

test("a part that cannot be taken back stays on record, for the next pi to put right", { skip }, () => {
  const { at, early, on, broken, read } = recorded();
  const page = at("app/page.tsx");
  early.update("c1", "edit", edit("app/page.tsx", TITLE, upTo(WITH_LIST, "<li>First</li>\n")), false, 1000);
  broken.back = true;
  assert.deepEqual(early.takeBack(), []);
  assert.equal(read("app/page.tsx"), ONE_ITEM);
  assert.equal(on.get(page), PAGE);
});
