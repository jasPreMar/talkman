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

/** Every guess made at any moment while `typed` is typed in place of `old`, a character at a time. */
const everyGuess = (file: string, old: string, typed: string) => {
  const seen = new Set<string>();
  for (let n = 1; n <= typed.length; n++) for (const guess of all(file, old, typed.slice(0, n))) seen.add(guess);
  return [...seen];
};

test("data written out among an element's children is never shown without what draws it", () => {
  const old = `      <h1>Welcome</h1>`;
  const typed = `      <h1>Welcome</h1>\n      <nav>\n        {[\n          { label: "Home", icon: <path d="M1 1" /> },\n          { icon: <path d="M2 2" />, label: "Search" },\n        ].map((item) => (\n          <button key={item.label}>\n            <svg>{item.icon}</svg>\n            {item.label}\n          </button>\n        ))}\n      </nav>`;
  const seen = everyGuess(PAGE, old, typed);
  // The bar is shown empty first, and with its buttons once they are typed: so this is not a test of nothing.
  assert.ok(seen.some((text) => text.includes("<nav>\n</nav>")), "the empty bar was a guess");
  assert.ok(seen.some((text) => /\]\.map\(\(item\) => \(\s*<button key=\{item\.label\}>\s*<\/button>\)\)\}/.test(text)), "the bar with its first button, empty, was a guess");
  // Rows of data closed where they stand would be handed to the page as if they were content.
  for (const text of seen) assert.ok(!text.includes("label:") || text.includes("].map((item) => ("), `the data was a guess without what draws it:\n${text}`);
  assert.equal(first(PAGE, old, typed), PAGE.replace(old, typed), "typed whole, it is the finished file");
});

test("a row of data that holds an element is shown only when the row is whole", () => {
  const file = `const tabs = [\n  { label: "Home", icon: <b>H</b> },\n];\n\nexport default function Page() {\n  return <main>{tabs.map((tab) => <p key={tab.label}>{tab.icon}{tab.label.toUpperCase()}</p>)}</main>;\n}\n`;
  const old = `  { label: "Home", icon: <b>H</b> },`;
  const typed = `  { label: "Home", icon: <b>H</b> },\n  { icon: <b>S</b>, label: "Search" },\n  { icon: <b>P</b>, label: "Profile" },`;
  // The rows of each guess, however the last of them ends: with its comma or before it.
  const rows = new Set(everyGuess(file, old, typed).map((guess) => guess.slice(guess.indexOf("[\n") + 2, guess.indexOf("];")).replace(/,?\n$/, "")));
  // Half a row has no label yet, and the page asks every row for its label.
  assert.deepEqual([...rows], [`  { label: "Home", icon: <b>H</b> }`, `  { label: "Home", icon: <b>H</b> },\n  { icon: <b>S</b>, label: "Search" }`, `  { label: "Home", icon: <b>H</b> },\n  { icon: <b>S</b>, label: "Search" },\n  { icon: <b>P</b>, label: "Profile" }`]);
});

test("something written out to be handed on is never cut short: not what a list is turned into, not what is passed along", () => {
  const old = `      <h1>Welcome</h1>`;
  // Each name turned into a thing with a label and a body: closed early, the things themselves would be the content.
  const turned = `      <h1>Welcome</h1>\n      <Tabs items={names} />\n      {names.map((name) => ({ label: name, body: <section>\n        <h2>{name}</h2>\n      </section> }))}`;
  for (const text of everyGuess(PAGE, old, turned)) assert.ok(!text.includes("label:") || text.includes("</section> }))}"), `half of it was a guess:\n${text}`);
  const passed = `      <h1>Welcome</h1>\n      {table({ head: <b>Name</b>, foot: <i>Total</i>, rows })}`;
  for (const text of everyGuess(PAGE, old, passed)) assert.ok(!text.includes("head:") || text.includes("rows })}"), `half of it was a guess:\n${text}`);
});

const EITHER = `      <h1>Welcome</h1>\n      {full ? (\n        <>\n          <h2>All of it</h2>\n          <p>Every row</p>\n        </>\n      ) : (\n        <div>\n          <p>A short list</p>\n        </div>\n      )}`;

test("of an either-or the half typed so far is shown, with nothing in place of the half not typed yet", () => {
  const first1 = first(PAGE, TITLE, upTo(EITHER, "<h2>All of it</h2>\n"));
  assert.equal(first1, PAGE.replace(TITLE, `${TITLE}\n      {full ? (\n        <>\n          <h2>All of it</h2>\n</>) : null}`), "the first half as far as it is typed, closed");
  const whole1 = first(PAGE, TITLE, upTo(EITHER, "        </>\n"));
  assert.equal(whole1, PAGE.replace(TITLE, `${TITLE}\n      {full ? (\n        <>\n          <h2>All of it</h2>\n          <p>Every row</p>\n        </>) : null}`), "the first half whole");
  const second = first(PAGE, TITLE, upTo(EITHER, "<p>A short list</p>\n"));
  assert.equal(second, PAGE.replace(TITLE, `${upTo(EITHER, "<p>A short list</p>\n")}</div>)}`), "the second half as far as it is typed: both are there now");
  assert.equal(first(PAGE, TITLE, EITHER), PAGE.replace(TITLE, EITHER), "typed whole, it is the finished file");
});

test("an either-or among code is shown the same way, and one inside something written out is not", () => {
  const file = `export default function Page({ full }: { full: boolean }) {\n  const title = "Welcome";\n  return <main>{title}</main>;\n}\n`;
  const old = `  return <main>{title}</main>;`;
  const typed = `  return full ? (\n    <main>\n      <h1>{title}</h1>\n    </main>\n  ) : (\n    <aside>{title}</aside>\n  );`;
  assert.equal(first(file, old, upTo(typed, "<h1>{title}</h1>\n")), file.replace(old, `  return full ? (\n    <main>\n      <h1>{title}</h1>\n</main>) : null\n${old}`), "the old line not reached yet still stands below it");
  // A thing written out whose value is an either-or is still a thing written out: half of it is not it.
  const inside = `  const parts = { head: full ? <h1>{title}</h1> : <h2>{title}</h2>, foot: <p>{title}</p> };\n  return <main>{parts.head}{parts.foot}</main>;`;
  for (const text of everyGuess(file, old, inside)) assert.ok(!text.includes("head:") || text.includes("foot: <p>{title}</p> }"), `half of it was a guess:\n${text}`);
});
