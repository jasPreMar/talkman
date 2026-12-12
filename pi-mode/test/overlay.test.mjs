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

before(async () => {
  if (skip) return;
  channel = new Channel({ heard: (said) => heard.push(said), pages: () => {} });
  port = await channel.open(0);
  // Any app's page, with the one tag in it.
  app = createServer((request, response) => {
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
  await page.close();
});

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
  assert.deepEqual(heard, [{ type: "hello", url: address }]);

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
