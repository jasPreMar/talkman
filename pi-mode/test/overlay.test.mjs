// The script the page brings in, run in a real browser against the channel by itself: no pi and no model.
// It needs Playwright with a browser, which this folder does not bring; where there is none, it is skipped.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { Channel, PORT, tag } from "../page.ts";
import { freePort } from "./listen.mjs";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = chromium ? false : "Playwright is not installed";

let browser;
let app;
let channel;
let port;
const heard = [];
/** The patterns pi has to list, or null when it has none to. */
let patternsNow = null;
/** What the app's own server was asked about places in built code. */
const asked = [];

before(async () => {
  if (skip) return;
  channel = new Channel({ heard: (said) => heard.push(said), pages: () => {}, patterns: () => patternsNow });
  port = await channel.open(0);
  // Any app's page, with the one tag in it.
  app = createServer(async (request, response) => {
    // A development server that turns places in built code back into lines, as Next.js does: here a line
    // of built code is a hundred more than the line of the file, and only files in its build folder are known.
    if (request.method === "POST" && request.url === "/__nextjs_original-stack-frames") {
      let raw = "";
      for await (const part of request) raw += part;
      asked.push(JSON.parse(raw));
      const answer = asked.at(-1).frames.map((frame) => {
        const known = /^file:\/\/\/work\/app\/\.next\/dev\/(server|static)\/chunks\//.test(frame.file);
        return { status: "fulfilled", value: { originalStackFrame: known ? { file: "src/page.jsx", line1: frame.line1 - 100, column1: 1, ignored: false } : { file: frame.file, line1: frame.line1, column1: frame.column1, ignored: false } } };
      });
      response.writeHead(200, { "Content-Type": "application/json" });
      return response.end(JSON.stringify(answer));
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    // A page with the tag as an app carries it, asking at the port named.
    const asks = /^\/tag\/(\d+)$/.exec(request.url ?? "");
    if (asks) return response.end(`<!doctype html><html><head>${tag(Number(asks[1]), 100)}</head><body><h1>Welcome</h1></body></html>`);
    const body = request.url === "/marks" ? MARKS : request.url === "/card" ? CARD : request.url === "/spaces" ? SPACES : "<h1>Welcome</h1>";
    response.end(`<!doctype html><html><head><script src="http://127.0.0.1:${port}/talkman.js" async></script></head><body>${body}</body></html>`);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  browser = await chromium.launch();
  const open = browser.newPage.bind(browser);
  browser.newPage = async (...how) => {
    const page = await open(...how);
    const ask = page.evaluate.bind(page);
    page.evaluate = async (...what) => painted(await ask(...what));
    return page;
  };
});

// Each test starts with pi at rest and nothing heard.
beforeEach(() => {
  channel?.tell({ working: false, file: null, line: null, at: null, redo: undefined, reset: undefined, hearing: undefined, computer: undefined, model: undefined, patterns: undefined, dials: undefined, dialsWhy: undefined, dialSet: undefined });
  channel?.setTool("point");
  channel?.record(false);
  channel?.setKeys([["AltLeft"]]);
  heard.length = 0;
  patternsNow = null;
});

// The overlay writes its colours as oklch(), and a browser reads them back as written. These tests name each
// colour as it is painted, in the rgb() a browser gives for sRGB, so what a page answers is turned to that first.
/** An oklch() colour as the rgb() or rgba() that is painted for it. */
function paintedOne(l, c, h, alpha) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const cone = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const linear = [
    4.0767416621 * cone[0] - 3.3077115913 * cone[1] + 0.2309699292 * cone[2],
    -1.2684380046 * cone[0] + 2.6097574011 * cone[1] - 0.3413193965 * cone[2],
    -0.0041960863 * cone[0] - 0.7034186147 * cone[1] + 1.707614701 * cone[2],
  ];
  const rgb = linear.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))));
  return alpha === undefined ? `rgb(${rgb.join(", ")})` : `rgba(${rgb.join(", ")}, ${Number(alpha)})`;
}
/** Anything a page answered, with each oklch() in it as it is painted. */
function painted(value) {
  if (typeof value === "string") return value.replace(/oklch\(([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/g, (_, l, c, h, alpha) => paintedOne(Number(l), Number(c), Number(h), alpha));
  if (Array.isArray(value)) return value.map(painted);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, painted(one)]));
  return value;
}

after(async () => {
  await browser?.close();
  channel?.close();
  app?.close();
});

// A page whose elements say where they were written, as a framework would be asked: file and line.
const MARKS = `
  <main data-at="/work/app/src/page.jsx:3" style="padding:20px">
    <h1 data-at="/work/app/src/page.jsx:4" style="width:300px">Welcome</h1>
    <section data-at="/work/app/src/page.jsx:6" style="width:400px">Part <p data-at="/work/app/src/page.jsx:7" style="width:200px">Words</p></section>
    <button data-at="/work/app/src/button.jsx:2">One</button>
    <button data-at="/work/app/src/button.jsx:2">Two</button>
    <em data-at="/work/app/other/src/page.jsx:4">Elsewhere</em>
  </main>`;

// A page with one card that has a margin, a border, padding and rounded corners, and words inside it.
const CARD = `
  <div data-at="/work/app/src/card.jsx:2" style="padding:60px;background:#eee">
    <div id="card" data-at="/work/app/src/card.jsx:3" style="margin:16px;width:260px;height:120px;border:2px solid #999;border-radius:16px;padding:24px 20px;background:#fff">
      <p data-at="/work/app/src/card.jsx:4" style="margin:0">Grace Hopper</p>
    </div>
  </div>`;

// A page of things laid out in a row, in a column and in a grid, with the space between them set as a gap, as
// what is left over shared out, and as one thing pushed away from the rest.
const box = (more = "") => `<i style="display:block;width:60px;height:40px;background:#999;${more}"></i>`;
const SPACES = `
  <div style="padding:40px">
    <div id="row" style="display:flex;gap:16px;width:400px;padding:10px;background:#eee">${box()}${box()}${box()}</div>
    <div id="column" style="display:flex;flex-direction:column;gap:12px;width:400px;margin-top:20px;background:#eee">${box()}${box()}</div>
    <div id="between" style="display:flex;justify-content:space-between;width:400px;margin-top:20px;background:#eee">${box()}${box()}${box()}</div>
    <div id="pushed" style="display:flex;width:400px;margin-top:20px;background:#eee">${box()}${box("margin-left:auto")}</div>
    <div id="grid" style="display:grid;grid-template-columns:60px 60px;gap:8px 24px;width:400px;margin-top:20px;background:#eee">${box("height:40px")}${box("height:20px")}${box()}${box()}</div>
    <div id="touching" style="display:flex;width:400px;margin-top:20px;background:#eee">${box()}${box()}</div>
  </div>`;

/** Opens the page of marked elements, with the place of each read from the page itself. */
async function marksPage() {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/marks`);
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(() => {
    window.__talkman.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  return page;
}

/** What is outlined: for each outline, the text of the element it lies exactly over. */
const outlined = (page) =>
  page.evaluate(() => {
    const marks = [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".mark:not(.out)")];
    const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join();
    return marks.map((mark) => [...document.querySelectorAll("[data-at]")].find((element) => round(element.getBoundingClientRect()) === round(mark.getBoundingClientRect()))?.firstChild.textContent.trim() ?? "?").sort();
  });

/** Waits for the outlines to be these. */
async function outlines(page, expected) {
  const until = Date.now() + 5000;
  let now;
  do {
    now = await outlined(page);
    if (JSON.stringify(now) === JSON.stringify(expected)) return;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.deepEqual(now, expected);
}

const at = (file, lines, written = false) => ({ working: true, file, at: { path: `/work/app/${file}`, lines, written } });

test("the element on the lines being edited is outlined, and the outline goes when the run is over", { skip }, async () => {
  const page = await marksPage();
  assert.deepEqual(await outlined(page), []);
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  channel.tell({ working: false, file: null, at: null, line: "Changed src/page.jsx." });
  await outlines(page, []);
  // Nothing of the page's own was touched.
  assert.equal(await page.evaluate(() => document.querySelectorAll("body *:not(talkman-overlay)").length), 7);
  await page.close();
});

test("every element drawn from the lines is outlined, and one inside another outlined is not", { skip }, async () => {
  const page = await marksPage();
  channel.tell(at("src/button.jsx", [[2, 2]]));
  await outlines(page, ["One", "Two"]);
  channel.tell(at("src/page.jsx", [[6, 7]]));
  await outlines(page, ["Part"]);
  await page.close();
});

test("lines that start no element show the element they are inside of", { skip }, async () => {
  const page = await marksPage();
  channel.tell(at("src/page.jsx", [[5, 5]]));
  await outlines(page, ["Welcome"]);
  channel.tell(at("src/page.jsx", [[1, 2]]));
  await outlines(page, []);
  await page.close();
});

test("an element that fills the page, or runs past its edge, is outlined just inside the edge, where it can be seen", { skip }, async () => {
  const page = await marksPage();
  await page.setViewportSize({ width: 800, height: 600 });
  await page.evaluate(() => Object.assign(document.querySelector("main").style, { position: "absolute", left: "0", top: "0", width: "100vw", height: "300vh", padding: "0" }));
  channel.tell(at("src/page.jsx", [[3, 3]]));
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".mark:not(.out)"));
  await page.waitForTimeout(100);
  const box = await page.evaluate(() => {
    const rect = document.querySelector("talkman-overlay").shadowRoot.querySelector(".mark:not(.out)").getBoundingClientRect();
    return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  });
  assert.ok(box.left >= 4 && box.top >= 4 && box.right <= 796 && box.bottom <= 596, JSON.stringify(box));
  assert.ok(box.right - box.left > 700 && box.bottom - box.top > 500, JSON.stringify(box));
  await page.close();
});

test("an edit to a file that draws nothing on the page outlines nothing", { skip }, async () => {
  const page = await marksPage();
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  channel.tell(at("src/styles.css", [[1, 9]]));
  await outlines(page, []);
  await page.close();
});

test("lines of a file already written are shown once the page has drawn them", { skip }, async () => {
  const page = await marksPage();
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  // The file now has a new element on line 5. Until the page draws it, the outline stays where it was.
  channel.tell(at("src/page.jsx", [[5, 5]], true));
  await page.waitForTimeout(150);
  assert.deepEqual(await outlined(page), ["Welcome"]);
  await page.evaluate(() => document.querySelector("h1").insertAdjacentHTML("afterend", '<h2 data-at="/work/app/src/page.jsx:5" style="width:250px">New</h2>'));
  await outlines(page, ["New"]);
  // Once the change is seen drawn, the outline goes almost at once, without waiting for pi to finish.
  const shown = Date.now();
  await outlines(page, []);
  assert.ok(Date.now() - shown < 800, `${Date.now() - shown} ms`);
  await page.close();
});

test("elements React drew are found by where React says they were written, asked of the app's own server", { skip }, async () => {
  const page = await browser.newPage();
  const origin = `http://localhost:${app.address().port}`;
  await page.goto(`${origin}/marks`);
  await page.waitForFunction(() => window.__talkman?.state);
  // What React keeps on an element while developing: the stack of where it was written, in built code.
  // The outermost element was drawn by the server, the heading by code sent to the browser, the paragraph
  // by code swapped in after an edit.
  await page.evaluate((origin) => {
    const drawn = (element, name, place) => {
      element.__reactFiber$test = { tag: 5, stateNode: element, _debugStack: { stack: `Error: react-stack-top-frame\n    at exports.jsxDEV (${origin}/_next/static/chunks/react.js:893:33)\n    at ${name} (${place})\n    at Object.react_stack_bottom_frame (${origin}/_next/static/chunks/react-dom.js:15013:24)` } };
    };
    drawn(document.documentElement, "Layout", "about://React/Server/file:///work/app/.next/dev/server/chunks/ssr/root.js?3:103:7");
    drawn(document.querySelector("h1"), "Page", `${origin}/_next/static/chunks/page.js:104:378`);
    drawn(document.querySelector("p"), "Page", `${origin}/_next/static/chunks/page.js?id=%255Bproject%255D/src/page.jsx+(ecmascript):107:20`);
  }, origin);
  asked.length = 0;
  channel.tell({ working: true, file: "src/page.jsx", at: { path: "/work/app/src/page.jsx", lines: [[4, 4]], written: false } });
  await outlines(page, ["Welcome"]);
  channel.tell({ working: true, file: "src/page.jsx", at: { path: "/work/app/src/page.jsx", lines: [[7, 7]], written: false } });
  await outlines(page, ["Words"]);
  const files = asked.flatMap((body) => body.frames.map((frame) => frame.file));
  assert.ok(files.includes("file:///work/app/.next/dev/static/chunks/page.js"), files.join("\n"));
  assert.ok(files.includes("file:///work/app/.next/dev/static/chunks/page.js?id=%255Bproject%255D/src/page.jsx+(ecmascript)"), files.join("\n"));
  await page.close();
});

/** A change being drawn a piece at a time: the lines of what is drawn so far. */
const drawing = (file, lines) => ({ working: true, file, at: { path: `/work/app/${file}`, lines, written: false, early: true } });

test("while a change is drawn a piece at a time the outlines stay on what they are on, and the page is not gone over again", { skip }, async () => {
  const page = await marksPage();
  // How often the page is asked where an element was written: each going over asks of every element.
  await page.evaluate(() => {
    const ask = window.__talkman.sourceOf;
    window.asks = 0;
    window.__talkman.sourceOf = (element) => {
      window.asks += 1;
      return ask(element);
    };
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  const asks = await page.evaluate(() => window.asks);
  // A piece is written, and then drawn: a new element on line 5, and what was on line 6 is now on line 7.
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__talkman.state.at.early);
  await page.evaluate(() => {
    document.querySelector("h1").insertAdjacentHTML("afterend", '<h2 data-at="/work/app/src/page.jsx:5" style="width:250px">New</h2>');
    document.querySelector("section").setAttribute("data-at", "/work/app/src/page.jsx:7");
  });
  await page.waitForTimeout(300);
  assert.deepEqual(await outlined(page), ["Welcome"]);
  assert.equal(await page.evaluate(() => window.asks), asks, "the page was gone over while a piece was being drawn");
  // The edit is made: now the lines that changed are looked for, and shown as written.
  channel.tell(at("src/page.jsx", [[5, 5]], true));
  await outlines(page, ["New"]);
  await page.close();
});

test("a going over begun before the first piece is drawn still counts: its outlines are of the page as it was", { skip }, async () => {
  const page = await marksPage();
  // The app's server is slow to say where the elements are from.
  await page.evaluate(() => {
    const ask = window.__talkman.sourceOf;
    window.__talkman.sourceOf = async (element) => {
      await new Promise((done) => setTimeout(done, 250));
      return ask(element);
    };
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await page.waitForTimeout(60);
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await outlines(page, ["Welcome"]);
  await page.close();
});

test("a going over begun before the edit was made no longer counts once it is made", { skip }, async () => {
  const page = await marksPage();
  await page.evaluate(() => {
    const ask = window.__talkman.sourceOf;
    window.__talkman.sourceOf = async (element) => {
      await new Promise((done) => setTimeout(done, 250));
      return ask(element);
    };
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await page.waitForTimeout(60);
  channel.tell(at("src/page.jsx", [[6, 6]], true));
  // The going over that was under way ends now, with the lines as they were before the edit.
  await page.waitForTimeout(350);
  assert.deepEqual(await outlined(page), []);
  await outlines(page, ["Part"]);
  await page.close();
});

/** What pi has heard of this kind, after waiting a little for it. */
async function heardOf(type, ms = 500) {
  const until = Date.now() + ms;
  while (!heard.some((said) => said.type === type) && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
  return heard.filter((said) => said.type === type);
}

/** Opens the plain page, with pi already heard from. */
async function plainPage() {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/`);
  await page.waitForFunction(() => window.__talkman?.state);
  return page;
}
const early = (page) => page.waitForFunction(() => window.__talkman.state.at?.early);

test("an error on the page while a change is drawn a piece at a time is told to pi", { skip }, async () => {
  const page = await plainPage();
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await early(page);
  await page.evaluate(() => void setTimeout(() => {
    throw new Error("Cannot read properties of undefined");
  }));
  const told = await heardOf("error");
  assert.equal(told.length, 1);
  assert.match(told[0].message, /Cannot read properties of undefined/);
  await page.close();
});

test("so is a promise that fails with no one to catch it", { skip }, async () => {
  const page = await plainPage();
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await early(page);
  await page.evaluate(() => void Promise.reject(new Error("The list could not be loaded")));
  assert.match((await heardOf("error"))[0]?.message ?? "", /The list could not be loaded/);
  await page.close();
});

test("an error when no change is being drawn a piece at a time is the app's own, and is not told", { skip }, async () => {
  const page = await plainPage();
  const fail = () => page.evaluate(() => void setTimeout(() => {
    throw new Error("Something of the app's own");
  }));
  await fail();
  // Nor while pi only says where an edit will be, or where one was made.
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await page.waitForFunction(() => window.__talkman.state.at);
  await fail();
  channel.tell(at("src/page.jsx", [[4, 5]], true));
  await page.waitForFunction(() => window.__talkman.state.at.written);
  await fail();
  assert.deepEqual(await heardOf("error", 300), []);
  await page.close();
});

test("the development server's error dialog coming up while a change is drawn a piece at a time is told to pi", { skip }, async () => {
  const page = await plainPage();
  // As Next.js shows an error: a dialog inside an element of its own.
  await page.evaluate(() => document.body.appendChild(document.createElement("nextjs-portal")).attachShadow({ mode: "open" }));
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await early(page);
  await page.waitForTimeout(250);
  assert.deepEqual(await heardOf("error", 0), [], "nothing is wrong yet");
  await page.evaluate(() => document.querySelector("nextjs-portal").shadowRoot.appendChild(document.createElement("div")).setAttribute("data-nextjs-dialog", ""));
  assert.equal((await heardOf("error")).length, 1);
  // It is told once, not for as long as the dialog is up.
  await page.waitForTimeout(350);
  assert.equal((await heardOf("error", 0)).length, 1);
  await page.close();
});

test("so is the one Vite shows", { skip }, async () => {
  const page = await plainPage();
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await early(page);
  await page.evaluate(() => void document.body.appendChild(document.createElement("vite-error-overlay")));
  assert.equal((await heardOf("error")).length, 1);
  await page.close();
});

test("a dialog that was already up when the change began to be drawn is not this change's doing, and is not told", { skip }, async () => {
  const page = await plainPage();
  await page.evaluate(() => document.body.appendChild(document.createElement("nextjs-portal")).attachShadow({ mode: "open" }).appendChild(document.createElement("div")).setAttribute("data-nextjs-dialog", ""));
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await early(page);
  assert.deepEqual(await heardOf("error", 400), []);
  await page.close();
});

/** A piece of a change being drawn, as pi numbers them. */
const piece = (number) => ({ working: true, file: "src/page.jsx", at: { path: "/work/app/src/page.jsx", lines: [[4, 5]], written: false, early: true, piece: number } });
const pieceShown = (page, number) => page.waitForFunction((n) => window.__talkman.state.at?.piece === n, number);
/** The page draws something, as a development server has it do when a file changes. */
const draws = (page, words = "New") => page.evaluate((text) => void document.body.appendChild(document.createElement("p")).append(text), words);

test("the page says it drew a piece once it has changed after the piece came, and nothing failed", { skip }, async () => {
  const page = await plainPage();
  channel.tell(piece(3));
  await pieceShown(page, 3);
  assert.deepEqual(await heardOf("drawn", 250), [], "nothing has changed on the page yet");
  await draws(page);
  const said = await heardOf("drawn");
  assert.deepEqual(said.map((one) => one.piece), [3]);
  // It is said once for a piece, however much the page goes on changing.
  await draws(page, "More");
  await page.waitForTimeout(200);
  assert.equal((await heardOf("drawn", 0)).length, 1);
  // The next piece is said when the page has changed after that one came.
  channel.tell(piece(4));
  await pieceShown(page, 4);
  await page.waitForTimeout(150);
  assert.equal((await heardOf("drawn", 0)).length, 1, "the fourth has not been drawn yet");
  await draws(page, "Still more");
  assert.deepEqual(await eventuallyDrawn(2), [3, 4]);
  await page.close();
});

/** The pieces said to be drawn, once there are `count` of them or time is up. */
async function eventuallyDrawn(count, ms = 1000) {
  const until = Date.now() + ms;
  while (heard.filter((one) => one.type === "drawn").length < count && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
  return heard.filter((one) => one.type === "drawn").map((one) => one.piece);
}

test("a piece the page fails on is not said to be drawn", { skip }, async () => {
  const page = await plainPage();
  channel.tell(piece(5));
  await pieceShown(page, 5);
  // As a page fails while drawing: what it showed is taken away, and the error is given out, in one go.
  await page.evaluate(() => {
    document.body.appendChild(document.createElement("p")).append("This page could not load");
    window.reportError(new Error("Objects are not valid as a React child"));
  });
  assert.equal((await heardOf("error")).length, 1);
  await page.waitForTimeout(300);
  assert.deepEqual(await heardOf("drawn", 0), []);
  await page.close();
});

test("nor one that brings up the development server's error dialog, even where no error is given out", { skip }, async () => {
  const page = await plainPage();
  await page.evaluate(() => document.body.appendChild(document.createElement("nextjs-portal")).attachShadow({ mode: "open" }));
  await page.waitForTimeout(150);
  // More than once: the dialog is also looked for every so often, and that alone may find it in time.
  for (const number of [6, 7, 8]) {
    channel.tell(piece(number));
    await pieceShown(page, number);
    // The page changes, and the dialog comes up a moment after.
    await page.evaluate(() => {
      document.body.appendChild(document.createElement("p")).append("This page could not load");
      setTimeout(() => document.querySelector("nextjs-portal").shadowRoot.appendChild(document.createElement("div")).setAttribute("data-nextjs-dialog", ""), 40);
    });
    await eventually(() => heard.filter((said) => said.type === "error").length === number - 5);
    await page.waitForTimeout(200);
    assert.deepEqual(await heardOf("drawn", 0), []);
    await page.evaluate(() => document.querySelector("nextjs-portal").shadowRoot.replaceChildren());
    await eventually(() => heard.findLast((said) => said.type === "page")?.failing === false);
  }
  assert.equal((await heardOf("error", 0)).length, 3);
  await page.close();
});

test("what changes outside the page's body is not the page drawing, nor is anything when no piece is being drawn", { skip }, async () => {
  const page = await plainPage();
  channel.tell(piece(7));
  await pieceShown(page, 7);
  // A style sheet arrives before what it is for, and this script's own toolbar is not the page.
  await page.evaluate(() => void document.head.appendChild(document.createElement("style")).append("p { color: red }"));
  channel.tell({ line: "Changed the page" });
  await page.waitForTimeout(300);
  assert.deepEqual(await heardOf("drawn", 0), []);
  // An edit that is only pointed at, or made, is no piece.
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await page.waitForFunction(() => window.__talkman.state.at && !window.__talkman.state.at.early);
  await draws(page);
  await page.waitForTimeout(300);
  assert.deepEqual(await heardOf("drawn", 0), []);
  await page.close();
});

test("the page says when the development server comes to show an error, and when it no longer does", { skip }, async () => {
  const page = await plainPage();
  assert.equal((await heardOf("hello"))[0]?.failing, false, "none when it said hello");
  // No change is being drawn: this is the app's own, and no error is told. But pi is to know it is there.
  await page.evaluate(() => document.body.appendChild(document.createElement("nextjs-portal")).attachShadow({ mode: "open" }).appendChild(document.createElement("div")).setAttribute("data-nextjs-dialog", ""));
  assert.deepEqual((await heardOf("page")).map((said) => said.failing), [true]);
  await page.evaluate(() => document.querySelector("nextjs-portal").remove());
  await eventually(() => heard.filter((said) => said.type === "page").length === 2);
  assert.deepEqual(heard.filter((said) => said.type === "page").map((said) => said.failing), [true, false]);
  assert.deepEqual(await heardOf("error", 0), []);
  await page.close();
});

test("a page loaded while the development server shows an error says so with its hello", { skip }, async () => {
  const page = await browser.newPage();
  // The dialog is there before the script is.
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => document.body.appendChild(document.createElement("vite-error-overlay"))));
  await page.goto(`http://localhost:${app.address().port}/`);
  await page.waitForFunction(() => window.__talkman?.state);
  await eventually(() => heard.some((said) => said.type === "hello"));
  assert.equal(heard.find((said) => said.type === "hello").failing, true);
  await page.close();
});

/** Waits until something is so, or time is up. */
async function eventually(test, ms = 2000) {
  const until = Date.now() + ms;
  while (!test() && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
  return test();
}

/**
 * How pi stands, as the toolbar's light shows it: the light's state and the words its tip holds, or null when
 * the toolbar is not there. There is no badge of its own any more.
 */
const badge = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay")?.shadowRoot;
    const bar = root?.querySelector(".toolbar");
    if (!bar || getComputedStyle(bar).display === "none") return null;
    return { state: bar.querySelector(".light").dataset.state, words: bar.querySelector(".tip").textContent.trim() };
  });

test("a page with the tag says hello, shows what pi is doing as it changes, and shows nothing when pi is gone", { skip }, async () => {
  const page = await browser.newPage();
  const address = `http://localhost:${app.address().port}/`;
  await page.goto(address);
  await page.waitForFunction(() => window.__talkman?.state);
  assert.deepEqual(await badge(page), { state: "idle", words: "Talkman" });
  // No badge in a corner: the toolbar's light is where it is shown.
  assert.equal(await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".badge")), null);
  await page.waitForTimeout(100);
  assert.deepEqual(heard, [{ type: "hello", url: address, failing: false }]);

  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state.working);
  assert.deepEqual(await badge(page), { state: "working", words: "Working" });

  channel.tell({ working: false, line: "Changed src/page.jsx." });
  await page.waitForFunction(() => !window.__talkman.state.working);
  assert.deepEqual(await badge(page), { state: "done", words: "Changed src/page.jsx." });

  // Anything else on the page can follow the same state, and speak.
  assert.equal(await page.evaluate(() => new Promise((done) => window.__talkman.follow((state) => done(state.line)))), "Changed src/page.jsx.");
  assert.equal(await page.evaluate(() => window.__talkman.say("ask", { text: "make it blue" })), true);
  assert.deepEqual(heard.at(-1), { type: "ask", text: "make it blue" });
  // What it says is checked where it arrives: a kind pi does not know is refused.
  assert.equal(await page.evaluate(() => window.__talkman.say("nonsense")), false);
  assert.deepEqual(heard.at(-1), { type: "ask", text: "make it blue" });

  // The page's own content is as it was.
  assert.equal(await page.textContent("body"), "Welcome");

  channel.close();
  await page.waitForFunction(() => window.__talkman.state === null);
  assert.equal(await badge(page), null);

  // pi comes back, as after a reload: the page finds it again by itself.
  await channel.open(port);
  await page.waitForFunction(() => window.__talkman.state, null, { timeout: 15_000 });
  assert.deepEqual(await badge(page), { state: "done", words: "Changed src/page.jsx." });
  await page.close();
});

// Pointing. Nothing of it shows until it is switched on; the switch is the channel's.

/** The page of marked elements with pointing as told, counting the clicks that reach the page's own code. */
async function pointingPage(on = true) {
  const page = await marksPage();
  await page.evaluate(() => {
    window.clicks = 0;
    document.addEventListener("click", () => (window.clicks += 1));
  });
  channel.point(on);
  await page.waitForFunction((on) => (window.__talkman.state?.tool === "inspect") === on, on);
  return page;
}
/** The middle of the element with these words. */
async function middle(page, words) {
  const box = await page.getByText(words, { exact: true }).boundingBox();
  return [box.x + box.width / 2, box.y + box.height / 2];
}
/** What the box of pointing lies exactly over, by its first words, with the label's words; null when no box shows. */
const boxed = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const box = root.querySelector(".point");
    if (!box || getComputedStyle(box).display === "none") return null;
    const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join();
    const over = [...document.querySelectorAll("[data-at]")].find((element) => round(element.getBoundingClientRect()) === round(box.getBoundingClientRect()));
    return { over: over ? over.firstChild.textContent.trim() : "?", label: root.querySelector(".label").textContent.replace(/\s+/g, " ").trim(), held: box.classList.contains("held") };
  });
async function boxIs(page, expected) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await boxed(page);
    if ((now && now.over) === expected) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.equal(now && now.over, expected);
}
/** What boxes of locked things lie over, by their first words, in the order they were locked. */
const locked = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join();
    return [...root.querySelectorAll(".lock")].filter((box) => getComputedStyle(box).display !== "none").map((box) => {
      const over = [...document.querySelectorAll("[data-at]")].find((element) => round(element.getBoundingClientRect()) === round(box.getBoundingClientRect()));
      return over ? over.firstChild.textContent.trim() : "?";
    });
  });
/** What the page last said it points at, short: each thing's tag and words, with "~" before what the pointer is only over. */
const short = (said) => (said.all || []).map((one) => `${one.hover ? "~" : ""}${one.tag} ${one.text ?? ""}`.trim());
/** Waits for the page to have said it points at exactly these, as `short` gives them. */
async function saidPointed(...expected) {
  const until = Date.now() + 3000;
  let last;
  do {
    last = heard.filter((said) => said.type === "pointed").at(-1);
    if (last && JSON.stringify(short(last)) === JSON.stringify(expected)) return last;
    await new Promise((done) => setTimeout(done, 25));
  } while (Date.now() < until);
  assert.deepEqual(last && short(last), expected);
}

/** What pointing shows of the measures of what is pointed at: for each part, its words when it shows, and null when it does not. */
const measured = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const shown = {};
    for (const name of ["band", "point", "num", "radius", "arc", "wide", "tall", "label"]) {
      const part = root.querySelector(`.${name}`);
      shown[name] = part && getComputedStyle(part).display !== "none" ? part.textContent.replace(/\s+/g, " ").trim() : null;
    }
    // The one band there is, and which measure it is tinting.
    shown.zone = shown.band === null ? null : root.querySelector(".band").dataset.zone;
    const colour = (part, of) => getComputedStyle(root.querySelector(part))[of];
    shown.colours = [colour(".point", "outlineColor"), colour(".label", "backgroundColor"), colour(".num", "backgroundColor"), colour(".radius", "backgroundColor"), colour(".arc", "stroke"), colour(".wide", "backgroundColor"), colour(".tall", "backgroundColor"), colour(".wide .chip", "backgroundColor"), colour(".band", "borderTopColor").replace(/ \/ [\d.]+\)$/, ")")];
    const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round);
    shown.box = shown.point === null ? null : round(root.querySelector(".point").getBoundingClientRect());
    shown.rounding = shown.point === null ? null : getComputedStyle(root.querySelector(".point")).borderTopLeftRadius;
    shown.labelTop = shown.label === null ? null : Math.round(root.querySelector(".label").getBoundingClientRect().top);
    return shown;
  });
