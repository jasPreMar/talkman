// Two tabs of a site, each with its own Talkman, and one microphone: a real Chromium with the extension, the hub
// for websites, and the stand-in listener (voice/test/listener-standin.mjs) as the ear's microphone. The tab
// turned to, or clicked, is the one that hears, and both toolbars show it.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "../build.mjs";
import { eventually, hub, prepare, remove, tabs } from "../../pi-mode/test/hubs.mjs";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {}
const skip = chromium ? false : "Playwright is not installed";

const STANDIN = join(import.meta.dirname, "..", "..", "voice", "test", "listener-standin.mjs");
const PAGE = `<!doctype html><html><head><title>A site</title></head><body><main><h1>Welcome</h1></main></body></html>`;

let server;
let sitePort;
let prepared;
let running;
let context;
let standin;

before(async () => {
  if (skip) return;
  server = createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(PAGE);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  sitePort = server.address().port;
  prepared = await prepare([{ says: "greet", then: [{ text: "" }] }]);
  standin = mkdtempSync(join(tmpdir(), "talkman-tabs-standin-"));
  running = await hub({ ...prepared, env: { ...prepared.env, TALKMAN_VOICE_LISTENER: STANDIN, TALKMAN_STANDIN_DIR: standin, TALKMAN_EAR_LINGER_MS: "500" } });
  const extension = build({ out: join(prepared.root, "extension"), door: running.port });
  context = await chromium.launchPersistentContext(join(prepared.root, "profile"), {
    channel: "chromium",
    headless: true,
    viewport: { width: 900, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--host-resolver-rules=MAP site.test 127.0.0.1"],
  });
});

after(async () => {
  await context?.close();
  await running?.close();
  server?.close();
  if (prepared) await remove(prepared);
  if (standin) rmSync(standin, { recursive: true, force: true });
});

/** Whether a tab's toolbar shows its microphone as hearing: "on", "off", or null while there is none. */
const microphone = (page) =>
  page.evaluate(() => {
    const button = document.querySelector("talkman-overlay")?.shadowRoot?.querySelector('[data-tool="voice"]');
    if (!button || button.parentElement.hidden) return null;
    return button.getAttribute("aria-pressed") === "false" ? "on" : "off";
  });

/** Opens the site in a new tab, and waits for the pi the hub starts for it. */
async function opened() {
  const before = new Set((await tabs(running.at)).map((one) => one.tab));
  const page = await context.newPage();
  await page.goto(`http://site.test:${sitePort}/`);
  const pi = await eventually(async () => (await tabs(running.at)).find((one) => !before.has(one.tab) && one.port));
  assert.ok(pi, "no pi was started for the tab");
  return page;
}

/**
 * Turns to a tab, as Chrome does when the person picks it: it is brought to the front, and the page is told it
 * is in view and has the focus. Playwright's Chromium keeps every tab in view and focused, so the events a real
 * switch of tabs gives the page are given here.
 */
async function turnTo(page) {
  await page.bringToFront();
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
}

const asked = () => {
  const log = join(prepared.home, "requests.jsonl");
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).length : 0;
};

test("the tab turned to hears, and the toolbar of each tab says which hears", { skip }, async () => {
  const a = await opened();
  assert.ok(await eventually(async () => (await microphone(a)) === "on"), `A's microphone: ${await microphone(a)}`);
  const b = await opened();
  assert.ok(await eventually(async () => (await microphone(b)) === "on"), `B's microphone: ${await microphone(b)}`);
  assert.ok(await eventually(async () => (await microphone(a)) === "off"), `A's microphone, with B started: ${await microphone(a)}`);

  await turnTo(a);
  assert.ok(await eventually(async () => (await microphone(a)) === "on"), `A's microphone, brought to the front: ${await microphone(a)}`);
  assert.ok(await eventually(async () => (await microphone(b)) === "off"), `B's microphone, with A in front: ${await microphone(b)}`);
  // One microphone, one model, for both tabs.
  assert.equal(readFileSync(join(standin, "starts"), "utf8").trim().split("\n").length, 1);
  // Said once, heard by one.
  appendFileSync(join(standin, "said"), `${JSON.stringify({ text: "greet" })}\n`);
  assert.ok(await eventually(() => asked() >= 1));
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(asked(), 1);

  await turnTo(b);
  assert.ok(await eventually(async () => (await microphone(b)) === "on"), `B's microphone, brought to the front: ${await microphone(b)}`);
  assert.ok(await eventually(async () => (await microphone(a)) === "off"), `A's microphone, with B in front: ${await microphone(a)}`);
  // A click on a page turns to it too.
  await a.mouse.click(450, 100);
  assert.ok(await eventually(async () => (await microphone(a)) === "on"), `A's microphone, clicked: ${await microphone(a)}`);
  assert.ok(await eventually(async () => (await microphone(b)) === "off"), `B's microphone, with A clicked: ${await microphone(b)}`);
  await a.close();
  await b.close();
});
