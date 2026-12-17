// The page layer in a Storybook, on Storybook's own development server (React, built by Vite): a story is
// drawn in a frame inside Storybook's page, and the one tag is in `.storybook/preview-head.html`, which
// Storybook puts in the head of that frame. Checked here: the layer is there in the frame, every element is
// placed on its true line at the start and after edits, the key held to point works while the keyboard is
// with Storybook's own page around the frame, an edit is outlined, a story that fails is told to pi, and a
// change is drawn while it is typed.
//
// It needs this folder's packages (`pnpm install` here), Playwright with a browser, and, for the last test,
// pi. Where one is missing, what needs it is skipped. No model: pi is answered by the scripted stand-in.
// The sample is worked on in place and put back.
//
//   cd spikes/storybook && node --test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Channel } from "../../pi-mode/page.ts";
import { piBin, start } from "../../pi-mode/test/rpc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 6017;
const STORY = `http://localhost:${PORT}/?path=/story/board--basic`;

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = !chromium ? "Playwright is not installed" : !existsSync(join(here, "node_modules", "storybook")) ? "the sample's packages are not installed" : false;
const noPi = skip || (existsSync(piBin()) ? false : "pi is not installed");

const boardPath = join(here, "src", "Board.tsx");
const boardBefore = readFileSync(boardPath, "utf8");
/** The sample's component with lines put in above the card, and above the component itself. */
const board = ([extra, above = ""]) => boardBefore.replace(`      <section data-t="card"`, `${extra}      <section data-t="card"`).replace(`const items =`, `${above}const items =`);
// Lines added, lines added above those, most of them taken away, and then lines added above the component
// itself, which moves its outermost element.
const EDITS = [
  [""],
  [`      <p data-t="new1">New one</p>\n      <p>filler</p>\n      <p>filler</p>\n`],
  [`      <div data-t="new2">\n        <p>a</p>\n        <p>b</p>\n        <p>c</p>\n        <p>d</p>\n      </div>\n      <p data-t="new1">New one</p>\n`],
  [`      <p data-t="new3">Only this</p>\n`],
  [`      <p data-t="new4">Only this</p>\n`, `const one = 1;\nconst two = 2;\nconst three = one + two;\n`],
];

let channel;
let server;
let browser;
let log = "";
const heard = [];

before(async () => {
  if (skip) return;
  channel = new Channel({ heard: (said) => heard.push(said), pages: () => {} });
  await channel.open();
  server = spawn("pnpm", ["exec", "storybook", "dev", "-p", String(PORT), "--no-open", "--disable-telemetry"], { cwd: here, stdio: ["ignore", "pipe", "pipe"], detached: true });
  server.stdout.on("data", (part) => (log += part));
  server.stderr.on("data", (part) => (log += part));
  for (let waited = 0; waited < 90_000 && !/Storybook ready/.test(log); waited += 250) await new Promise((done) => setTimeout(done, 250));
  browser = await chromium.launch();
});

beforeEach(() => {
  if (skip) return;
  writeFileSync(boardPath, boardBefore);
  channel.tell({ working: false, file: null, line: null, at: null });
  channel.point(false);
  heard.length = 0;
});

after(async () => {
  await browser?.close();
  channel?.close();
  try {
    if (server) process.kill(-server.pid);
  } catch {
    // Already gone.
  }
  if (!skip) writeFileSync(boardPath, boardBefore);
});

/** Opens Storybook at the sample's story, and gives its page and the frame the story is drawn in, with pi heard from there. */
async function story() {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await tab.goto(STORY, { waitUntil: "load" });
  return { tab, frame: await drawn(tab) };
}

/** The frame the story is drawn in, once the layer is in it and has heard from pi, and the story is drawn. */
async function drawn(tab) {
  let frame;
  for (let waited = 0; waited < 30_000 && !frame; waited += 100) {
    frame = tab.frames().find((one) => one.url().includes("iframe.html"));
    if (!frame) await tab.waitForTimeout(100);
  }
  assert.ok(frame, `Storybook drew no frame for the story:\n${log.slice(-2000)}`);
  await frame.waitForFunction(() => window.__talkman?.state && window.__talkmanSource, null, { timeout: 30_000 });
  await frame.waitForSelector('[data-t="title"]', { timeout: 30_000 });
  return frame;
}

/** Where each marked element truly is: the file and line its mark is written on. */
function truth() {
  const places = {};
  for (const name of ["src/Board.tsx", "src/Row.tsx"])
    readFileSync(join(here, name), "utf8").split("\n").forEach((line, index) => {
      const mark = /data-t="([^"]+)"/.exec(line);
      if (mark) places[mark[1]] = `${name}:${index + 1}`;
    });
  return places;
}