/** Waits for what pointing shows to be so. */
async function measuredIs(page, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await measured(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
/** A page with the card on it, the place of each element read from the page itself, and pointing on. */
async function cardPage() {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/card`);
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(() => {
    window.__talkman.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  channel.point(true);
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  return page;
}

test("the box around what is pointed at is rounded as it is, and in its middle its width and height are shown and nothing else", { skip }, async () => {
  const page = await cardPage();
  const card = await page.locator("#card").boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + 100);
  const shown = await measuredIs(page, (now) => now.wide !== null, "the width shows");
  assert.deepEqual(shown.box, [card.x, card.y, card.width, card.height].map(Math.round));
  assert.equal(shown.rounding, "16px");
  assert.equal(shown.label, "<div>");
  assert.equal(shown.wide, String(Math.round(card.width)));
  assert.equal(shown.tall, String(Math.round(card.height)));
  for (const name of ["band", "num", "radius", "arc"]) assert.equal(shown[name], null, name);
  await page.close();
});

test("over its padding the padding is tinted and named with that side's size, over its border the border with its thickness, and near a corner that corner's rounding, all in one colour", { skip }, async () => {
  const page = await cardPage();
  const card = await page.locator("#card").boundingBox();
  // In the padding at the top, far from a corner.
  await page.mouse.move(card.x + card.width / 2, card.y + 12);
  let shown = await measuredIs(page, (now) => now.zone === "padding", "the padding shows");
  assert.equal(shown.num, "padding 24");
  for (const name of ["wide", "tall", "radius"]) assert.equal(shown[name], null, name);
  assert.deepEqual([...new Set(shown.colours)], ["rgb(13, 153, 255)"]);
  // In the padding at the left: that side's.
  await page.mouse.move(card.x + 12, card.y + card.height / 2);
  await measuredIs(page, (now) => now.zone === "padding" && now.num === "padding 20", "the left padding shows");
  // On the border itself.
  await page.mouse.move(card.x + card.width / 2, card.y + 1);
  shown = await measuredIs(page, (now) => now.zone === "border", "the border shows");
  assert.equal(shown.num, "border 2");
  for (const name of ["point", "wide", "tall"]) assert.equal(shown[name], null, name);
  // Near the top left corner, inside its curve.
  await page.mouse.move(card.x + 8, card.y + 8);
  shown = await measuredIs(page, (now) => now.radius !== null, "the rounding shows");
  assert.equal(shown.radius, "16");
  assert.notEqual(shown.arc, null);
  await page.close();
});

test("gone from a thing into its margin it is still what is pointed at: the margin is tinted and named with that side's size, and the label keeps clear of it", { skip }, async () => {
  const page = await cardPage();
  const card = await page.locator("#card").boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + 100);
  const inside = await measuredIs(page, (now) => now.wide !== null, "the card is pointed at");
  await page.mouse.move(card.x + card.width / 2, card.y - 8);
  const shown = await measuredIs(page, (now) => now.zone === "margin", "the margin shows");
  assert.equal(shown.num, "margin 16");
  assert.deepEqual(shown.box, inside.box);
  assert.equal(shown.labelTop, inside.labelTop - 16);
  await saidPointed("~div Grace Hopper");
  // Past the margin, it is what lies around it that is pointed at.
  await page.mouse.move(card.x + card.width / 2, card.y - 40);
  await measuredIs(page, (now) => now.box && now.box[1] < inside.box[1] - 16, "what is around it is pointed at");
  await page.close();
});

/** The page of things with space between them, with pointing on. */
async function spacesPage() {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/spaces`);
  await page.waitForFunction(() => window.__talkman?.state);
  channel.point(true);
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  return page;
}
/** Where the band of pointing lies, rounded: left, top, width and height. */
const bandBox = (page) =>
  page.evaluate(() => {
    const rect = document.querySelector("talkman-overlay").shadowRoot.querySelector(".band").getBoundingClientRect();
    return [rect.left, rect.top, rect.width, rect.height].map(Math.round);
  });

test("between two things laid out with a gap the gap is tinted and named with its size, across and down, in one colour, and the thing they lie in is what is pointed at", { skip }, async () => {
  const page = await spacesPage();
  const row = await page.locator("#row").boundingBox();
  // Between the first and the second of the row: 10 of padding, 60 of the first, then 16 of gap.
  await page.mouse.move(row.x + 10 + 60 + 8, row.y + 30);
  let shown = await measuredIs(page, (now) => now.zone === "gap", "the gap shows");
  assert.equal(shown.num, "gap 16");
  assert.deepEqual(shown.box, [row.x, row.y, row.width, row.height].map(Math.round));
  assert.deepEqual(await bandBox(page), [row.x + 70, row.y + 10, 16, 40].map(Math.round));
  for (const name of ["wide", "tall", "radius"]) assert.equal(shown[name], null, name);
  assert.deepEqual([...new Set(shown.colours)], ["rgb(13, 153, 255)"]);
  // On one of the things themselves, no gap shows.
  await page.mouse.move(row.x + 10 + 30, row.y + 30);
  await measuredIs(page, (now) => now.zone === null && now.wide === "60", "the thing itself is pointed at");
  // Down a column.
  const column = await page.locator("#column").boundingBox();
  await page.mouse.move(column.x + 30, column.y + 40 + 6);
  shown = await measuredIs(page, (now) => now.zone === "gap" && now.num === "gap 12", "the gap of the column shows");
  assert.deepEqual(await bandBox(page), [column.x, column.y + 40, 60, 12].map(Math.round));
  // In a grid, across and down have each their own, and the gap runs on past a thing shorter than its row.
  const grid = await page.locator("#grid").boundingBox();
  await page.mouse.move(grid.x + 60 + 12, grid.y + 30);
  await measuredIs(page, (now) => now.zone === "gap" && now.num === "gap 24", "the gap across the grid shows");
  await page.mouse.move(grid.x + 30, grid.y + 40 + 4);
  await measuredIs(page, (now) => now.zone === "gap" && now.num === "gap 8", "the gap down the grid shows");
  await page.close();
});

test("space between things that is not a gap is tinted too: shared out, it is named as it is shared, and otherwise it is space; where things touch nothing shows", { skip }, async () => {
  const page = await spacesPage();
  // Three things of 60 in 400, with what is left shared between them: 110 each.
  const between = await page.locator("#between").boundingBox();
  await page.mouse.move(between.x + 60 + 50, between.y + 20);
  let shown = await measuredIs(page, (now) => now.zone === "space", "the shared space shows");
  assert.equal(shown.num, "space-between 110");
  assert.deepEqual(await bandBox(page), [between.x + 60, between.y, 110, 40].map(Math.round));
  assert.deepEqual(shown.box, [between.x, between.y, between.width, between.height].map(Math.round));
  // One thing pushed to the far end: 280 between the two.
  const pushed = await page.locator("#pushed").boundingBox();
  await page.mouse.move(pushed.x + 200, pushed.y + 20);
  shown = await measuredIs(page, (now) => now.zone === "space" && now.num === "space 280", "the space shows");
  // Past the last thing of a row there is nothing on the other side: no space, the width and height as before.
  const row = await page.locator("#row").boundingBox();
  await page.mouse.move(row.x + 300, row.y + 30);
  shown = await measuredIs(page, (now) => now.wide === "420", "the row is pointed at");
  assert.equal(shown.zone, null);
  assert.equal(shown.num, null);
  // Two things that touch have nothing between them.
  const touching = await page.locator("#touching").boundingBox();
  await page.mouse.move(touching.x + 60, touching.y + 20);
  await page.waitForTimeout(100);
  shown = await measured(page);
  assert.equal(shown.num, null);
  assert.ok(shown.zone !== "gap" && shown.zone !== "space", shown.zone);
  await page.close();
});

test("what is locked has a filled box and a label that says it is locked", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".lock"));
  const lock = await page.evaluate(() => {
    const box = document.querySelector("talkman-overlay").shadowRoot.querySelector(".lock");
    return { label: box.dataset.label, fill: getComputedStyle(box, "::before").backgroundColor, says: getComputedStyle(box, "::after").content };
  });
  assert.equal(lock.label, "<h1> · locked");
  assert.match(lock.says, /attr\(data-label\)|locked/);
  assert.notEqual(lock.fill, "rgba(0, 0, 0, 0)");
  await page.close();
});

test("the outline of what is being changed says so, and says it is changed once it is", { skip }, async () => {
  const page = await marksPage();
  const says = () => page.evaluate(() => {
    const mark = document.querySelector("talkman-overlay").shadowRoot.querySelector(".mark:not(.out)");
    return mark ? { says: getComputedStyle(mark, "::after").content, fill: getComputedStyle(mark, "::before").backgroundColor } : null;
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  const changing = await says();
  assert.equal(changing.says, '"Changing…"');
  assert.notEqual(changing.fill, "rgba(0, 0, 0, 0)");
  channel.tell(at("src/page.jsx", [[4, 4]], true));
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".mark.written:not(.out)"));
  assert.equal((await says()).says, '"✓ Changed"');
  await page.close();
});

test("with pointing off nothing shows under the pointer, and nothing is said of it", { skip }, async () => {
  const page = await pointingPage(false);
  await page.mouse.move(...(await middle(page, "Welcome")));
  await page.waitForTimeout(400);
  assert.equal(await boxed(page), null);
  assert.deepEqual(heard.filter((said) => said.type === "pointed"), []);
  await page.close();
});

test("with pointing on, what is under the pointer has a box around it and a label that says what it is and its size", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.move(...(await middle(page, "Welcome")));
  const shown = await boxIs(page, "Welcome");
  assert.equal(shown.label, "<h1>");
  assert.equal((await measured(page)).wide, "300");
  assert.equal(shown.held, false);
  // No file and no line are shown: where the code is stays out of sight.
  assert.doesNotMatch(shown.label, /page\.jsx|:\d/);
  await page.mouse.move(...(await middle(page, "Words")));
  assert.equal((await boxIs(page, "Words")).label, "<p>");
  await page.close();
});

test("what the pointer is over is said, with where it is written, as only under the pointer", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.move(...(await middle(page, "Welcome")));
  const said = await saidPointed("~h1 Welcome");
  assert.deepEqual({ ...said.all[0], box: undefined }, { tag: "h1", text: "Welcome", file: "/work/app/src/page.jsx", line: 4, hover: true, box: undefined });
  assert.equal(said.all[0].box.length, 4);
  assert.deepEqual(channel.pointed, [{ tag: "h1", text: "Welcome", file: "/work/app/src/page.jsx", line: 4, hover: true, box: said.all[0].box }]);
  await page.close();
});

test("a click locks what is under the pointer: it is said as chosen, its box stays when the pointer moves on, and the click does not reach the app", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  const said = await saidPointed("button Two");
  // Two buttons are drawn from the one line: which of them it is, is said.
  assert.deepEqual({ ...said.all[0], box: undefined }, { tag: "button", text: "Two", file: "/work/app/src/button.jsx", line: 2, nth: 2, of: 2, box: undefined });
  assert.equal(await page.evaluate(() => window.clicks), 0);
  // The pointer moves on: the locked thing keeps its box, and what the pointer is now over is said with it.
  await page.mouse.move(...(await middle(page, "Welcome")));
  assert.equal((await boxIs(page, "Welcome")).held, false);
  assert.deepEqual(await locked(page), ["Two"]);
  await saidPointed("button Two", "~h1 Welcome");
  await page.close();
});

test("several things are locked, each with a click, and a click on a locked thing lets it go", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("button Two", "h1 Welcome");
  assert.deepEqual(await locked(page), ["Two", "Welcome"]);
  assert.deepEqual(channel.pointed.map((one) => [one.tag, one.hover]), [["button", undefined], ["h1", undefined]]);
  await page.mouse.move(...(await middle(page, "Words")));
  await saidPointed("button Two", "h1 Welcome", "~p Words");
  // A click on what is locked lets go of it, and of it alone. The pointer is still over it.
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("h1 Welcome", "~button Two");
  assert.deepEqual(await locked(page), ["Welcome"]);
  assert.equal(await page.evaluate(() => window.clicks), 0);
  await page.close();
});

test("Escape lets go of all that is locked, and pointing stays on", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("button Two", "h1 Welcome");
  await page.keyboard.press("Escape");
  await saidPointed("~h1 Welcome");
  assert.deepEqual(await locked(page), []);
  assert.equal(channel.pointing, true);
  await page.close();
});

test("the up arrow takes what the pointed-at thing lies in, the down arrow goes back, and a click locks what the arrow took", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await page.keyboard.press("ArrowUp");
  await boxIs(page, "Part");
  await saidPointed("~section Part Words");
  await page.keyboard.press("ArrowDown");
  await boxIs(page, "Words");
  await page.keyboard.press("ArrowUp");
  await page.mouse.click(...(await middle(page, "Words")));
  await saidPointed("section Part Words");
  assert.deepEqual(await locked(page), ["Part"]);
  await page.close();
});

test("pointing switched off: the box under the pointer goes, what was locked stays kept, and clicks reach the app again", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("button Two");
  await page.mouse.move(...(await middle(page, "Welcome")));
  channel.point(false);
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(await boxed(page), null);
  assert.deepEqual(await locked(page), ["Two"]);
  await page.mouse.click(...(await middle(page, "Two")));
  assert.equal(await page.evaluate(() => window.clicks), 1);
  assert.deepEqual(await locked(page), ["Two"]);
  // Switched on again, what was locked still is.
  channel.point(true);
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.move(...(await middle(page, "Welcome")));
  await saidPointed("button Two", "~h1 Welcome");
  assert.deepEqual(await locked(page), ["Two"]);
  await page.close();
});

test("what is locked goes when the page no longer has it", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("button Two", "h1 Welcome");
  await page.evaluate(() => [...document.querySelectorAll("button")].at(-1).remove());
  await saidPointed("h1 Welcome");
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.close();
});

test("what is locked and drawn anew by the page, as another element that looks the same, is still locked", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("button Two");
  heard.length = 0;
  await page.mouse.move(2, 2);
  // The page takes the button away and puts one like it in its place, a line further down in the code.
  await page.evaluate(() => {
    const old = [...document.querySelectorAll("button")].at(-1);
    const made = old.cloneNode(true);
    made.setAttribute("data-at", "/work/app/src/button.jsx:3");
    old.replaceWith(made);
  });
  const until = Date.now() + 3000;
  let first;
  do {
    first = heard.filter((said) => said.type === "pointed").at(-1)?.all?.[0];
    if (first?.line === 3) break;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.deepEqual([first?.tag, first?.text, first?.line, first?.hover], ["button", "Two", 3, undefined]);
  assert.deepEqual(await locked(page), ["Two"]);
  await page.close();
});

// Pointing while a change is drawn a piece at a time. The file then holds code the model has not finished,
// and pi takes the file to hold what it truly does: a line read off the page then is a line of neither.

/** Waits for the page to have said it points at something that passes the test, and gives what it said. */
async function pointedSo(test, why) {
  const until = Date.now() + 3000;
  let last;
  do {
    last = heard.filter((said) => said.type === "pointed").at(-1);
    if (last && test(last.all ?? [])) return last.all;
    await new Promise((done) => setTimeout(done, 25));
  } while (Date.now() < until);
  assert.fail(`${why}. Last said: ${JSON.stringify(last?.all)}`);
}

test("while a change is drawn a piece at a time, what is pointed at in that file is said without its line, and with its line again when the edit is made", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Words")));
  await page.mouse.click(...(await middle(page, "Two")));
  const before = await saidPointed("p Words", "button Two");
  assert.deepEqual([before.all[0].file, before.all[0].line, before.all[1].line], ["/work/app/src/page.jsx", 7, 2]);
  // A piece is written, and then drawn: a new element on line 5, and what was on line 7 is on line 8 of the piece.
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__talkman.state.at?.early);
  await page.evaluate(() => {
    document.querySelector("p").setAttribute("data-at", "/work/app/src/page.jsx:8");
    document.querySelector("h1").insertAdjacentHTML("afterend", '<h2 data-at="/work/app/src/page.jsx:5" style="width:250px">New</h2>');
  });
  const during = await pointedSo((all) => all.length === 2 && all[0].line !== 7, "what is locked was not said anew when the piece was drawn");
  assert.deepEqual({ ...during[0], box: undefined }, { tag: "p", text: "Words", file: "/work/app/src/page.jsx", box: undefined }, "a line of the file being drawn was said");
  // What is written in another file is where it was: its line is said, and which of the two it is.
  assert.deepEqual({ ...during[1], box: undefined }, { tag: "button", text: "Two", file: "/work/app/src/button.jsx", line: 2, nth: 2, of: 2, box: undefined });
  // Something pointed at meanwhile is said the same way: what it is, and its file.
  await page.mouse.move(...(await middle(page, "New")));
  const over = await pointedSo((all) => all.length === 3, "what the pointer came to rest on was not said");
  assert.deepEqual({ ...over[2], box: undefined }, { tag: "h2", text: "New", file: "/work/app/src/page.jsx", hover: true, box: undefined });
  // The edit is made, and the page does not change again: the piece was already the whole of it. The lines are said.
  channel.tell(at("src/page.jsx", [[5, 5]], true));
  const after = await pointedSo((all) => all.length === 3 && all[0].line !== undefined, "the line was not said once the edit was made");
  assert.deepEqual(after.map((one) => one.line), [8, 2, 5]);
  await page.close();
});

test("when what was drawn of a change is taken back, what is pointed at is said with its line as the page then has it", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Words")));
  await saidPointed("p Words");
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__talkman.state.at?.early);
  await page.evaluate(() => {
    document.querySelector("p").setAttribute("data-at", "/work/app/src/page.jsx:8");
    document.querySelector("h1").insertAdjacentHTML("afterend", '<h2 data-at="/work/app/src/page.jsx:5">New</h2>');
  });
  await pointedSo((all) => all.length === 1 && all[0].line === undefined, "the line of a file being drawn was said");
  // The page fails on the piece, say: pi takes it back, and the page is drawn from the file as it was.
  await page.evaluate(() => {
    document.querySelector("h2").remove();
    document.querySelector("p").setAttribute("data-at", "/work/app/src/page.jsx:7");
  });
  channel.tell({ file: null, at: null });
  const back = await pointedSo((all) => all.length === 1 && all[0].line !== undefined, "the line was not said once the piece was taken back");
  assert.equal(back[0].line, 7);
  await page.close();
});

/** Has the page wait, when it is next asked where elements are written, until `window.answer()` is called. `window.asking` counts the asks held. */
const holdAnswers = (page) =>
  page.evaluate(() => {
    const ask = window.__talkman.sourceOf;
    const held = new Promise((done) => (window.answer = done));
    window.asking = 0;
    window.__talkman.sourceOf = async (element) => {
      window.asking += 1;
      await held;
      return ask(element);
    };
  });

test("a line that was being found when the last piece went is not said: it may be a line of the piece", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Words")));
  await saidPointed("p Words");
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__talkman.state.at?.early);
  await holdAnswers(page);
  const from = heard.length;
  // A piece is drawn, and where the locked thing is written is asked anew. The answer is slow.
  await page.evaluate(() => {
    document.querySelector("p").setAttribute("data-at", "/work/app/src/page.jsx:8");
    document.querySelector("h1").insertAdjacentHTML("afterend", '<h2 data-at="/work/app/src/page.jsx:5">New</h2>');
  });
  await page.waitForFunction(() => window.asking > 0);
  // Meanwhile the edit is made. Then the answer comes, read while the piece was on the page.
  channel.tell(at("src/page.jsx", [[5, 5]], true));
  await page.waitForFunction(() => window.__talkman.state.at?.written);
  await page.evaluate(() => window.answer());
  await pointedSo((all) => all[0]?.line === 8, "the line was not said in the end");
  const lines = heard.slice(from).filter((said) => said.type === "pointed").map((said) => said.all[0].line ?? null);
  assert.deepEqual(lines, [null, 8], "what was found while the piece was there was said as a line of the file");
  await page.close();
});

test("nor is a line that was being found when the first piece came", { skip }, async () => {
  const page = await pointingPage();
  await holdAnswers(page);
  await page.mouse.move(...(await middle(page, "Welcome")));
  await page.waitForFunction(() => window.asking > 0);
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__talkman.state.at?.early);
  await page.evaluate(() => window.answer());
  const said = await saidPointed("~h1 Welcome");
  assert.deepEqual({ ...said.all[0], box: undefined }, { tag: "h1", text: "Welcome", file: "/work/app/src/page.jsx", hover: true, box: undefined });
  await page.close();
});

test("only the end of such drawing has what is pointed at found anew: pi starting or ending a run does not", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Words")));
  await saidPointed("p Words");
  await page.evaluate(() => {
    const ask = window.__talkman.sourceOf;
    window.asks = 0;
    window.__talkman.sourceOf = (element) => {
      window.asks += 1;
      return ask(element);
    };
  });
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state.working);
  channel.tell({ working: false, line: "Nothing changed." });
  await page.waitForFunction(() => window.__talkman.state.line);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.asks), 0, "where what is pointed at is written was asked anew");
  await page.close();
});

// The key. Pointing is on while a key is held: the left Option key, until others are recorded.

/** The page of marked elements with pointing off and the pointer on these words, ready for the key. */
async function keyPage(words = "Welcome") {
  const page = await pointingPage(false);
  await page.mouse.move(...(await middle(page, words)));
  return page;
}

test("while the key is held, pointing is on and the box follows the pointer", { skip }, async () => {
  const page = await keyPage();
  await page.keyboard.down("AltLeft");
  assert.equal((await boxIs(page, "Welcome")).held, false);
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  assert.equal(channel.pointing, true);
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await saidPointed("~p Words");
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("when the key is let go, pointing is off: nothing stays pointed at, no box stays, and the page is the app's again", { skip }, async () => {
  const page = await keyPage("Two");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Two");
  await saidPointed("~button Two");
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(channel.pointing, false);
  assert.deepEqual(channel.pointed, []);
  assert.equal(await boxed(page), null);
  await page.mouse.move(...(await middle(page, "Welcome")));
  await page.waitForTimeout(250);
  assert.equal(await boxed(page), null);
  await page.mouse.click(...(await middle(page, "Welcome")));
  assert.equal(await page.evaluate(() => window.clicks), 1);
  await page.close();
});

test("with the key held, clicks lock several things, and letting the key go lets go of them all", { skip }, async () => {
  const page = await keyPage("Two");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Two");
  await page.mouse.click(...(await middle(page, "Two")));
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.mouse.move(...(await middle(page, "Words")));
  await saidPointed("button Two", "h1 Welcome", "~p Words");
  assert.deepEqual(await locked(page), ["Two", "Welcome"]);
  assert.equal(await page.evaluate(() => window.clicks), 0);
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.deepEqual(await locked(page), []);
  assert.equal(await boxed(page), null);
  assert.deepEqual(channel.pointed, []);
  // What was pointed at as the key was let go is still told for a moment: words spoken while pointing are heard a little later.
  assert.match(channel.told() ?? "", /^Pointed at: <button> "Two".*\nPointed at: <h1> "Welcome".*\nUnder the pointer: <p> "Words"/);
  // Held again, it starts with nothing locked.
  await page.keyboard.down("AltLeft");
  await saidPointed("~p Words");
  assert.deepEqual(await locked(page), []);
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("with the key held, the arrows and Escape steer pointing and do not end it", { skip }, async () => {
  const page = await keyPage("Words");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Words");
  await page.keyboard.press("ArrowUp");
  await boxIs(page, "Part");
  await page.mouse.click(...(await middle(page, "Words")));
  assert.deepEqual(await locked(page), ["Part"]);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(await locked(page), []);
  assert.equal(channel.pointing, true);
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("the key pressed with another key is not pointing: nothing is pointed at", { skip }, async () => {
  const page = await keyPage("Two");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Two");
  await page.keyboard.down("KeyB");
  await page.keyboard.up("KeyB");
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(await boxed(page), null);
  assert.deepEqual(channel.pointed, []);
  await page.close();
});

test("a key that was not recorded does nothing", { skip }, async () => {
  const page = await keyPage();
  await page.keyboard.down("AltRight");
  await page.waitForTimeout(250);
  assert.equal(await boxed(page), null);
  assert.equal(channel.pointing, false);
  await page.keyboard.up("AltRight");
  await page.close();
});

test("several keys held together point when they were recorded as one, and no one of them alone does", { skip }, async () => {
  channel.setKeys([["ControlLeft", "KeyD"]]);
  const page = await keyPage();
  await page.keyboard.down("ControlLeft");
  await page.waitForTimeout(150);
  assert.equal(await boxed(page), null);
  await page.keyboard.down("KeyD");
  await boxIs(page, "Welcome");
  await saidPointed("~h1 Welcome");
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ControlLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  await page.close();
});

// The recorder. pi opens it; the keys are pressed on the page, since a terminal is not told of every key.

/** The recorder as the page shows it: the keys listed, and what is being pressed; null when it is closed. */
const recorder = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector("talkman-overlay").shadowRoot.querySelector(".recorder");
    if (!panel || getComputedStyle(panel).display === "none") return null;
    return { keys: [...panel.querySelectorAll(".key")].map((key) => key.firstChild.textContent.trim()), pressing: panel.querySelector(".pressing").textContent.trim() };
  });
const inRecorder = (page, selector) => page.locator("talkman-overlay").locator(selector);
async function recorderPage() {
  const page = await marksPage();
  channel.record(true);
  await page.waitForFunction(() => window.__talkman.state?.recording === true);
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".recorder .key").length > 0);
  return page;
}

test("the recorder shows the keys there are, takes a key pressed and several pressed together, and saves them all", { skip }, async () => {
  const page = await recorderPage();
  assert.match((await recorder(page)).keys.join(), /^Left (Alt|Option)$/);
  // One key, pressed and let go, is added.
  await page.keyboard.press("F8");
  assert.equal((await recorder(page)).keys.at(-1), "F8");
  // Several held together are one: they show while they are held, and are added when let go.
  await page.keyboard.down("ControlLeft");
  await page.keyboard.down("KeyD");
  assert.match((await recorder(page)).pressing, /Left Ctrl.*D/);
  await page.keyboard.up("KeyD");
  await page.keyboard.up("ControlLeft");
  assert.equal((await recorder(page)).keys.length, 3);
  // Nothing is kept until it is saved.
  assert.deepEqual(channel.keys, [["AltLeft"]]);
  await inRecorder(page, ".save").click();
  await page.waitForFunction(() => !window.__talkman.state?.recording);
  assert.deepEqual(channel.keys, [["AltLeft"], ["F8"], ["ControlLeft", "KeyD"]]);
  assert.equal(await recorder(page), null);
  // And a key just recorded points.
  await page.mouse.move(...(await middle(page, "Welcome")));
  await page.keyboard.down("F8");
  await boxIs(page, "Welcome");
  await page.keyboard.up("F8");
  await page.close();
});

test("a key listed in the recorder can be taken out, and Enter saves", { skip }, async () => {
  const page = await recorderPage();
  await page.keyboard.press("F8");
  await inRecorder(page, ".key >> nth=0").locator("button").click();
  assert.deepEqual((await recorder(page)).keys, ["F8"]);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !window.__talkman.state?.recording);
  assert.deepEqual(channel.keys, [["F8"]]);
  await page.close();
});

test("Escape closes the recorder and keeps the keys as they were; the keys do not point while it is open", { skip }, async () => {
  const page = await recorderPage();
  await page.keyboard.press("F8");
  await page.keyboard.down("AltLeft");
  await page.waitForTimeout(150);
  assert.equal(channel.pointing, false);
  await page.keyboard.up("AltLeft");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !window.__talkman.state?.recording);
  assert.equal(await recorder(page), null);
  assert.deepEqual(channel.keys, [["AltLeft"]]);
  await page.close();
});

test("the same keys pressed again are not listed twice, and with none listed nothing can be saved", { skip }, async () => {
  const page = await recorderPage();
  await page.keyboard.press("AltLeft");
  assert.equal((await recorder(page)).keys.length, 1);
  await inRecorder(page, ".key >> nth=0").locator("button").click();
  assert.equal(await inRecorder(page, ".save").isDisabled(), true);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  assert.equal(channel.recording, true);
  await page.close();
});

// The tag an app's page carries. A page is often opened, or drawn again, while pi is not there: between two
// sessions, or before the first. A plain script tag fails once and is never tried again, so the tag keeps asking.
test("the tag in the README is the tag, for the port every app uses", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.ok(readme.includes(tag()), "the README shows the tag as it is");
  assert.ok(tag().includes(`http://127.0.0.1:${PORT}/talkman.js`));
  assert.ok(!tag().includes("\n"), "one line");
});

test("every guide that gives the tag gives the one that keeps asking", () => {
  for (const guide of ["../../SETUP.md", "../../install.sh", "../../docs/GETTING-STARTED.md"]) {
    const text = readFileSync(new URL(guide, import.meta.url), "utf8");
    assert.ok(text.includes(tag()), `${guide} gives the tag as it is`);
    assert.ok(!text.includes(`<script src="http://127.0.0.1:${PORT}/talkman.js"`), `${guide} no longer gives the tag that asks once`);
  }
});

test("a page opened while pi is not there brings the layer in once pi is", { skip }, async () => {
  const late = await freePort();
  const said = [];
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/tag/${late}`);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => typeof window.__talkman), "undefined");
  const other = new Channel({ heard: (one) => said.push(one), pages: () => {} });
  try {
    await other.open(late);
    await page.waitForFunction(() => window.__talkman && window.__talkman.state, null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__talkman.state.working), false);
    // Brought in once: the asking stops when the script has come.
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.querySelectorAll('script[src$="/talkman.js"]').length), 1);
  } finally {
    await page.close();
    other.close();
  }
});

test("with pi there from the start the tag brings the layer in at once", { skip }, async () => {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/tag/${port}`);
  await page.waitForFunction(() => window.__talkman && window.__talkman.state, null, { timeout: 5000 });
  await page.close();
});

// The toolbar: at the bottom of the page, in the middle, shown only while the pointer is near the bottom.

