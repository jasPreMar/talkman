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
    const body = request.url === "/marks" ? MARKS : "<h1>Welcome</h1>";
    response.end(`<!doctype html><html><head><script src="http://127.0.0.1:${port}/pablo.js" async></script></head><body>${body}</body></html>`);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  browser = await chromium.launch();
});

// Each test starts with pi at rest and nothing heard.
beforeEach(() => {
  channel?.tell({ working: false, file: null, line: null, at: null });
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
  // A style sheet arrives before what it is for, and this script's own badge is not the page.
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

/** The badge as the page shows it: its state and its words, or null when it is not shown. */
const badge = (page) =>
  page.evaluate(() => {
    const found = document.querySelector("pablo-overlay")?.shadowRoot.querySelector(".badge");
    if (!found || getComputedStyle(found).display === "none") return null;
    return { state: found.dataset.state, words: found.textContent.trim() };
  });

test("a page with the tag says hello, shows what pi is doing as it changes, and shows nothing when pi is gone", { skip }, async () => {
  const page = await browser.newPage();
  const address = `http://localhost:${app.address().port}/`;
  await page.goto(address);
  await page.waitForFunction(() => window.__pablo?.state);
  assert.deepEqual(await badge(page), { state: "idle", words: "Pablo" });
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
