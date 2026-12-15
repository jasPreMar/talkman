// The script the page brings in, run in a real browser against the channel by itself: no pi and no model.
// It needs Playwright with a browser, which this folder does not bring; where there is none, it is skipped.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { Channel } from "../page.ts";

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
/** What the app's own server was asked about places in built code. */
const asked = [];

before(async () => {
  if (skip) return;
  channel = new Channel({ heard: (said) => heard.push(said), pages: () => {} });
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
    const body = request.url === "/marks" ? MARKS : request.url === "/card" ? CARD : "<h1>Welcome</h1>";
    response.end(`<!doctype html><html><head><script src="http://127.0.0.1:${port}/pablo.js" async></script></head><body>${body}</body></html>`);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  browser = await chromium.launch();
});

// Each test starts with pi at rest and nothing heard.
beforeEach(() => {
  channel?.tell({ working: false, file: null, line: null, at: null, redo: undefined, hearing: undefined, computer: undefined, model: undefined });
  channel?.setTool("point");
  channel?.record(false);
  channel?.setKeys([["AltLeft"]]);
  heard.length = 0;
});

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

/** Opens the page of marked elements, with the place of each read from the page itself. */
async function marksPage() {
  const page = await browser.newPage();
  await page.goto(`http://localhost:${app.address().port}/marks`);
  await page.waitForFunction(() => window.__pablo?.state);
  await page.evaluate(() => {
    window.__pablo.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  return page;
}

/** What is outlined: for each outline, the text of the element it lies exactly over. */
const outlined = (page) =>
  page.evaluate(() => {
    const marks = [...document.querySelector("pablo-overlay").shadowRoot.querySelectorAll(".mark:not(.out)")];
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
  assert.equal(await page.evaluate(() => document.querySelectorAll("body *:not(pablo-overlay)").length), 7);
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
  await page.waitForFunction(() => document.querySelector("pablo-overlay").shadowRoot.querySelector(".mark:not(.out)"));
  await page.waitForTimeout(100);
  const box = await page.evaluate(() => {
    const rect = document.querySelector("pablo-overlay").shadowRoot.querySelector(".mark:not(.out)").getBoundingClientRect();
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
  await page.waitForFunction(() => window.__pablo?.state);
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
    const ask = window.__pablo.sourceOf;
    window.asks = 0;
    window.__pablo.sourceOf = (element) => {
      window.asks += 1;
      return ask(element);
    };
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  const asks = await page.evaluate(() => window.asks);
  // A piece is written, and then drawn: a new element on line 5, and what was on line 6 is now on line 7.
  channel.tell(drawing("src/page.jsx", [[4, 5]]));
  await page.waitForFunction(() => window.__pablo.state.at.early);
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
    const ask = window.__pablo.sourceOf;
    window.__pablo.sourceOf = async (element) => {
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
    const ask = window.__pablo.sourceOf;
    window.__pablo.sourceOf = async (element) => {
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
  await page.waitForFunction(() => window.__pablo?.state);
  return page;
}
const early = (page) => page.waitForFunction(() => window.__pablo.state.at?.early);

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
  await page.waitForFunction(() => window.__pablo.state.at);
  await fail();
  channel.tell(at("src/page.jsx", [[4, 5]], true));
  await page.waitForFunction(() => window.__pablo.state.at.written);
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
const pieceShown = (page, number) => page.waitForFunction((n) => window.__pablo.state.at?.piece === n, number);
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
  await page.waitForFunction(() => window.__pablo.state.at && !window.__pablo.state.at.early);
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
  await page.waitForFunction(() => window.__pablo?.state);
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
    const root = document.querySelector("pablo-overlay")?.shadowRoot;
    const bar = root?.querySelector(".toolbar");
    if (!bar || getComputedStyle(bar).display === "none") return null;
    return { state: bar.querySelector(".light").dataset.state, words: bar.querySelector(".tip").textContent.trim() };
  });

test("a page with the tag says hello, shows what pi is doing as it changes, and shows nothing when pi is gone", { skip }, async () => {
  const page = await browser.newPage();
  const address = `http://localhost:${app.address().port}/`;
  await page.goto(address);
  await page.waitForFunction(() => window.__pablo?.state);
  assert.deepEqual(await badge(page), { state: "idle", words: "Pablo" });
  // No badge in a corner: the toolbar's light is where it is shown.
  assert.equal(await page.evaluate(() => document.querySelector("pablo-overlay").shadowRoot.querySelector(".badge")), null);
  await page.waitForTimeout(100);
  assert.deepEqual(heard, [{ type: "hello", url: address, failing: false }]);

  channel.tell({ working: true });
  await page.waitForFunction(() => window.__pablo.state.working);
  assert.deepEqual(await badge(page), { state: "working", words: "Working" });

  channel.tell({ working: false, line: "Changed src/page.jsx." });
  await page.waitForFunction(() => !window.__pablo.state.working);
  assert.deepEqual(await badge(page), { state: "done", words: "Changed src/page.jsx." });

  // Anything else on the page can follow the same state, and speak.
  assert.equal(await page.evaluate(() => new Promise((done) => window.__pablo.follow((state) => done(state.line)))), "Changed src/page.jsx.");
  assert.equal(await page.evaluate(() => window.__pablo.say("pointed", { at: "h1" })), true);
  assert.deepEqual(heard.at(-1), { type: "pointed", at: "h1" });

  // The page's own content is as it was.
  assert.equal(await page.textContent("body"), "Welcome");

  channel.close();
  await page.waitForFunction(() => window.__pablo.state === null);
  assert.equal(await badge(page), null);

  // pi comes back, as after a reload: the page finds it again by itself.
  await channel.open(port);
  await page.waitForFunction(() => window.__pablo.state, null, { timeout: 15_000 });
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
  await page.waitForFunction((on) => Boolean(window.__pablo.state?.pointing) === on, on);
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
    const root = document.querySelector("pablo-overlay").shadowRoot;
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
    const root = document.querySelector("pablo-overlay").shadowRoot;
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
    const root = document.querySelector("pablo-overlay").shadowRoot;
    const shown = {};
    for (const name of ["margin", "edge", "padding", "point", "num", "edgenum", "radius", "arc", "wide", "tall", "label"]) {
      const part = root.querySelector(`.${name}`);
      shown[name] = part && getComputedStyle(part).display !== "none" ? part.textContent.replace(/\s+/g, " ").trim() : null;
    }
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
  await page.waitForFunction(() => window.__pablo?.state);
  await page.evaluate(() => {
    window.__pablo.sourceOf = async (element) => {
      const [filePath, line] = (element.getAttribute("data-at") ?? "").split(":");
      return filePath ? { filePath, lineNumber: Number(line) } : null;
    };
  });
  channel.point(true);
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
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
  for (const name of ["margin", "edge", "padding", "num", "edgenum", "radius", "arc"]) assert.equal(shown[name], null, name);
  await page.close();
});

test("over its padding the padding is tinted with that side's size, over its border the border with its thickness, and near a corner that corner's rounding", { skip }, async () => {
  const page = await cardPage();
  const card = await page.locator("#card").boundingBox();
  // In the padding at the top, far from a corner.
  await page.mouse.move(card.x + card.width / 2, card.y + 12);
  let shown = await measuredIs(page, (now) => now.padding !== null, "the padding shows");
  assert.equal(shown.num, "24");
  for (const name of ["margin", "edge", "edgenum", "wide", "tall", "radius"]) assert.equal(shown[name], null, name);
  // In the padding at the left: that side's.
  await page.mouse.move(card.x + 12, card.y + card.height / 2);
  await measuredIs(page, (now) => now.padding !== null && now.num === "20", "the left padding shows");
  // On the border itself.
  await page.mouse.move(card.x + card.width / 2, card.y + 1);
  shown = await measuredIs(page, (now) => now.edge !== null, "the border shows");
  assert.equal(shown.edgenum, "border 2");
  for (const name of ["margin", "padding", "num", "wide", "tall"]) assert.equal(shown[name], null, name);
  // Near the top left corner, inside its curve.
  await page.mouse.move(card.x + 8, card.y + 8);
  shown = await measuredIs(page, (now) => now.radius !== null, "the rounding shows");
  assert.equal(shown.radius, "16");
  assert.notEqual(shown.arc, null);
  await page.close();
});

test("gone from a thing into its margin it is still what is pointed at: the margin is tinted with that side's size, and the label keeps clear of it", { skip }, async () => {
  const page = await cardPage();
  const card = await page.locator("#card").boundingBox();
  await page.mouse.move(card.x + card.width / 2, card.y + 100);
  const inside = await measuredIs(page, (now) => now.wide !== null, "the card is pointed at");
  await page.mouse.move(card.x + card.width / 2, card.y - 8);
  const shown = await measuredIs(page, (now) => now.margin !== null, "the margin shows");
  assert.equal(shown.num, "16");
  assert.deepEqual(shown.box, inside.box);
  assert.equal(shown.labelTop, inside.labelTop - 16);
  await saidPointed("~div Grace Hopper");
  // Past the margin, it is what lies around it that is pointed at.
  await page.mouse.move(card.x + card.width / 2, card.y - 40);
  await measuredIs(page, (now) => now.box && now.box[1] < inside.box[1] - 16, "what is around it is pointed at");
  await page.close();
});

test("what is locked has a filled box and a label that says it is locked", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.waitForFunction(() => document.querySelector("pablo-overlay").shadowRoot.querySelector(".lock"));
  const lock = await page.evaluate(() => {
    const box = document.querySelector("pablo-overlay").shadowRoot.querySelector(".lock");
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
    const mark = document.querySelector("pablo-overlay").shadowRoot.querySelector(".mark:not(.out)");
    return mark ? { says: getComputedStyle(mark, "::after").content, fill: getComputedStyle(mark, "::before").backgroundColor } : null;
  });
  channel.tell(at("src/page.jsx", [[4, 4]]));
  await outlines(page, ["Welcome"]);
  const changing = await says();
  assert.equal(changing.says, '"Changing…"');
  assert.notEqual(changing.fill, "rgba(0, 0, 0, 0)");
  channel.tell(at("src/page.jsx", [[4, 4]], true));
  await page.waitForFunction(() => document.querySelector("pablo-overlay").shadowRoot.querySelector(".mark.written:not(.out)"));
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

test("pointing switched off: the boxes go, nothing is locked, and clicks reach the app again", { skip }, async () => {
  const page = await pointingPage();
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("button Two");
  channel.point(false);
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  assert.equal(await boxed(page), null);
  assert.deepEqual(await locked(page), []);
  await page.mouse.click(...(await middle(page, "Two")));
  assert.equal(await page.evaluate(() => window.clicks), 1);
  // Switched on again, it starts with nothing locked.
  channel.point(true);
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
  await page.mouse.move(...(await middle(page, "Welcome")));
  await saidPointed("~h1 Welcome");
  assert.deepEqual(await locked(page), []);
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
  await page.waitForFunction(() => window.__pablo.state.at?.early);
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
  await page.waitForFunction(() => window.__pablo.state.at?.early);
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
    const ask = window.__pablo.sourceOf;
    const held = new Promise((done) => (window.answer = done));
    window.asking = 0;
    window.__pablo.sourceOf = async (element) => {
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
  await page.waitForFunction(() => window.__pablo.state.at?.early);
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
  await page.waitForFunction(() => window.__pablo.state.at?.written);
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
  await page.waitForFunction(() => window.__pablo.state.at?.early);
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
    const ask = window.__pablo.sourceOf;
    window.asks = 0;
    window.__pablo.sourceOf = (element) => {
      window.asks += 1;
      return ask(element);
    };
  });
  channel.tell({ working: true });
  await page.waitForFunction(() => window.__pablo.state.working);
  channel.tell({ working: false, line: "Nothing changed." });
  await page.waitForFunction(() => window.__pablo.state.line);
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
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  await page.close();
});

// The recorder. pi opens it; the keys are pressed on the page, since a terminal is not told of every key.

/** The recorder as the page shows it: the keys listed, and what is being pressed; null when it is closed. */
const recorder = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector("pablo-overlay").shadowRoot.querySelector(".recorder");
    if (!panel || getComputedStyle(panel).display === "none") return null;
    return { keys: [...panel.querySelectorAll(".key")].map((key) => key.firstChild.textContent.trim()), pressing: panel.querySelector(".pressing").textContent.trim() };
  });
const inRecorder = (page, selector) => page.locator("pablo-overlay").locator(selector);
async function recorderPage() {
  const page = await marksPage();
  channel.record(true);
  await page.waitForFunction(() => window.__pablo.state?.recording === true);
  await page.waitForFunction(() => document.querySelector("pablo-overlay").shadowRoot.querySelectorAll(".recorder .key").length > 0);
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
  await page.waitForFunction(() => !window.__pablo.state?.recording);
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
  await page.waitForFunction(() => !window.__pablo.state?.recording);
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
  await page.waitForFunction(() => !window.__pablo.state?.recording);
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

// The toolbar: at the bottom of the page, in the middle, shown only while the pointer is near the bottom.

/** How near the bottom edge the pointer must be for the toolbar to show: a place well inside that, and one well outside. */
const nearBottom = (page) => page.evaluate(() => [innerWidth / 4, innerHeight - 20]);
/** The toolbar as the page shows it: whether it shows, where it is, its tools, which are pressed, and what its light says. Null when it is not there at all. */
const toolbar = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector("pablo-overlay").shadowRoot.querySelector(".toolbar");
    if (!bar || getComputedStyle(bar).display === "none") return null;
    const box = bar.getBoundingClientRect();
    const seen = (element) => getComputedStyle(element).display !== "none" && !element.closest("[hidden]");
    const tools = [...bar.querySelectorAll("button")].filter(seen);
    return {
      shown: getComputedStyle(bar).visibility === "visible" && getComputedStyle(bar).opacity === "1",
      middle: Math.abs(box.left + box.width / 2 - innerWidth / 2) <= 1,
      below: Math.round(innerHeight - box.bottom),
      tools: tools.map((tool) => tool.dataset.tool),
      pressed: tools.filter((tool) => tool.getAttribute("aria-pressed") === "true").map((tool) => tool.dataset.tool),
      // Which of the tools in the switch is on, and whether the pill lies behind it.
      on: bar.querySelector('[role="radio"][aria-checked="true"]')?.dataset.tool ?? null,
      pill: (() => {
        const pill = bar.querySelector(".pill")?.getBoundingClientRect();
        const on = bar.querySelector('[role="radio"][aria-checked="true"]')?.getBoundingClientRect();
        return Boolean(pill && on) && Math.abs(pill.left - on.left) <= 1 && Math.abs(pill.width - on.width) <= 1;
      })(),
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
/** Waits for the toolbar to be so. */
async function toolbarIs(page, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await toolbar(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
const tool = (page, name) => page.locator("pablo-overlay").locator(`[data-tool="${name}"]`);
/** A page with the pointer near the bottom, so that the toolbar shows. */
async function toolbarPage() {
  const page = await marksPage();
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (bar) => bar?.shown, "the toolbar shows");
  return page;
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
  await tool(page, "undo").hover();
  await page.waitForTimeout(300);
  assert.equal((await toolbar(page)).shown, true);
  await page.mouse.move(200, 100);
  await toolbarIs(page, (now) => now && !now.shown, "it goes when the pointer leaves the bottom");
  // Nothing of the page's own was touched.
  assert.equal(await page.evaluate(() => document.querySelectorAll("body *:not(pablo-overlay)").length), 7);
  await page.mouse.move(...(await nearBottom(page)));
  await toolbarIs(page, (now) => now?.shown, "it shows again");
  // Out of the page altogether by its bottom edge, the pointer is near nothing.
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null })));
  await toolbarIs(page, (now) => now && !now.shown, "it goes when the pointer leaves the page");
  await page.mouse.move(...(await nearBottom(page)).map((n) => n - 1));
  await toolbarIs(page, (now) => now?.shown, "and shows when it is back");
  channel.close();
  await page.waitForFunction(() => window.__pablo.state === null);
  assert.equal(await toolbar(page), null);
  await channel.open(port);
  await page.close();
});

test("the toolbar's switch has one tool on at a time, with a pill that slides to it, wherever it was switched", { skip }, async () => {
  const page = await toolbarPage();
  const first = await toolbar(page);
  assert.deepEqual(first.tools.slice(0, 3), ["status", "point", "inspect"]);
  assert.equal(first.on, "point");
  assert.equal(first.pill, true);
  await tool(page, "inspect").click();
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
  assert.equal(channel.tool, "inspect");
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.pill, "Inspect is on, and the pill is behind it");
  // With Inspect on a click on the page keeps what is under it, but a click on the toolbar is the toolbar's.
  await tool(page, "point").click();
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  assert.equal(channel.tool, "point");
  await toolbarIs(page, (bar) => bar.on === "point" && bar.pill, "Point is on again");
  channel.point(true);
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.pill, "switched from elsewhere, Inspect is on");
  await page.close();
});

