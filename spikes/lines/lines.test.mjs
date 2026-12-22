// Where the page layer says each element was written, checked against where it truly is, on a real
// development server: at the start, after each of several edits the server swaps in, and after a reload.
// Every element must be placed right every time. A line sent to a model with what is pointed at is only
// as good as this.
//
// It needs the blank app's packages (`pnpm install` in spikes/blank-app) and Playwright with a browser;
// where either is missing it is skipped. No pi and no model. The app is worked on in place and put back.
//
//   cd spikes/lines && node --test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Channel } from "../../pi-mode/page.ts";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "blank-app");
const PORT = 3407;

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = !chromium ? "Playwright is not installed" : !existsSync(join(app, "node_modules", "next")) ? "the blank app's packages are not installed" : false;

const pagePath = join(app, "app", "page.tsx");
const rowPath = join(app, "app", "row.tsx");
const notesPath = join(app, "AGENTS.md");
const pageBefore = readFileSync(pagePath, "utf8");
const notesBefore = existsSync(notesPath);

// A component in a file of its own, and a page that draws it beside elements of its own and a list.
const ROW = `export function Row({ label }: { label: string }) {
  return (
    <li data-t="row" className="p-2">
      <span data-t="row-label">{label}</span>
    </li>
  );
}
`;
const page = (client, [extra, above = ""]) => `${client ? '"use client";\n' : ""}import { Row } from "./row";
${above}
const items = ["One", "Two", "Three"];

export default function Page() {
  return (
    <main data-t="main" className="min-h-screen p-8">
      <h1 data-t="title" className="text-2xl">Title</h1>
${extra}      <section data-t="card" className="border p-4">
        <p data-t="text">Some text</p>
        <button data-t="button">Press</button>
      </section>
      <ul data-t="list">
        {items.map((item) => (
          <li data-t="item" key={item}>{item}</li>
        ))}
        <Row label="Last" />
      </ul>
    </main>
  );
}
`;
// What each edit puts above the card, and above the component: lines added, lines added above those, most
// of them taken away, and then lines added above the component itself, which moves its outermost element.
const EDITS = [
  [""],
  [`      <p data-t="new1">New one</p>\n      <p>filler</p>\n      <p>filler</p>\n`],
  [`      <div data-t="new2">\n        <p>a</p>\n        <p>b</p>\n        <p>c</p>\n        <p>d</p>\n      </div>\n      <p data-t="new1">New one</p>\n`],
  [`      <p data-t="new3">Only this</p>\n`],
  [`      <p data-t="new4">Only this</p>\n`, `const one = 1;\nconst two = 2;\nconst three = one + two;\n`],
];

let channel;
let next;
let browser;
let log = "";

before(async () => {
  if (skip) return;
  writeFileSync(rowPath, ROW);
  writeFileSync(pagePath, page(true, EDITS[0]));
  channel = new Channel({ heard: () => {}, pages: () => {} });
  await channel.open();
  next = spawn("pnpm", ["exec", "next", "dev", "-p", String(PORT)], { cwd: app, stdio: ["ignore", "pipe", "pipe"], detached: true });
  next.stdout.on("data", (part) => (log += part));
  next.stderr.on("data", (part) => (log += part));
  for (let waited = 0; waited < 60_000 && !/Ready/.test(log); waited += 250) await new Promise((done) => setTimeout(done, 250));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  channel?.close();
  try {
    if (next) process.kill(-next.pid);
  } catch {
    // Already gone.
  }
  if (skip) return;
  writeFileSync(pagePath, pageBefore);
  rmSync(rowPath, { force: true });
  if (!notesBefore) rmSync(notesPath, { force: true });
});

/** Where each marked element truly is: the file and line its mark is written on. */
function truth() {
  const places = {};
  for (const [name, path] of [["app/page.tsx", pagePath], ["app/row.tsx", rowPath]])
    readFileSync(path, "utf8").split("\n").forEach((line, index) => {
      const mark = /data-t="([^"]+)"/.exec(line);
      if (mark) places[mark[1]] = `${name}:${index + 1}`;
    });
  return places;
}