/** How near the bottom edge the pointer must be for the toolbar to show: a place well inside that, and one well outside. */
const nearBottom = (page) => page.evaluate(() => [innerWidth / 4, innerHeight - 20]);
/** The toolbar as the page shows it: whether it shows, where it is, its tools, which are pressed, and what its light says. Null when it is not there at all. */
const toolbar = async (page) => {
  const bar = await page.evaluate(() => {
    const bar = document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar");
    if (!bar || getComputedStyle(bar).display === "none") return null;
    const box = bar.getBoundingClientRect();
    const seen = (element) => element.getClientRects().length > 0 && !element.closest("[hidden]");
    const tools = [...bar.querySelectorAll("button")].filter(seen);
    return {
      shown: getComputedStyle(bar).visibility === "visible" && getComputedStyle(bar).opacity === "1",
      middle: Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 1,
      below: Math.round(innerHeight - box.bottom),
      tools: tools.map((tool) => tool.dataset.tool),
      pressed: tools.filter((tool) => tool.getAttribute("aria-pressed") === "true").map((tool) => tool.dataset.tool),
      // Which of the tools is on, and whether it is lit: light blue behind it in Humanist, a quiet fill in Graphite.
      on: bar.querySelector('[role="radio"][aria-checked="true"]')?.dataset.tool ?? null,
      lit: (() => {
        const on = bar.querySelector('[role="radio"][aria-checked="true"]');
        return on ? getComputedStyle(on).backgroundColor : null;
      })(),
      place: bar.dataset.place,
      folded: bar.classList.contains("folded"),
      box: [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)],
      light: bar.querySelector(".tip").textContent.trim(),
      // The tip is the light's colour, and sits over the middle of it.
      tipMatches: getComputedStyle(bar.querySelector(".tip")).backgroundColor === getComputedStyle(bar.querySelector(".light")).backgroundColor,
      tipCentred: (() => {
        const dot = bar.querySelector(".light").getBoundingClientRect();
        const tip = bar.querySelector(".tip").getBoundingClientRect();
        return Math.abs(dot.left + dot.width / 2 - (tip.left + tip.width / 2)) <= 1;
      })(),
    };
  });
  if (bar) bar.lit = ["rgba(59, 130, 246, 0.15)", "rgba(255, 255, 255, 0.11)", "rgba(0, 0, 0, 0.12)"].includes(bar.lit);
  return bar;
};
/** Waits for the toolbar to be so. */
async function toolbarIs(page, test, what, ms = 3000) {
  const until = Date.now() + ms;
  let now;
  do {
    now = await toolbar(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
const tool = (page, name) => page.locator("talkman-overlay").locator(`[data-tool="${name}"]`);
/** Clicks something in the More panel, which is opened for it if it is closed: undo and redo are there. */
async function fromMore(page, name) {
  if (await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"]').hidden)) await tool(page, "more").click();
  await page.locator("talkman-overlay").locator(`.menu[data-menu="more"] [data-item="${name}"]`).click();
}
/** Whether the More panel's Redo can be pressed. */
const canRedo = (page) => page.evaluate(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu [data-item="redo"]').disabled);
/** A page with the pointer near the bottom, so that the toolbar shows. */
/** Puts a tool that begins off the toolbar on it, with its pin in the More panel, as a designer would. */
async function pinned(page, name) {
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator(`.menu[data-menu="more"] [data-pin="${name}"]`).click();
  await toolbarIs(page, (now) => now.tools.includes(name), `${name} is on the toolbar`);
  await page.keyboard.press("Period");
}

async function toolbarPage() {
  const page = await marksPage();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "the toolbar shows");
  return page;
}

/** The page as one that kept Humanist and no shade, as every page did before Graphite: loaded again, with the toolbar showing. */
async function keepHumanist(page) {
  await page.evaluate(() => {
    localStorage.setItem("__talkman_theme", "humanist");
    localStorage.removeItem("__talkman_shade");
  });
  await page.reload();
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(() => {
    window.__talkman.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "the toolbar shows again");
}

/** The page as one that kept these tools off the toolbar: loaded again, with the toolbar showing. The old default kept only Comment off. */
async function keepPins(page, unpinned = ["comment"]) {
  await page.evaluate((names) => localStorage.setItem("__talkman_unpinned", JSON.stringify(names)), unpinned);
  await page.reload();
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(() => {
    window.__talkman.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "the toolbar shows again");
}

test("the toolbar shows only while the pointer is near the bottom of the page, in the middle, and is gone when pi is", { skip }, async () => {
  const page = await marksPage();
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => bar && !bar.shown, "it does not show with the pointer up the page");
  await page.mouse.move(...(await nearBottom(page)));
  const bar = await toolbarIs(page, (now) => now?.shown, "it shows with the pointer near the bottom");
  assert.equal(bar.middle, true);
  assert.equal(bar.below, 16);
  // Over the toolbar itself it stays.
  await tool(page, "more").hover();
  await page.waitForTimeout(300);
  assert.equal((await toolbar(page)).shown, true);
  await page.mouse.move(200, 100);
  await toolbarIs(page, (now) => now && !now.shown, "it goes when the pointer leaves the bottom");
  // Nothing of the page's own was touched.
  assert.equal(await page.evaluate(() => document.querySelectorAll("body *:not(talkman-overlay)").length), 7);
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now?.shown, "it shows again");
  // Out of the page altogether by its bottom edge, the pointer is near nothing.
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null })));
  await toolbarIs(page, (now) => now && !now.shown, "it goes when the pointer leaves the page");
  await page.mouse.move(...(await nearBottom(page)).map((n) => n - 1));
  await toolbarIs(page, (now) => now?.shown, "and shows when it is back");
  channel.close();
  await page.waitForFunction(() => window.__talkman.state === null);
  assert.equal(await toolbar(page), null);
  await channel.open(port);
  await page.close();
});

test("one tool is on at a time, and is lit, wherever it was switched", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  const first = await toolbar(page);
  assert.deepEqual(first.tools.slice(0, 4), ["status", "point", "inspect", "pencil"]);
  assert.equal(first.on, "point");
  assert.equal(first.lit, true);
  await tool(page, "inspect").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  assert.equal(channel.tool, "inspect");
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.lit, "Inspect is on, and it is lit");
  // With Inspect on a click on the page keeps what is under it, but a click on the toolbar is the toolbar's.
  await tool(page, "point").click();
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(channel.tool, "point");
  await toolbarIs(page, (bar) => bar.on === "point" && bar.lit, "Point is on again");
  channel.point(true);
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.lit, "switched from elsewhere, Inspect is on");
  await page.close();
});

test("what is clicked with Inspect on stays kept when another tool is chosen: its box stays, pi is still told of it, and Escape lets go of it", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await tool(page, "inspect").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("h1 Welcome", "button Two");
  assert.deepEqual(await locked(page), ["Welcome", "Two"]);
  assert.equal(await page.evaluate(() => window.clicks ?? 0), 0);
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "point").click();
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.deepEqual(await locked(page), ["Welcome", "Two"]);
  assert.equal(await eventually(() => channel.pointed.length === 2), true);
  assert.match(channel.told(), /^Pointed at: <h1> "Welcome".*\nPointed at: <button> "Two"/);
  // With Point on nothing more is pointed at, and the app has its clicks.
  await page.mouse.move(...(await middle(page, "Words")));
  await page.waitForTimeout(300);
  assert.equal(await boxed(page), null);
  assert.equal(channel.pointed.length, 2);
  // The pencil keeps them too, and Inspect again has them still.
  channel.setTool("pencil");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.deepEqual(await locked(page), ["Welcome", "Two"]);
  assert.equal(await eventually(() => channel.pointed.length === 2), true);
  channel.setTool("inspect");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  assert.deepEqual(await locked(page), ["Welcome", "Two"]);
  channel.setTool("point");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(await eventually(() => channel.pointed.length === 2), true);
  // Escape lets go of them, and does not end Talkman.
  await page.keyboard.press("Escape");
  assert.equal(await eventually(() => channel.pointed.length === 0), true);
  assert.deepEqual(await locked(page), []);
  assert.equal(heard.some((said) => said.type === "end"), false);
  await page.close();
});

test("what is locked while the key is held goes when it is let go, and what was kept before stays", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await tool(page, "inspect").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("h1 Welcome");
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "point").click();
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  await page.keyboard.down("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("h1 Welcome", "button Two");
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  assert.equal(await eventually(() => channel.pointed.length === 1), true);
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.close();
});

test("holding the key slides to Inspect, and letting it go slides back to the tool before", { skip }, async () => {
  const page = await keyPage();
  assert.equal((await toolbar(page)).on, "point");
  await page.keyboard.down("AltLeft");
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.lit, "Inspect while the key is held");
  await page.keyboard.up("AltLeft");
  await toolbarIs(page, (bar) => bar.on === "point" && bar.lit, "Point when it is let go");
  assert.equal(channel.tool, "point");
  await page.close();
});

test("with Inspect already on, holding the key and letting it go changes nothing: what is kept stays kept", { skip }, async () => {
  const page = await pointingPage(true);
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("h1 Welcome");
  await page.keyboard.down("AltLeft");
  await page.waitForTimeout(150);
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "inspect");
  assert.deepEqual(await locked(page), ["Welcome"]);
  assert.equal((await toolbar(page)).on, "inspect");
  // And it still follows the pointer.
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await page.close();
});

test("the key held and let go while pi cannot be reached leaves nothing stuck: Inspect chosen after shows what is under the pointer", { skip }, async () => {
  const page = await keyPage("Two");
  await page.route("**/tool", (route) => route.abort());
  await page.keyboard.down("AltLeft");
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "point");
  await page.unroute("**/tool");
  channel.setTool("inspect");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await page.close();
});

test("the key let go when pi cannot be told: pi still says Inspect, and the page shows it as Inspect", { skip }, async () => {
  const page = await keyPage("Two");
  await page.keyboard.down("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await boxIs(page, "Two");
  await page.route("**/tool", (route) => route.abort());
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "inspect");
  await page.unroute("**/tool");
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  // It is Inspect as chosen: the key held and let go again changes nothing.
  await page.keyboard.down("AltLeft");
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "inspect");
  await page.close();
});

test("the key let go while pi is gone leaves nothing stuck: with pi back, Inspect chosen shows what is under the pointer", { skip }, async () => {
  const page = await keyPage("Two");
  await page.route("**/tool", (route) => route.abort());
  await page.keyboard.down("AltLeft");
  channel.close();
  await page.waitForFunction(() => window.__talkman.state === null);
  await page.keyboard.up("AltLeft");
  await page.unroute("**/tool");
  await channel.open(port);
  await page.waitForFunction(() => window.__talkman.state, null, { timeout: 15_000 });
  channel.setTool("inspect");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await page.close();
});

/** A page that counts the keys its own code is given. */
async function shortcutPage() {
  const page = await marksPage();
  await page.evaluate(() => {
    window.keys = [];
    document.addEventListener("keydown", (event) => window.keys.push(event.code));
  });
  await page.mouse.move(200, 100);
  return page;
}
/** What pi heard since the page said hello, by kind. */
const kinds = () => heard.map((said) => said.type).filter((type) => !["hello", "point", "pointed"].includes(type));

test("a letter by itself chooses a tool, and the page's own code is not given it; with Shift, or typed into a field, it is the page's own", { skip }, async () => {
  const page = await shortcutPage();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<input id="field"><div id="rich" contenteditable="true">words</div>');
  });
  await page.keyboard.press("KeyI");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  assert.equal(channel.tool, "inspect");
  assert.equal((await toolbar(page)).on, "inspect");
  await page.keyboard.press("KeyD");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.equal(channel.tool, "pencil");
  await page.keyboard.press("KeyV");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect" && window.__talkman.state?.tool !== "pencil");
  assert.equal(channel.tool, "point");
  assert.equal((await page.evaluate(() => window.keys)).some((code) => ["KeyI", "KeyD", "KeyV"].includes(code)), false);
  // With Shift, Command or Control it is the page's own.
  await page.keyboard.press("Shift+KeyI");
  await page.keyboard.press("ControlOrMeta+KeyI");
  // And so it is in something that is typed into.
  for (const field of ["#field", "#rich"]) {
    await page.focus(field);
    await page.keyboard.press("KeyI");
    await page.keyboard.press("KeyD");
  }
  await page.waitForTimeout(200);
  assert.equal(channel.tool, "point");
  assert.equal(await page.inputValue("#field"), "id");
  assert.deepEqual((await page.evaluate(() => window.keys)).filter((code) => code === "KeyI" || code === "KeyD"), ["KeyI", "KeyI", "KeyI", "KeyD", "KeyI", "KeyD"]);
  await page.close();
});

test("the key held and then I pressed: Inspect stays on when the key is let go, with what was kept", { skip }, async () => {
  const page = await keyPage("Welcome");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Welcome");
  await page.mouse.click(...(await middle(page, "Welcome")));
  await saidPointed("h1 Welcome");
  await page.keyboard.press("KeyI");
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(300);
  assert.equal(channel.tool, "inspect");
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.mouse.move(...(await middle(page, "Words")));
  await boxIs(page, "Words");
  await page.close();
});

test("the key held and then V pressed: Point is on, and stays so when the key is let go", { skip }, async () => {
  const page = await pointingPage(true);
  await page.keyboard.down("AltLeft");
  await page.keyboard.press("KeyV");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "point");
  assert.equal(await boxed(page), null);
  await page.close();
});

test("M, H and Escape by themselves ask pi for the microphone, the computer and the end, where this pi has them", { skip }, async () => {
  const page = await shortcutPage();
  channel.tell({ computer: "off" });
  await page.waitForFunction(() => window.__talkman.state?.computer === "off");
  await page.keyboard.press("KeyM");
  await page.keyboard.press("KeyH");
  await heldToTheEnd(page);
  assert.deepEqual(kinds(), ["voice", "computer", "end"]);
  assert.deepEqual(await page.evaluate(() => window.keys), []);
  // A pi with no hearing has neither to switch: the keys do nothing.
  heard.length = 0;
  channel.tell({ hearing: "none", computer: undefined });
  await page.waitForFunction(() => window.__talkman.state?.hearing === "none");
  await page.keyboard.press("KeyM");
  await page.keyboard.press("KeyH");
  await page.waitForTimeout(200);
  assert.deepEqual(kinds(), []);
  await page.close();
});

test("Escape ends Talkman only when there is nothing else for it: it closes the status panel first, and in a field it is the field's", { skip }, async () => {
  const page = await shortcutPage();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<input id="field">');
  });
  await page.keyboard.press("KeyL");
  await panelIs(page, (panel) => panel.open, "L opens the panel");
  await page.keyboard.press("Escape");
  await panelIs(page, (panel) => !panel.open, "Escape closes it");
  await page.waitForTimeout(150);
  assert.deepEqual(kinds(), []);
  await page.focus("#field");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(kinds(), []);
  await page.evaluate(() => document.activeElement.blur());
  await heldToTheEnd(page);
  assert.deepEqual(kinds(), ["end"]);
  await page.close();
});

/** Presses Escape, and waits for pi to be asked to end. */
async function heldToTheEnd(page) {
  await page.keyboard.press("Escape");
  const until = Date.now() + 2000;
  while (Date.now() < until && !heard.some((said) => said.type === "end")) await page.waitForTimeout(25);
}

test("Escape with nothing else for it puts Talkman away at once, and once however long it is held", { skip }, async () => {
  const page = await shortcutPage();
  await page.keyboard.down("Escape");
  await page.waitForTimeout(300);
  assert.deepEqual(kinds(), ["end"]);
  await page.keyboard.down("Escape");
  await page.waitForTimeout(200);
  await page.keyboard.up("Escape");
  assert.deepEqual(kinds(), ["end"]);
  await page.close();
});

test("with the key held and something kept, Escape lets go of it and does not end Talkman; with nothing kept it ends", { skip }, async () => {
  const page = await keyPage("Welcome");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Welcome");
  await page.mouse.click(...(await middle(page, "Welcome")));
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(await locked(page), []);
  assert.deepEqual(kinds(), []);
  await heldToTheEnd(page);
  assert.deepEqual(kinds(), ["end"]);
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("Command Z takes the last change back and with Shift puts it back, but not while typing in a field of the page", { skip }, async () => {
  const page = await shortcutPage();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<input id="field"><div id="rich" contenteditable="true">words</div>');
  });
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  await eventually(() => kinds().length >= 2);
  assert.deepEqual(kinds(), ["undo", "redo"]);
  assert.equal((await page.evaluate(() => window.keys)).includes("KeyZ"), false);
  heard.length = 0;
  for (const field of ["#field", "#rich"]) {
    await page.focus(field);
    await page.keyboard.press("ControlOrMeta+KeyZ");
    await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  }
  await page.waitForTimeout(200);
  assert.deepEqual(kinds(), []);
  assert.equal((await page.evaluate(() => window.keys)).filter((code) => code === "KeyZ").length, 4);
  await page.close();
});

test("the toolbar shows for a moment when a key changes the tool, so the pill is seen to slide", { skip }, async () => {
  const page = await shortcutPage();
  await toolbarIs(page, (bar) => bar && !bar.shown, "hidden with the pointer up the page");
  await page.keyboard.press("Alt+KeyI");
  await toolbarIs(page, (bar) => bar.shown && bar.on === "inspect", "it shows, with Inspect on");
  await toolbarIs(page, (bar) => !bar.shown, "and goes again by itself");
  await page.keyboard.down("AltLeft");
  await page.keyboard.up("AltLeft");
  await toolbarIs(page, (bar) => !bar.shown, "gone");
  await page.keyboard.press("Alt+KeyV");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "inspect");
  await page.keyboard.down("AltLeft");
  await toolbarIs(page, (bar) => bar.shown && bar.on === "inspect", "it shows while the key is held from Point");
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("each tool has a tip with its name and its keys", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  channel.tell({ computer: "off", redo: true });
  const tips = await page.evaluate(() => {
    const bar = document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar");
    return Object.fromEntries([...bar.querySelectorAll("button[data-tool]:not(.status)")].map((button) => {
      const hint = button.parentElement.querySelector(".hint");
      return [button.dataset.tool, hint ? [hint.firstChild.textContent.trim(), hint.querySelector("kbd")?.textContent.replace(/Alt\+|⌥/, "Opt ").replace(/Ctrl\+|⌘/, "Cmd ").replace(/Shift\+|⇧/, "Shift ")] : null];
    }));
  });
  assert.deepEqual(tips, {
    point: ["Point", "V"],
    inspect: ["Inspect", "I"],
    pencil: ["Draw", "D"],
    text: ["Text", "T"],
    comment: ["Comment", "C"],
    more: ["More", "."],
    voice: ["Microphone", "M"],
    voicemenu: null,
    end: ["Pause", "Esc"],
  });
  // A tip shows only while the pointer rests on its tool.
  const shows = (name) => tool(page, name).evaluate((button) => getComputedStyle(button.parentElement.querySelector(".hint")).opacity);
  assert.equal(await shows("inspect"), "0");
  await tool(page, "inspect").hover();
  await eventually(() => false, 250);
  assert.equal(await shows("inspect"), "1");
  await page.close();
});

test("undo and redo are in the More panel, not on the toolbar: undo asks pi to take the last change back, and redo can be pressed only when pi says a change can be put back", { skip }, async () => {
  const page = await toolbarPage();
  const bar = await toolbar(page);
  assert.equal(bar.tools.includes("undo") || bar.tools.includes("redo"), false);
  assert.equal(await canRedo(page), false);
  await fromMore(page, "undo");
  await page.waitForTimeout(150);
  assert.deepEqual(heard.filter((said) => said.type !== "hello"), [{ type: "undo" }]);
  // The panel stays open, to take back more than one.
  assert.equal((await menu(page, "more")).open, true);
  channel.tell({ redo: true });
  await page.waitForFunction(() => window.__talkman.state?.redo === true);
  assert.equal(await canRedo(page), true);
  await fromMore(page, "redo");
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "redo" });
  channel.tell({ redo: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.redo);
  assert.equal(await canRedo(page), false);
  await page.close();
});

/** Opens the More panel, which the pointer passing onto More may already have opened. */
async function menuOpens(page) {
  if ((await menu(page, "more")).open) return;
  await tool(page, "more").click();
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"]').hidden);
}

/** The More panel's Undo, Redo and Reset, as a designer meets them: in their order, by the name each is known by, and whether each can be pressed. */
const acts = (page) =>
  page.evaluate(() =>
    [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll('.menu[data-menu="more"] .acts [role="menuitem"]')].map((item) => ({ item: item.dataset.item, name: item.getAttribute("aria-label"), on: !item.disabled, tip: item.querySelector(".side")?.textContent ?? null })),
  );

test("Reset is in the More panel, to the left of Undo and Redo: it can be pressed only when pi says there is a change to reset, asks pi to reset, and the panel stays open", { skip }, async () => {
  const page = await toolbarPage();
  const now = await acts(page);
  assert.deepEqual(now.map(({ item, name, on }) => [item, name, on]), [["reset", "Reset", false], ["undo", "Undo", true], ["redo", "Redo", false]]);
  // Each has its tip: Undo and Redo with their keys, Reset with what it does.
  assert.match(now[0].tip, /every change/);
  assert.match(now[1].tip, /^Undo .*Z$/);
  assert.match(now[2].tip, /^Redo .*Z$/);
  await menuOpens(page);
  // Pressed while there is nothing to reset, it asks nothing.
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="reset"]').click({ force: true });
  await page.waitForTimeout(150);
  assert.deepEqual(heard.filter((said) => said.type !== "hello"), []);
  channel.tell({ reset: true });
  await page.waitForFunction(() => window.__talkman.state?.reset === true);
  assert.equal((await acts(page))[0].on, true);
  await fromMore(page, "reset");
  await page.waitForTimeout(150);
  assert.deepEqual(heard.filter((said) => said.type !== "hello"), [{ type: "reset" }]);
  // The panel stays open, as it does after Undo: one Undo brings it all back.
  assert.equal((await menu(page, "more")).open, true);
  channel.tell({ reset: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.reset);
  assert.equal((await acts(page))[0].on, false);
  await page.close();
});

test("Reset, Undo and Redo sit side by side within the More panel in every theme and shade, whole and in order, wherever the toolbar is", { skip }, async () => {
  const page = await toolbarPage();
  for (const [theme, shade] of [["graphite", "light"], ["graphite", "dark"], ["humanist", "light"], ["cyanic", "dark"]]) {
    for (const place of ["b", "l", "t"]) {
      await page.evaluate(([theme, shade, place]) => {
        localStorage.setItem("__talkman_theme", theme);
        localStorage.setItem("__talkman_shade", shade);
        localStorage.setItem("__talkman_place", place);
      }, [theme, shade, place]);
      await page.reload();
      await page.waitForFunction(() => window.__talkman?.state);
      channel.tell({ reset: true, redo: true });
      await page.waitForFunction(() => window.__talkman.state?.reset === true);
      await page.mouse.move(...(place === "l" ? [10, 300] : place === "t" ? [640, 10] : await nearBottom(page)));
      await tool(page, "more").hover();
      await menuOpens(page);
      const laid = await ofBar(page, (bar) => {
        const panel = bar.querySelector('.menu[data-menu="more"]').getBoundingClientRect();
        const items = [...bar.querySelectorAll('.menu[data-menu="more"] .acts [role="menuitem"]')];
        return {
          order: items.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((item) => item.dataset.item),
          inside: items.every((item) => {
            const box = item.getBoundingClientRect();
            return box.left >= panel.left && box.right <= panel.right && box.top >= panel.top && box.bottom <= panel.bottom && box.left >= 0 && box.right <= innerWidth;
          }),
          oneRow: new Set(items.map((item) => Math.round(item.getBoundingClientRect().top))).size === 1,
          whole: items.every((item) => item.scrollWidth <= item.clientWidth),
          words: items[0].textContent.startsWith("Reset"),
        };
      });
      assert.deepEqual(laid, { order: ["reset", "undo", "redo"], inside: true, oneRow: true, whole: true, words: true }, `${theme} ${shade} at ${place}`);
      await page.keyboard.press("Escape");
    }
  }
  await page.evaluate(() => ["__talkman_theme", "__talkman_shade", "__talkman_place"].forEach((key) => localStorage.removeItem(key)));
  await page.close();
});

test("the toolbar keeps out of the way of work on the page, and shows by itself when there is something to see", { skip }, async () => {
  const page = await marksPage();
  // A page that has just found pi shows it for a moment, so that it is known to be there.
  await toolbarIs(page, (bar) => bar?.shown, "it shows when the page joins");
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => !bar.shown, "and goes", 4000);
  // While the pointer is held down from up the page, as in drawing or dragging, coming near the bottom does not bring it.
  await page.mouse.down();
  await page.mouse.move(...(await nearBottom(page)), { steps: 4 });
  await page.waitForTimeout(300);
  assert.equal((await toolbar(page)).shown, false);
  await page.mouse.up();
  await toolbarIs(page, (bar) => bar.shown, "let go near the bottom, it shows");
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => !bar.shown, "gone again");
  // pi starts on something, and finishes: each shows it for a moment, wherever the pointer is.
  channel.tell({ working: true });
  await toolbarIs(page, (bar) => bar.shown, "it shows when pi starts working");
  await toolbarIs(page, (bar) => !bar.shown, "and goes while pi works", 4000);
  channel.tell({ working: undefined, line: "Changed src/page.jsx." });
  await toolbarIs(page, (bar) => bar.shown, "it shows when pi is done");
  await toolbarIs(page, (bar) => !bar.shown, "and goes", 5000);
  await page.close();
});

/** Something of the toolbar's, read in the page: `read` is given the toolbar. */
const ofBar = (page, read) => page.evaluate(`(${read})(document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar"))`);
/** A menu over the toolbar: whether it is open, and its items' words. */
const menu = (page, name) =>
  ofBar(page, `(bar) => {
    const box = bar.querySelector('.menu[data-menu="${name}"]');
    return { open: !box.hidden, items: [...box.querySelectorAll('[role^="menuitem"]')].filter((item) => !item.closest("[hidden]") && !item.closest(".sub")).map((item) => item.dataset.item + (item.getAttribute("aria-checked") === "true" ? "*" : "")) };
  }`);

test("the toolbar's look: corners of 12 and 8, a hairline of shadow in place of a border, and the tool that is on drawn filled", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await keepHumanist(page);
  const look = await ofBar(page, (bar) => {
    const of = (name) => bar.querySelector(`[data-tool="${name}"]`);
    const filled = (name) => getComputedStyle(of(name).querySelector(".fills")).fill !== "none";
    return { bar: getComputedStyle(bar).borderRadius, button: getComputedStyle(of("more")).borderRadius, track: getComputedStyle(bar.querySelector(".tools")).backgroundColor, pill: bar.querySelector(".pill"), onBack: getComputedStyle(of("point")).backgroundColor, onColour: getComputedStyle(of("point")).color, shadow: getComputedStyle(bar).boxShadow, border: getComputedStyle(bar).borderTopWidth,
      point: filled("point"), inspect: filled("inspect"), pencil: filled("pencil") };
  });
  assert.equal(look.bar, "12px");
  assert.equal(look.button, "8px");
  // Each tool is a button by itself: no track behind them and no pill. The one that is on is light blue, with a dark blue icon.
  assert.deepEqual([look.track, look.pill, look.onBack, look.onColour], ["rgba(0, 0, 0, 0)", null, "rgba(59, 130, 246, 0.15)", "rgb(29, 78, 216)"]);
  assert.equal(look.border, "0px");
  assert.match(look.shadow, /0px 0px 0px 1px/);
  assert.deepEqual([look.point, look.inspect, look.pencil], [true, false, false]);
  await tool(page, "pencil").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.deepEqual(await ofBar(page, (bar) => ["point", "pencil"].map((name) => getComputedStyle(bar.querySelector(`[data-tool="${name}"] .fills`)).fill !== "none")), [false, true]);
  await page.close();
});

test("Comment is the fifth tool of the switch, with C, and its icon is filled while it is on", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  // Kept off the toolbar, it is in the More panel.
  assert.deepEqual((await toolbar(page)).tools.slice(0, 6), ["status", "point", "inspect", "pencil", "text", "more"]);
  await pinned(page, "comment");
  assert.deepEqual((await toolbar(page)).tools.slice(0, 7), ["status", "point", "inspect", "pencil", "text", "comment", "more"]);
  assert.equal(await ofBar(page, (bar) => [...bar.querySelectorAll('.tools [role="radio"]')].map((one) => one.dataset.tool).join()), "point,inspect,pencil,text,comment");
  await tool(page, "comment").click();
  await toolbarIs(page, (now) => now.on === "comment" && now.lit, "Comment is on, and it is lit");
  assert.equal(channel.tool, "comment");
  assert.equal(await ofBar(page, (bar) => getComputedStyle(bar.querySelector('[data-tool="comment"] .fills')).fill !== "none"), true);
  await page.mouse.move(200, 100);
  await page.keyboard.press("KeyV");
  await toolbarIs(page, (now) => now.on === "point", "V is Point again");
  await page.keyboard.press("KeyC");
  await toolbarIs(page, (now) => now.on === "comment", "C is Comment");
  await page.close();
});

/** The comments on a page: each pin's number, whether it is fading, and the card that is open with its notes and what is typed. */
const comments = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const card = root.querySelector(".comment .card:not([hidden])");
    const all = root.querySelector("button.sendall");
    return {
      pins: [...root.querySelectorAll(".comment:not(.gone) .pin")].map((pin) => pin.textContent),
      fading: root.querySelectorAll(".comment.gone").length,
      card: card ? { notes: [...card.querySelectorAll(".said")].map((note) => note.textContent), typed: card.querySelector("textarea").value, focused: root.activeElement === card.querySelector("textarea") } : null,
      all: all && !all.hidden ? all.textContent.trim() : null,
    };
  });
const commentsAre = async (page, test, what) => {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await comments(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
};
const sentComments = () => heard.filter((said) => said.type === "comments").map((said) => said.comments.map((one) => `${one.all.map((each) => `${each.tag} ${each.text}`).join()}: ${one.notes.join(" | ")}`));
async function commentPage() {
  const page = await toolbarPage();
  await pinned(page, "comment");
  await tool(page, "comment").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "comment");
  await page.mouse.move(200, 100);
  await page.evaluate(() => {
    window.clicks = 0;
    window.keys = [];
    document.addEventListener("click", () => window.clicks++);
    document.addEventListener("keydown", (event) => window.keys.push(event.code));
  });
  return page;
}

