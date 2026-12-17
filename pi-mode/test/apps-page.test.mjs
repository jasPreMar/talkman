// The script the page brings in, in a real browser, with more than one pi in the mode: the page asks at the
// tag's address which pi is its own app's, and listens and speaks to that one alone. The app here is served
// by this test's own process, so its folder is the one the test is run in. No pi and no model.
// It needs Playwright with a browser, which this folder does not bring; where there is none, it is skipped.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { Channel } from "../page.ts";
import { freePort } from "./listen.mjs";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = chromium ? false : "Playwright is not installed";

let browser;
const open = [];
before(async () => {
  if (!skip) browser = await chromium.launch();
});
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});
after(() => browser?.close());

/** A folder of the test's own. */
function folder(name) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), name)));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Any app's page with the one tag in it, naming `door`, served from the folder the test is run in. */
async function app(door) {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(`<!doctype html><html><head><script src="http://127.0.0.1:${door}/talkman.js" async></script></head><body><h1>Welcome</h1></body></html>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  open.push(() => server.close());
  return `http://localhost:${server.address().port}/`;
}

/** A pi's channel, for a pi started in `cwd`, among the pis that keep their records in `dir`. */
async function pi(door, dir, cwd) {
  const heard = [];
  const channel = new Channel({ heard: (said) => heard.push(said), pages: () => {} }, { running: { dir, cwd } });
  open.push(() => channel.close());
  await channel.join(door);
  return { channel, heard, said: (type) => heard.filter((said) => said.type === type).length };
}

const state = (page) => page.evaluate(() => window.__talkman?.state ?? null);
const toolbar = (page) => page.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot.querySelector(".toolbar.there")));

test("a page listens to the pi started in its app's folder, though another pi has the tag's address", { skip }, async () => {
  const [door, dir] = [await freePort(), folder("talkman-running-")];
  const other = await pi(door, dir, folder("talkman-other-app-"));
  const own = await pi(door, dir, process.cwd());
  const page = await browser.newPage();
  await page.goto(await app(door));
  await page.waitForFunction(() => window.__talkman?.state);
  assert.equal(own.said("hello"), 1);
  assert.equal(other.said("hello"), 0);
  // What its own pi does it is told, and what the other does it is not.
  other.channel.tell({ line: "Changed the other app." });
  own.channel.tell({ working: true });
  await page.waitForFunction(() => window.__talkman.state.working);
  assert.equal((await state(page)).line, null);
  // What it says goes to its own pi.
  await page.evaluate(() => window.__talkman.say("undo"));
  assert.equal(own.said("undo"), 1);
  assert.equal(other.said("undo"), 0);
  await page.close();
});

test("with a Talkman running only for another app, a page draws nothing and takes no key, and says nothing to that pi", { skip }, async () => {
  const [door, dir] = [await freePort(), folder("talkman-running-")];
  const other = await pi(door, dir, folder("talkman-other-app-"));
  const page = await browser.newPage();
  await page.goto(await app(door));
  await page.waitForFunction(() => window.__talkman);
  await page.waitForTimeout(500);
  assert.equal(await state(page), null);
  assert.equal(await toolbar(page), false);
  // The key held to point is the page's own to use: nothing is switched in the other app's pi.
  await page.evaluate(() => addEventListener("keydown", (event) => (window.stopped = event.defaultPrevented)));
  await page.keyboard.down("AltLeft");
  await page.waitForTimeout(200);
  await page.keyboard.up("AltLeft");
  assert.equal(await page.evaluate(() => window.stopped), false);
  assert.equal(other.channel.pointing, false);
  assert.equal(await page.evaluate(() => window.__talkman.say("undo")), false);
  assert.deepEqual(other.heard, []);
  await page.close();
});

test("a Talkman started for the page's app after the page was opened is found, without the page being loaded again", { skip }, async () => {
  const [door, dir] = [await freePort(), folder("talkman-running-")];
  await pi(door, dir, folder("talkman-other-app-"));
  const page = await browser.newPage();
  await page.goto(await app(door));
  await page.waitForFunction(() => window.__talkman);
  const own = await pi(door, dir, process.cwd());
  await page.waitForFunction(() => window.__talkman.state, null, { timeout: 8000 });
  assert.equal(own.said("hello"), 1);
  await page.close();
});

test("when a page's pi goes away the page draws nothing, and it finds the next one started for its app", { skip }, async () => {
  const [door, dir] = [await freePort(), folder("talkman-running-")];
  await pi(door, dir, folder("talkman-other-app-"));
  const first = await pi(door, dir, process.cwd());
  const page = await browser.newPage();
  await page.goto(await app(door));
  await page.waitForFunction(() => window.__talkman?.state);
  first.channel.close();
  await page.waitForFunction(() => window.__talkman.state === null);
  const next = await pi(door, dir, process.cwd());
  await page.waitForFunction(() => window.__talkman.state, null, { timeout: 8000 });
  assert.equal(next.said("hello"), 1);
  await page.close();
});

test("a page whose pi is not hearing says so to it when it is clicked or brought to the front, and says nothing while it hears", { skip }, async () => {
  const [door, dir] = [await freePort(), folder("talkman-running-")];
  const own = await pi(door, dir, process.cwd());
  const page = await browser.newPage();
  await page.goto(await app(door));
  await page.waitForFunction(() => window.__talkman?.state);
  await page.mouse.click(40, 40);
  await page.waitForTimeout(200);
  assert.equal(own.said("front"), 0);
  own.channel.tell({ hearing: "off" });
  await page.waitForFunction(() => window.__talkman.state.hearing === "off");
  await page.mouse.click(40, 40);
  await page.waitForTimeout(200);
  assert.equal(own.said("front"), 1);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await page.waitForTimeout(200);
  assert.equal(own.said("front"), 2);
  await page.close();
});
