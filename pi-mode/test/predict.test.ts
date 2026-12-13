// What a file will most likely be when an edit that is still being typed is finished.
import assert from "node:assert/strict";
import { test } from "node:test";
import { guesses, locate } from "../stream/predict.ts";

/** Every guess at the file, best first, for an edit that replaces `old` and has typed `typed` so far. */
const all = (file: string, old: string, typed: string) => {
  const at = locate(file, old);
  assert.ok(at >= 0, "the old text is in the file once");
  return [...guesses(file, at, at + old.length, typed)];
};
/** The best guess, or null when there is none: then nothing is written early. */
const first = (file: string, old: string, typed: string) => all(file, old, typed)[0] ?? null;
/** The new text as far as it is typed when `mark` has just been typed. */
const upTo = (text: string, mark: string) => text.slice(0, text.indexOf(mark) + mark.length);

const PAGE = `export default function Page() {\n  return (\n    <main className="p-8">\n      <h1>Welcome</h1>\n    </main>\n  );\n}\n`;
const TITLE = `      <h1>Welcome</h1>`;
const WITH_LIST = `      <h1>Welcome</h1>\n      <ul className="mt-4">\n        <li>First</li>\n        <li>Second</li>\n        <li>Third</li>\n      </ul>`;

test("the place of an edit is where its old text is, when that is in one place only", () => {
  assert.equal(locate("one two three", "two"), 4);
  assert.equal(locate("one two two", "two"), -1, "in two places");
  assert.equal(locate("one two three", "four"), -1, "nowhere");
  assert.equal(locate("one two three", ""), -1, "nothing to look for");
});

test("new markup is shown as far as it is typed, cut where it can be closed, and closed", () => {
  const list = first(PAGE, TITLE, upTo(WITH_LIST, `<ul className="mt-4">\n`));
  assert.equal(list, PAGE.replace(TITLE, `${TITLE}\n      <ul className="mt-4">\n</ul>`), "the list is there, empty and closed");
  const one = first(PAGE, TITLE, upTo(WITH_LIST, "<li>First</li>\n"));
  assert.equal(one, PAGE.replace(TITLE, `${TITLE}\n      <ul className="mt-4">\n        <li>First</li>\n</ul>`));
  const half = first(PAGE, TITLE, upTo(WITH_LIST, "<li>Seco"));
  assert.equal(half, PAGE.replace(TITLE, `${TITLE}\n      <ul className="mt-4">\n        <li>First</li>\n        <li>Seco</li></ul>`), "words are shown as they come");
  assert.equal(first(PAGE, TITLE, WITH_LIST), PAGE.replace(TITLE, WITH_LIST), "typed whole, it is the finished file");
});

test("what is typed of a tag that is not whole yet is left off", () => {
  assert.equal(first(PAGE, TITLE, upTo(WITH_LIST, `<ul className="m`)), PAGE, "the file as it is: nothing new to show");
  assert.equal(first(PAGE, TITLE, upTo(WITH_LIST, "<li>First</li>\n        <l")), PAGE.replace(TITLE, `${TITLE}\n      <ul className="mt-4">\n        <li>First</li>\n</ul>`));
});

test("an old line being typed again cannot be told from a new one yet: no guess is made", () => {
  assert.equal(first(PAGE, TITLE, "      <h1>Welc"), null);
});

const LIST = `export default function Page() {\n  return (\n    <ul className="list">\n      <li className="a">One</li>\n      <li className="a">Two</li>\n      <li className="a">Three</li>\n    </ul>\n  );\n}\n`;
const ROWS = `      <li className="a">One</li>\n      <li className="a">Two</li>\n      <li className="a">Three</li>`;

test("a line typed between two old ones is shown once the old line after it is typed again, and nothing is lost", () => {
  const typed = `      <li className="a">One</li>\n      <li className="new">Between</li>\n      <li className="a">Two</li>\n`;
  // Until then it may be the next old line changed, or a line of its own: the file stays as it is.
  assert.equal(first(LIST, ROWS, upTo(typed, "Between</li>\n")), LIST);
  assert.equal(first(LIST, ROWS, typed), LIST.replace(`      <li className="a">Two</li>`, `      <li className="new">Between</li>\n      <li className="a">Two</li>`), "the old lines not reached yet are still there");
});

test("a line that is an old line changed takes that line's place", () => {
  const typed = `      <li className="a">One</li>\n      <li className="b">Two</li>\n      <li className="a">Three</li>\n`;
  assert.equal(first(LIST, ROWS, upTo(typed, `"b">Two</li>\n`)), LIST, "not before the line after it says so");
  assert.equal(first(LIST, ROWS, typed), LIST.replace(`<li className="a">Two</li>`, `<li className="b">Two</li>`), "the old line is not shown beside the new one");
});