test("with Comment on a click leaves a comment to type at once; Enter leaves it there, and it can be opened again and added to", { skip }, async () => {
  const page = await commentPage();
  await page.mouse.click(...(await middle(page, "Welcome")));
  let now = await commentsAre(page, (now) => now.card?.focused, "a card to type in");
  assert.deepEqual([now.pins, now.card.notes, now.all], [["1"], [], null]);
  assert.equal(await page.evaluate(() => window.clicks ?? 0), 0);
  await page.keyboard.type("make it bigger vip");
  assert.deepEqual(await page.evaluate(() => window.keys ?? []), []);
  await page.keyboard.press("Enter");
  now = await commentsAre(page, (now) => !now.card, "the card closes");
  assert.deepEqual([now.pins, now.all], [["1"], "Send all 1"]);
  assert.deepEqual(sentComments(), []);
  // A second, on something else. Another tool on, they are still there.
  await page.mouse.click(...(await middle(page, "Two")));
  await commentsAre(page, (now) => now.card?.focused && now.pins.length === 2, "a second card");
  await page.keyboard.type("too loud");
  await page.keyboard.press("Enter");
  channel.setTool("point");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "comment");
  now = await commentsAre(page, (now) => !now.card, "closed");
  assert.deepEqual([now.pins, now.all], [["1", "2"], "Send all 2"]);
  // A pin opens its thread, and what is typed there is added to it.
  await page.locator("talkman-overlay").locator(".comment .pin").first().click();
  now = await commentsAre(page, (now) => now.card?.focused, "the thread is open");
  assert.deepEqual(now.card.notes, ["make it bigger vip"]);
  await page.keyboard.type("and bolder");
  await page.keyboard.press("Enter");
  await page.locator("talkman-overlay").locator(".comment .pin").first().click();
  now = await commentsAre(page, (now) => now.card, "open again");
  assert.deepEqual(now.card.notes, ["make it bigger vip", "and bolder"]);
  // Escape closes it, and ends nothing.
  await page.keyboard.press("Escape");
  await commentsAre(page, (now) => !now.card && now.pins.length === 2, "closed with Escape");
  assert.equal(heard.some((said) => said.type === "end"), false);
  await page.close();
});

test("a comment is sent by itself with Command Enter or its Send button, and fades away; the rest stay until Send all", { skip }, async () => {
  const page = await commentPage();
  for (const [words, note] of [["Welcome", "one"], ["Two", "two"], ["Words", "three"]]) {
    await page.mouse.click(...(await middle(page, words)));
    await commentsAre(page, (now) => now.card?.focused, "a card");
    await page.keyboard.type(note);
    await page.keyboard.press("Enter");
    await commentsAre(page, (now) => !now.card, "left");
  }
  // Command Enter sends the one that is open, with what is typed.
  await page.locator("talkman-overlay").locator(".comment .pin").nth(1).click();
  await commentsAre(page, (now) => now.card?.focused, "the second is open");
  await page.keyboard.type("more");
  await page.keyboard.press("ControlOrMeta+Enter");
  await eventually(() => sentComments().length === 1);
  assert.deepEqual(sentComments(), [["button Two: two | more"]]);
  let now = await commentsAre(page, (now) => now.pins.length === 2 && now.fading === 1, "it fades");
  assert.equal(now.all, "Send all 2");
  // The Send button of a comment sends that one.
  await page.locator("talkman-overlay").locator(".comment .pin").first().click();
  await commentsAre(page, (now) => now.card, "the first is open");
  await page.locator("talkman-overlay").locator(".comment .card:not([hidden]) button.go").click();
  await eventually(() => sentComments().length === 2);
  assert.deepEqual(sentComments()[1], ["h1 Welcome: one"]);
  // What is sent another way leaves the comments where they are.
  await commentsAre(page, (now) => now.pins.length === 1, "one is left");
  // A new one and the one left go together with Send all, and then none is left.
  await page.mouse.click(...(await middle(page, "Welcome")));
  await commentsAre(page, (now) => now.card?.focused, "a card");
  await page.keyboard.type("four");
  await page.keyboard.press("Enter");
  await page.locator("talkman-overlay").locator("button.sendall").click();
  await eventually(() => sentComments().length === 3);
  assert.deepEqual(sentComments()[2].sort(), ["h1 Welcome: four", "p Words: three"].sort());
  now = await commentsAre(page, (now) => now.pins.length === 0 && now.all === null, "none is left");
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".comment"), null, { timeout: 5000 });
  await page.close();
});

test("a comment with nothing typed is not left, one can be deleted, and pi not taking them leaves them there", { skip }, async () => {
  const page = await commentPage();
  await page.mouse.click(...(await middle(page, "Welcome")));
  await commentsAre(page, (now) => now.card?.focused, "a card");
  await page.keyboard.press("Enter");
  await commentsAre(page, (now) => !now.card && now.pins.length === 0, "nothing was left");
  await page.mouse.click(...(await middle(page, "Welcome")));
  await commentsAre(page, (now) => now.card?.focused, "a card");
  await page.keyboard.type("keep");
  await page.keyboard.press("Enter");
  await page.mouse.click(...(await middle(page, "Two")));
  await commentsAre(page, (now) => now.card?.focused, "a card");
  await page.keyboard.type("drop");
  await page.keyboard.press("Enter");
  await page.locator("talkman-overlay").locator(".comment .pin").nth(1).click();
  await commentsAre(page, (now) => now.card, "open");
  await page.locator("talkman-overlay").locator(".comment .card:not([hidden]) button.bin").click();
  await commentsAre(page, (now) => now.pins.length === 1 && now.all === "Send all 1", "deleted");
  // pi gone from the page's reach: Send all is refused, and the comment stays.
  await page.route("**/comment", (route) => route.fulfill({ status: 503, body: "no" }));
  await page.locator("talkman-overlay").locator("button.sendall").click();
  await page.waitForTimeout(400);
  const now = await comments(page);
  assert.deepEqual([now.pins.length, now.fading], [1, 0]);
  assert.deepEqual(sentComments(), []);
  await page.close();
});

test("More opens a panel of all the tools: one chosen there is the tool, and a tool unpinned leaves the toolbar once it is no longer on, until it is pinned again", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await keepHumanist(page);
  assert.equal((await menu(page, "more")).open, false);
  await tool(page, "more").click();
  assert.deepEqual(await menu(page, "more"), { open: true, items: ["reset", "undo", "redo", "point*", "inspect", "pencil", "text", "comment", "dials", "theme"] });
  // Each tool has its icon. Its keys are in a tip out to the left of its row, which shows while the pointer is on the row.
  assert.deepEqual(await ofBar(page, (bar) => [bar.querySelectorAll('.menu[data-menu="more"] .row:not(.theme) > [data-item] svg').length, bar.querySelectorAll('.menu[data-menu="more"] [data-item] kbd').length]), [5, 0]);
  const side = (name) => ofBar(page, `(bar) => {
    const item = bar.querySelector('.menu[data-menu="more"] [data-item="${name}"]');
    const tip = (item.closest(".row") ?? item).querySelector(".side");
    return { keys: tip.textContent, shows: getComputedStyle(tip).opacity === "1", left: tip.getBoundingClientRect().right <= bar.querySelector('.menu[data-menu="more"]').getBoundingClientRect().left };
  }`);
  assert.deepEqual(await side("pencil"), { keys: "D", shows: false, left: true });
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="pencil"]').hover();
  await page.waitForTimeout(250);
  assert.deepEqual(await side("pencil"), { keys: "D", shows: true, left: true });
  assert.match((await side("undo")).keys, /Z$/);
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="pencil"]').click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.equal((await menu(page, "more")).open, false);
  // The tool that is on is lit in the panel as the microphone is: light blue, with its icon filled. Chosen again there, it is off, and the tool is Point.
  await tool(page, "more").click();
  assert.deepEqual((await menu(page, "more")).items, ["reset", "undo", "redo", "point", "inspect", "pencil*", "text", "comment", "dials", "theme"]);
  assert.deepEqual(await ofBar(page, (bar) => {
    const row = bar.querySelector('.menu [data-item="pencil"]').closest(".row");
    return [getComputedStyle(row).backgroundColor, getComputedStyle(row.querySelector(".fills")).fill !== "none", getComputedStyle(bar.querySelector('.menu [data-item="text"]').closest(".row")).backgroundColor];
  }), ["rgba(59, 130, 246, 0.15)", true, "rgba(0, 0, 0, 0)"]);
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="pencil"]').click();
  await page.waitForFunction(() => window.__talkman.state?.tool !== "pencil");
  assert.equal(channel.tool, "point");
  await fromMore(page, "pencil");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  // Unpinned while it is the tool, the pencil stays on the toolbar, drawn as the one on, until another tool is.
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-pin="pencil"]').click();
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu [data-pin="pencil"]').getAttribute("aria-pressed")), "false");
  await toolbarIs(page, (now) => now.on === "pencil" && now.lit && now.tools.includes("pencil"), "the pencil stays while it is on");
  // A click away closes the panel, and the page is not given the click.
  await page.mouse.click(200, 100);
  assert.equal((await menu(page, "more")).open, false);
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "point").click();
  await toolbarIs(page, (now) => now.on === "point" && !now.tools.includes("pencil"), "the pencil has left the toolbar");
  // It is kept when the page is loaded again.
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now?.shown && !now.tools.includes("pencil") && now.tools.includes("point"), "still unpinned after a reload");
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-pin="pencil"]').click();
  await toolbarIs(page, (now) => now.tools.includes("pencil"), "pinned again");
  await page.keyboard.press("Period");
  assert.equal((await menu(page, "more")).open, false);
  await page.close();
});

test("on a page that has kept nothing, Point is the only tool on the toolbar and the others are in More until pinned", { skip }, async () => {
  const page = await toolbarPage();
  await page.evaluate(() => localStorage.removeItem("__talkman_unpinned"));
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  const bar = await toolbarIs(page, (now) => now?.shown, "the toolbar shows");
  assert.deepEqual(bar.tools.filter((name) => name !== "voicemenu" && name !== "voice"), ["status", "point", "more", "end"]);
  assert.equal(await ofBar(page, (bar) => bar.querySelector(".tools").classList.contains("one")), true);
  // They are in the More panel, each with a pin that puts it on the toolbar, and that is kept.
  await tool(page, "more").click();
  assert.deepEqual(await ofBar(page, (bar) => [...bar.querySelectorAll(".menu [data-pin]")].map((pin) => pin.dataset.pin + (pin.getAttribute("aria-pressed") === "true" ? "*" : ""))), ["point*", "inspect", "pencil", "text", "comment"]);
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-pin="comment"]').click();
  await toolbarIs(page, (now) => now.tools.includes("comment"), "Comment pinned");
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("__talkman_unpinned")).sort()), ["inspect", "pencil", "text"]);
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  const kept = await toolbarIs(page, (now) => now?.shown, "the toolbar shows after a reload");
  assert.deepEqual(kept.tools.slice(0, 4), ["status", "point", "comment", "more"]);
  await page.close();
});

test("a page that kept its pins keeps exactly them: all five, or none at all, and then the tool that is on shows by itself, Point too", { skip }, async () => {
  const page = await toolbarPage();
  await keepPins(page, []);
  assert.deepEqual((await toolbar(page)).tools.slice(0, 7), ["status", "point", "inspect", "pencil", "text", "comment", "more"]);
  // With Point unpinned too, it still shows while it is the tool, by itself, as any tool that is on does.
  await keepPins(page, ["point", "inspect", "pencil", "text", "comment"]);
  let bar = await toolbar(page);
  assert.equal(bar.on, "point");
  assert.deepEqual(bar.tools.slice(0, 3), ["status", "point", "more"]);
  assert.deepEqual(await ofBar(page, (bar) => [bar.querySelector(".tools").hidden, bar.querySelector(".tools").classList.contains("one")]), [false, true]);
  // A tool turned on shows by itself, drawn as the one on, until it is off again.
  await page.mouse.move(200, 100);
  await page.keyboard.press("KeyD");
  bar = await toolbarIs(page, (now) => now.on === "pencil" && now.tools.includes("pencil"), "the pencil shows while it is on");
  assert.equal(bar.lit, true);
  assert.deepEqual(bar.tools.slice(0, 3), ["status", "pencil", "more"]);
  assert.deepEqual(await ofBar(page, (bar) => [bar.querySelector(".tools").hidden, bar.querySelector(".tools").classList.contains("one")]), [false, true]);
  await page.keyboard.press("KeyV");
  bar = await toolbarIs(page, (now) => now.on === "point" && !now.tools.includes("pencil") && now.tools.includes("point"), "the pencil leaves, and Point shows in its stead");
  assert.deepEqual(bar.tools.slice(0, 3), ["status", "point", "more"]);
  await page.close();
});

test("the tool that is on shows on the toolbar even when it is not pinned, drawn as the one on, and More is not lit for it; it leaves when another is chosen", { skip }, async () => {
  const page = await toolbarPage();
  const moreLook = () => ofBar(page, (bar) => {
    const more = bar.querySelector('[data-tool="more"]');
    return [more.classList.contains("lit"), getComputedStyle(more).backgroundColor, getComputedStyle(more).color];
  });
  await page.mouse.move(200, 100);
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now?.shown, "the toolbar shows");
  const unlit = await moreLook();
  await fromMore(page, "pencil");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  const bar = await toolbarIs(page, (now) => now.tools.includes("pencil"), "the pencil shows while it is on");
  // In its own place among the tools, drawn as the one on.
  assert.deepEqual(bar.tools.slice(0, 4), ["status", "point", "pencil", "more"]);
  assert.equal(bar.on, "pencil");
  assert.equal(bar.lit, true);
  assert.equal(await ofBar(page, (bar) => bar.querySelector(".tools").classList.contains("one")), false);
  // More is drawn as it always is, with the pointer away from it.
  await page.mouse.move(...(await nearBottom(page)));
  await page.waitForTimeout(400);
  assert.deepEqual(await moreLook(), unlit);
  // Its pin in the panel still says it is not pinned.
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu [data-pin="pencil"]').getAttribute("aria-pressed")), "false");
  // Another tool chosen, it leaves the toolbar again.
  await tool(page, "point").click();
  await toolbarIs(page, (now) => now.on === "point" && !now.tools.includes("pencil"), "the pencil has left the toolbar");
  // A tool turned on by its key shows too, and pinned while it is on it stays when it is off.
  await page.mouse.move(200, 100);
  await page.keyboard.press("KeyT");
  await toolbarIs(page, (now) => now.on === "text" && now.tools.includes("text"), "Text shows while it is on");
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-pin="text"]').click();
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu [data-pin="text"]').getAttribute("aria-pressed")), "true");
  await page.keyboard.press("Period");
  await page.mouse.move(200, 100);
  await page.keyboard.press("KeyV");
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now.on === "point" && now.tools.includes("text"), "Text pinned stays");
  // Nothing is lit any more for a tool that is in the panel.
  assert.equal(await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector("style").textContent.includes(".lit")), false);
  await page.close();
});

/** Waits for the More panel to be open, or not. */
async function moreIs(page, open, what, ms = 1000) {
  const until = Date.now() + ms;
  while ((await menu(page, "more")).open !== open && Date.now() < until) await page.waitForTimeout(20);
  assert.equal((await menu(page, "more")).open, open, what);
}

/** Where the middle of something of the toolbar's is. */
const middleOf = (page, selector) =>
  ofBar(page, `(bar) => {
    const box = bar.querySelector('${selector}').getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  }`);

/** Checks that More opens under the pointer and stays open across to its panel and the Theme menu, and closes a moment after the pointer is gone. */
async function hoverMore(page, where) {
  await page.mouse.move(...(await middleOf(page, '[data-tool="more"]')), { steps: 4 });
  await moreIs(page, true, `${where}: More opens with the pointer on it`);
  // Across the gap to the panel, and into it, it stays open.
  await page.mouse.move(...(await middleOf(page, '.menu[data-menu="more"] [data-item="pencil"]')), { steps: 12 });
  await page.waitForTimeout(400);
  assert.equal((await menu(page, "more")).open, true, `${where}: open over the panel`);
  // And over Theme, and across into the menu beside it.
  await page.mouse.move(...(await middleOf(page, '.menu [data-item="theme"]')), { steps: 6 });
  await page.waitForTimeout(100);
  await page.mouse.move(...(await middleOf(page, '.menu .sub [data-item="dark"]')), { steps: 8 });
  await page.waitForTimeout(400);
  assert.equal((await menu(page, "more")).open, true, `${where}: open over the Theme menu`);
  // Back over the button it is still open.
  await page.mouse.move(...(await middleOf(page, '[data-tool="more"]')), { steps: 12 });
  await page.waitForTimeout(400);
  assert.equal((await menu(page, "more")).open, true, `${where}: open back over More`);
  // Away from it all, it stays for a moment, and then is closed.
  const [x, y] = await middleOf(page, '[data-tool="end"]');
  await page.mouse.move(x, y);
  await page.waitForTimeout(60);
  assert.equal((await menu(page, "more")).open, true, `${where}: not closed at once`);
  await page.waitForTimeout(400);
  assert.equal((await menu(page, "more")).open, false, `${where}: closed a moment after the pointer left`);
}

test("More opens with the pointer on it, stays open across to its panel and its Theme menu, and closes a moment after the pointer leaves, wherever the toolbar is", { skip }, async () => {
  const page = await toolbarPage();
  assert.equal((await menu(page, "more")).open, false);
  await hoverMore(page, "at the bottom");
  for (const place of ["l", "t", "r", "br", "tl"]) {
    await page.evaluate((to) => localStorage.setItem("__talkman_place", to), place);
    await page.reload();
    await page.waitForFunction(() => window.__talkman?.state);
    const [x, y] = await page.evaluate((to) => [to.includes("l") ? 20 : to.includes("r") ? innerWidth - 20 : innerWidth / 2, to === "l" || to === "r" ? innerHeight / 2 : to.includes("t") ? 20 : innerHeight - 20], place);
    await page.mouse.move(x, y);
    // In a corner it is one button until the pointer is on it.
    if (place.length === 2) await page.mouse.move(...(await middleOf(page, '[data-tool="end"]')));
    await toolbarIs(page, (bar) => bar?.shown && bar.place === place && bar.tools.includes("more"), `the toolbar shows at ${place}`);
    await hoverMore(page, `at ${place}`);
  }
  await page.close();
});

test("a click on More keeps its panel open after the pointer leaves, and another closes it; a touch does not open it by passing over it", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "more").click();
  assert.equal((await menu(page, "more")).open, true);
  await page.mouse.move(...(await middleOf(page, '[data-tool="end"]')));
  await page.waitForTimeout(500);
  assert.equal((await menu(page, "more")).open, true, "clicked open, it stays");
  await tool(page, "more").click();
  assert.equal((await menu(page, "more")).open, false, "a second click closes it");
  await page.waitForTimeout(400);
  assert.equal((await menu(page, "more")).open, false, "and it stays closed with the pointer still on More");
  // Opened by hover, a tool chosen in it closes it.
  await page.mouse.move(...(await middleOf(page, '[data-tool="end"]')));
  await page.mouse.move(...(await middleOf(page, '[data-tool="more"]')));
  await moreIs(page, true, "opened again by hover");
  await page.mouse.move(...(await middleOf(page, '.menu[data-menu="more"] [data-item="inspect"]')), { steps: 8 });
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  assert.equal((await menu(page, "more")).open, false, "a tool chosen closes it");
  await tool(page, "point").click();
  // A touch or a pen passing over it does not open it; a tap does.
  await page.mouse.move(...(await middleOf(page, '[data-tool="end"]')));
  await page.waitForTimeout(400);
  await ofBar(page, (bar) => bar.querySelector('[data-tool="more"]').dispatchEvent(new PointerEvent("pointerenter", { pointerType: "touch" })));
  await page.waitForTimeout(100);
  assert.equal((await menu(page, "more")).open, false, "a touch passing over does not open it");
  await ofBar(page, (bar) => bar.querySelector('[data-tool="more"]').click());
  assert.equal((await menu(page, "more")).open, true, "a tap opens it");
  await ofBar(page, (bar) => bar.querySelector('[data-tool="more"]').click());
  assert.equal((await menu(page, "more")).open, false, "and another closes it");
  // With the status panel open, passing over More does not close it: More then opens with a click.
  await tool(page, "status").click();
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".panel").hidden);
  await page.mouse.move(...(await middleOf(page, '[data-tool="more"]')), { steps: 4 });
  await page.waitForTimeout(300);
  assert.deepEqual([(await menu(page, "more")).open, await ofBar(page, (bar) => bar.querySelector(".panel").hidden)], [false, false], "the status panel stays open");
  await tool(page, "more").click();
  assert.deepEqual([(await menu(page, "more")).open, await ofBar(page, (bar) => bar.querySelector(".panel").hidden)], [true, true], "a click opens More in its place");
  await page.keyboard.press("Escape");
  // The microphone's arrow still opens only with a click.
  channel.tell({ hearing: undefined, computer: "off", mics: [{ id: "a", name: "Built-in" }], mic: "a" });
  await page.waitForFunction(() => window.__talkman.state?.mics?.length === 1);
  await page.mouse.move(...(await middleOf(page, '[data-tool="voicemenu"]')), { steps: 4 });
  await page.waitForTimeout(300);
  assert.equal((await menu(page, "voice")).open, false, "the microphone's arrow does not open by hover");
  await page.close();
});

test("the arrow beside the microphone is as tall as the microphone, in each look, and as wide where the toolbar stands upright", { skip }, async () => {
  const page = await toolbarPage();
  channel.tell({ hearing: undefined, computer: "off", mics: [{ id: "a", name: "Built-in" }], mic: "a" });
  await page.waitForFunction(() => window.__talkman.state?.mics?.length === 1);
  const sizes = () => ofBar(page, (bar) => {
    const box = (name) => bar.querySelector(`[data-tool="${name}"]`).getBoundingClientRect();
    const [arrow, mic] = [box("voicemenu"), box("voice")];
    return { arrow: [arrow.width, arrow.height, arrow.top, arrow.left], mic: [mic.width, mic.height, mic.top, mic.left] };
  });
  for (const theme of ["plain", "cyanic", "graphite"]) {
    await ofBar(page, `(bar) => { if ("${theme}" === "plain") delete bar.dataset.theme; else bar.dataset.theme = "${theme}"; }`);
    const flat = await sizes();
    assert.ok(flat.mic[1] > 20, "the microphone has a height to compare with");
    assert.equal(flat.arrow[1], flat.mic[1], `${theme}: as tall`);
    assert.equal(flat.arrow[2], flat.mic[2], `${theme}: and level with it`);
    assert.ok(flat.arrow[0] < flat.mic[0], `${theme}: and still narrower`);
  }
  await ofBar(page, (bar) => { delete bar.dataset.theme; bar.dataset.place = "l"; });
  const upright = await sizes();
  assert.equal(upright.arrow[0], upright.mic[0], "upright: as wide");
  assert.equal(upright.arrow[3], upright.mic[3], "upright: and in line with it");
  assert.ok(upright.arrow[1] < upright.mic[1], "upright: and still shorter");
  await page.close();
});

test("the microphone is filled and blue while pi listens and a plain outline while it does not; its arrow opens the microphones there are and whether the computer is heard", { skip }, async () => {
  const page = await toolbarPage();
  await keepHumanist(page);
  channel.tell({ hearing: undefined, computer: "off", mics: [{ id: "a", name: "Built-in" }, { id: "b", name: "Desk" }], mic: "a" });
  await page.waitForFunction(() => window.__talkman.state?.mics?.length === 2);
  const look = () => ofBar(page, (bar) => {
    const button = bar.querySelector('[data-tool="voice"]');
    return { back: getComputedStyle(button).backgroundColor, filled: getComputedStyle(button.querySelector(".fills")).fill !== "none", struck: Boolean(button.querySelector(".struck")), pressed: button.getAttribute("aria-pressed"), pulses: getComputedStyle(button.querySelector("svg")).animationName !== "none" };
  });
  let now = await look();
  assert.match(now.back, /rgba\(59, 130, 246, 0\.15\)/);
  assert.deepEqual([now.filled, now.struck, now.pressed, now.pulses], [true, false, "false", true]);
  // The computer has no button of its own any more.
  assert.equal((await toolbar(page)).tools.includes("computer"), false);
  await tool(page, "voicemenu").click();
  assert.deepEqual(await menu(page, "voice"), { open: true, items: ["a*", "b", "computer"] });
  heard.length = 0;
  await page.locator("talkman-overlay").locator('.menu[data-menu="voice"] [data-item="b"]').click();
  assert.equal(await eventually(() => heard.some((said) => said.type === "mic" && said.id === "b")), true);
  await page.locator("talkman-overlay").locator('.menu[data-menu="voice"] [data-item="computer"]').click();
  assert.equal(await eventually(() => heard.some((said) => said.type === "computer")), true);
  channel.tell({ computer: "on", mic: "b" });
  await page.waitForFunction(() => window.__talkman.state?.computer === "on");
  assert.deepEqual(await menu(page, "voice"), { open: true, items: ["a", "b*", "computer*"] });
  // Not listening: an outline, in grey, with no line through it.
  channel.tell({ hearing: "off" });
  await page.waitForFunction(() => window.__talkman.state?.hearing === "off");
  now = await look();
  assert.deepEqual([now.filled, now.struck, now.pressed, now.pulses], [false, false, "true", false]);
  assert.equal(now.back, "rgba(0, 0, 0, 0)");
  // Where the computer cannot be heard the panel has no switch for it, and a pi with no hearing has no arrow.
  channel.tell({ computer: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.computer);
  assert.deepEqual((await menu(page, "voice")).items, ["a", "b*"]);
  channel.tell({ hearing: "none" });
  await toolbarIs(page, (bar) => !bar.tools.includes("voice") && !bar.tools.includes("voicemenu"), "no microphone and no arrow");
  await page.close();
});

test("the status panel's last line is typed on: Enter asks pi what was typed, Shift Enter is a new line, and the app hears none of it", { skip }, async () => {
  const page = await shortcutPage();
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "status").click();
  const asked = () => ofBar(page, (bar) => {
    const area = bar.querySelector(".panel textarea.ask");
    return { there: Boolean(area), typed: area?.value, focused: bar.getRootNode().activeElement === area, hint: area?.placeholder };
  });
  let now = await asked();
  assert.deepEqual(now, { there: true, typed: "", focused: true, hint: "Ask Talkman…" });
  heard.length = 0;
  await page.keyboard.type("make the title vip");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("and blue");
  assert.equal((await asked()).typed, "make the title vip\nand blue");
  assert.deepEqual(kinds(), []);
  await page.keyboard.press("Enter");
  assert.equal(await eventually(() => heard.some((said) => said.type === "ask")), true);
  assert.deepEqual(heard.filter((said) => said.type === "ask"), [{ type: "ask", text: "make the title vip\nand blue" }]);
  assert.equal((await asked()).typed, "");
  // Nothing typed, nothing asked. And no key of it was the app's, or a shortcut.
  await page.keyboard.press("Enter");
  await page.waitForTimeout(150);
  assert.equal(heard.filter((said) => said.type === "ask").length, 1);
  assert.deepEqual(await page.evaluate(() => window.keys), []);
  assert.deepEqual(kinds().filter((kind) => kind !== "ask"), []);
  await page.close();
});

test("a ring close around the light says how much of the model's limit is used: nothing until pi says, green as it fills, and red when little is left", { skip }, async () => {
  const page = await toolbarPage();
  await keepHumanist(page);
  const ring = () => ofBar(page, (bar) => {
    const box = bar.querySelector(".status .ring");
    const used = box.querySelector(".used");
    const [around, light] = [box.getBoundingClientRect(), bar.querySelector(".status .light").getBoundingClientRect()];
    const mid = (one) => [(one.left + one.right) / 2, (one.top + one.bottom) / 2];
    return {
      shown: !box.hasAttribute("hidden") && getComputedStyle(box).display !== "none",
      dash: used.getAttribute("stroke-dasharray"),
      colour: getComputedStyle(used).stroke,
      // Round the light, and close to it: no more than 4 px out from its edge.
      close: Math.abs(mid(around)[0] - mid(light)[0]) < 0.6 && Math.abs(mid(around)[1] - mid(light)[1]) < 0.6 && around.width > light.width && around.width <= light.width + 8,
      says: box.getAttribute("aria-label"),
    };
  });
  const told = async (usage) => {
    channel.tell({ usage });
    await page.waitForFunction((to) => window.__talkman.state?.usage === to, usage);
    return ring();
  };
  assert.equal((await ring()).shown, false);
  // Behind what is used, the whole ring in grey: what is left.
  await told(0.4);
  assert.deepEqual(await ofBar(page, (bar) => {
    const [track, used] = [bar.querySelector(".status .ring .track"), bar.querySelector(".status .ring .used")];
    return [getComputedStyle(track).stroke, track.getAttribute("r") === used.getAttribute("r"), track.compareDocumentPosition(used) === Node.DOCUMENT_POSITION_FOLLOWING, getComputedStyle(track).fill];
  }), ["rgba(0, 0, 0, 0.15)", true, true, "none"]);
  assert.deepEqual(await told(0.4), { shown: true, dash: "40 100", colour: "rgb(34, 197, 94)", close: true, says: "40% of the limit used" });
  assert.deepEqual(await told(0), { shown: true, dash: "0 100", colour: "rgb(34, 197, 94)", close: true, says: "0% of the limit used" });
  assert.deepEqual(await told(0.92), { shown: true, dash: "92 100", colour: "rgb(239, 68, 68)", close: true, says: "92% of the limit used" });
  assert.deepEqual(await told(1), { shown: true, dash: "100 100", colour: "rgb(239, 68, 68)", close: true, says: "100% of the limit used" });
  channel.tell({ usage: undefined });
  await page.waitForFunction(() => window.__talkman.state?.usage === undefined);
  assert.equal((await ring()).shown, false);
  await page.close();
});