/** Where the page layer says each marked element is, as "mark at file:line". */
const said = (tab) =>
  tab.evaluate(async () => {
    const all = [];
    for (const element of document.querySelectorAll("[data-t]")) {
      const source = await window.__talkman.sourceOf(element).catch(() => null);
      all.push(`${element.dataset.t} at ${source ? `${String(source.filePath).replace(/^.*\/app\//, "app/")}:${source.lineNumber}` : "nowhere"}`);
    }
    return all;
  });

/** Every marked element on the page is placed where it truly is, within a moment of the page being drawn. */
async function allRight(tab, when) {
  const places = truth();
  const until = Date.now() + 4000;
  let wrong;
  do {
    const now = await said(tab);
    wrong = now.filter((one) => one !== `${one.split(" at ")[0]} at ${places[one.split(" at ")[0]]}`);
    if (!wrong.length && now.length >= Object.keys(places).length) return;
    await tab.waitForTimeout(100);
  } while (Date.now() < until);
  assert.deepEqual(wrong, [], `${when}: these are placed wrong (truly: ${JSON.stringify(places)})`);
}

for (const client of [true, false]) {
  const kind = client ? "a page drawn in the browser" : "a page drawn by the server";
  test(`${kind}: every element is placed right at the start, after each edit, and after a reload`, { skip, timeout: 120_000 }, async () => {
    writeFileSync(pagePath, page(client, EDITS[0]));
    const tab = await browser.newPage();
    try {
      await tab.goto(`http://localhost:${PORT}/`, { waitUntil: "load" });
      await tab.waitForFunction(() => window.__talkman && window.__talkmanSource);
      await tab.waitForFunction(() => !document.querySelector("[data-t^=new]"));
      await allRight(tab, "at the start");
      for (let edit = 1; edit < EDITS.length; edit++) {
        writeFileSync(pagePath, page(client, EDITS[edit]));
        await tab.waitForSelector(`[data-t="new${edit}"]`, { timeout: 20_000 });
        await allRight(tab, `after edit ${edit}`);
      }
      await tab.reload({ waitUntil: "load" });
      await tab.waitForFunction(() => window.__talkman && window.__talkmanSource);
      await allRight(tab, "after a reload");
    } finally {
      await tab.close();
    }
  });
}

// What is pointed at is said with where it is written, and that has to stay true while the page is edited.
test("what is locked is said with its component, its line and which of a list it is, and the line follows an edit above it", { skip, timeout: 120_000 }, async () => {
  writeFileSync(pagePath, page(true, EDITS[0]));
  const tab = await browser.newPage();
  const pointed = async (test) => {
    const until = Date.now() + 5000;
    // Of all that is pointed at, the one asked for: each click locks one more.
    while (Date.now() < until && !channel.pointed.some(test)) await tab.waitForTimeout(50);
    return channel.pointed.find(test) ?? {};
  };
  try {
    await tab.goto(`http://localhost:${PORT}/`, { waitUntil: "load" });
    await tab.waitForFunction(() => window.__talkman && window.__talkmanSource);
    await tab.waitForFunction(() => !document.querySelector("[data-t^=new]"));
    channel.point(true);
    await tab.waitForFunction(() => window.__talkman.state?.tool === "inspect");
    await tab.getByText("Two", { exact: true }).click();
    const { box: _box, ...item } = await pointed((now) => now.tag === "li" && !now.hover);
    assert.deepEqual(item, { tag: "li", text: "Two", component: "Page", file: "app/page.tsx", line: Number(truth().item.split(":")[1]), nth: 2, of: 3 });
    // Lines are added above it: the same element is still locked, and is now said to be further down.
    writeFileSync(pagePath, page(true, EDITS[1]));
    await tab.waitForSelector('[data-t="new1"]', { timeout: 20_000 });
    const after = Number(truth().item.split(":")[1]);
    assert.equal(after, item.line + 3);
    assert.equal((await pointed((now) => now.line === after))?.line, after);
    // An element of a component in a file of its own is said to be in that component and that file.
    await tab.getByText("Last", { exact: true }).click();
    const { box: _other, ...label } = await pointed((now) => now.tag === "span" && !now.hover);
    assert.deepEqual(label, { tag: "span", text: "Last", component: "Row", file: "app/row.tsx", line: 4 });
  } finally {
    channel.point(false);
    await tab.close();
  }
});