/** Where the page layer says each marked element is, as "mark at file:line". The file must be told with its folder. */
const said = (frame) =>
  frame.evaluate(async () => {
    const all = [];
    for (const element of document.querySelectorAll("[data-t]")) {
      const source = await window.__talkman.sourceOf(element).catch(() => null);
      all.push(`${element.dataset.t} at ${source ? `${String(source.filePath).replace(/^.*\/src\//, "src/")}:${source.lineNumber}` : "nowhere"}`);
    }
    return all;
  });

/** Every marked element in the story is placed where it truly is, within a moment of being drawn. */
async function allRight(frame, when) {
  const places = truth();
  const until = Date.now() + 4000;
  let wrong;
  do {
    const now = await said(frame);
    wrong = now.filter((one) => one !== `${one.split(" at ")[0]} at ${places[one.split(" at ")[0]]}`);
    if (!wrong.length && now.length >= Object.keys(places).length) return;
    await frame.waitForTimeout(100);
  } while (Date.now() < until);
  assert.deepEqual(wrong, [], `${when}: these are placed wrong (truly: ${JSON.stringify(places)})`);
}

async function heardOf(test, ms = 5000) {
  const until = Date.now() + ms;
  while (!heard.some(test) && Date.now() < until) await new Promise((done) => setTimeout(done, 25));
  return heard.find(test);
}

test("the tag in preview-head.html puts the layer in the story's frame: it says hello from there, and shows what pi is doing", { skip, timeout: 120_000 }, async () => {
  const { tab, frame } = await story();
  try {
    const hello = await heardOf((one) => one.type === "hello");
    assert.match(String(hello?.url), /iframe\.html/);
    assert.equal(await tab.evaluate(() => typeof window.__talkman), "undefined", "Storybook's own page around the story is left alone");
    // The toolbar is in the frame, where it can be seen, and its light says what pi is doing.
    channel.tell({ working: true });
    await frame.waitForFunction(() => window.__talkman.state?.working === true);
    const toolbar = await frame.evaluate(() => {
      const bar = document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar");
      const box = bar.getBoundingClientRect();
      return { there: bar.classList.contains("there"), inside: box.width > 0 && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight, light: bar.querySelector(".light")?.dataset.state };
    });
    assert.ok(toolbar.there && toolbar.inside, JSON.stringify(toolbar));
    assert.equal(toolbar.light, "working");
  } finally {
    await tab.close();
  }
});

test("every element of a story is placed right at the start, after each edit, and after a reload", { skip, timeout: 180_000 }, async () => {
  const { tab, frame } = await story();
  try {
    await allRight(frame, "at the start");
    for (let edit = 1; edit < EDITS.length; edit++) {
      writeFileSync(boardPath, board(EDITS[edit]));
      await frame.waitForSelector(`[data-t="new${edit}"]`, { timeout: 20_000 });
      await allRight(frame, `after edit ${edit}`);
    }
    await tab.reload({ waitUntil: "load" });
    const again = await drawn(tab);
    await again.waitForSelector('[data-t="new4"]', { timeout: 30_000 });
    await allRight(again, "after a reload");
  } finally {
    await tab.close();
  }
});

test("the lines being edited are outlined in the story", { skip, timeout: 120_000 }, async () => {
  const { tab, frame } = await story();
  try {
    const line = Number(truth().card.split(":")[1]);
    channel.tell({ working: true, file: "src/Board.tsx", at: { path: boardPath, lines: [[line, line]], written: false } });
    await frame.waitForFunction(() => {
      const mark = document.querySelector("talkman-overlay").shadowRoot.querySelector(".mark:not(.out)");
      if (!mark) return false;
      const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join();
      return round(mark.getBoundingClientRect()) === round(document.querySelector('[data-t="card"]').getBoundingClientRect());
    }, null, { timeout: 10_000 });
    assert.equal(await frame.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".mark:not(.out)").length), 1);
  } finally {
    await tab.close();
  }
});

test("the key held while the keyboard is with Storybook's own page points at what is under the pointer in the story, and a click there locks it", { skip, timeout: 120_000 }, async () => {
  const { tab, frame } = await story();
  try {
    // The keyboard is with Storybook's page, as it is when a story was picked from the list beside it.
    await tab.evaluate(() => window.focus());
    assert.equal(await frame.evaluate(() => document.hasFocus()), false);
    const box = await frame.locator('[data-t="button"]').boundingBox();
    await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tab.keyboard.down("AltLeft");
    await frame.waitForFunction(() => window.__talkman.state?.pointing === true, null, { timeout: 5000 });
    const over = await heardOf((one) => one.type === "pointed" && one.all?.[0]?.tag === "button");
    const { box: _box, ...record } = over?.all?.[0] ?? {};
    assert.deepEqual({ ...record, file: String(record.file).replace(/^.*\/src\//, "src/") }, { tag: "button", text: "Press", component: "Board", file: "src/Board.tsx", line: Number(truth().button.split(":")[1]), hover: true });
    // A click in the story takes the keyboard into the frame: the key is still held, and pointing stays on.
    heard.length = 0;
    await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const lock = await heardOf((one) => one.type === "pointed" && one.all?.[0]?.tag === "button" && !one.all[0].hover);
    assert.ok(lock, "the click locked the button");
    await tab.waitForTimeout(300);
    assert.equal(channel.pointing, true);
    await tab.keyboard.up("AltLeft");
    await frame.waitForFunction(() => !window.__talkman.state?.pointing, null, { timeout: 5000 });
    assert.equal(channel.pointing, false);
  } finally {
    await tab.keyboard.up("AltLeft").catch(() => {});
    await tab.close();
  }
});

test("a story that fails to draw is told to pi as a page showing an error, and no longer when it draws again", { skip, timeout: 120_000 }, async () => {
  const { tab, frame } = await story();
  try {
    assert.equal(heard.find((one) => one.type === "hello")?.failing ?? false, false);
    writeFileSync(boardPath, boardBefore.replace(`<p data-t="text">Some text</p>`, `<p data-t="text">{(undefined as any).nothing}</p>`));
    assert.ok(await heardOf((one) => one.type === "page" && one.failing === true, 15_000), "the failing story was told");
    heard.length = 0;
    writeFileSync(boardPath, boardBefore);
    assert.ok(await heardOf((one) => one.type === "page" && one.failing === false, 15_000), "the story drawing again was told");
    await frame.waitForSelector('[data-t="text"]');
  } finally {
    await tab.close();
  }
});

// The last test: pi itself, with the mode on, has the channel. The test's own channel gives up the port for it.
test("a change is drawn in the story while it is typed, a piece at a time, and the story is never loaded afresh", { skip: noPi, timeout: 180_000 }, async () => {
  channel.close();
  const OLD = `        <button data-t="button">Press</button>`;
  const NEW = `${OLD}\n        <div data-t="more" style={{ display: "flex", gap: 8 }}>\n${["Save", "Share", "Print", "Copy", "Move", "Close"].map((word) => `          <button data-t="more-${word}">${word} it now</button>`).join("\n")}\n        </div>`;
  const pi = await start({
    cwd: here,
    script: [{ says: "more buttons", then: [{ edit: { path: "src/Board.tsx", oldText: OLD, newText: NEW } }, { text: "" }] }],
    args: ["--talkman"],
    typing: 30,
    delay: 300,
    wait: 60_000,
    env: { TALKMAN_PAGE_PORT: "3418", TALKMAN_STREAM: undefined },
  });
  let tab;
  try {
    // pi takes a moment to answer on the channel's port, and a page loaded before it does has no script to bring in.
    for (let waited = 0; waited < 20_000 && !(await fetch("http://127.0.0.1:3418/keys").then((answer) => answer.ok, () => false)); waited += 100) await new Promise((done) => setTimeout(done, 100));
    const opened = await story();
    tab = opened.tab;
    const frame = opened.frame;
    // What the frame says to pi and how many of the new buttons it shows are kept in the frame itself: a
    // frame loaded afresh would have lost them.
    await frame.evaluate(() => {
      window.__seen = { said: [], early: [], outlined: 0 };
      const say = window.fetch;
      window.fetch = (to, how) => {
        if (String(to).endsWith("/say")) window.__seen.said.push(JSON.parse(how.body));
        return say(to, how);
      };
      setInterval(() => {
        const state = window.__talkman.state;
        const shown = document.querySelectorAll('[data-t^="more-"]').length;
        if (state?.at?.early) {
          if (!window.__seen.early.includes(shown)) window.__seen.early.push(shown);
          window.__seen.outlined = Math.max(window.__seen.outlined, document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".mark:not(.out)").length);
        }
      }, 20);
    });
    await pi.prompt("more buttons");
    await frame.waitForFunction(() => document.querySelectorAll('[data-t^="more-"]').length === 6, null, { timeout: 20_000 });
    const seen = await frame.evaluate(() => window.__seen);
    assert.ok(seen, "the story's frame was not loaded afresh");
    const drawn = seen.said.filter((one) => one.type === "drawn");
    assert.ok(drawn.length >= 2, `the frame said it drew ${drawn.length} pieces`);
    assert.deepEqual(seen.said.filter((one) => one.type === "error"), []);
    assert.ok(seen.early.some((shown) => shown >= 1 && shown < 6), `some of the buttons, not all, showed at a time before the edit was made: ${seen.early}`);
    assert.ok(seen.outlined >= 1, "what was being changed was outlined meanwhile");
    assert.equal(readFileSync(boardPath, "utf8"), boardBefore.replace(OLD, NEW));
  } finally {
    await tab?.close();
    await pi.stop();
  }
});