test("Theme, last in the More panel, opens a menu beside it: the look of the toolbar is chosen there, and whether it is light, dark or as the system is, and the page keeps both", { skip }, async () => {
  const page = await toolbarPage();
  const look = () => ofBar(page, (bar) => {
    const style = getComputedStyle(bar);
    return { theme: bar.dataset.theme, shade: bar.dataset.shade, radius: style.borderRadius, gel: style.backgroundImage.includes("gradient"), back: style.backgroundColor, image: style.backgroundImage, end: getComputedStyle(bar.querySelector('[data-tool="end"]')).backgroundImage, shine: getComputedStyle(bar, "::before").backgroundImage };
  });
  const sub = () => ofBar(page, (bar) => {
    const row = bar.querySelector('.menu [data-item="theme"]');
    const box = row.parentElement.querySelector(".sub");
    return {
      last: row.closest(".menu").lastElementChild.contains(row), icon: Boolean(row.querySelector("svg")) && Boolean(row.querySelector("svg.chevron")), says: row.textContent,
      open: getComputedStyle(box).display !== "none",
      items: [...box.querySelectorAll('[role="menuitemradio"]')].map((item) => item.dataset.item + (item.getAttribute("aria-checked") === "true" ? "*" : "")),
      inside: box.getBoundingClientRect().right <= innerWidth && box.getBoundingClientRect().left >= 0,
      beside: box.getBoundingClientRect().left >= row.closest(".menu").getBoundingClientRect().right - 4 || box.getBoundingClientRect().right <= row.closest(".menu").getBoundingClientRect().left + 4,
    };
  });
  const pick = (item) => page.locator("talkman-overlay").locator(`.menu .sub [data-item="${item}"]`).click();
  // A page that kept Humanist and no shade, as every page did before Graphite, goes on as the system is, and looks as it did.
  await keepHumanist(page);
  const plain = await look();
  assert.deepEqual([plain.theme, plain.shade, plain.radius, plain.gel, plain.back], ["humanist", "system", "12px", false, "rgba(255, 255, 255, 0.9)"]);
  await tool(page, "more").click();
  let now = await sub();
  assert.deepEqual([now.last, now.icon, now.says, now.open], [true, true, "ThemeHumanist", false]);
  await page.locator("talkman-overlay").locator('.menu [data-item="theme"]').hover();
  now = await sub();
  assert.deepEqual([now.open, now.inside, now.beside, now.items], [true, true, true, ["graphite", "humanist*", "cyanic", "system*", "light", "dark"]]);
  await pick("cyanic");
  now = await sub();
  assert.deepEqual([now.says, now.items], ["ThemeCyanic", ["graphite", "humanist", "cyanic*", "system*", "light", "dark"]]);
  const cyanic = await look();
  assert.deepEqual([cyanic.theme, cyanic.radius, cyanic.gel], ["cyanic", "9999px", true]);
  // Dark, whatever the page is: the plain toolbar is then the dark one.
  await pick("humanist");
  await pick("dark");
  assert.equal((await look()).shade, "dark");
  // Cyanic in the dark is the same gel with the lights off: a darker capsule, and a fainter shine on it.
  await pick("cyanic");
  const unlit = await look();
  assert.equal(unlit.gel, true);
  assert.notEqual(unlit.image, cyanic.image);
  // The last button is red gel in Cyanic, lit or not.
  assert.match(cyanic.end, /rgb\(238, 58, 63\)/);
  assert.match(unlit.end, /rgb\(156, 32, 38\)/);
  assert.notEqual(unlit.shine, cyanic.shine);
  await pick("humanist");
  assert.notEqual((await look()).back, "rgba(255, 255, 255, 0.9)");
  await pick("light");
  assert.equal((await look()).back, "rgba(255, 255, 255, 0.9)");
  await pick("cyanic");
  // Kept for the app.
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "there again");
  assert.deepEqual([(await look()).theme, (await look()).shade], ["cyanic", "light"]);
  await page.evaluate(() => {
    localStorage.removeItem("__talkman_theme");
    localStorage.removeItem("__talkman_shade");
  });
  await page.close();
});

test("a page that has kept nothing gets Graphite, dark: DialKit's own panel, menus, controls and icons, light where it is chosen, and kept once chosen", { skip }, async () => {
  const page = await toolbarPage();
  // Dark whatever the system is, as DialKit is.
  await page.emulateMedia({ colorScheme: "light" });
  channel.tell({ computer: "off", mics: [{ id: "a", name: "Built-in" }], mic: "a" });
  await page.waitForFunction(() => window.__talkman.state?.mics?.length === 1);
  const look = () => ofBar(page, (bar) => {
    const style = (element) => getComputedStyle(element);
    const of = (selector) => bar.querySelector(selector);
    const more = of('.menu[data-menu="more"]');
    return {
      theme: bar.dataset.theme, shade: bar.dataset.shade,
      bar: [style(bar).backgroundColor, style(bar).borderRadius, style(bar).borderTopWidth, style(bar).backdropFilter, style(bar).boxShadow, style(bar).fontFamily, style(bar).fontSize],
      // The tool that is on is DialKit's chosen option: a quiet fill and the strongest text, no colour.
      on: [style(of('.tools [aria-checked="true"]')).backgroundColor, style(of('.tools [aria-checked="true"]')).color],
      // A tool that is not on has DialKit's one solid icon colour, and its strokes are DialKit's 1.25 at 16px.
      off: [style(of('[data-tool="inspect"]')).color, style(of('[data-tool="inspect"] svg')).strokeWidth, style(of('[data-tool="inspect"]')).borderRadius],
      lit: style(of('[data-tool="voice"]')).backgroundColor,
      end: style(of('[data-tool="end"]')).backgroundColor,
      menu: [style(more).backgroundColor, style(more).borderRadius, style(more).padding],
      row: [style(more.querySelector(".row")).minHeight, style(more.querySelector(".row")).borderRadius],
      // DialKit's check, and its line icons heavier (1.5 at 16px).
      tick: [style(of(".sub .tick path")).d, style(of(".sub .tick")).strokeWidth, style(of(".chevron")).strokeWidth],
      sub: style(of(".menu .sub")).backgroundColor,
      switch: [style(of(".menu .switch")).backgroundColor, style(of(".menu .switch i")).backgroundColor, style(of(".menu .switch")).borderRadius],
      panel: [style(of(".panel")).backgroundColor, style(of(".panel")).borderRadius, style(of(".panel")).borderTopColor],
    };
  });
  const dark = await look();
  assert.deepEqual([dark.theme, dark.shade], ["graphite", "dark"]);
  assert.deepEqual(dark.bar, ["rgb(32, 32, 33)", "14px", "0px", "blur(20px)", "rgba(255, 255, 255, 0.106) 0px 0px 0px 1px inset, rgba(0, 0, 0, 0.25) 0px 4px 16px 0px", "system-ui, sans-serif", "13px"]);
  assert.deepEqual(dark.on, ["rgba(255, 255, 255, 0.11)", "rgb(247, 247, 247)"]);
  assert.deepEqual(dark.off, ["rgb(217, 217, 217)", "1.875px", "8px"]);
  assert.equal(dark.lit, "rgba(255, 255, 255, 0.11)");
  assert.equal(dark.end, "rgba(255, 255, 255, 0.055)");
  assert.deepEqual(dark.menu, ["rgb(32, 32, 33)", "15px", "6px"]);
  assert.deepEqual(dark.row, ["36px", "8px"]);
  assert.deepEqual(dark.tick, ['path("M 4.5 12.75 L 9.75 18 L 19.5 6.75")', "2.25px", "2.25px"]);
  assert.equal(dark.sub, "rgb(32, 32, 33)");
  assert.deepEqual(dark.switch, ["rgba(255, 255, 255, 0.11)", "rgb(247, 247, 247)", "10px"]);
  assert.deepEqual(dark.panel, ["rgb(32, 32, 33)", "14px", "rgba(255, 255, 255, 0.106)"]);
  // The Theme menu lists Graphite first, and says it is the one.
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu [data-item="theme"]').hover();
  const items = () => ofBar(page, (bar) => [...bar.querySelectorAll(".menu .sub [role=menuitemradio]")].map((item) => item.dataset.item + (item.getAttribute("aria-checked") === "true" ? "*" : "")));
  assert.deepEqual(await items(), ["graphite*", "humanist", "cyanic", "system", "light", "dark*"]);
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu [data-item="theme"]').textContent), "ThemeGraphite");
  // Light: DialKit's light tokens.
  await page.locator("talkman-overlay").locator('.menu .sub [data-item="light"]').click();
  // Its controls ease from one colour to the next, as DialKit's do.
  await page.waitForTimeout(300);
  const light = await look();
  assert.deepEqual(light.bar.slice(0, 5), ["rgb(240, 240, 241)", "14px", "0px", "blur(20px)", "rgba(0, 0, 0, 0.1) 0px 0px 0px 1px inset, rgba(0, 0, 0, 0.06) 0px 2px 10px 0px"]);
  assert.deepEqual(light.on, ["rgba(0, 0, 0, 0.12)", "rgba(0, 0, 0, 0.9)"]);
  assert.equal(light.off[0], "rgb(38, 38, 38)");
  assert.equal(light.menu[0], "rgb(240, 240, 241)");
  assert.equal(light.panel[0], "rgb(240, 240, 241)");
  // Kept, both.
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "there again");
  assert.deepEqual(await ofBar(page, (bar) => [bar.dataset.theme, bar.dataset.shade]), ["graphite", "light"]);
  // Humanist chosen from here looks as it always did, its icons as they were drawn; and a shade that was never chosen is kept with it, so a reload does not change it.
  await page.evaluate(() => localStorage.removeItem("__talkman_shade"));
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "there again");
  assert.deepEqual(await ofBar(page, (bar) => [bar.dataset.theme, bar.dataset.shade]), ["graphite", "system"]);
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu [data-item="theme"]').hover();
  await page.locator("talkman-overlay").locator('.menu .sub [data-item="humanist"]').click();
  const humanist = await ofBar(page, (bar) => {
    const style = (element) => getComputedStyle(element);
    return [style(bar).backgroundColor, style(bar).borderRadius, style(bar).backdropFilter, style(bar.querySelector('.tools [aria-checked="true"]')).backgroundColor, style(bar.querySelector(".sub .tick path")).d, style(bar.querySelector('[data-tool="inspect"] svg')).strokeWidth, style(bar.querySelector(".menu")).backgroundColor];
  });
  assert.deepEqual(humanist, ["rgba(255, 255, 255, 0.9)", "12px", "none", "rgba(59, 130, 246, 0.15)", 'path("M 20 6 L 9 17 L 4 12")', "2px", "rgb(255, 255, 255)"]);
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem("__talkman_theme"), localStorage.getItem("__talkman_shade")]), ["humanist", "system"]);
  // A page that kept this look under the name it first had goes on in it, and keeps it under the name it has now.
  await page.evaluate(() => {
    localStorage.setItem("__talkman_theme", "obsidian");
    localStorage.setItem("__talkman_shade", "light");
  });
  await page.reload();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "there again");
  assert.deepEqual(await ofBar(page, (bar) => [bar.dataset.theme, bar.dataset.shade]), ["graphite", "light"]);
  assert.deepEqual(await page.evaluate(() => [localStorage.getItem("__talkman_theme"), localStorage.getItem("__talkman_shade")]), ["graphite", "light"]);
  await page.close();
});

test("the status panel is light where the page is, and dark where it is dark, in Humanist", { skip }, async () => {
  const page = await toolbarPage();
  await keepHumanist(page);
  await tool(page, "status").click();
  const back = () => ofBar(page, (bar) => getComputedStyle(bar.querySelector(".panel")).backgroundColor);
  await page.emulateMedia({ colorScheme: "light" });
  assert.equal(await back(), "rgb(255, 255, 255)");
  assert.equal(await ofBar(page, (bar) => getComputedStyle(bar.querySelector(".panel")).borderRadius), "12px");
  await page.emulateMedia({ colorScheme: "dark" });
  assert.equal(await back(), "rgb(12, 12, 12)");
  await page.close();
});

/** The end button's two lines, as they are turned: an X while Talkman is open, a T while it is folded to one button. */
const endLines = (page) => ofBar(page, (bar) => [...bar.querySelectorAll('[data-tool="end"] svg path')].map((line) => getComputedStyle(line).transform));

test("the toolbar ends with a grey button that puts Talkman away: pi is asked to end, and nothing changes until pi says", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await keepHumanist(page);
  const bar = await toolbar(page);
  // The microphone's arrow is there only where pi has said what there is to choose.
  assert.deepEqual(bar.tools.filter((name) => name !== "voicemenu"), ["status", "point", "inspect", "pencil", "text", "more", "voice", "end"]);
  // The light is beside the dots, with a divider between it and the tools.
  assert.deepEqual(await ofBar(page, (bar) => [...bar.children].filter((one) => !one.matches(".panel")).slice(0, 4).map((one) => one.className.split(" ")[0])), ["handle", "status", "rule", "tools"]);
  assert.equal(await tool(page, "end").getAttribute("aria-label"), "Pause");
  const background = painted(await tool(page, "end").evaluate((button) => getComputedStyle(button).backgroundColor));
  assert.match(background, /^rgba\(0, 0, 0, 0\.0[4-9]\d*\)$/, `grey: ${background}`);
  await tool(page, "end").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "end" });
  assert.deepEqual((await toolbar(page)).tools.at(-1), "end");
  assert.equal((await toolbar(page)).folded, false);
  await page.close();
});

test("while pi works the last button is a stop button, and Escape stops too: pi is asked to stop what it is doing, and not to pause", { skip }, async () => {
  const page = await shortcutPage();
  const last = () => ofBar(page, (bar) => {
    const end = bar.querySelector('[data-tool="end"]');
    const shown = (name) => getComputedStyle(end.querySelector(name)).opacity === "1";
    return { label: end.getAttribute("aria-label"), tip: end.parentElement.querySelector(".hint").textContent, square: shown(".square"), lines: shown(".a") };
  });
  assert.deepEqual(await last(), { label: "Pause", tip: "PauseEsc", square: false, lines: true });
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state?.working === true);
  await page.waitForTimeout(400);
  assert.deepEqual(await last(), { label: "Stop", tip: "StopEsc", square: true, lines: false });
  heard.length = 0;
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "end").click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(kinds(), ["stop", "stop"]);
  channel.tell({ working: false });
  await page.waitForFunction(() => window.__talkman.state?.working === false);
  await page.waitForTimeout(400);
  assert.deepEqual(await last(), { label: "Pause", tip: "PauseEsc", square: false, lines: true });
  await page.close();
});

test("put away, Talkman is one button that is always there: its X has turned to a T, no key is taken from the app, and a click asks pi to start again", { skip }, async () => {
  const page = await shortcutPage();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar.shown, "open");
  await page.waitForTimeout(500);
  const open = await endLines(page);
  channel.tell({ resting: true });
  await page.mouse.move(200, 100);
  const away = await toolbarIs(page, (bar) => bar.folded && bar.shown, "folded, and shown with the pointer up the page");
  assert.deepEqual(away.tools, ["end"]);
  assert.equal(away.box[2] <= 40 && away.box[3] <= 40, true, `a small square: ${away.box}`);
  assert.equal(await tool(page, "end").getAttribute("aria-label"), "Start Talkman");
  await page.waitForTimeout(500);
  const folded = await endLines(page);
  assert.equal(folded.length, 2);
  assert.notDeepEqual(folded, open);
  // Its keys are the app's again.
  heard.length = 0;
  await page.keyboard.press("KeyD");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(() => window.keys.length), 2);
  assert.deepEqual(kinds(), []);
  assert.equal(channel.tool, "point");
  await tool(page, "end").click();
  assert.equal(await eventually(() => heard.some((said) => said.type === "start")), true);
  assert.equal((await toolbar(page)).folded, true);
  channel.tell({ resting: undefined });
  await page.mouse.move(...(await nearBottom(page)));
  const back = await toolbarIs(page, (bar) => !bar.folded && bar.shown, "open again");
  assert.equal(back.tools.length > 5, true);
  await page.close();
});

/** Where the toolbar's dots are, once the pointer has been brought to the toolbar so that it shows. */
async function gripOf(page) {
  const at = (await toolbar(page)).box;
  await page.mouse.move(at[0] + at[2] / 2, at[1] + at[3] / 2);
  await toolbarIs(page, (bar) => bar.shown && !bar.folded, "shown, to be dragged");
  return ofBar(page, (bar) => {
    const box = bar.querySelector(".handle").getBoundingClientRect();
    return { x: box.left, y: box.top, width: box.width, height: box.height };
  });
}

/** Drags the toolbar by its handle to a place on the page, given as shares of its width and height. */
async function dragBar(page, [fx, fy]) {
  const from = await gripOf(page);
  const to = await page.evaluate(([x, y]) => [innerWidth * x, innerHeight * y], [fx, fy]);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
}

test("the toolbar is dragged by the dots at its left to rest at a side or a corner, which the page keeps: under the top it opens downward, and at a side it stands upright", { skip }, async () => {
  const page = await toolbarPage();
  const first = await toolbar(page);
  assert.equal(first.place, "b");
  // The dots are before every tool.
  assert.equal(await ofBar(page, (bar) => bar.querySelector(".handle").getBoundingClientRect().right <= bar.querySelector('[data-tool="point"]').getBoundingClientRect().left), true);
  // Dragged, it follows the pointer.
  const handle = await gripOf(page);
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(300, 300, { steps: 4 });
  const held = await toolbar(page);
  assert.equal(held.shown && Math.abs(held.box[1] - 300) < 40, true, `it is under the pointer: ${held.box}`);
  await page.mouse.move(...(await page.evaluate(() => [innerWidth / 2, 30])), { steps: 4 });
  await page.mouse.up();
  await toolbarIs(page, (bar) => bar.place === "t" && bar.box[1] === 16 && bar.middle, "it rests under the top, in the middle");
  // Near the top is where it shows now, and its More panel opens below it.
  await page.mouse.move(200, await page.evaluate(() => innerHeight - 10));
  await toolbarIs(page, (bar) => !bar.shown, "the bottom is no longer its place");
  await page.mouse.move(200, 20);
  await toolbarIs(page, (bar) => bar.shown, "the top is");
  await tool(page, "more").click();
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu[data-menu="more"]').getBoundingClientRect().top >= bar.getBoundingClientRect().bottom), true);
  await page.keyboard.press("Escape");
  // Kept through a reload.
  await page.reload();
  await page.mouse.move(200, 20);
  await toolbarIs(page, (bar) => bar?.place === "t" && bar.shown, "kept");
  // At the left it stands upright, in the middle of the side, and shows near that side.
  await dragBar(page, [0.02, 0.5]);
  const left = await toolbarIs(page, (bar) => bar.place === "l" && bar.box[0] === 16, "it rests at the left");
  assert.equal(left.box[3] > left.box[2] * 3, true, `upright: ${left.box}`);
  const tall = await page.evaluate(() => innerHeight);
  await toolbarIs(page, (bar) => Math.abs(bar.box[1] + bar.box[3] / 2 - tall / 2) <= 1, "in the middle of the side");
  await page.mouse.move(await page.evaluate(() => innerWidth - 10), 200);
  await toolbarIs(page, (bar) => !bar.shown, "away from the left it goes");
  await page.mouse.move(10, 200);
  await toolbarIs(page, (bar) => bar.shown, "near the left it shows");
  await tool(page, "more").click();
  assert.equal(await ofBar(page, (bar) => bar.querySelector('.menu[data-menu="more"]').getBoundingClientRect().left >= bar.getBoundingClientRect().right), true);
  await page.close();
});

test("in a corner the toolbar is one small button, always there, that opens out while the pointer is on it", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  await dragBar(page, [0.97, 0.97]);
  await page.mouse.move(200, 100);
  const corner = await toolbarIs(page, (bar) => bar.place === "br" && bar.folded && bar.shown, "folded in the corner, and shown with the pointer away");
  assert.deepEqual(corner.tools, ["end"]);
  assert.equal(await page.evaluate(([left, top, width, height]) => [innerWidth - left - width, innerHeight - top - height], corner.box).then((gaps) => gaps.join()), "16,16");
  // Talkman is on: nothing was asked of pi.
  assert.deepEqual(kinds(), []);
  await page.mouse.move(corner.box[0] + corner.box[2] / 2, corner.box[1] + corner.box[3] / 2);
  const open = await toolbarIs(page, (bar) => !bar.folded && bar.tools.length > 5, "it opens out under the pointer");
  assert.equal(open.box[2] > open.box[3] * 3, true, `lying flat: ${open.box}`);
  // Its right end has not moved, so the pointer is still on it.
  assert.equal(open.box[0] + open.box[2], corner.box[0] + corner.box[2]);
  await tool(page, "pencil").click();
  await toolbarIs(page, (bar) => bar.on === "pencil", "a tool is chosen from it");
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => bar.folded, "and it folds again when the pointer leaves");
  // Each corner is a place.
  for (const [to, place] of [[[0.03, 0.03], "tl"], [[0.97, 0.03], "tr"], [[0.03, 0.97], "bl"]]) {
    await dragBar(page, to);
    await toolbarIs(page, (bar) => bar.place === place, place);
  }
  await page.close();
});

test("the toolbar's light is grey while pi is ready, blue while a voice is heard, amber while pi works, and green for a moment when it is done", { skip }, async () => {
  const page = await toolbarPage();
  const colour = () => ofBar(page, (bar) => getComputedStyle(bar.querySelector(".light")).backgroundColor);
  const GREY = "rgb(156, 163, 175)";
  const BLUE = "rgb(59, 130, 246)";
  const AMBER = "rgb(245, 158, 11)";
  assert.deepEqual(await badge(page), { state: "idle", words: "Talkman" });
  assert.equal(await colour(), GREY);
  // Whether pi listens is the microphone's to say, not the light's: listening or not, it is grey.
  channel.tell({ hearing: "off" });
  await toolbarIs(page, (bar) => bar.pressed.includes("voice"), "the microphone is off");
  assert.equal((await badge(page)).state, "idle");
  channel.tell({ hearing: undefined, speaking: true });
  await toolbarIs(page, (bar) => bar.light === "Hearing you", "a voice is heard");
  assert.deepEqual([(await badge(page)).state, await colour()], ["hearing", BLUE]);
  channel.tell({ speaking: undefined, working: true });
  await toolbarIs(page, (bar) => bar.light === "Working", "working");
  assert.deepEqual([(await badge(page)).state, await colour()], ["working", AMBER]);
  // A voice heard while pi works is still seen to be heard.
  channel.tell({ speaking: true });
  await page.waitForFunction(() => window.__talkman.state?.speaking === true);
  assert.equal((await badge(page)).state, "hearing");
  channel.tell({ speaking: undefined });
  channel.tell({ working: false, line: "Changed src/page.jsx." });
  const done = await toolbarIs(page, (bar) => bar.light === "Changed src/page.jsx.", "what changed");
  assert.equal((await badge(page)).state, "done");
  assert.notEqual(await colour(), GREY);
  assert.equal(done.tipMatches, true);
  assert.equal(done.tipCentred, true);
  // Green only for a moment: then grey again, with what changed still in its tip.
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".light").dataset.state === "idle", null, { timeout: 6000 });
  assert.equal(await colour(), GREY);
  assert.equal((await toolbar(page)).light, "Changed src/page.jsx.");
  // A page that joins with a line already said is not green for it.
  await page.reload();
  await page.waitForFunction(() => window.__talkman?.state?.line);
  assert.equal((await badge(page)).state, "idle");
  await page.close();
});

test("the toolbar's microphone says whether pi is listening, and asks pi to switch", { skip }, async () => {
  const page = await toolbarPage();
  // Nothing said of hearing: pi is listening.
  assert.equal((await toolbar(page)).tools.includes("voice"), true);
  await tool(page, "voice").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "voice" });
  // Only pi's word changes what is shown: the click by itself does not.
  assert.deepEqual((await toolbar(page)).pressed, []);
  channel.tell({ hearing: "off" });
  await toolbarIs(page, (bar) => bar.pressed.includes("voice"), "the microphone shows it is off");
  // A pi with no hearing at all has no microphone to switch.
  channel.tell({ hearing: "none" });
  await toolbarIs(page, (bar) => !bar.tools.includes("voice"), "the microphone is gone");
  channel.tell({ hearing: undefined });
  await toolbarIs(page, (bar) => bar.tools.includes("voice") && !bar.pressed.includes("voice"), "listening again");
  await page.close();
});

// The dials: a toggle like the microphone, and the page layer following the store of dials the app was given.

/**
 * Puts a pretend store of dials on the page, as the app's dial layer would. It behaves as DialKit 3's store
 * does (spikes/dials shows it on the real one): panels as configs with flat values by path; the global
 * listeners hear only panels come and go, and a panel's own listeners hear its values change; a write is
 * taken only for a dial the panel has; and a panel with an id keeps its values when it goes, so that one
 * registered again under that id gets back every value that was moved from the last one's start.
 */
const pretendDials = (page) =>
  page.evaluate(() => {
    /** By id: the values, the starting values, and whether the panel is there. */
    const records = new Map();
    const everyone = new Set();
    const each = new Map();
    const call = (listeners) => {
      for (const listener of [...(listeners ?? [])]) listener();
    };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const live = (id) => (records.get(id)?.there ? records.get(id) : null);
    window.dialCalls = [];
    window.dialResets = [];
    window.__talkmanDials = {
      getPanels: () => [...records.values()].filter((record) => record.there).map((record) => ({ id: record.id, name: record.id, controls: [], values: record.values, shortcuts: {} })),
      getPanel: (id) => (live(id) ? { id, name: id, controls: [], values: live(id).values, shortcuts: {} } : undefined),
      getValues: (id) => ({ ...(records.get(id)?.values ?? {}) }),
      getDefaults: (id) => (records.get(id) ? { ...records.get(id).defaults } : undefined),
      updateValues: (id, values) => {
        window.dialCalls.push([id, values]);
        const record = live(id);
        if (!record) return;
        let changed = false;
        for (const [path, value] of Object.entries(values)) {
          if (!(path in record.values) || same(record.values[path], value)) continue;
          record.values = { ...record.values, [path]: value };
          changed = true;
        }
        if (changed) call(each.get(id));
      },
      resetValues: (id) => {
        window.dialResets.push(id);
        const record = live(id);
        if (!record) return;
        record.values = { ...record.defaults };
        call(each.get(id));
      },
      subscribe: (id, listener) => {
        if (!each.has(id)) each.set(id, new Set());
        each.get(id).add(listener);
        return () => each.get(id)?.delete(listener);
      },
      subscribeGlobal: (listener) => {
        everyone.add(listener);
        return () => everyone.delete(listener);
      },
    };
    window.dialPanels = {
      /** A panel registered with its starting values. One kept under its id keeps what was moved from the last start. */
      add(id, defaults) {
        const kept = records.get(id);
        const values = {};
        for (const [path, start] of Object.entries(defaults)) {
          const was = kept?.values[path];
          values[path] = was === undefined || same(was, start) || same(was, kept.defaults[path]) ? start : was;
        }
        records.set(id, { id, values, defaults: { ...defaults }, there: true });
        call(each.get(id));
        call(everyone);
      },
      /** A dial moved on the panel: only the panel's own listeners hear it. */
      move(id, values) {
        const record = live(id);
        record.values = { ...record.values, ...values };
        call(each.get(id));
      },
      /** The panel goes; its values are kept under its id. */
      remove(id) {
        if (records.get(id)) records.get(id).there = false;
        call(everyone);
      },
    };
  });
/** What pi was told of dials, in order. */
const dialsTold = () => heard.filter((said) => said.type === "dialValues").map((said) => said.values);

/** The DialKit switch in the More panel, and the More button, as they look. */
const dialKit = (page) =>
  ofBar(page, (bar) => {
    const item = bar.querySelector('.menu[data-menu="more"] [data-item="dials"]');
    const more = bar.querySelector('[data-tool="more"]');
    return {
      role: item.getAttribute("role"),
      words: item.firstElementChild.textContent,
      checked: item.getAttribute("aria-checked"),
      disabled: item.disabled,
      making: [item.dataset.dials ?? null, more.dataset.dials ?? null],
      pulses: [getComputedStyle(item.querySelector(".switch i")).animationName !== "none", getComputedStyle(more.querySelector("svg")).animationName !== "none"],
      tip: item.querySelector(".side")?.textContent ?? null,
    };
  });

test("the dials: a DialKit switch in the More panel, under the tools and above Theme, built as Computer audio's; no button or pin on the toolbar, and no key", { skip }, async () => {
  const page = await toolbarPage();
  assert.equal(await ofBar(page, (bar) => Boolean(bar.querySelector('[data-tool="dials"], [data-pin="dials"]'))), false);
  await tool(page, "more").click();
  assert.deepEqual((await menu(page, "more")).items, ["reset", "undo", "redo", "point*", "inspect", "pencil", "text", "comment", "dials", "theme"]);
  // The same markup as Computer audio's switch: a checkbox item, its name, and the switch with its knob.
  assert.deepEqual(await ofBar(page, (bar) => {
    const item = bar.querySelector('.menu[data-menu="more"] [data-item="dials"]');
    return [item.parentElement.classList.contains("menu"), [...item.children].map((child) => child.tagName + (child.className ? `.${child.className}` : "")), Boolean(item.querySelector(".switch > i"))];
  }), [true, ["SPAN", "SPAN.switch"], true]);
  let now = await dialKit(page);
  assert.deepEqual([now.role, now.words, now.checked, now.disabled], ["menuitemcheckbox", "DialKit", "false", false]);
  // A click says dials, changes nothing until pi says, and leaves the panel open, as Computer audio's does.
  heard.length = 0;
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="dials"]').click();
  assert.equal(await eventually(() => kinds().includes("dials")), true);
  assert.deepEqual(kinds(), ["dials"]);
  assert.equal((await dialKit(page)).checked, "false");
  assert.equal((await menu(page, "more")).open, true);
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  assert.equal((await dialKit(page)).checked, "true");
  // On, the switch is drawn as Computer audio's is on.
  const look = (which) => ofBar(page, `(bar) => getComputedStyle(bar.querySelector('.menu [data-item="${which}"] .switch')).backgroundColor + " " + getComputedStyle(bar.querySelector('.menu [data-item="${which}"] .switch i')).transform`);
  await page.waitForTimeout(250);
  const dials = await look("dials");
  channel.tell({ computer: "on" });
  await tool(page, "voicemenu").click();
  await page.waitForTimeout(250);
  assert.equal(dials, await look("computer"));
  await page.mouse.click(200, 100);
  // No key: Option D is Draw's, and says nothing of the dials.
  channel.tell({ dials: undefined, computer: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.dials);
  heard.length = 0;
  await page.keyboard.press("Alt+KeyD");
  await page.waitForTimeout(200);
  assert.equal(kinds().includes("dials"), false);
  await page.close();
});

test("the dials: while a panel is made the DialKit switch and the More button pulse slowly; where the app cannot have them the switch is disabled with why", { skip }, async () => {
  const page = await toolbarPage();
  let now = await dialKit(page);
  assert.deepEqual([now.making, now.pulses], [[null, null], [false, false]]);
  // Making: the switch is on, and it and More pulse, so it is seen with the panel shut.
  channel.tell({ dials: "making" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "making");
  now = await dialKit(page);
  assert.deepEqual([now.checked, now.making, now.pulses], ["true", ["making", "making"], [true, true]]);
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  now = await dialKit(page);
  assert.deepEqual([now.checked, now.making, now.pulses], ["true", [null, null], [false, false]]);
  // Where the app cannot have them: disabled, off, and its tip says why.
  channel.tell({ dials: "none", dialsWhy: "DialKit needs React, Solid, Svelte or Vue." });
  await page.waitForFunction(() => window.__talkman.state?.dials === "none");
  now = await dialKit(page);
  assert.deepEqual([now.checked, now.disabled, now.tip], ["false", true, "DialKit needs React, Solid, Svelte or Vue."]);
  heard.length = 0;
  await tool(page, "more").click();
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="dials"]').click({ force: true });
  await page.waitForTimeout(150);
  assert.equal(kinds().includes("dials"), false);
  // Off again: back as it was, with no tip.
  channel.tell({ dials: undefined, dialsWhy: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.dials);
  now = await dialKit(page);
  assert.deepEqual([now.checked, now.disabled, now.tip], ["false", false, null]);
  await page.close();
});

test("the dials: a panel's values are told to pi as soon as it appears, and once after a change settles; a panel not of talkman is never told", { skip }, async () => {
  const page = await toolbarPage();
  await pretendDials(page);
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  heard.length = 0;
  await page.evaluate(() => {
    window.dialPanels.add("talkman:card", { radius: 12, shadow: true });
    window.dialPanels.add("other", { size: 3 });
  });
  await page.waitForTimeout(300);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 12, shadow: true } }]);
  // Moved twice within 50 ms: told once, with the last.
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.move("talkman:card", { radius: 14 });
    await new Promise((done) => setTimeout(done, 40));
    window.dialPanels.move("talkman:card", { radius: 18 });
    window.dialPanels.move("other", { size: 9 });
  });
  await page.waitForTimeout(500);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 18, shadow: true } }]);
  // Off, nothing is told.
  channel.tell({ dials: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.dials);
  heard.length = 0;
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30 }));
  await page.waitForTimeout(400);
  assert.deepEqual(dialsTold(), []);
  await page.close();
});

