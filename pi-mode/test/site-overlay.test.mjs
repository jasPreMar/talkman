// The page script on a page of a site, as Talkman's extension brings it in: it asks the hub for its tab's
// pi, saying which tab it is and whether it is in view, and asks at once when it comes into view. Run in a
// real browser against a door of the test's own. It needs Playwright with a browser; without, it is skipped.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {}
const skip = chromium ? false : "Playwright is not installed";

const OVERLAY = readFileSync(join(import.meta.dirname, "..", "overlay.js"), "utf8");
let browser;
let door;
let site;
/** Each ask the door had, with when it came. */
const asks = [];

before(async () => {
  if (skip) return;
  door = createServer((request, response) => {
    asks.push({ url: new URL(request.url, "http://x"), at: Date.now() });
    response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    response.end(JSON.stringify({ port: null }));
  });
  await new Promise((done) => door.listen(0, "127.0.0.1", done));
  site = createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<!doctype html><html><body><h1>A site</h1></body></html>");
  });
  await new Promise((done) => site.listen(0, "127.0.0.1", done));
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  door?.close();
  site?.close();
});

/** A page with the script in it as the extension puts it there, out of view to begin with when `hidden`. */
async function page({ hidden = false, tab = "tababcdef1", forSites = true } = {}) {
  const one = await browser.newPage();
  await one.goto(`http://127.0.0.1:${site.address().port}/`);
  await one.evaluate(
    ({ code, at, hidden, tab, forSites }) => {
      window.__hidden = hidden;
      Object.defineProperty(document, "visibilityState", { get: () => (window.__hidden ? "hidden" : "visible") });
      window.__talkmanDoor = at;
      if (forSites) {
        window.__talkmanSite = true;
        window.__talkmanTab = tab;
      }
      new Function(code)();
    },
    { code: OVERLAY, at: `http://127.0.0.1:${door.address().port}`, hidden, tab, forSites },
  );
  return one;
}

const settle = (ms) => new Promise((done) => setTimeout(done, ms));

test("on a site, the page asks for its tab's pi by the tab's name, and says it is in view", { skip }, async () => {
  asks.length = 0;
  const one = await page();
  await settle(300);
  const mine = asks.filter((ask) => ask.url.pathname === "/mine");
  assert.ok(mine.length >= 1);
  assert.equal(mine[0].url.searchParams.get("site"), "1");
  assert.equal(mine[0].url.searchParams.get("tab"), "tababcdef1");
  assert.equal(mine[0].url.searchParams.get("visible"), "1");
  await one.close();
});

test("out of view it says so at each ask, and coming into view it asks at once", { skip }, async () => {
  asks.length = 0;
  const one = await page({ hidden: true });
  await settle(2500);
  const hidden = asks.filter((ask) => ask.url.pathname === "/mine");
  assert.ok(hidden.length >= 2, "it did not ask again");
  assert.ok(hidden.every((ask) => ask.url.searchParams.get("visible") === "0"));
  // Just after an ask, so that the next one by the clock is far off.
  const last = asks.at(-1).at;
  await settle(Math.max(0, last + 200 - Date.now()));
  const shown = Date.now();
  await one.evaluate(() => {
    window.__hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await settle(400);
  const after = asks.filter((ask) => ask.at >= shown);
  assert.equal(after.length, 1, `it asked ${after.length} times`);
  assert.equal(after[0].url.searchParams.get("visible"), "1");
  await one.close();
});

test("an app's own page asks as before: no tab, no view", { skip }, async () => {
  asks.length = 0;
  const one = await page({ forSites: false });
  await settle(300);
  assert.equal(asks[0].url.search, "");
  await one.close();
});