test("with Inspect on and no key held, what is clicked stays kept, and another tool lets go of it", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "inspect").click();
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
  await page.mouse.click(...(await middle(page, "Welcome")));
  await page.mouse.click(...(await middle(page, "Two")));
  await saidPointed("h1 Welcome", "button Two");
  assert.deepEqual(await locked(page), ["Welcome", "Two"]);
  assert.equal(await page.evaluate(() => window.clicks ?? 0), 0);
  await page.mouse.move(...(await nearBottom(page)));
  await tool(page, "point").click();
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  assert.deepEqual(await locked(page), []);
  assert.deepEqual(channel.pointed, []);
  await page.close();
});

test("holding the key slides to Inspect, and letting it go slides back to the tool before", { skip }, async () => {
  const page = await keyPage();
  assert.equal((await toolbar(page)).on, "point");
  await page.keyboard.down("AltLeft");
  await toolbarIs(page, (bar) => bar.on === "inspect" && bar.pill, "Inspect while the key is held");
  await page.keyboard.up("AltLeft");
  await toolbarIs(page, (bar) => bar.on === "point" && bar.pill, "Point when it is let go");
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

test("Option with a letter chooses a tool, and the page's own code is not given the letter", { skip }, async () => {
  const page = await shortcutPage();
  await page.keyboard.press("Alt+KeyI");
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
  assert.equal(channel.tool, "inspect");
  // The key was let go long since: Inspect stays.
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "inspect");
  assert.equal((await toolbar(page)).on, "inspect");
  await page.keyboard.press("Alt+KeyV");
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  assert.equal(channel.tool, "point");
  assert.equal((await page.evaluate(() => window.keys)).some((code) => code === "KeyI" || code === "KeyV"), false);
  // A letter by itself, or with another key held too, is the page's own.
  await page.keyboard.press("KeyI");
  await page.keyboard.press("Alt+Shift+KeyI");
  await page.waitForTimeout(200);
  assert.equal(channel.tool, "point");
  assert.deepEqual((await page.evaluate(() => window.keys)).filter((code) => code === "KeyI"), ["KeyI", "KeyI"]);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  await page.keyboard.up("AltLeft");
  await page.waitForTimeout(250);
  assert.equal(channel.tool, "point");
  assert.equal(await boxed(page), null);
  await page.close();
});

test("Option with M, C and Escape ask pi for the microphone, the computer and the end, where this pi has them", { skip }, async () => {
  const page = await shortcutPage();
  channel.tell({ computer: "off" });
  await page.waitForFunction(() => window.__pablo.state?.computer === "off");
  await page.keyboard.press("Alt+KeyM");
  await page.keyboard.press("Alt+KeyC");
  await page.keyboard.press("Alt+Escape");
  await eventually(() => kinds().length >= 3);
  assert.deepEqual(kinds(), ["voice", "computer", "end"]);
  assert.deepEqual(await page.evaluate(() => window.keys.filter((code) => !code.startsWith("Alt"))), []);
  // A pi with no hearing has neither to switch: the keys do nothing.
  heard.length = 0;
  channel.tell({ hearing: "none", computer: undefined });
  await page.waitForFunction(() => window.__pablo.state?.hearing === "none");
  await page.keyboard.press("Alt+KeyM");
  await page.keyboard.press("Alt+KeyC");
  await page.waitForTimeout(200);
  assert.deepEqual(kinds(), []);
  await page.close();
});

test("with the key held and something kept, Escape lets go of it and does not end Pablo; with nothing kept it ends", { skip }, async () => {
  const page = await keyPage("Welcome");
  await page.keyboard.down("AltLeft");
  await boxIs(page, "Welcome");
  await page.mouse.click(...(await middle(page, "Welcome")));
  assert.deepEqual(await locked(page), ["Welcome"]);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  assert.deepEqual(await locked(page), []);
  assert.deepEqual(kinds(), []);
  await page.keyboard.press("Escape");
  await eventually(() => kinds().length > 0);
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
  await page.waitForFunction(() => !window.__pablo.state?.pointing);
  await page.keyboard.down("AltLeft");
  await toolbarIs(page, (bar) => bar.shown && bar.on === "inspect", "it shows while the key is held from Point");
  await page.keyboard.up("AltLeft");
  await page.close();
});

test("each tool has a tip with its name and its keys", { skip }, async () => {
  const page = await toolbarPage();
  channel.tell({ computer: "off", redo: true });
  await toolbarIs(page, (bar) => bar.tools.includes("redo"), "all the tools are there");
  const tips = await page.evaluate(() => {
    const bar = document.querySelector("pablo-overlay").shadowRoot.querySelector(".toolbar");
    return Object.fromEntries([...bar.querySelectorAll("button[data-tool]:not(.status)")].map((button) => {
      const hint = button.parentElement.querySelector(".hint");
      return [button.dataset.tool, hint ? [hint.firstChild.textContent.trim(), hint.querySelector("kbd")?.textContent.replace(/Alt\+|⌥/, "Opt ").replace(/Ctrl\+|⌘/, "Cmd ").replace(/Shift\+|⇧/, "Shift ")] : null];
    }));
  });
  assert.deepEqual(tips, {
    point: ["Point", "Opt V"],
    inspect: ["Inspect", "Opt I"],
    pencil: ["Pencil", "Opt P"],
    voice: ["Microphone", "Opt M"],
    computer: ["Hear the computer", "Opt C"],
    undo: ["Undo", "Cmd Z"],
    redo: ["Redo", "Shift Cmd Z"],
    end: ["End Pablo", "Opt Esc"],
  });
  // A tip shows only while the pointer rests on its tool.
  const shows = (name) => tool(page, name).evaluate((button) => getComputedStyle(button.parentElement.querySelector(".hint")).opacity);
  assert.equal(await shows("inspect"), "0");
  await tool(page, "inspect").hover();
  await eventually(() => false, 250);
  assert.equal(await shows("inspect"), "1");
  await page.close();
});

test("the toolbar's undo asks pi to take the last change back, and redo is there only when pi says a change can be put back", { skip }, async () => {
  const page = await toolbarPage();
  assert.equal((await toolbar(page)).tools.includes("redo"), false);
  await tool(page, "undo").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.filter((said) => said.type !== "hello"), [{ type: "undo" }]);
  channel.tell({ redo: true });
  await toolbarIs(page, (bar) => bar.tools.includes("redo"), "redo is there");
  await tool(page, "redo").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "redo" });
  channel.tell({ redo: undefined });
  await toolbarIs(page, (bar) => !bar.tools.includes("redo"), "redo is gone");
  await page.close();
});