test("the dials: values pi sets are put into the store once, when their panel is there", { skip }, async () => {
  const page = await toolbarPage();
  await pretendDials(page);
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  channel.tell({ dialSet: { "talkman:card": { radius: 20 } } });
  await page.waitForFunction(() => window.dialCalls.length > 0);
  // Told again, as every state is, the same values are not set a second time.
  channel.tell({ line: "Changed src/card.jsx." });
  await page.waitForTimeout(700);
  assert.deepEqual(await page.evaluate(() => window.dialCalls), [["talkman:card", { radius: 20 }]]);
  await page.close();
  // Told before the panel is there, they are set when it appears, and what pi is first told of it is them.
  channel.tell({ dialSet: undefined });
  const later = await toolbarPage();
  await pretendDials(later);
  channel.tell({ dialSet: { "talkman:card": { radius: 24 } } });
  await later.waitForFunction(() => window.__talkman.state?.dialSet);
  await later.waitForTimeout(600);
  assert.deepEqual(await later.evaluate(() => window.dialCalls), []);
  heard.length = 0;
  await later.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12, shadow: true }));
  await later.waitForTimeout(300);
  assert.deepEqual(await later.evaluate(() => window.dialCalls), [["talkman:card", { radius: 24 }]]);
  assert.deepEqual(dialsTold()[0], { "talkman:card": { radius: 24, shadow: true } });
  channel.tell({ line: "Nothing changed." });
  await later.waitForTimeout(600);
  assert.equal(await later.evaluate(() => window.dialCalls.length), 1);
  await later.close();
});

/** A page with the pretend store and the dials on. */
async function dialsPage() {
  const page = await toolbarPage();
  await pretendDials(page);
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  return page;
}

test("the dials: a panel that goes and comes back, as a fresh render does, gets back the values pi set, and pi is not told the file's", { skip }, async () => {
  const page = await dialsPage();
  channel.tell({ dialSet: { "talkman:card": { radius: 20 } } });
  await page.waitForFunction(() => window.__talkman.state?.dialSet);
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForFunction(() => window.dialCalls.length === 1);
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.remove("talkman:card");
    await new Promise((done) => setTimeout(done, 50));
    window.dialPanels.add("talkman:card", { radius: 12 });
  });
  await page.waitForTimeout(500);
  const calls = await page.evaluate(() => window.dialCalls);
  assert.equal(calls.length, 2);
  assert.deepEqual([calls[1][0], calls[1][1].radius], ["talkman:card", 20]);
  assert.equal(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card").radius), 20);
  assert.equal(dialsTold().some((told) => told["talkman:card"]?.radius === 12), false);
  await page.close();
});

test("the dials: a panel that goes and comes back gets back where the designer moved it, and pi is not told the file's", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30 }));
  await page.waitForTimeout(400);
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.remove("talkman:card");
    await new Promise((done) => setTimeout(done, 50));
    window.dialPanels.add("talkman:card", { radius: 12 });
  });
  await page.waitForTimeout(500);
  const calls = await page.evaluate(() => window.dialCalls);
  assert.deepEqual(calls.map(([id, values]) => [id, values.radius]), [["talkman:card", 30]]);
  assert.equal(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card").radius), 30);
  assert.equal(dialsTold().some((told) => told["talkman:card"]?.radius === 12), false);
  await page.close();
});

test("the dials: once a run has started, a panel that comes back starts as its code starts it, though the store kept what was moved on the last, and nothing is set", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30 }));
  await page.waitForTimeout(400);
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state?.working);
  channel.tell({ working: false, line: "Changed src/card.jsx." });
  await page.waitForFunction(() => !window.__talkman.state?.working);
  await page.waitForTimeout(600);
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.remove("talkman:card");
    await new Promise((done) => setTimeout(done, 50));
    window.dialPanels.add("talkman:card", { radius: 16 });
  });
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => window.dialCalls), []);
  assert.equal(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card").radius), 16);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 16 } }]);
  await page.close();
});

test("the dials: a panel the dials were switched off and on again around starts as its code starts it, not as the store kept it", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12, shadow: true }));
  await page.waitForTimeout(300);
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30, shadow: false }));
  await page.waitForTimeout(400);
  channel.tell({ dials: undefined });
  await page.waitForFunction(() => !window.__talkman.state?.dials);
  await page.evaluate(() => window.dialPanels.remove("talkman:card"));
  channel.tell({ dials: "on" });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  heard.length = 0;
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 20, shadow: true }));
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card")), { radius: 20, shadow: true });
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 20, shadow: true } }]);
  await page.close();
});

test("the dials: a panel that goes and comes back at once, as a hot update does just after a dial was moved, keeps the move", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(() => {
    window.dialPanels.move("talkman:card", { radius: 30 });
    window.dialPanels.remove("talkman:card");
    window.dialPanels.add("talkman:card", { radius: 12 });
  });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card").radius), 30);
  assert.equal(dialsTold().some((told) => told["talkman:card"]?.radius === 12), false);
  assert.equal(dialsTold().at(-1)?.["talkman:card"]?.radius, 30);
  await page.close();
});

test("the dials: a dial moved while a run is under way is not put back on the panel the run leaves", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state?.working);
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30 }));
  await page.waitForTimeout(400);
  channel.tell({ working: false, line: "Changed src/card.jsx." });
  await page.waitForFunction(() => !window.__talkman.state?.working);
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.remove("talkman:card");
    await new Promise((done) => setTimeout(done, 50));
    window.dialPanels.add("talkman:card", { radius: 16 });
  });
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => window.dialCalls), []);
  assert.equal(await page.evaluate(() => window.__talkmanDials.getValues("talkman:card").radius), 16);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 16 } }]);
  await page.close();
});

test("the dials: values pi sets are not told back to it, even with a move waiting to be told", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 15 }));
  channel.tell({ dialSet: { "talkman:card": { radius: 20 } } });
  await page.waitForFunction(() => window.dialCalls.length === 1);
  await page.waitForTimeout(500);
  assert.deepEqual(dialsTold(), []);
  await page.close();
});

test("the dials: a store that throws and gives odd things throws nothing out of the layer, and a good panel beside the bad ones is still told", { skip }, async () => {
  const page = await toolbarPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.evaluate(() => {
    const cyclic = { radius: 1 };
    cyclic.self = cyclic;
    const good = { "talkman:good": {}, "talkman:throws": {}, "talkman:function": {}, "talkman:cyclic": {}, other: {} };
    // Each look gives something odder, and then the panels keyed by id for good: only there is the good panel.
    const answers = [
      () => {
        throw new Error("no panels");
      },
      () => null,
      () => "talkman:good",
      () => [{}, { id: 5 }, null, { id: "talkman:throws" }, { id: "talkman:function" }, { id: "talkman:cyclic" }],
      () => good,
    ];
    let asked = 0;
    window.__talkmanDials = {
      getPanels: () => answers[Math.min(asked++, answers.length - 1)](),
      getValues: (id) => {
        if (id === "talkman:throws") throw new Error("no values");
        if (id === "talkman:function") return () => 1;
        if (id === "talkman:cyclic") return cyclic;
        return { radius: 4 };
      },
      updateValues: () => {
        throw new Error("no setting");
      },
      subscribeGlobal: () => {
        throw new Error("no following");
      },
    };
  });
  channel.tell({ dials: "on", dialSet: { "talkman:good": { radius: 9 }, "talkman:throws": { radius: 9 } } });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  await page.waitForTimeout(3200);
  assert.deepEqual(errors, []);
  const told = dialsTold();
  assert.ok(told.length >= 1);
  assert.deepEqual(told[0], { "talkman:good": { radius: 4 } });
  assert.equal(told.every((values) => Object.keys(values).every((id) => id === "talkman:good")), true);
  await page.close();
});

test("the dials: with no store on the page, nothing throws and nothing is posted", { skip }, async () => {
  const page = await toolbarPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const posted = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/dials")) posted.push(request.url());
  });
  channel.tell({ dials: "on", dialSet: { "talkman:card": { radius: 20 } } });
  await page.waitForFunction(() => window.__talkman.state?.dials === "on");
  await page.waitForTimeout(1200);
  assert.deepEqual([errors, posted, dialsTold()], [[], [], []]);
  await page.close();
});

// The status panel: a small terminal over the toolbar that says what pi was asked and what it did.

/** The panel as the page shows it: whether it is open, where it is, its heading and its lines, each as [kind, words]. */
const panelOf = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar");
    const panel = bar.querySelector(".panel");
    const light = bar.querySelector('[data-tool="status"]');
    const open = Boolean(panel) && getComputedStyle(panel).display !== "none";
    const box = panel.getBoundingClientRect();
    const barBox = light.getBoundingClientRect();
    const now = panel.querySelector(".now");
    return {
      open,
      expanded: light.getAttribute("aria-expanded"),
      above: open && box.bottom <= barBox.top && box.top >= 0,
      centred: open && Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 1,
      head: panel.querySelector(".head").textContent.replace(/\s+/g, " ").trim(),
      lines: [...panel.querySelectorAll(".line")].map((line) => [line.dataset.kind, line.textContent.replace(/\s+/g, " ").trim()]),
      now: now ? now.textContent.replace(/\s+/g, " ").trim() : null,
      working: now ? now.dataset.state === "working" : null,
      tip: getComputedStyle(bar.querySelector(".tip")).display !== "none",
    };
  });
async function panelIs(page, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await panelOf(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}

test("the light is a button that opens the status panel over the toolbar; a click on it, the panel's close button, or Option L closes it", { skip }, async () => {
  const page = await toolbarPage();
  const closed = await panelOf(page);
  assert.equal(closed.open, false);
  assert.equal(closed.expanded, "false");
  await tool(page, "status").click();
  const open = await panelIs(page, (panel) => panel.open, "it opens");
  assert.equal(open.expanded, "true");
  assert.equal(open.above, true);
  assert.equal(open.centred, true);
  assert.equal(open.head, "pi · talkman");
  // The light's tip is not over the panel while it is open.
  assert.equal(open.tip, false);
  // With the panel open the toolbar stays, wherever the pointer is.
  await page.mouse.move(200, 100);
  await page.waitForTimeout(400);
  assert.equal((await toolbar(page)).shown, true);
  await tool(page, "status").click();
  await panelIs(page, (panel) => !panel.open && panel.expanded === "false" && panel.tip, "a click on the light closes it");
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => !bar.shown, "and the toolbar goes, with the pointer up the page");
  await page.keyboard.press("KeyL");
  await panelIs(page, (panel) => panel.open, "L opens it");
  await page.waitForTimeout(1700);
  assert.equal((await toolbar(page)).shown, true);
  // The light's tip says its keys.
  assert.match(await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".tip").dataset.keys), /^L$/);
  await page.locator("talkman-overlay").locator(".panel .shut").click();
  await panelIs(page, (panel) => !panel.open, "its close button closes it");
  await page.keyboard.press("Alt+KeyL");
  await panelIs(page, (panel) => panel.open, "L with the key held opens it");
  // Open, its line is typed on, so L is a letter there: Escape closes it.
  await page.keyboard.press("Escape");
  await panelIs(page, (panel) => !panel.open, "Escape closes it");
  // Nothing was asked of pi: open or closed is the page's own.
  assert.deepEqual(kinds(), []);
  await page.close();
});

test("the panel shows the lines pi sends, those from before the page joined too, each by its kind, and none twice when pi comes back", { skip }, async () => {
  channel.log("asked", "make the heading bigger");
  channel.log("pointed", 'Pointed at: <h1> "Welcome"');
  const page = await toolbarPage();
  await tool(page, "status").click();
  const first = await panelIs(page, (panel) => panel.lines.length >= 2, "the lines from before are there");
  assert.deepEqual(first.lines.slice(-2), [["asked", "> make the heading bigger"], ["pointed", 'Pointed at: <h1> "Welcome"']]);
  channel.log("doing", "Editing src/page.jsx");
  channel.log("outcome", "Changed src/page.jsx.", { ok: true });
  channel.log("model", "I made it bigger.");
  channel.log("outcome", "Nothing changed.");
  channel.log("notice", "Something is odd.", { level: "warning" });
  channel.log("trouble", "The model could not be asked: no credit");
  const all = await panelIs(page, (panel) => panel.lines.length >= first.lines.length + 6, "each new line is added");
  assert.deepEqual(all.lines.slice(-6), [
    ["doing", "Editing src/page.jsx"],
    ["outcome", "✓ Changed src/page.jsx."],
    ["model", "The model said: I made it bigger."],
    ["outcome", "Nothing changed."],
    ["notice", "Something is odd."],
    ["trouble", "The model could not be asked: no credit"],
  ]);
  // A change made is green, one not made is not, and trouble is red.
  const colours = await page.evaluate(() => [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".panel .line")].slice(-6).map((line) => getComputedStyle(line).color));
  assert.notEqual(colours[1], colours[3]);
  assert.notEqual(colours[5], colours[0]);
  assert.notEqual(colours[5], colours[1]);
  // The newest line is in sight.
  assert.equal(await page.evaluate(() => {
    const lines = document.querySelector("talkman-overlay").shadowRoot.querySelector(".panel .lines");
    return lines.scrollTop + lines.clientHeight >= lines.scrollHeight - 2;
  }), true);
  // pi goes and comes back, and sends what it has again: no line is shown twice.
  const count = all.lines.length;
  channel.close();
  await page.waitForFunction(() => window.__talkman.state === null);
  await channel.open(port);
  await page.waitForFunction(() => window.__talkman.state, null, { timeout: 15_000 });
  channel.log("doing", "Reading src/page.jsx");
  const back = await panelIs(page, (panel) => panel.lines.at(-1)?.[1] === "Reading src/page.jsx", "the new line is there");
  assert.equal(back.lines.length, count + 1);
  await page.close();
});

test("while pi works the panel's last line counts the seconds, and otherwise waits", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "status").click();
  const idle = await panelIs(page, (panel) => panel.open, "open");
  assert.equal(idle.working, false);
  assert.equal(/Working/.test(idle.now), false);
  channel.tell({ working: true });
  const began = await panelIs(page, (panel) => panel.working && /^Working… \ds$/.test(panel.now), "it says it is working, and for how long");
  await page.waitForTimeout(1200);
  const later = await panelOf(page);
  assert.equal(Number(later.now.match(/\d+/)[0]) > Number(began.now.match(/\d+/)[0]), true, `${began.now} then ${later.now}`);
  channel.tell({ working: false });
  await panelIs(page, (panel) => !panel.working && !/Working/.test(panel.now), "and no longer when pi is done");
  await page.close();
});

test("a page that joins while pi works counts from when the last thing was asked", { skip }, async () => {
  channel.log("asked", "something long");
  await new Promise((done) => setTimeout(done, 2100));
  channel.tell({ working: true });
  const page = await toolbarPage();
  await tool(page, "status").click();
  const panel = await panelIs(page, (now) => now.working && /\ds$/.test(now.now), "working");
  assert.equal(Number(panel.now.match(/\d+/)[0]) >= 2, true, panel.now);
  await page.close();
});

test("the panel stays open through a reload of the page", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  await page.reload();
  await page.waitForFunction(() => window.__talkman?.state);
  await panelIs(page, (panel) => panel.open && panel.expanded === "true", "still open");
  assert.equal((await toolbar(page)).shown, true);
  await page.locator("talkman-overlay").locator(".panel .shut").click();
  await page.reload();
  await page.waitForFunction(() => window.__talkman?.state);
  await page.waitForTimeout(150);
  assert.equal((await panelOf(page)).open, false);
  await page.close();
});

// The model and the effort, in the status panel's footer: each a button that shows what is chosen and opens a menu.

/**
 * A pick as the panel shows it: what its button says, whether its menu is open, and the menu's rows, each as
 * [id, label, whether it is the one chosen]. Null when its button does not show.
 */
const pickOf = (page, name) =>
  page.evaluate((name) => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const button = root.querySelector(`.panel .foot [data-select="${name}"]`);
    if (!button || getComputedStyle(button).display === "none" || getComputedStyle(button.parentElement).display === "none") return null;
    const menu = root.querySelector(`.menu[data-menu="${name}"]`);
    const open = getComputedStyle(menu).display !== "none";
    const box = menu.getBoundingClientRect();
    return {
      shows: button.textContent.trim(),
      open,
      expanded: button.getAttribute("aria-expanded") === "true",
      rows: [...menu.querySelectorAll(`[data-${name}]`)].map((row) => [row.dataset[name], row.textContent.trim(), row.getAttribute("aria-checked") === "true"]),
      ticks: [...menu.querySelectorAll(".tick")].map((tick) => getComputedStyle(tick).visibility === "visible"),
      inWindow: !open || (box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && box.height > 0),
    };
  }, name);
async function pickIs(page, name, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await pickOf(page, name);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
const selectOf = (page, name) => page.locator("talkman-overlay").locator(`.panel .foot [data-select="${name}"]`);
const rowOf = (page, name, id) => page.locator("talkman-overlay").locator(`.menu[data-menu="${name}"] [data-${name}="${id}"]`);
const CHOICES = [{ id: "p/middle", label: "Middle" }, { id: "p/large", label: "Large" }, { id: "p/small", label: "Small" }];
const EFFORTS = ["auto", "low", "medium", "high"];

test("the model is a button that shows the one in use; its menu offers those pi offers, a click asks pi, and only pi's word moves it", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  // Nothing offered: no button.
  assert.equal(await pickOf(page, "model"), null);
  channel.tell({ model: { now: "p/middle", choices: CHOICES } });
  const first = await pickIs(page, "model", (pick) => pick?.rows.length === 3, "the three are offered");
  assert.equal(first.shows, "Middle");
  assert.equal(first.open, false);
  assert.deepEqual(first.rows, [["p/middle", "Middle", true], ["p/large", "Large", false], ["p/small", "Small", false]]);
  // A click opens the menu, whole and in the window, with a tick by the one in use; the panel stays open.
  await selectOf(page, "model").click();
  const open = await pickIs(page, "model", (pick) => pick.open, "the menu opens");
  assert.equal(open.expanded, true);
  assert.equal(open.inWindow, true);
  assert.deepEqual(open.ticks, [true, false, false]);
  assert.equal((await panelOf(page)).open, true);
  heard.length = 0;
  await rowOf(page, "model", "p/large").click();
  await eventually(() => kinds().length > 0);
  assert.deepEqual(heard.filter((said) => said.type === "model"), [{ type: "model", id: "p/large" }]);
  // The menu closes, and the button still shows the one in use until pi says.
  const after = await pickIs(page, "model", (pick) => !pick.open, "the menu closes");
  assert.equal(after.shows, "Middle");
  channel.tell({ model: { now: "p/large", choices: CHOICES } });
  await pickIs(page, "model", (pick) => pick.shows === "Large" && pick.rows[1][2] && !pick.rows[0][2], "pi says it changed");
  // A click on the one in use asks nothing, and closes the menu.
  await selectOf(page, "model").click();
  await pickIs(page, "model", (pick) => pick.open, "open again");
  heard.length = 0;
  await rowOf(page, "model", "p/large").click();
  await pickIs(page, "model", (pick) => !pick.open, "closed");
  await page.waitForTimeout(150);
  assert.deepEqual(kinds(), []);
  // A click elsewhere closes it, and a second click on the button does too.
  await selectOf(page, "model").click();
  await pickIs(page, "model", (pick) => pick.open, "open");
  await page.mouse.click(5, 5);
  await pickIs(page, "model", (pick) => !pick.open, "a click elsewhere closes it");
  await selectOf(page, "model").click();
  await pickIs(page, "model", (pick) => pick.open, "open");
  // Escape closes the panel, and the menu with it.
  await page.keyboard.press("Escape");
  await panelIs(page, (panel) => !panel.open, "Escape closes the panel");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="model"]')).display), "none");
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  await selectOf(page, "model").click();
  await selectOf(page, "model").click();
  await pickIs(page, "model", (pick) => !pick.open, "the button closes it");
  // One in use that is not of the three is offered as one more.
  channel.tell({ model: { now: "x/auto", choices: [...CHOICES, { id: "x/auto", label: "auto" }] } });
  await pickIs(page, "model", (pick) => pick.rows.length === 4 && pick.rows[3][2] && pick.shows === "auto", "a fourth, in use");
  channel.tell({ model: undefined });
  await pickIs(page, "model", (pick) => pick === null, "none offered, no button");
  await page.close();
});

test("the effort is a button beside the model's that shows the one chosen, auto among those offered; on auto it says how hard the last ask was thought about", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  assert.equal(await pickOf(page, "effort"), null);
  channel.tell({ effort: { now: "medium", level: "medium", choices: EFFORTS } });
  const first = await pickIs(page, "effort", (pick) => pick?.rows.length === 4, "the four are offered");
  assert.equal(first.shows, "Medium");
  assert.deepEqual(first.rows, [["auto", "Auto", false], ["low", "Low", false], ["medium", "Medium", true], ["high", "High", false]]);
  await selectOf(page, "effort").click();
  const open = await pickIs(page, "effort", (pick) => pick.open, "the menu opens");
  assert.equal(open.inWindow, true);
  assert.deepEqual(open.ticks, [false, false, true, false]);
  heard.length = 0;
  await rowOf(page, "effort", "auto").click();
  await eventually(() => kinds().length > 0);
  assert.deepEqual(heard.filter((said) => said.type === "effort"), [{ type: "effort", level: "auto" }]);
  assert.equal((await pickIs(page, "effort", (pick) => !pick.open, "the menu closes")).shows, "Medium");
  channel.tell({ effort: { now: "auto", level: "low", choices: EFFORTS } });
  const auto = await pickIs(page, "effort", (pick) => pick.rows[0][2], "pi says it is on auto");
  assert.equal(auto.shows, "Auto · low");
  assert.deepEqual(auto.rows.map((row) => row[2]), [true, false, false, false]);
  // With the model offered too, both buttons show, and one menu is open at a time.
  channel.tell({ model: { now: "p/middle", choices: CHOICES } });
  await pickIs(page, "model", (pick) => pick?.shows === "Middle", "the model shows too");
  await selectOf(page, "effort").click();
  await pickIs(page, "effort", (pick) => pick.open, "the effort's menu");
  await selectOf(page, "model").click();
  await pickIs(page, "model", (pick) => pick.open, "the model's menu");
  assert.equal((await pickOf(page, "effort")).open, false);
  // Closing the panel closes the menu with it.
  await tool(page, "status").click();
  await panelIs(page, (panel) => !panel.open, "closed");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="model"]')).display), "none");
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  channel.tell({ effort: undefined });
  await pickIs(page, "effort", (pick) => pick === null, "no effort offered, no button");
  assert.equal((await pickOf(page, "model")).shows, "Middle");
  await page.close();
});

// The pencil: notes drawn on the page, and sent with a picture of it.

/** The colours ink is drawn in with the toolbar's theme as it begins, Graphite: chalk on what is dark, marker on what is light. */
const CHALK = [247, 247, 245];
const MARKER = [28, 28, 30];
const rgb = (colour) => `rgb(${colour.join(", ")})`;
/** The ink there is: how many strokes, whether it can be drawn on, and the Send button. */
const ink = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const layer = root.querySelector(".ink");
    const send = root.querySelector(".send");
    const bar = root.querySelector(".toolbar").getBoundingClientRect();
    const seen = send && !send.hidden && getComputedStyle(send).display !== "none";
    const box = seen ? send.getBoundingClientRect() : null;
    return {
      // Ink that was sent and is fading away is there no longer.
      strokes: layer ? layer.querySelectorAll("image:not(.gone)").length : 0,
      open: Boolean(layer) && getComputedStyle(layer).pointerEvents !== "none",
      send: seen ? send.textContent.trim() : null,
      sendColour: seen ? getComputedStyle(send).backgroundColor : null,
      sendWords: seen ? getComputedStyle(send).color : null,
      sendMiddle: box ? Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 1 : null,
      sendBelow: box ? Math.round(innerHeight - box.bottom) : null,
      // The toolbar lies wholly above the Send button.
      barAbove: box ? bar.bottom <= box.top : null,
    };
  });
async function inkIs(page, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await ink(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
/** Draws one stroke through these places. */
async function stroke(page, points) {
  await page.mouse.move(...points[0]);
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...point);
  await page.mouse.up();
}
/** A ring drawn round a box, a little outside it. */
const ring = (box, out = 12) => {
  const [cx, cy, rx, ry] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2 + out, box.height / 2 + out];
  return Array.from({ length: 41 }, (_, i) => [cx + rx * Math.cos((i / 40) * 2 * Math.PI), cy + ry * Math.sin((i / 40) * 2 * Math.PI)]);
};
const line = (from, to) => Array.from({ length: 15 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / 14, from[1] + ((to[1] - from[1]) * i) / 14]);
const boxOf = (page, words) => page.getByText(words, { exact: true }).boundingBox();
/** A page with the pencil on. */
async function pencilPage(open = marksPage) {
  const page = await open();
  await page.evaluate(() => {
    window.clicks = 0;
    for (const kind of ["click", "pointerdown", "mousedown"]) document.addEventListener(kind, () => (window.clicks += 1));
  });
  channel.setTool("pencil");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  return page;
}
/** The drawing pi was last sent, once there are this many. */
async function drawn(count = 1) {
  const until = Date.now() + 8000;
  let all;
  do {
    all = heard.filter((said) => said.type === "drawing");
    if (all.length >= count) return all.at(-1);
    await new Promise((done) => setTimeout(done, 25));
  } while (Date.now() < until);
  assert.fail(`${all.length} drawings were sent, not ${count}`);
}
const shortMarks = (sent) => sent.marks.map((mark) => `${mark.how}: ${mark.all.map((one) => `${one.tag} ${one.text ?? ""}`.trim()).join(", ")}`);
/** The colours of a picture at places of the page, and how big the picture is. */
const colours = (page, picture, places) =>
  page.evaluate(async ({ picture, places }) => {
    const image = new Image();
    image.src = `data:${picture.mimeType};base64,${picture.data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    const pen = canvas.getContext("2d");
    pen.drawImage(image, 0, 0);
    const scale = image.naturalWidth / innerWidth;
    return { size: [image.naturalWidth, image.naturalHeight], window: [innerWidth, innerHeight], at: places.map(([x, y]) => [...pen.getImageData(Math.round(x * scale), Math.round(y * scale), 1, 1).data].slice(0, 3)) };
  }, { picture, places });
const near = (colour, other, by = 45) => colour.every((part, i) => Math.abs(part - other[i]) <= by);
/** Each stroke kept, as it is drawn: the colour of what is solid in it, its picture, and where it is. */
const strokesDrawn = (page) =>
  page.evaluate(async () => {
    const images = [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".ink image:not(.gone)")];
    return Promise.all(images.map(async (element) => {
      const href = element.getAttribute("href");
      const image = new Image();
      image.src = href;
      await image.decode();
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
      const pen = canvas.getContext("2d");
      pen.drawImage(image, 0, 0);
      const data = pen.getImageData(0, 0, canvas.width, canvas.height).data;
      const sum = [0, 0, 0];
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 220) continue;
        for (let part = 0; part < 3; part++) sum[part] += data[i + part];
        count += 1;
      }
      return { colour: sum.map((part) => Math.round(part / Math.max(1, count))), solid: count, href, box: ["x", "y", "width", "height"].map((name) => Number(element.getAttribute(name))) };
    }));
  });
/** A page of one colour, or of two side by side: what is at the left, and what is at the right. */
async function groundPage(left, right = left) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/plain`);
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(([left, right]) => {
    document.body.style.cssText = `margin:0;height:100vh;background:${left}`;
    document.body.insertAdjacentHTML("beforeend", `<div style="position:fixed;left:50%;top:0;width:50%;height:100%;background:${right}"></div>`);
  }, [left, right]);
  return page;
}

test("the pencil is the third tool of the switch, with Option P, and the toolbar does not stay for it", { skip }, async () => {
  const page = await toolbarPage();
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  await keepPins(page);
  assert.deepEqual((await toolbar(page)).tools.slice(0, 4), ["status", "point", "inspect", "pencil"]);
  assert.match(await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('[data-tool="pencil"]').previousElementSibling.textContent), /^Draw.*D$/);
  await tool(page, "pencil").click();
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.equal(channel.tool, "pencil");
  await toolbarIs(page, (bar) => bar.on === "pencil" && bar.lit, "the pencil is on, and it is lit");
  // With the pointer up the page the toolbar goes, as with any tool: it is not in the way of what is drawn.
  await page.mouse.move(200, 100);
  await toolbarIs(page, (bar) => !bar.shown, "it goes with the pointer up the page");
  await page.keyboard.press("Alt+KeyV");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "pencil");
  await page.waitForTimeout(1800);
  await toolbarIs(page, (bar) => bar.on === "point" && !bar.shown, "with Point it goes again");
  await page.keyboard.press("Alt+KeyD");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  assert.equal(channel.tool, "pencil");
  // The key held slides to Inspect, and back to the pencil.
  await page.keyboard.down("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool === "inspect");
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  await page.close();
});