const TWO = `export default function Page() {\n  return (\n    <main>\n      <h1>Welcome</h1>\n      <p>Hello there</p>\n    </main>\n  );\n}\n`;
const BOTH = `      <h1>Welcome</h1>\n      <p>Hello there</p>`;
const WRAPPED = `      <header className="top">\n        <h1>Welcome</h1>\n        <p>Hello there</p>\n      </header>`;

test("something typed around old lines takes each of them in as it reaches it", () => {
  const body = (text: string | null) => text?.split("\n").slice(3, -4).join("\n");
  assert.equal(body(first(TWO, BOTH, upTo(WRAPPED, `<header className="top">\n`))), `      <header className="top">\n</header>\n      <h1>Welcome</h1>\n      <p>Hello there</p>`, "empty at first, with the old lines after it");
  assert.equal(body(first(TWO, BOTH, upTo(WRAPPED, "<h1>Welcome</h1>\n"))), `      <header className="top">\n        <h1>Welcome</h1>\n</header>\n      <p>Hello there</p>`, "the title is inside, once: the old one is gone");
  assert.equal(body(first(TWO, BOTH, upTo(WRAPPED, "<p>Hello there</p>\n"))), `      <header className="top">\n        <h1>Welcome</h1>\n        <p>Hello there</p>\n</header>`);
  assert.equal(first(TWO, BOTH, WRAPPED), TWO.replace(BOTH, WRAPPED));
});

test("nothing of a half-written expression is shown: a list drawn from data comes with its first whole item", () => {
  const empty = `export default function Page() {\n  return (\n    <main>\n      <p>None yet</p>\n    </main>\n  );\n}\n`;
  const old = `      <p>None yet</p>`;
  const typed = `      <ul>\n        {items.map((item) => (\n          <li key={item}>{item}</li>\n        ))}\n      </ul>`;
  const seen = new Set<string>();
  for (let n = 1; n <= typed.length; n++) for (const guess of all(empty, old, typed.slice(0, n))) seen.add(guess);
  // The list itself is shown before the data is: so this is not a test of nothing.
  assert.ok([...seen].some((text) => text.includes("<ul>\n</ul>")), "the empty list was a guess");
  for (const text of seen) assert.ok(!text.includes("items") || /\{items\.map\(\(item\) => \(\s*<li key=\{item\}>/.test(text), `half of an expression was a guess:\n${text}`);
});

test("rows of data are shown a whole row at a time", () => {
  const file = `const rows = [\n  ["One", 1],\n];\n\nexport default function Page() {\n  return <main>{rows.length}</main>;\n}\n`;
  const old = `  ["One", 1],`;
  const typed = `  ["One", 1],\n  ["Two", 2],\n  ["Three", 3],`;
  const rows = new Set<string>();
  for (let n = 1; n <= typed.length; n++) {
    const guess = first(file, old, typed.slice(0, n));
    if (guess !== null) rows.add(guess.slice(0, guess.indexOf("];")));
  }
  assert.deepEqual([...rows], [`const rows = [\n  ["One", 1],\n`, `const rows = [\n  ["One", 1],\n  ["Two", 2],\n`, `const rows = [\n  ["One", 1],\n  ["Two", 2],\n  ["Three", 3],\n`]);
});

test("statements are shown whole, one after another", () => {
  const file = `export default function Page() {\n  const a = 1;\n  return <main>{a}</main>;\n}\n`;
  const old = `  const a = 1;`;
  const typed = `  const a = 1;\n  const b = a + 1;\n  const c = [a, b].map((n) => n * 2);`;
  const seen = new Set<string>();
  for (let n = 1; n <= typed.length; n++) {
    const guess = first(file, old, typed.slice(0, n));
    if (guess !== null) seen.add(guess.split("\n").slice(1, -3).join("\n"));
  }
  assert.deepEqual([...seen], [`  const a = 1;`, `  const a = 1;\n  const b = a + 1;`, `  const a = 1;\n  const b = a + 1;\n  const c = [a, b].map((n) => n * 2);`]);
});

test("an edit that starts inside a string is not guessed at", () => {
  const file = `const title = "Hello there";\nexport default function Page() {\n  return <main>{title}</main>;\n}\n`;
  assert.deepEqual(all(file, "Hello there", "Good mor"), []);
});