/** Whether a tool is struck through, and drawn in red. */
const struck = (page, name) =>
  tool(page, name).evaluate((button) => {
    const line = button.querySelector(".struck");
    const color = getComputedStyle(button.querySelector("svg")).color;
    const [r, g, b] = color.match(/[\d.]+/g).map(Number);
    return { struck: Boolean(line) && getComputedStyle(line).display !== "none", red: color.startsWith("oklch") ? /oklch\(0\.6/.test(color) : r > 180 && g < 120 && b < 120 };
  });

test("the toolbar ends with a red button that asks pi to leave Pablo mode", { skip }, async () => {
  const page = await toolbarPage();
  const bar = await toolbar(page);
  assert.equal(bar.tools.at(-1), "end");
  assert.equal(await tool(page, "end").getAttribute("aria-label"), "End");
  const background = await tool(page, "end").evaluate((button) => getComputedStyle(button).backgroundColor);
  assert.match(background, /oklch\(0\.6|rgb\(2[0-9]{2}, [0-9]{1,2}, [0-9]{1,2}/, `red: ${background}`);
  await tool(page, "end").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "end" });
  // Still there until pi says so: the click by itself changes nothing.
  assert.equal((await toolbar(page)) !== null, true);
  // There even with redo there, and last.
  channel.tell({ redo: true });
  await toolbarIs(page, (now) => now.tools.includes("redo") && now.tools.at(-1) === "end", "end stays last");
  await page.close();
});

test("the toolbar's computer tool says whether the computer is heard, asks pi to switch it, and is gone when it cannot be heard", { skip }, async () => {
  const page = await toolbarPage();
  // Nothing said of it: this pi has no way to hear the computer, and there is no tool.
  assert.equal((await toolbar(page)).tools.includes("computer"), false);
  channel.tell({ computer: "off" });
  // Not heard, it is struck through in red, as the microphone is when it is off.
  const first = await toolbarIs(page, (bar) => bar.tools.includes("computer"), "the tool is there");
  assert.equal(first.pressed.includes("computer"), true);
  assert.deepEqual(await struck(page, "computer"), { struck: true, red: true });
  assert.equal(await tool(page, "computer").getAttribute("aria-label"), "Hear the computer");
  await tool(page, "computer").click();
  await page.waitForTimeout(150);
  assert.deepEqual(heard.at(-1), { type: "computer" });
  // Only pi's word changes what is shown: the click by itself does not.
  assert.equal((await toolbar(page)).pressed.includes("computer"), true);
  channel.tell({ computer: "on" });
  await toolbarIs(page, (bar) => !bar.pressed.includes("computer"), "the tool shows the computer is heard");
  assert.deepEqual(await struck(page, "computer"), { struck: false, red: false });
  assert.equal(await tool(page, "computer").getAttribute("aria-label"), "Stop hearing the computer");
  channel.tell({ computer: undefined });
  await toolbarIs(page, (bar) => !bar.tools.includes("computer"), "the tool is gone");
  channel.tell({ computer: "off" });
  await toolbarIs(page, (bar) => bar.tools.includes("computer") && bar.pressed.includes("computer"), "there again, and struck through");
  // With no hearing at all there is no computer to hear either.
  channel.tell({ hearing: "none" });
  await toolbarIs(page, (bar) => !bar.tools.includes("computer"), "gone with the hearing");
  await page.close();
});

test("the toolbar's light says what pi is doing, in its tip, the light's colour and over the middle of it", { skip }, async () => {
  const page = await toolbarPage();
  assert.deepEqual(await badge(page), { state: "idle", words: "Pablo" });
  channel.tell({ working: true });
  await toolbarIs(page, (bar) => bar.light === "Working", "working");
  assert.equal((await badge(page)).state, "working");
  channel.tell({ working: false, line: "Changed src/page.jsx." });
  const done = await toolbarIs(page, (bar) => bar.light === "Changed src/page.jsx.", "what changed");
  assert.equal((await badge(page)).state, "done");
  assert.equal(done.tipMatches, true);
  assert.equal(done.tipCentred, true);
  // Whether pi listens is the microphone's to say, not the light's.
  channel.tell({ hearing: "off" });
  await toolbarIs(page, (bar) => bar.pressed.includes("voice"), "the microphone is off");
  assert.equal((await badge(page)).state, "done");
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

// The status panel: a small terminal over the toolbar that says what pi was asked and what it did.

/** The panel as the page shows it: whether it is open, where it is, its heading and its lines, each as [kind, words]. */
const panelOf = (page) =>
  page.evaluate(() => {
    const bar = document.querySelector("pablo-overlay").shadowRoot.querySelector(".toolbar");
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
  assert.equal(open.head, "pi · pablo");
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
  await page.keyboard.press("Alt+KeyL");
  await panelIs(page, (panel) => panel.open, "Option L opens it");
  await page.waitForTimeout(1700);
  assert.equal((await toolbar(page)).shown, true);
  // The light's tip says its keys.
  assert.match(await page.evaluate(() => document.querySelector("pablo-overlay").shadowRoot.querySelector(".tip").dataset.keys), /^(⌥|Alt\+)L$/);
  await page.locator("pablo-overlay").locator(".panel .shut").click();
  await panelIs(page, (panel) => !panel.open, "its close button closes it");
  await page.keyboard.press("Alt+KeyL");
  await page.keyboard.press("Alt+KeyL");
  await panelIs(page, (panel) => !panel.open, "Option L closes it");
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
  const colours = await page.evaluate(() => [...document.querySelector("pablo-overlay").shadowRoot.querySelectorAll(".panel .line")].slice(-6).map((line) => getComputedStyle(line).color));
  assert.notEqual(colours[1], colours[3]);
  assert.notEqual(colours[5], colours[0]);
  assert.notEqual(colours[5], colours[1]);
  // The newest line is in sight.
  assert.equal(await page.evaluate(() => {
    const lines = document.querySelector("pablo-overlay").shadowRoot.querySelector(".panel .lines");
    return lines.scrollTop + lines.clientHeight >= lines.scrollHeight - 2;
  }), true);
  // pi goes and comes back, and sends what it has again: no line is shown twice.
  const count = all.lines.length;
  channel.close();
  await page.waitForFunction(() => window.__pablo.state === null);
  await channel.open(port);
  await page.waitForFunction(() => window.__pablo.state, null, { timeout: 15_000 });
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
  await page.waitForFunction(() => window.__pablo?.state);
  await panelIs(page, (panel) => panel.open && panel.expanded === "true", "still open");
  assert.equal((await toolbar(page)).shown, true);
  await page.locator("pablo-overlay").locator(".panel .shut").click();
  await page.reload();
  await page.waitForFunction(() => window.__pablo?.state);
  await page.waitForTimeout(150);
  assert.equal((await panelOf(page)).open, false);
  await page.close();
});

// The model picker, in the status panel's footer.

/** The models the panel offers: each as [id, label, whether it is the one in use]; null when the footer does not show. */
const pickerOf = (page) =>
  page.evaluate(() => {
    const foot = document.querySelector("pablo-overlay").shadowRoot.querySelector(".panel .foot");
    if (!foot || getComputedStyle(foot).display === "none") return null;
    return [...foot.querySelectorAll("[data-model]")].map((button) => [button.dataset.model, button.textContent.trim(), button.getAttribute("aria-checked") === "true"]);
  });
async function pickerIs(page, test, what) {
  const until = Date.now() + 3000;
  let now;
  do {
    now = await pickerOf(page);
    if (test(now)) return now;
    await page.waitForTimeout(25);
  } while (Date.now() < until);
  assert.fail(`${what}: ${JSON.stringify(now)}`);
}
const CHOICES = [{ id: "p/middle", label: "Middle" }, { id: "p/large", label: "Large" }, { id: "p/small", label: "Small" }];

test("the panel's footer offers the models pi offers, with the one in use filled; a click asks pi, and only pi's word moves it", { skip }, async () => {
  const page = await toolbarPage();
  await tool(page, "status").click();
  await panelIs(page, (panel) => panel.open, "open");
  // Nothing offered: no footer.
  assert.equal(await pickerOf(page), null);
  channel.tell({ model: { now: "p/middle", choices: CHOICES } });
  const first = await pickerIs(page, (picker) => picker?.length === 3, "the three are offered");
  assert.deepEqual(first, [["p/middle", "Middle", true], ["p/large", "Large", false], ["p/small", "Small", false]]);
  const filled = (id) => page.evaluate((id) => getComputedStyle(document.querySelector("pablo-overlay").shadowRoot.querySelector(`.panel [data-model="${id}"]`)).backgroundColor, id);
  assert.notEqual(await filled("p/middle"), await filled("p/large"));
  heard.length = 0;
  await page.locator("pablo-overlay").locator('.panel [data-model="p/large"]').click();
  await eventually(() => kinds().length > 0);
  assert.deepEqual(heard.filter((said) => said.type === "model"), [{ type: "model", id: "p/large" }]);
  await page.waitForTimeout(150);
  assert.deepEqual((await pickerOf(page)).map((one) => one[2]), [true, false, false]);
  channel.tell({ model: { now: "p/large", choices: CHOICES } });
  await pickerIs(page, (picker) => picker[1][2] && !picker[0][2], "pi says it changed");
  // A click on the one in use asks nothing.
  heard.length = 0;
  await page.locator("pablo-overlay").locator('.panel [data-model="p/large"]').click();
  await page.waitForTimeout(150);
  assert.deepEqual(kinds(), []);
  // One in use that is not of the three is offered as one more.
  channel.tell({ model: { now: "x/auto", choices: [...CHOICES, { id: "x/auto", label: "auto" }] } });
  await pickerIs(page, (picker) => picker.length === 4 && picker[3][2], "a fourth, in use");
  channel.tell({ model: undefined });
  await pickerIs(page, (picker) => picker === null, "none offered, no footer");
  await page.close();
});

// The pencil: notes drawn on the page, and sent with a picture of it.

const PINK = [236, 72, 153];
/** The ink there is: how many strokes, whether it can be drawn on, and the Send button. */
const ink = (page) =>
  page.evaluate(() => {
    const root = document.querySelector("pablo-overlay").shadowRoot;
    const layer = root.querySelector(".ink");
    const send = root.querySelector(".send");
    const bar = root.querySelector(".toolbar").getBoundingClientRect();
    const seen = send && !send.hidden && getComputedStyle(send).display !== "none";
    const box = seen ? send.getBoundingClientRect() : null;
    return {
      strokes: layer ? layer.querySelectorAll("path").length : 0,
      colour: layer?.querySelector("path") ? getComputedStyle(layer.querySelector("path")).stroke : null,
      open: Boolean(layer) && getComputedStyle(layer).pointerEvents !== "none",
      send: seen ? send.textContent.trim() : null,
      sendColour: seen ? getComputedStyle(send).backgroundColor : null,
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
  await page.waitForFunction(() => window.__pablo.state?.pencil === true);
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

test("the pencil is the third tool of the switch, with Option P, and the toolbar stays shown while it is on", { skip }, async () => {
  const page = await toolbarPage();
  assert.deepEqual((await toolbar(page)).tools.slice(0, 4), ["status", "point", "inspect", "pencil"]);
  assert.match(await page.evaluate(() => document.querySelector("pablo-overlay").shadowRoot.querySelector('[data-tool="pencil"]').previousElementSibling.textContent), /^Pencil.*P$/);
  await tool(page, "pencil").click();
  await page.waitForFunction(() => window.__pablo.state?.pencil === true);
  assert.equal(channel.tool, "pencil");
  await toolbarIs(page, (bar) => bar.on === "pencil" && bar.pill, "the pencil is on, and the pill is behind it");
  // With the pointer up the page the toolbar still shows.
  await page.mouse.move(200, 100);
  await page.waitForTimeout(400);
  assert.equal((await toolbar(page)).shown, true);
  await page.keyboard.press("Alt+KeyV");
  await page.waitForFunction(() => !window.__pablo.state?.pencil);
  await page.waitForTimeout(1800);
  await toolbarIs(page, (bar) => bar.on === "point" && !bar.shown, "with Point it goes again");
  await page.keyboard.press("Alt+KeyP");
  await page.waitForFunction(() => window.__pablo.state?.pencil === true);
  assert.equal(channel.tool, "pencil");
  // The key held slides to Inspect, and back to the pencil.
  await page.keyboard.down("AltLeft");
  await page.waitForFunction(() => window.__pablo.state?.pointing === true);
  await page.keyboard.up("AltLeft");
  await page.waitForFunction(() => window.__pablo.state?.pencil === true);
  await page.close();
});

test("with the pencil a drag draws a pink stroke that stays, and the app is given none of it", { skip }, async () => {
  const page = await pencilPage();
  assert.deepEqual(await inkIs(page, (now) => now.open, "the page can be drawn on"), { strokes: 0, colour: null, open: true, send: null, sendColour: null, sendMiddle: null, sendBelow: null, barAbove: null });
  await toolbarIs(page, (bar) => bar.shown && bar.below === 16, "the toolbar is where it always is");
  await stroke(page, line([100, 300], [300, 340]));
  const now = await inkIs(page, (now) => now.strokes === 1 && now.send, "one stroke, and Send");
  assert.equal(now.colour, `rgb(${PINK.join(", ")})`);
  assert.equal(now.sendColour, `rgb(${PINK.join(", ")})`);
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
  await page.locator("pablo-overlay").locator(".send").click();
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

test("the drawing goes with a picture of the page as the window shows it, with the ink on it and nothing of Pablo's own", { skip }, async () => {
  const page = await pencilPage(async () => {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${app.address().port}/card`);
    await page.waitForFunction(() => window.__pablo?.state);
    return page;
  });
  const card = await page.locator("#card").boundingBox();
  await stroke(page, line([card.x + 40, card.y + 90], [card.x + 200, card.y + 90]));
  await page.keyboard.press("Enter");
  const sent = await drawn();
  assert.equal(sent.picture.mimeType, "image/jpeg");
  const seen = await colours(page, sent.picture, [[card.x + 120, card.y + 90], [card.x + 120, card.y + 60], [card.x - 30, card.y + 60], [card.x + 600, card.y + 60], await page.evaluate(() => [innerWidth / 2 - 60, innerHeight - 76])]);
  assert.deepEqual(seen.size, seen.window);
  assert.ok(near(seen.at[0], PINK), `pink where the stroke was: ${seen.at[0]}`);
  assert.ok(near(seen.at[1], [255, 255, 255], 12), `the card is white: ${seen.at[1]}`);
  assert.ok(near(seen.at[2], [238, 238, 238], 12), `what it lies in is grey: ${seen.at[2]}`);
  // The toolbar, which shows while the pencil is on, is not in the picture: the page is white there.
  assert.ok(near(seen.at[4], [255, 255, 255], 12), `nothing of the toolbar: ${seen.at[4]}`);
  await page.close();
});

test("a window larger than a model takes is sent smaller, and one scrolled is drawn where it is scrolled to", { skip }, async () => {
  const page = await browser.newPage({ viewport: { width: 2000, height: 900 } });
  await page.goto(`http://localhost:${app.address().port}/card`);
  await page.waitForFunction(() => window.__pablo?.state);
  await page.evaluate(() => {
    document.body.style.cssText = "margin:0;height:3000px";
    document.body.insertAdjacentHTML("beforeend", '<div id="far" style="position:absolute;left:0;top:1500px;width:400px;height:300px;background:rgb(0,128,0)"></div><div id="stuck" style="position:fixed;right:0;top:0;width:100px;height:100px;background:rgb(0,0,200)"></div>');
    scrollTo(0, 1400);
  });
  channel.setTool("pencil");
  await page.waitForFunction(() => window.__pablo.state?.pencil === true);
  await stroke(page, line([900, 500], [1100, 500]));
  await page.keyboard.press("Enter");
  const sent = await drawn();
  const seen = await colours(page, sent.picture, [[200, 250], [200, 50], [1950, 50], [1000, 500]]);
  assert.deepEqual(seen.size, [1568, Math.round((900 * 1568) / 2000)]);
  assert.ok(near(seen.at[0], [0, 128, 0], 20), `what is far down the page is where it is scrolled to: ${seen.at[0]}`);
  assert.ok(!near(seen.at[1], [0, 128, 0], 20), `and not above that: ${seen.at[1]}`);
  assert.ok(near(seen.at[2], [0, 0, 200], 20), `what is fixed to the window stays where it is: ${seen.at[2]}`);
  assert.ok(near(seen.at[3], PINK), `the ink is where it was drawn: ${seen.at[3]}`);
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