test("with the pencil a drag draws a stroke in black marker on a light page, that stays, and the app is given none of it", { skip }, async () => {
  const page = await pencilPage();
  assert.deepEqual(await inkIs(page, (now) => now.open, "the page can be drawn on"), { strokes: 0, open: true, send: null, sendColour: null, sendWords: null, sendMiddle: null, sendBelow: null, barAbove: null });
  await toolbarIs(page, (bar) => bar.shown && bar.below === 16, "the toolbar is where it always is");
  await stroke(page, line([100, 300], [300, 340]));
  const now = await inkIs(page, (now) => now.strokes === 1 && now.send, "one stroke, and Send");
  const [drawnNow] = await strokesDrawn(page);
  assert.ok(near(drawnNow.colour, MARKER, 12), `the stroke is in marker: ${drawnNow.colour}`);
  // Send is in the ink's colours: with the toolbar dark, as Graphite begins, chalk with words in marker.
  assert.equal(now.sendColour, rgb(CHALK));
  assert.equal(now.sendWords, rgb(MARKER));
  assert.equal(now.send, "Send");
  assert.equal(now.sendMiddle, true);
  assert.equal(now.sendBelow, 16);
  assert.equal(now.barAbove, true);
  // A press with no drag to speak of is no stroke.
  await stroke(page, [[400, 300], [401, 301]]);
  await stroke(page, ring(await boxOf(page, "Welcome")));
  assert.equal((await ink(page)).strokes, 2);
  assert.equal(await page.evaluate(() => window.clicks), 0);
  // With another tool the ink stays, nothing more is drawn, and there is nothing to send. Back with the pencil, there is.
  channel.setTool("point");
  await inkIs(page, (now) => !now.open && now.strokes === 2 && now.send === null, "the ink stays with Point on");
  await stroke(page, line([100, 400], [300, 400]));
  assert.equal((await ink(page)).strokes, 2);
  assert.ok((await page.evaluate(() => window.clicks)) > 0);
  channel.setTool("pencil");
  await inkIs(page, (now) => now.open && now.strokes === 2 && now.send === "Send", "and is there to send with the pencil again");
  // Escape rubs it all out.
  await page.keyboard.press("Escape");
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "Escape clears the ink");
  await toolbarIs(page, (bar) => bar.below === 16, "and the toolbar comes back down");
  assert.equal(heard.some((said) => said.type === "drawing"), false);
  await page.close();
});

/** The Clear button beside Send: what it says, and how far its right edge is from Send's left. */
const clearIs = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const clear = root.querySelector("button.clear");
    const send = root.querySelector("button.send");
    if (!clear || clear.hidden) return null;
    const [mine, sends] = [clear.getBoundingClientRect(), send.getBoundingClientRect()];
    return { name: clear.getAttribute("aria-label"), gap: Math.round(sends.left - mine.right), level: Math.abs(mine.top + mine.height / 2 - (sends.top + sends.height / 2)) < 1 };
  });

test("beside Send a Clear button rubs out all the ink, and is there only while there is ink to send", { skip }, async () => {
  const page = await pencilPage();
  assert.equal(await clearIs(page), null);
  await stroke(page, line([100, 300], [300, 340]));
  await stroke(page, line([100, 400], [300, 440]));
  await inkIs(page, (now) => now.strokes === 2 && now.send, "two strokes, and Send");
  const clear = await clearIs(page);
  assert.equal(clear.name, "Clear what is drawn");
  assert.equal(clear.level, true);
  assert.equal(clear.gap >= 4 && clear.gap <= 12, true, `Clear is ${clear.gap}px from Send`);
  // Send stays in the middle with Clear beside it.
  assert.equal((await ink(page)).sendMiddle, true);
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector("button.clear").click());
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "Clear rubs out the ink");
  assert.equal(await clearIs(page), null);
  assert.equal(heard.some((said) => said.type === "drawing"), false);
  await page.close();
});

test("with ink on the page undo takes back the last stroke, by the key and by the toolbar, and pi is asked only once there is none", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, line([100, 300], [300, 340]));
  await stroke(page, line([100, 400], [300, 440]));
  await inkIs(page, (now) => now.strokes === 2, "two strokes");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await inkIs(page, (now) => now.strokes === 1 && now.send === "Send", "the key takes back the last stroke");
  await fromMore(page, "undo");
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "the More panel takes back the one before");
  assert.equal(heard.some((said) => said.type === "undo"), false);
  // With no ink left, undo is pi's again.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await page.waitForFunction(() => true);
  const until = Date.now() + 2000;
  while (!heard.some((said) => said.type === "undo") && Date.now() < until) await new Promise((done) => setTimeout(done, 25));
  assert.equal(heard.filter((said) => said.type === "undo").length, 1);
  await page.close();
});

test("Reset leaves the ink on the page alone: it asks pi, and the strokes not sent stay", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, line([100, 300], [300, 340]));
  await stroke(page, line([100, 400], [300, 440]));
  await inkIs(page, (now) => now.strokes === 2, "two strokes");
  channel.tell({ reset: true });
  await page.waitForFunction(() => window.__talkman.state?.reset === true);
  await fromMore(page, "reset");
  const until = Date.now() + 2000;
  while (!heard.some((said) => said.type === "reset") && Date.now() < until) await new Promise((done) => setTimeout(done, 25));
  assert.equal(heard.filter((said) => said.type === "reset").length, 1);
  assert.equal(heard.some((said) => said.type === "undo" || said.type === "drawing"), false);
  assert.equal((await ink(page)).strokes, 2);
  await page.close();
});

const redoShown = canRedo;

test("a stroke taken back is put back by redo, by the key and by the toolbar, until another is drawn or pi is the one to ask", { skip }, async () => {
  const page = await pencilPage();
  assert.equal(await redoShown(page), false);
  await stroke(page, line([100, 300], [300, 340]));
  await stroke(page, line([100, 400], [300, 440]));
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await inkIs(page, (now) => now.strokes === 0, "both taken back");
  // Redo shows on the toolbar though pi has nothing to put back.
  assert.equal(await redoShown(page), true);
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  await inkIs(page, (now) => now.strokes === 1 && now.send === "Send", "the key puts the first back");
  await fromMore(page, "redo");
  await inkIs(page, (now) => now.strokes === 2, "the More panel puts the second back");
  assert.equal(await redoShown(page), false);
  // A new stroke drawn after one is taken back leaves nothing to put back.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await stroke(page, line([100, 500], [300, 540]));
  await inkIs(page, (now) => now.strokes === 2, "one taken back, one drawn");
  assert.equal(await redoShown(page), false);
  assert.equal(heard.some((said) => said.type === "redo" || said.type === "undo"), false);
  // With no stroke to put back, redo is pi's.
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  const until = Date.now() + 2000;
  while (!heard.some((said) => said.type === "redo") && Date.now() < until) await new Promise((done) => setTimeout(done, 25));
  assert.equal(heard.filter((said) => said.type === "redo").length, 1);
  assert.equal((await ink(page)).strokes, 2);
  // Another tool, and the redo shown is pi's alone.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  assert.equal(await redoShown(page), true);
  channel.setTool("point");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "pencil");
  assert.equal(await redoShown(page), false);
  await page.close();
});

test("a page says when it has ink and when it has none; asked for its drawing, it sends it and the ink is gone", { skip }, async () => {
  const page = await pencilPage();
  // The page of the test before may only now be known to have gone.
  assert.equal(await eventually(() => channel.inked === false), true);
  await stroke(page, line([100, 300], [300, 340]));
  assert.equal(await eventually(() => channel.inked === true), true);
  await page.keyboard.press("Escape");
  assert.equal(await eventually(() => channel.inked === false), true);
  await stroke(page, ring(await boxOf(page, "Welcome")));
  assert.equal(await eventually(() => channel.inked === true), true);
  // The ink stays with another tool on, and still goes with what is asked.
  channel.setTool("point");
  await inkIs(page, (now) => !now.open && now.strokes === 1, "the ink stays with Point on");
  const got = await channel.drawing(8000);
  assert.deepEqual(shortMarks(got), ["around: h1 Welcome"]);
  assert.equal(got.picture.mimeType, "image/jpeg");
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "the ink is gone");
  assert.equal(await eventually(() => channel.inked === false), true);
  // It was no drawing sent by itself.
  assert.equal(heard.some((said) => said.type === "drawing"), false);
  await page.close();
});

/** The notes written on the page, the one being typed, and the pointer over the ink. */
const notes = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const layer = root.querySelector(".ink");
    const entry = root.querySelector("input.note");
    const look = (element) => {
      const style = getComputedStyle(element);
      return { colour: style.fill === "none" || !element.matches("text") ? style.color : style.fill, weight: style.fontWeight, font: style.fontFamily };
    };
    return {
      texts: [...layer.querySelectorAll("text:not(.gone)")].map((text) => ({ words: text.textContent, ...look(text) })),
      entry: entry ? { words: entry.value, focused: root.activeElement === entry, ...look(entry) } : null,
      cursor: getComputedStyle(layer).cursor,
    };
  });
const HAND = /Bradley Hand|Segoe Print|cursive/;

/** The middle of a note already written, by its words. */
const noteAt = (page, words) =>
  page.evaluate((said) => {
    const text = [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".ink text")].find((one) => one.textContent === said);
    const box = text.getBoundingClientRect();
    return [box.left + box.width / 2, box.top + box.height / 2];
  }, words);
const written = async (page) => (await notes(page)).texts.map((text) => text.words).sort();

test("a note can be sent as soon as it has a letter, and undo in a note with no letters takes back the note before it", { skip }, async () => {
  const page = await pencilPage();
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  await page.mouse.click(300, 300);
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector("input.note"));
  assert.equal((await ink(page)).send, null);
  await page.keyboard.type("a");
  await inkIs(page, (now) => now.send === "Send", "Send is there with the first letter");
  await page.keyboard.press("Backspace");
  await inkIs(page, (now) => now.send === null, "and gone with the last");
  await page.keyboard.type("one");
  await page.keyboard.press("Enter");
  await page.mouse.click(300, 400);
  await page.keyboard.type("two");
  // A click elsewhere keeps it and begins another, with nothing typed in it yet.
  await page.mouse.click(300, 500);
  assert.deepEqual(await written(page), ["one", "two"]);
  assert.equal((await notes(page)).entry.words, "");
  await page.keyboard.press("ControlOrMeta+KeyZ");
  assert.deepEqual(await written(page), ["one"]);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  assert.deepEqual(await written(page), []);
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  assert.deepEqual(await written(page), ["one", "two"]);
  assert.equal(heard.some((said) => said.type === "undo" || said.type === "redo"), false);
  // Sent while one is still being typed, that one goes too.
  await page.mouse.click(300, 560);
  await page.keyboard.type("three");
  await page.locator("talkman-overlay").locator("button.send").click();
  const sent = await drawn();
  assert.deepEqual(sent.marks.map((mark) => mark.note).sort(), ["one", "three", "two"]);
  await page.close();
});

test("a click on a note already written edits it where it is: Enter keeps what it now says, and Escape leaves it as it was", { skip }, async () => {
  const page = await pencilPage();
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  for (const [y, words] of [[300, "one"], [400, "two"]]) {
    await page.mouse.click(300, y);
    await page.keyboard.type(words);
    await page.keyboard.press("Enter");
  }
  const where = await noteAt(page, "one");
  await page.mouse.click(...where);
  let now = await notes(page);
  assert.deepEqual([now.entry?.words, now.entry?.focused, now.texts.map((text) => text.words)], ["one", true, ["two"]]);
  await page.keyboard.type(" more");
  await page.keyboard.press("Enter");
  assert.deepEqual(await written(page), ["one more", "two"]);
  // It is where it was.
  const after = await noteAt(page, "one more");
  assert.equal(Math.abs(after[1] - where[1]) <= 1, true, `${after} was ${where}`);
  // Escape leaves it as it was.
  await page.mouse.click(...(await noteAt(page, "two")));
  await page.keyboard.type("zz");
  await page.keyboard.press("Escape");
  assert.deepEqual(await written(page), ["one more", "two"]);
  // And it is still one step to take back, in its turn: the note written last goes first.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  assert.deepEqual(await written(page), ["one more"]);
  await page.close();
});

test("text is a tool of the switch, with T: a click starts a note, what is typed is written in marker on a light page in a hand's letters, and Enter keeps it", { skip }, async () => {
  // The tools on the toolbar as a page had them before only Point was: all but Comment.
  const page = await pencilPage(async () => {
    const page = await marksPage();
    await keepPins(page);
    return page;
  });
  assert.deepEqual((await toolbar(page)).tools.slice(0, 5), ["status", "point", "inspect", "pencil", "text"]);
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  assert.equal(channel.tool, "text");
  // It is the fourth tool of the switch, with the pill behind it.
  await toolbarIs(page, (bar) => bar.on === "text" && bar.lit, "text is on, and it is lit");
  assert.equal((await notes(page)).cursor, "text");
  const [x, y] = await middle(page, "Welcome");
  await page.mouse.click(x - 40, y);
  await page.waitForFunction(() => document.querySelector("talkman-overlay").shadowRoot.querySelector("input.note"));
  let now = await notes(page);
  assert.equal(now.entry.focused, true);
  assert.equal(now.entry.colour, rgb(MARKER));
  assert.match(now.entry.font, HAND);
  // What is typed is the note's: the letters that are shortcuts change no tool, and the app is given none.
  await page.keyboard.type("vip make bigger");
  assert.equal((await notes(page)).entry.words, "vip make bigger");
  assert.equal(channel.tool, "text");
  await page.keyboard.press("Enter");
  now = await notes(page);
  assert.equal(now.entry, null);
  assert.deepEqual(now.texts, [{ words: "vip make bigger", colour: rgb(MARKER), weight: "700", font: now.texts[0].font }]);
  assert.match(now.texts[0].font, HAND);
  await inkIs(page, (ink) => ink.send === "Send", "there is something to send");
  assert.equal(await eventually(() => channel.inked === true), true);
  assert.equal(await page.evaluate(() => window.clicks), 0);
  // A second, over nothing of the page's. It is taken back and put back as a stroke is.
  await page.mouse.click(700, 520);
  await page.keyboard.type("two");
  await page.keyboard.press("Enter");
  assert.deepEqual((await notes(page)).texts.map((text) => text.words), ["vip make bigger", "two"]);
  await page.keyboard.press("ControlOrMeta+KeyZ");
  assert.deepEqual((await notes(page)).texts.map((text) => text.words), ["vip make bigger"]);
  await page.keyboard.press("ControlOrMeta+Shift+KeyZ");
  assert.deepEqual((await notes(page)).texts.map((text) => text.words), ["vip make bigger", "two"]);
  // Escape gives up a note being typed, and rubs nothing out; a note with no words is no note.
  await page.mouse.click(300, 520);
  await page.keyboard.type("no");
  await page.keyboard.press("Escape");
  await page.mouse.click(300, 560);
  await page.keyboard.press("Enter");
  now = await notes(page);
  assert.equal(now.entry, null);
  assert.deepEqual(now.texts.map((text) => text.words), ["vip make bigger", "two"]);
  assert.equal(heard.some((said) => said.type === "undo" || said.type === "end" || said.type === "drawing"), false);
  // Enter sends them: each with its words, and what it was written on.
  await page.keyboard.press("Enter");
  const sent = await drawn();
  assert.deepEqual(sent.marks.map((mark) => `${mark.note} | ${mark.all.map((one) => `${one.tag} ${one.text}`).join(", ")}`), ["vip make bigger | h1 Welcome", "two | "]);
  assert.equal(sent.picture.mimeType, "image/jpeg");
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".ink text:not(.gone)"));
  await page.close();
});

test("a note being typed is kept when another tool is chosen, and goes with what is asked", { skip }, async () => {
  const page = await pencilPage();
  channel.setTool("text");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.keyboard.type("bigger");
  // Not yet kept, it is already ink to ask for.
  assert.equal(await eventually(() => channel.inked === true), true);
  const got = await channel.drawing(8000);
  assert.deepEqual(got.marks.map((mark) => mark.note), ["bigger"]);
  assert.equal(await eventually(() => channel.inked === false), true);
  // Sent, it fades and is gone.
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".ink text:not(.gone)"));
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.keyboard.type("smaller");
  channel.setTool("point");
  await page.waitForFunction(() => window.__talkman.state?.tool !== "text");
  const now = await notes(page);
  assert.equal(now.entry, null);
  assert.deepEqual(now.texts.map((text) => text.words), ["smaller"]);
  await page.close();
});

test("ink that was sent fades away slowly, and what is drawn meanwhile does not fade with it", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, line([100, 300], [300, 340]));
  await page.keyboard.press("Enter");
  await drawn();
  const fading = () =>
    page.evaluate(() => {
      const layer = document.querySelector("talkman-overlay").shadowRoot.querySelector(".ink");
      const look = (path) => ({ seconds: parseFloat(getComputedStyle(path).transitionDuration), to: path.classList.contains("gone") ? 0 : 1, opacity: Number(getComputedStyle(path).opacity) });
      return { layer: Number(getComputedStyle(layer).opacity), gone: [...layer.querySelectorAll(".gone")].map(look), kept: [...layer.querySelectorAll("image:not(.gone)")].map(look) };
    });
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "nothing is left to send");
  let now = await fading();
  assert.equal(now.gone.length, 1);
  assert.equal(now.gone[0].seconds >= 2, true, `it fades over ${now.gone[0].seconds} s`);
  // Drawn while that fades, a stroke is as dark as ever: the ink layer itself does not fade.
  await stroke(page, line([100, 400], [300, 440]));
  now = await fading();
  assert.equal(now.layer, 1);
  assert.deepEqual(now.kept.map((one) => one.opacity), [1]);
  assert.equal(now.gone.length, 1);
  assert.equal(now.gone[0].opacity < 1, true);
  // Faded, it is taken away, and the new stroke is still there.
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".ink .gone"), null, { timeout: 5000 });
  assert.equal((await ink(page)).strokes, 1);
  await page.close();
});

test("Enter sends what is drawn: what each stroke was drawn round or on, as inspecting would say it, and then the ink is gone", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, ring(await boxOf(page, "Welcome")));
  await stroke(page, line(await middle(page, "One"), await middle(page, "Words")));
  await page.keyboard.press("Enter");
  const sent = await drawn();
  assert.deepEqual(shortMarks(sent), ["around: h1 Welcome", "on: p Words, button One"]);
  assert.deepEqual(sent.marks[0].all[0], { tag: "h1", text: "Welcome", file: "/work/app/src/page.jsx", line: 4, box: sent.marks[0].all[0].box });
  assert.deepEqual([sent.marks[1].all[1].nth, sent.marks[1].all[1].of], [1, 2]);
  await inkIs(page, (now) => now.strokes === 0 && now.send === null, "the ink is gone, and Send with it");
  assert.equal(channel.tool, "pencil");
  // A click on Send does the same.
  await stroke(page, ring(await boxOf(page, "Part Words"), 6).map(([x, y]) => [x, y]));
  await page.locator("talkman-overlay").locator(".send").click();
  assert.deepEqual(shortMarks(await drawn(2)), ["around: section Part Words"]);
  await inkIs(page, (now) => now.strokes === 0, "gone again");
  // Enter with no ink is the page's own, and so is Enter in a field.
  await page.evaluate(() => {
    window.enters = 0;
    document.addEventListener("keydown", (event) => event.key === "Enter" && (window.enters += 1));
  });
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => window.enters), 1);
  assert.equal(heard.filter((said) => said.type === "drawing").length, 2);
  await page.close();
});

test("a ring round several things gives each, the outermost that lies inside it; a stroke over nothing of the page's is sent with nothing", { skip }, async () => {
  const page = await pencilPage();
  const [one, two] = [await boxOf(page, "One"), await boxOf(page, "Two")];
  await stroke(page, ring({ x: one.x, y: one.y, width: two.x + two.width - one.x, height: one.height }, 8));
  await page.keyboard.press("Enter");
  assert.deepEqual(shortMarks(await drawn()), ["around: button One, button Two"]);
  await inkIs(page, (now) => now.strokes === 0, "sent");
  await stroke(page, line([600, 400], [700, 450]));
  await page.keyboard.press("Enter");
  assert.deepEqual((await drawn(2)).marks, []);
  await page.close();
});

test("the drawing goes with a picture of the page as the window shows it, with the ink on it and nothing of Talkman's own", { skip }, async () => {
  const page = await pencilPage(async () => {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${app.address().port}/card`);
    await page.waitForFunction(() => window.__talkman?.state);
    return page;
  });
  const card = await page.locator("#card").boundingBox();
  await stroke(page, line([card.x + 40, card.y + 90], [card.x + 200, card.y + 90]));
  await page.keyboard.press("Enter");
  const sent = await drawn();
  assert.equal(sent.picture.mimeType, "image/jpeg");
  const seen = await colours(page, sent.picture, [[card.x + 120, card.y + 90], [card.x + 120, card.y + 60], [card.x - 30, card.y + 60], [card.x + 600, card.y + 60], await page.evaluate(() => [innerWidth / 2 - 60, innerHeight - 76])]);
  assert.deepEqual(seen.size, seen.window);
  assert.ok(near(seen.at[0], MARKER, 60), `marker where the stroke was: ${seen.at[0]}`);
  assert.ok(near(seen.at[1], [255, 255, 255], 12), `the card is white: ${seen.at[1]}`);
  assert.ok(near(seen.at[2], [238, 238, 238], 12), `what it lies in is grey: ${seen.at[2]}`);
  // The toolbar, which shows while the pencil is on, is not in the picture: the page is white there.
  assert.ok(near(seen.at[4], [255, 255, 255], 12), `nothing of the toolbar: ${seen.at[4]}`);
  await page.close();
});

test("a window larger than a model takes is sent smaller, and one scrolled is drawn where it is scrolled to", { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 2000, height: 900 } });
  await page.goto(`http://localhost:${app.address().port}/card`);
  await page.waitForFunction(() => window.__talkman?.state);
  await page.evaluate(() => {
    document.body.style.cssText = "margin:0;height:3000px";
    document.body.insertAdjacentHTML("beforeend", '<div id="far" style="position:absolute;left:0;top:1500px;width:400px;height:300px;background:rgb(0,128,0)"></div><div id="stuck" style="position:fixed;right:0;top:0;width:100px;height:100px;background:rgb(0,0,200)"></div>');
    scrollTo(0, 1400);
  });
  channel.setTool("pencil");
  await page.waitForFunction(() => window.__talkman.state?.tool === "pencil");
  await stroke(page, line([900, 500], [1100, 500]));
  await page.keyboard.press("Enter");
  const sent = await drawn();
  const seen = await colours(page, sent.picture, [[200, 250], [200, 50], [1950, 50], [1000, 500]]);
  assert.deepEqual(seen.size, [1568, Math.round((900 * 1568) / 2000)]);
  assert.ok(near(seen.at[0], [0, 128, 0], 20), `what is far down the page is where it is scrolled to: ${seen.at[0]}`);
  assert.ok(!near(seen.at[1], [0, 128, 0], 20), `and not above that: ${seen.at[1]}`);
  assert.ok(near(seen.at[2], [0, 0, 200], 20), `what is fixed to the window stays where it is: ${seen.at[2]}`);
  assert.ok(near(seen.at[3], MARKER, 70), `the ink is where it was drawn: ${seen.at[3]}`);
  await page.close();
});

test("when pi does not take the drawing the ink stays, to be sent again", { skip }, async () => {
  const page = await pencilPage();
  await page.route("**/draw", (route) => route.abort());
  await stroke(page, ring(await boxOf(page, "Welcome")));
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  assert.equal((await ink(page)).strokes, 1);
  assert.equal((await ink(page)).send, "Send");
  await page.unroute("**/draw");
  await page.keyboard.press("Enter");
  assert.deepEqual(shortMarks(await drawn()), ["around: h1 Welcome"]);
  await inkIs(page, (now) => now.strokes === 0, "sent the second time");
  await page.close();
});

// Ink is black marker on what is light and white chalk on what is dark, picked for each stroke from the page under it.

/** A page with the pencil on, made by `open`. */
const pencilOn = (open) => pencilPage(open);
/** Places along a line drawn from one place to another, for looking at a picture where the line went. */
const along = (from, to, count = 7) => Array.from({ length: count }, (_, i) => [from[0] + ((to[0] - from[0]) * (i + 1)) / (count + 1), from[1] + ((to[1] - from[1]) * (i + 1)) / (count + 1)]);
/** Whether enough of the places seen pass: a place at the very edge of a line may not. */
const most = (seen, test, share = 0.7) => seen.filter(test).length >= Math.ceil(seen.length * share);

test("a stroke is black marker on a light page and white chalk on a dark one, and on a page half of each, each half's own; both go in one drawing", { skip }, async () => {
  let page = await pencilOn(() => groundPage("#ffffff"));
  await stroke(page, line([100, 300], [400, 340]));
  await inkIs(page, (now) => now.strokes === 1, "one stroke");
  assert.ok(near((await strokesDrawn(page))[0].colour, MARKER, 12), "marker on white");
  await page.close();
  page = await pencilOn(() => groundPage("#111111"));
  await stroke(page, line([100, 300], [400, 340]));
  await inkIs(page, (now) => now.strokes === 1, "one stroke");
  assert.ok(near((await strokesDrawn(page))[0].colour, CHALK, 12), `chalk on black: ${(await strokesDrawn(page))[0].colour}`);
  await page.close();
  page = await pencilOn(() => groundPage("#ffffff", "#111111"));
  await stroke(page, line([100, 300], [400, 340]));
  await stroke(page, line([800, 300], [1100, 340]));
  await inkIs(page, (now) => now.strokes === 2, "two strokes");
  const [left, right] = await strokesDrawn(page);
  assert.ok(near(left.colour, MARKER, 12), `marker on the light half: ${left.colour}`);
  assert.ok(near(right.colour, CHALK, 12), `chalk on the dark half: ${right.colour}`);
  await page.keyboard.press("Enter");
  const sent = await drawn();
  assert.deepEqual(sent.shapes.map((shape) => [shape.kind, shape.colour]), [["line", "black"], ["line", "white"]]);
  await page.close();
});

test("a stroke begun on what is light that goes on mostly over what is dark is chalk once it is lifted", { skip }, async () => {
  const page = await pencilOn(() => groundPage("#ffffff", "#111111"));
  await stroke(page, line([600, 300], [1200, 300]));
  await inkIs(page, (now) => now.strokes === 1, "one stroke");
  assert.ok(near((await strokesDrawn(page))[0].colour, CHALK, 12), `chalk: ${(await strokesDrawn(page))[0].colour}`);
  // One that goes over a little of what is dark stays as it was begun.
  await stroke(page, line([200, 400], [700, 400]));
  await inkIs(page, (now) => now.strokes === 2, "two strokes");
  assert.ok(near((await strokesDrawn(page))[1].colour, MARKER, 12), `marker: ${(await strokesDrawn(page))[1].colour}`);
  await page.close();
});

test("a drawing goes with the page with its notes, the page without them, and the notes alone on grey, all of one size", { skip }, async () => {
  for (const [ground, ink, pageColour] of [["#ffffff", MARKER, [255, 255, 255]], ["#111111", CHALK, [17, 17, 17]]]) {
    const page = await pencilOn(() => groundPage(ground));
    const [from, to] = [[200, 300], [600, 300]];
    await stroke(page, line(from, to));
    await page.keyboard.press("Enter");
    const sent = await drawn(heard.filter((said) => said.type === "drawing").length + 1);
    for (const name of ["picture", "clean", "ink"]) assert.equal(sent[name]?.mimeType, "image/jpeg", name);
    // Each place along the line is looked at with the pixels just above and below it: a line is a few pixels wide.
    const places = along(from, to, 21).flatMap(([x, y]) => [[x, y - 1], [x, y], [x, y + 1]]);
    // Black and white are both solid along the line.
    const share = ink === CHALK ? 0.5 : 0.8;
    const [withNotes, without, alone] = await Promise.all([sent.picture, sent.clean, sent.ink].map((picture) => colours(page, picture, [...places, [400, 500], [900, 200]])));
    assert.deepEqual(without.size, withNotes.size);
    assert.deepEqual(alone.size, withNotes.size);
    const on = (seen) => seen.at.slice(0, places.length);
    /** For each place along the line, of the three pixels looked at, the one nearest the ink's colour. */
    const nearest = (seen) => Array.from({ length: places.length / 3 }, (_, i) => on(seen).slice(i * 3, i * 3 + 3).sort((a, b) => Math.abs(a[0] - ink[0]) - Math.abs(b[0] - ink[0]))[0]);
    assert.ok(most(nearest(withNotes), (colour) => near(colour, ink, 70), share), `the ink is on the page: ${JSON.stringify(nearest(withNotes))}`);
    assert.ok(on(without).every((colour) => near(colour, pageColour, 12)), `the page without it: ${JSON.stringify(on(without))}`);
    assert.ok(most(nearest(alone), (colour) => near(colour, ink, 70), share), `the ink alone: ${JSON.stringify(nearest(alone))}`);
    assert.ok(alone.at.slice(places.length).every((colour) => near(colour, [128, 128, 128], 12)), `grey away from it: ${JSON.stringify(alone.at.slice(places.length))}`);
    await page.close();
  }
});

test("each stroke goes as a shape in the picture's pixels: a closed one a ring, an open one a line, a note its words; none of more than sixteen places", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, ring(await boxOf(page, "Welcome")));
  await stroke(page, line([100, 400], [500, 460]));
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  await page.mouse.click(600, 500);
  await page.keyboard.type("make this bigger");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const sent = await drawn();
  const { size } = await colours(page, sent.picture, []);
  assert.deepEqual(sent.shapes.map((shape) => [shape.kind, shape.colour, shape.note]), [["ring", "black", undefined], ["line", "black", undefined], ["note", "black", "make this bigger"]]);
  for (const shape of sent.shapes) {
    assert.ok(shape.points.length >= 2 && shape.points.length <= 16, `${shape.points.length} places`);
    assert.ok(shape.points.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < size[0] && y < size[1]), JSON.stringify(shape.points));
  }
  // A line keeps both its ends, and a note is its line of letters from end to end.
  assert.deepEqual([sent.shapes[1].points[0], sent.shapes[1].points.at(-1)], [[100, 400], [500, 460]]);
  const [a, b] = sent.shapes[2].points;
  assert.deepEqual([sent.shapes[2].points.length, a[0], a[1] === b[1], b[0] > a[0] + 50], [2, 600, true, true]);
  await page.close();
});

test("a stroke is drawn the same each time it is drawn: in another theme's colours it is drawn again, and back again it is as it was", { skip }, async () => {
  const page = await pencilPage();
  await stroke(page, line([100, 300], [400, 340]));
  await inkIs(page, (now) => now.strokes === 1, "one stroke");
  const [first] = await strokesDrawn(page);
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "the toolbar shows");
  const pick = async (item) => {
    if (await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"]').hidden)) await tool(page, "more").click();
    await page.locator("talkman-overlay").locator('.menu [data-item="theme"]').hover();
    await page.locator("talkman-overlay").locator(`.menu .sub [data-item="${item}"]`).click();
  };
  await pick("cyanic");
  const [cyanic] = await strokesDrawn(page);
  assert.notEqual(cyanic.href, first.href);
  assert.ok(near(cyanic.colour, [10, 37, 64], 12), `in Cyanic's marker: ${cyanic.colour}`);
  await pick("graphite");
  const [again] = await strokesDrawn(page);
  assert.equal(again.href, first.href);
  await page.close();
});

