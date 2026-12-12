// The script the page brings in, run in a real browser against the channel by itself: no pi and no model.
// It needs Playwright with a browser, which this folder does not bring; where there is none, it is skipped.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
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
  app = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(`<!doctype html><html><head><script src="http://127.0.0.1:${port}/pablo.js" async></script></head><body><h1>Welcome</h1></body></html>`);
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  channel?.close();
  app?.close();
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