test("ink takes its colours from the toolbar's theme: Cyanic's marker, and its Send; nothing of the overlay is pink", { skip }, async () => {
  const page = await pencilOn(async () => {
    const page = await groundPage("#ffffff", "#111111");
    await page.evaluate(() => {
      localStorage.setItem("__talkman_theme", "cyanic");
      localStorage.setItem("__talkman_shade", "light");
    });
    await page.reload();
    await page.waitForFunction(() => window.__talkman?.state);
    await page.evaluate(() => {
      document.body.style.cssText = "margin:0;height:100vh;background:#fff";
      document.body.insertAdjacentHTML("beforeend", '<div style="position:fixed;left:50%;top:0;width:50%;height:100%;background:#111"></div>');
    });
    return page;
  });
  await stroke(page, line([100, 300], [400, 340]));
  await stroke(page, line([800, 300], [1100, 340]));
  const now = await inkIs(page, (now) => now.strokes === 2 && now.send, "two strokes, and Send");
  const [marker, chalk] = await strokesDrawn(page);
  assert.ok(near(marker.colour, [10, 37, 64], 12), `Cyanic's marker: ${marker.colour}`);
  assert.ok(near(chalk.colour, [233, 247, 255], 12), `Cyanic's chalk: ${chalk.colour}`);
  // With the toolbar light, Send is marker with words in chalk.
  assert.equal(now.sendColour, "rgb(10, 37, 64)");
  assert.equal(now.sendWords, "rgb(233, 247, 255)");
  await page.keyboard.press("KeyT");
  await page.waitForFunction(() => window.__talkman.state?.tool === "text");
  await page.mouse.click(900, 500);
  await page.keyboard.type("dark");
  assert.equal((await notes(page)).entry.colour, "rgb(233, 247, 255)");
  await page.keyboard.press("Enter");
  assert.equal((await notes(page)).texts[0].colour, "rgb(233, 247, 255)");
  const pink = await page.evaluate(() => {
    const found = [];
    for (const element of document.querySelector("talkman-overlay").shadowRoot.querySelectorAll("*")) {
      const style = getComputedStyle(element);
      for (const name of ["color", "backgroundColor", "fill", "stroke", "caretColor", "borderColor", "outlineColor"]) if (style[name] === "rgb(236, 72, 153)") found.push(`${element.tagName} ${name}`);
    }
    return found;
  });
  assert.deepEqual(pink, []);
  await page.close();
});

// One move: one movement of the designer's hand is told to pi once, since pi makes each telling a step.

test("the dials: nothing is told while a press is held, however still; the move is told once, after it is let go", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.mouse.move(10, 10);
  await page.mouse.down();
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 14 }));
  await page.waitForTimeout(600);
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 18 }));
  await page.waitForTimeout(600);
  assert.deepEqual(dialsTold(), [], "held: nothing told");
  await page.mouse.up();
  await page.waitForTimeout(250);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 18 } }]);
  await page.close();
});

test("the dials: with no press held, a move is told when nothing has changed for 350 ms", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(async () => {
    window.dialPanels.move("talkman:card", { radius: 13 });
    await new Promise((done) => setTimeout(done, 250));
    window.dialPanels.move("talkman:card", { radius: 14 });
  });
  await page.waitForTimeout(250);
  assert.deepEqual(dialsTold(), [], "a pause shorter than 350 ms is the same move");
  await page.waitForTimeout(300);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 14 } }]);
  await page.close();
});

test("the dials: a move waiting to be told is told before anything the page says next, and a new press tells it at once", { skip }, async () => {
  const page = await dialsPage();
  await page.evaluate(() => window.dialPanels.add("talkman:card", { radius: 12 }));
  await page.waitForTimeout(300);
  heard.length = 0;
  await page.evaluate(() => {
    window.dialPanels.move("talkman:card", { radius: 20 });
    window.__talkman.say("undo");
  });
  await eventually(() => heard.some((said) => said.type === "undo"));
  assert.deepEqual(heard.filter((said) => said.type === "dialValues" || said.type === "undo").map((said) => said.type), ["dialValues", "undo"]);
  heard.length = 0;
  await page.evaluate(() => window.dialPanels.move("talkman:card", { radius: 30 }));
  await page.mouse.move(10, 10);
  await page.mouse.down();
  await page.waitForTimeout(100);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 30 } }], "the press began another move");
  await page.mouse.up();
  await page.close();
});

// The one Talkman panel of the app's mount: each dial call a folder in it, and DialKit's own buttons driving pi.

/**
 * Puts on the page a pretend of DialKit's store with the mount's one panel, as the real ones behave
 * (spikes/dials shows them): one panel "talkman", registered only while the page shows it, with flat values
 * by "<folder>.<path>" and a hidden row; folders that come and go with their calls; versions as DialKit keeps
 * them, a base and presets, each holding its values, the one left keeping what it showed; a new preset
 * selected at once, and the one before selected when the selected one is deleted. `window.dialHand` does
 * what a person does with DialKit's buttons.
 */
const pretendPanel = (page) =>
  page.evaluate(() => {
    const HIDDEN = "talkmanChanges";
    const listeners = new Set();
    const everyone = new Set();
    const call = (set) => {
      for (const listener of [...set]) listener();
    };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const folders = new Map();
    let shown = false;
    let values = {};
    let presets = [];
    let active = null;
    let baseName = "Version 1";
    let baseValues = {};
    let made = 0;
    const defaults = () => {
      const out = { [HIDDEN]: 0 };
      for (const folder of folders.values()) for (const [path, value] of Object.entries(folder.defaults)) out[`${folder.key}.${path}`] = value;
      return out;
    };
    const fit = (held) => Object.fromEntries(Object.entries(defaults()).map(([path, start]) => [path, held && path in held ? held[path] : start]));
    const keep = () => {
      if (active === null) baseValues = { ...values };
      else presets.find((one) => one.id === active).values = { ...values };
    };
    const select = (id) => {
      keep();
      active = id;
      values = fit(id === null ? baseValues : presets.find((one) => one.id === id).values);
    };
    window.storeCalls = [];
    window.__talkmanDials = {
      getPanels: () => (shown ? [{ id: "talkman", name: "Talkman", controls: [], values, shortcuts: {} }] : []),
      getPanel: (id) => (shown && id === "talkman" ? { id, name: "Talkman", controls: [], values, shortcuts: {} } : undefined),
      getValues: (id) => (shown && id === "talkman" ? { ...values } : {}),
      getDefaults: (id) => (shown && id === "talkman" ? defaults() : undefined),
      updateValues: (id, updates) => {
        window.storeCalls.push(["updateValues", id, updates]);
        if (!shown || id !== "talkman") return;
        let changed = false;
        for (const [path, value] of Object.entries(updates)) {
          if (!(path in values) || same(values[path], value)) continue;
          values = { ...values, [path]: value };
          changed = true;
        }
        if (changed) call(listeners);
      },
      resetValues: () => {},
      subscribe: (id, listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      subscribeGlobal: (listener) => {
        everyone.add(listener);
        return () => everyone.delete(listener);
      },
      getPresets: () => presets.map(({ id, name }) => ({ id, name })),
      getActivePresetId: () => active,
      getBaseName: () => baseName,
      savePreset: (id, name) => {
        window.storeCalls.push(["savePreset", name]);
        keep();
        const preset = { id: `preset-${++made}`, name, values: { ...values } };
        presets.push(preset);
        active = preset.id;
        call(listeners);
        return preset.id;
      },
      loadPreset: (id, preset) => {
        window.storeCalls.push(["loadPreset", preset]);
        select(preset);
        call(listeners);
      },
      clearActivePreset: () => {
        window.storeCalls.push(["loadPreset", null]);
        select(null);
        call(listeners);
      },
      deletePreset: (id, preset) => {
        window.storeCalls.push(["deletePreset", preset]);
        const at = presets.findIndex((one) => one.id === preset);
        if (at < 0) return;
        if (active === preset) {
          active = at > 0 ? presets[at - 1].id : null;
          values = fit(active === null ? baseValues : presets[at - 1].values);
        }
        presets.splice(at, 1);
        call(listeners);
      },
      renamePreset: (id, preset, name) => {
        window.storeCalls.push(["renamePreset", preset, name]);
        if (preset === null) baseName = name;
        else presets.find((one) => one.id === preset).name = name;
        call(listeners);
      },
      keepEdits: () => {},
    };
    window.__talkmanPanel = {
      id: "talkman",
      hidden: HIDDEN,
      show(on) {
        if (on === shown) return;
        shown = on;
        values = on ? fit(values) : {};
        call(everyone);
        call(listeners);
      },
      shown: () => shown,
      folders: () => [...folders].map(([id, folder]) => ({ id, key: folder.key, title: folder.title })),
    };
    window.dialFolders = {
      add(id, key, starts) {
        folders.set(id, { key, title: key, defaults: starts });
        values = fit(values);
        call(everyone);
        call(listeners);
      },
    };
    window.dialHand = {
      /** DialKit's "+": a preset named as DialKit names one, selected. */
      plus: () => window.__talkmanDials.savePreset("talkman", `Version ${presets.length + 2}`),
      pick(preset) {
        select(preset);
        call(listeners);
      },
      remove: (preset) => window.__talkmanDials.deletePreset("talkman", preset),
      rename(preset, name) {
        if (preset === null) baseName = name;
        else presets.find((one) => one.id === preset).name = name;
        call(listeners);
      },
      /** The panel's reset arrow: every control to its config's start, the hidden row too. */
      arrow() {
        values = defaults();
        call(listeners);
      },
      move(updates) {
        values = { ...values, ...updates };
        call(listeners);
      },
      presets: () => ({ list: presets.map(({ id, name }) => ({ id, name })), active, baseName }),
      values: () => ({ ...values }),
      shown: () => shown,
    };
  });
/** What was said of versions, in order. */
const versionsSaid = () => heard.filter((said) => ["version", "select", "remove", "rename", "reset"].includes(said.type)).map(({ type, id, name }) => ({ type, ...(id !== undefined ? { id } : {}), ...(name !== undefined ? { name } : {}) }));
/** A page with the one panel, the dials on and one version, V1, with a card's folder. */
async function onePanel() {
  const page = await toolbarPage();
  await pretendPanel(page);
  channel.tell({ dials: "on", versions: [{ id: 1, name: "V1" }], version: 1 });
  await page.waitForFunction(() => window.dialHand.shown());
  await page.evaluate(() => window.dialFolders.add("talkman:card", "Card", { radius: 12, "inner.gap": 8 }));
  await eventually(() => dialsTold().length === 1);
  heard.length = 0;
  return page;
}
const noVersions = () => channel.tell({ dials: undefined, versions: undefined, version: undefined, reset: undefined, dialSet: undefined });

test("the one panel: shown while the dials are on; each folder told to pi as a panel of its own, by its call's id, and set from pi the same way; the hidden row never told", { skip }, async () => {
  const page = await toolbarPage();
  await pretendPanel(page);
  assert.equal(await page.evaluate(() => window.dialHand.shown()), false);
  channel.tell({ dials: "on", versions: [{ id: 1, name: "V1" }], version: 1 });
  await page.waitForFunction(() => window.dialHand.shown());
  await page.evaluate(() => window.dialFolders.add("talkman:card", "Card", { radius: 12, "inner.gap": 8 }));
  await page.evaluate(() => window.dialFolders.add("talkman:tag", "Says Buy now", { size: 14 }));
  assert.equal(await eventually(() => dialsTold().length === 2), true, JSON.stringify(dialsTold()));
  assert.deepEqual(Object.assign({}, ...dialsTold()), { "talkman:card": { radius: 12, "inner.gap": 8 }, "talkman:tag": { size: 14 } });
  heard.length = 0;
  await page.evaluate(() => window.dialHand.move({ "Card.radius": 20 }));
  await page.waitForTimeout(500);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 20, "inner.gap": 8 } }]);
  channel.tell({ dialSet: { "talkman:tag": { size: 22 } } });
  await page.waitForFunction(() => window.dialHand.values()["Says Buy now.size"] === 22);
  await page.waitForTimeout(450);
  assert.deepEqual(dialsTold(), [{ "talkman:card": { radius: 20, "inner.gap": 8 } }], "what pi set is not told back");
  assert.equal(JSON.stringify(heard).includes("talkmanChanges"), false);
  noVersions();
  await page.waitForFunction(() => !window.dialHand.shown());
  await page.close();
});

test("DialKit's +: version is said with DialKit's name once; when pi lists it, it is that preset, and nothing of it is a move", { skip }, async () => {
  const page = await onePanel();
  await page.evaluate(() => window.dialHand.plus());
  assert.equal(await eventually(() => versionsSaid().length === 1), true);
  await page.waitForTimeout(450);
  assert.deepEqual(versionsSaid(), [{ type: "version", name: "Version 2" }]);
  channel.tell({ versions: [{ id: 1, name: "V1" }, { id: 2, name: "Version 2" }], version: 2 });
  await page.waitForTimeout(400);
  const now = await page.evaluate(() => window.dialHand.presets());
  assert.deepEqual(now.list, [{ id: "preset-1", name: "Version 2" }], "no second preset is made for it");
  assert.equal(now.active, "preset-1");
  assert.deepEqual(versionsSaid(), [{ type: "version", name: "Version 2" }]);
  assert.deepEqual(dialsTold(), []);
  noVersions();
  await page.close();
});

test("a thumbnail picked: select is said, and the values DialKit kept for that version are no move; pi's values are set when pi tells the version", { skip }, async () => {
  const page = await onePanel();
  channel.tell({ versions: [{ id: 1, name: "V1" }, { id: 2, name: "V2" }], version: 2 });
  await page.waitForFunction(() => window.dialHand.presets().active === "preset-1");
  // A move in V2, told; DialKit keeps it with V2.
  await page.evaluate(() => window.dialHand.move({ "Card.radius": 30 }));
  await eventually(() => dialsTold().length === 1);
  heard.length = 0;
  // The base thumbnail: DialKit shows what it kept for V1.
  await page.evaluate(() => window.dialHand.pick(null));
  assert.equal(await eventually(() => versionsSaid().length === 1), true);
  await page.waitForTimeout(450);
  assert.deepEqual(versionsSaid(), [{ type: "select", id: 1 }]);
  assert.deepEqual(dialsTold(), [], "a version switch is no move");
  channel.tell({ dialSet: { "talkman:card": { radius: 16, "inner.gap": 8 } } });
  channel.tell({ version: 1 });
  await page.waitForFunction(() => window.dialHand.values()["Card.radius"] === 16);
  await page.waitForTimeout(450);
  assert.deepEqual(dialsTold(), []);
  assert.equal(await page.evaluate(() => window.dialHand.presets().active), null);
  noVersions();
  await page.close();
});

test("pi's versions are made DialKit's: after a reload each is a preset with pi's name, the selected one loaded and pi's values set over it; one pi removes goes", { skip }, async () => {
  const page = await toolbarPage();
  await pretendPanel(page);
  channel.tell({ dials: "on", versions: [{ id: 1, name: "V1" }, { id: 4, name: "Bold" }, { id: 7, name: "Calm" }], version: 4, dialSet: { "talkman:card": { radius: 40, "inner.gap": 8 } } });
  await page.waitForFunction(() => window.dialHand.shown());
  await page.evaluate(() => window.dialFolders.add("talkman:card", "Card", { radius: 12, "inner.gap": 8 }));
  await page.waitForFunction(() => window.dialHand.presets().list.length === 2);
  const now = await page.evaluate(() => window.dialHand.presets());
  assert.deepEqual(now.list.map((one) => one.name), ["Bold", "Calm"]);
  assert.equal(now.baseName, "V1");
  assert.equal(now.active, now.list[0].id);
  await page.waitForFunction(() => window.dialHand.values()["Card.radius"] === 40);
  assert.deepEqual(versionsSaid(), [], "what pi told is not said back");
  channel.tell({ versions: [{ id: 1, name: "V1" }, { id: 4, name: "Bold" }], version: 4 });
  await page.waitForFunction(() => window.dialHand.presets().list.length === 1);
  await page.waitForTimeout(300);
  assert.deepEqual(versionsSaid(), []);
  noVersions();
  await page.close();
});

test("DialKit's x says remove, and a double-click's new name says rename, each once", { skip }, async () => {
  const page = await onePanel();
  channel.tell({ versions: [{ id: 1, name: "V1" }, { id: 2, name: "V2" }, { id: 3, name: "V3" }], version: 3 });
  await page.waitForFunction(() => window.dialHand.presets().list.length === 2);
  await page.evaluate(() => window.dialHand.rename("preset-1", "Warm"));
  await page.evaluate(() => window.dialHand.rename(null, "Start"));
  await eventually(() => versionsSaid().length === 2);
  await page.waitForTimeout(600);
  assert.deepEqual(versionsSaid(), [{ type: "rename", id: 2, name: "Warm" }, { type: "rename", id: 1, name: "Start" }]);
  channel.tell({ versions: [{ id: 1, name: "Start" }, { id: 2, name: "Warm" }, { id: 3, name: "V3" }] });
  heard.length = 0;
  await page.evaluate(() => window.dialHand.remove("preset-2"));
  await eventually(() => versionsSaid().length === 1);
  await page.waitForTimeout(450);
  assert.deepEqual(versionsSaid(), [{ type: "remove", id: 3 }], "DialKit selecting the one before is not a select");
  assert.deepEqual(dialsTold(), []);
  noVersions();
  await page.close();
});

test("the reset arrow: the hidden row is 1 while pi says a reset could be made; the arrow says reset, its writes are no move, and pi's values are set after it", { skip }, async () => {
  const page = await onePanel();
  channel.tell({ reset: true, dialSet: { "talkman:card": { radius: 12, "inner.gap": 8 } } });
  await page.waitForFunction(() => window.dialHand.values().talkmanChanges === 1);
  await page.evaluate(() => window.dialHand.move({ "Card.radius": 30 }));
  await eventually(() => dialsTold().length === 1);
  heard.length = 0;
  await page.evaluate(() => window.dialHand.arrow());
  assert.equal(await eventually(() => versionsSaid().length === 1), true);
  await page.waitForTimeout(450);
  assert.deepEqual(versionsSaid(), [{ type: "reset" }]);
  assert.deepEqual(dialsTold(), [], "the arrow's writes are no move");
  // pi goes back to where the version started, which is what it set before, and says nothing more can be reset.
  channel.tell({ reset: undefined, dialSet: { "talkman:card": { radius: 12, "inner.gap": 8 } } });
  channel.tell({ reset: undefined, dialSet: { "talkman:card": { radius: 16, "inner.gap": 8 } } });
  await page.waitForFunction(() => window.dialHand.values()["Card.radius"] === 16);
  assert.equal(await page.evaluate(() => window.dialHand.values().talkmanChanges), 0);
  noVersions();
  await page.close();
});

test("DialKit's Copy on the one panel copies pi's handoff; other text, and DialKit's prompt when pi has no handoff, go through as they came", { skip }, async () => {
  const page = await onePanel();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  channel.on.handoff = () => "The handoff, from pi.";
  const copy = (text) => page.evaluate(async (text) => {
    await navigator.clipboard.writeText(text);
    return navigator.clipboard.readText();
  }, text);
  const prompt = 'Update the useDialKit configuration for "Talkman" with these values:\n\n{ "talkmanChanges": 1 }';
  try {
    assert.equal(await copy(prompt), "The handoff, from pi.");
    assert.equal(await copy('Update the useDialKit configuration for "Mine" with these values:\n\n{ "size": 3 }'), 'Update the useDialKit configuration for "Mine" with these values:\n\n{ "size": 3 }');
    assert.equal(await copy("plain words"), "plain words");
    channel.on.handoff = () => null;
    assert.equal(await copy(prompt), prompt);
  } finally {
    delete channel.on.handoff;
  }
  noVersions();
  await page.close();
});

test("keys in DialKit are DialKit's: Escape closes its grid, a letter in its panel is no tool, Option over it is no pointing; Cmd/Ctrl+Z on a slider is still undo, in its field it is the field's", { skip }, async () => {
  const page = await onePanel();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<div class="dialkit-root" style="position:fixed;top:0;left:0;width:200px;height:200px;background:#333"><button id="dk-slider" role="slider">Radius</button><input id="dk-field"></div>');
    window.gridKeys = [];
  });
  // The grid open: DialKit listens on the window, after this layer, and closes on Escape.
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("beforeend", '<div class="dialkit-version-overlay"></div>');
    addEventListener("keydown", (event) => window.gridKeys.push(event.key), true);
  });
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => window.gridKeys), ["Escape"]);
  assert.equal(kinds().includes("end"), false);
  await page.evaluate(() => document.querySelector(".dialkit-version-overlay").remove());
  // A letter with focus in DialKit's panel.
  await page.focus("#dk-slider");
  await page.keyboard.press("KeyD");
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => window.__talkman.state?.tool === "pencil"), false);
  assert.equal(kinds().includes("pencil"), false);
  // Undo on its slider is Talkman's; in its field it is the field's.
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  await page.keyboard.press(`${mod}+KeyZ`);
  assert.equal(await eventually(() => kinds().includes("undo")), true);
  heard.length = 0;
  await page.focus("#dk-field");
  await page.keyboard.press(`${mod}+KeyZ`);
  await page.waitForTimeout(150);
  assert.equal(kinds().includes("undo"), false);
  // Option held over DialKit's panel: no pointing.
  await page.evaluate(() => document.activeElement.blur());
  await page.mouse.move(100, 100);
  await page.keyboard.down("AltLeft");
  await page.waitForTimeout(200);
  assert.notEqual(await page.evaluate(() => window.__talkman.state?.tool), "inspect");
  await page.keyboard.up("AltLeft");
  noVersions();
  await page.close();
});

// Patterns: the list of what pi has learned from the designer's decisions, in the status panel's footer.
const QUIET = { name: "quiet-first", title: "Quiet first", about: "Emphasis comes from removing.", when: "A screen with much on it.", problem: "Everything asks to be looked at.", solution: "Take weight away before adding any.", why: "What is left is what is read.", larger: [], parts: ["soft-edges", "gone"], standing: "used" };
const SOFT = { name: "soft-edges", title: "Soft <b>edges</b>", about: "Corners are rounded a little.", when: "", problem: "Sharp corners read as harsh.", solution: "Round them by a few pixels.", why: "", larger: ["quiet-first"], parts: [], standing: "hunch" };
const inBar = (page, selector) => page.locator("talkman-overlay").locator(selector);
/** The list as the page shows it: whether it is open, its headings and patterns in order, and its words when it has no pattern to show. */
const patternList = (page) =>
  page.evaluate(() => {
    const menu = document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="patterns"]');
    return {
      open: !menu.hidden,
      rows: [...menu.children].filter((row) => row.matches(".title, .pattern")).map((row) => (row.matches(".title") ? `# ${row.textContent}` : `${row.querySelector(".what span").textContent}${row.querySelector(".fresh") ? " (New)" : ""}`)),
      none: menu.querySelector(".none")?.textContent ?? null,
      parts: [...menu.querySelectorAll(".pattern")].map((row) => [...row.querySelectorAll(".about, .part")].filter((part) => part.getClientRects().length).map((part) => part.textContent)),
    };
  });
async function patternsAre(page, test, what, ms = 2000) {
  const until = Date.now() + ms;
  let now;
  do {
    now = await patternList(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
/** The light, and the dot on the Patterns button: whether the light shows that a pattern came, in what colour, and whether the dot shows. */
const learned = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    const light = root.querySelector(".toolbar .light");
    return { lit: light.classList.contains("learned"), animation: getComputedStyle(light).animationName, colour: getComputedStyle(light).backgroundColor, glow: getComputedStyle(light).boxShadow !== "none", dot: !root.querySelector('[data-select="patterns"] .came').hidden };
  });
/** A page with the status panel open. */
async function panelPage() {
  const page = await plainPage();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now?.shown, "the toolbar shows");
  await tool(page, "status").click();
  return page;
}

test("patterns: a button in the status panel's footer, apart from the model and the effort, opens the list pi gives, under how each stands; a click on one shows what it is for, its problem and its solution", { skip }, async () => {
  const page = await panelPage();
  // It is there with no model or effort offered, and is the first thing of the footer.
  assert.deepEqual(await page.evaluate(() => [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".panel .foot button")].filter((one) => one.getClientRects().length).map((one) => one.textContent.trim())), ["Patterns"]);
  channel.tell({ model: { now: "a", choices: [{ id: "a", label: "Small" }] } });
  await page.waitForFunction(() => window.__talkman.state?.model);
  const [patterns, model, foot] = await page.evaluate(() => ["patterns", "model"].map((name) => document.querySelector("talkman-overlay").shadowRoot.querySelector(`.foot [data-select="${name}"]`).getBoundingClientRect()).concat(document.querySelector("talkman-overlay").shadowRoot.querySelector(".foot").getBoundingClientRect()).map((box) => [box.left, box.right]));
  assert.ok(patterns[0] - foot[0] < 12 && foot[1] - model[1] < 12 && model[0] - patterns[1] > 40, `at the two ends: ${JSON.stringify([patterns, model, foot])}`);
  assert.equal((await patternList(page)).open, false);
  patternsNow = [QUIET, SOFT];
  await inBar(page, '[data-select="patterns"]').click();
  const list = await patternsAre(page, (now) => now.open && now.rows.length === 4, "the list is drawn");
  assert.deepEqual(list.rows, ["# In use", "Quiet first", "# Hunches", "Soft <b>edges</b>"]);
  // It is above its button, and all of it is on the page.
  const [menu, button] = await page.evaluate(() => ['.menu[data-menu="patterns"]', '[data-select="patterns"]'].map((selector) => document.querySelector("talkman-overlay").shadowRoot.querySelector(selector).getBoundingClientRect()).map((box) => [box.left, box.top, box.right, box.bottom]));
  assert.ok(menu[3] <= button[1] && menu[1] >= 0 && menu[0] >= 0, `above its button: ${JSON.stringify([menu, button])}`);
  // Under each title its one line; the parts only once it is clicked, and again not when clicked again.
  assert.deepEqual(list.parts, [["Emphasis comes from removing."], ["Corners are rounded a little."]]);
  await inBar(page, '[data-pattern="quiet-first"]').click();
  assert.deepEqual((await patternList(page)).parts[0], ["Emphasis comes from removing.", "WhenA screen with much on it.", "ProblemEverything asks to be looked at.", "SolutionTake weight away before adding any.", "WhyWhat is left is what is read.", "Made ofSoft <b>edges</b>"]);
  assert.equal((await patternList(page)).open, true);
  // What it is made of is a link: it opens that one, which says what it is part of, and leaves this one open. One that is not in the list is not named.
  await inBar(page, '[data-pattern="quiet-first"] a[data-to="soft-edges"]').click();
  const both = await patternList(page);
  assert.equal(both.parts[0].length, 6);
  assert.deepEqual(both.parts[1], ["Corners are rounded a little.", "ProblemSharp corners read as harsh.", "SolutionRound them by a few pixels.", "Part ofQuiet first"]);
  assert.equal(both.open, true);
  await inBar(page, '[data-pattern="soft-edges"]').click();
  // Nothing of it is said to pi: the list is only read.
  assert.deepEqual(heard.filter((said) => !["front", "hello", "page"].includes(said.type)), []);
  await inBar(page, '[data-pattern="quiet-first"]').click();
  assert.deepEqual((await patternList(page)).parts[0], ["Emphasis comes from removing."]);
  // The model's menu opening closes it, a click elsewhere does, and so does the panel closing.
  await inBar(page, '[data-select="model"]').click();
  assert.equal((await patternList(page)).open, false);
  await inBar(page, '[data-select="patterns"]').click();
  await page.mouse.click(20, 20);
  assert.equal((await patternList(page)).open, false);
  await inBar(page, '[data-select="patterns"]').click();
  assert.equal((await patternList(page)).open, true);
  await tool(page, "status").click();
  assert.equal((await patternList(page)).open, false);
  await page.close();
});

test("patterns: the list is read anew each time it is opened, and says so when there is none yet or pi has none to list", { skip }, async () => {
  const page = await panelPage();
  const press = () => inBar(page, '[data-select="patterns"]').click();
  patternsNow = [];
  await press();
  await patternsAre(page, (now) => /No patterns yet/.test(now.none ?? ""), "none yet");
  await press();
  patternsNow = [QUIET];
  await press();
  await patternsAre(page, (now) => now.rows.join() === "# In use,Quiet first", "one now");
  await press();
  patternsNow = null;
  await press();
  await patternsAre(page, (now) => /switched off/.test(now.none ?? ""), "none to list");
  await page.close();
});

test("patterns: when pi says one came the light is purple with a glow for a moment and the toolbar shows; a dot stays on Patterns until the list is opened; what was there when the page loaded is not new", { skip }, async () => {
  channel.tell({ patterns: 2 });
  const page = await plainPage();
  await page.waitForFunction(() => window.__talkman.state?.patterns === 2);
  const before = await learned(page);
  assert.deepEqual([before.lit, before.animation, before.glow, before.dot], [false, "none", false, false]);
  // The pointer is nowhere near the toolbar, and it has stopped showing for pi being found.
  await toolbarIs(page, (now) => now && !now.shown, "the toolbar is away", 4000);
  patternsNow = [{ ...SOFT, fresh: true }, QUIET];
  channel.tell({ patterns: 3 });
  await page.waitForFunction(() => window.__talkman.state?.patterns === 3);
  await page.waitForTimeout(300);
  const lit = await learned(page);
  assert.deepEqual([lit.lit, lit.animation, lit.glow, lit.dot], [true, "learned", true, true]);
  // Purple, as none of its other colours are: in Oklab, as a browser gives a colour on its way, well to the red and well to the blue.
  const [, , a, b] = (/^oklab\(([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(lit.colour) ?? []).map(Number);
  assert.ok(a > 0.08 && b < -0.12, `purple: ${lit.colour}`);
  await toolbarIs(page, (now) => now?.shown, "the toolbar shows for it");
  // Something else told does not light it again; it goes by itself, to the colour pi's state has, and the dot stays.
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state?.working);
  await page.waitForFunction(() => !document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar .light").classList.contains("learned"), null, { timeout: 5000 });
  const after = await learned(page);
  assert.deepEqual([after.animation, after.glow, after.dot], ["pulse", false, true]);
  channel.tell({ working: false });
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "status").click();
  await inBar(page, '[data-select="patterns"]').click();
  const list = await patternsAre(page, (now) => now.rows.length === 4, "the list is drawn");
  assert.deepEqual(list.rows, ["# Hunches", "Soft <b>edges</b> (New)", "# In use", "Quiet first"]);
  assert.equal((await learned(page)).dot, false);
  // One that comes while the list is open is read into it, and leaves no dot.
  patternsNow = [QUIET];
  channel.tell({ patterns: 4 });
  await patternsAre(page, (now) => now.rows.join() === "# In use,Quiet first", "read again");
  assert.equal((await learned(page)).dot, false);
  await page.close();
});
