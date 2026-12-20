// Talkman's extension on a page of a site that is not on this machine, end to end: a real Chromium with the
// extension loaded, a site served under another name with a strict Content Security Policy, and pi in site
// mode with the scripted stand-in.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "../build.mjs";
import { freePort } from "../../pi-mode/test/listen.mjs";
import { start } from "../../pi-mode/test/rpc.mjs";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {}
const skip = chromium ? false : "Playwright is not installed";

/** As strict as a site's rules are: nothing from elsewhere, no styles or scripts but its own, and HTML only from what is trusted. */
const STRICT = "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";
const PAGE = `<!doctype html><html><head><title>A site</title><link rel="stylesheet" href="/site.css"></head>
<body><main><h1 class="title">Welcome to the test site</h1><p class="lead">Old words</p><ul class="links"><li>One</li><li>Two</li></ul><aside class="banner">Sale!</aside></main></body></html>`;
const SITE_CSS = "h1 { color: rgb(0, 0, 0); font-size: 20px; } p { color: rgb(51, 51, 51); }";
const SHOTS = "/tmp/talkman-site";

const made = [];
let server;
let sitePort;
let pi;
let context;
let sites;
let host;
let door;

before(async () => {
  if (skip) return;
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "talkman-browser-")));
  made.push(temp);
  sites = join(temp, "sites");
  mkdirSync(sites);
  server = createServer((request, response) => {
    if (request.url === "/site.css") {
      response.writeHead(200, { "Content-Type": "text/css" });
      return response.end(SITE_CSS);
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": STRICT });
    response.end(PAGE);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  sitePort = server.address().port;
  host = `site.test_${sitePort}`;
  door = await freePort();
  const extension = build({ out: join(temp, "extension"), door });
  const css = `html[data-talkman-path="/"] h1.title { color: rgb(220, 38, 38) !important; }\n.lead { font-size: 30px; }\n`;
  const changes = JSON.stringify([
    { select: "p.lead", text: "New words" },
    { select: "ul.links", add: "<li>Three</li>", where: "last" },
    { select: ".banner", remove: true },
    { select: "h1", attrs: { title: "Hello" } },
  ]);
  pi = await start({
    cwd: sites,
    args: ["--talkman"],
    script: [{ says: "make it red", then: [{ calls: [{ name: "write", arguments: { path: `${host}/tweaks.css`, content: css } }, { name: "write", arguments: { path: `${host}/changes.json`, content: changes } }] }, { text: "" }] }],
    env: { TALKMAN_SITE: "1", TALKMAN_SITES: sites, TALKMAN_PAGE_PORT: String(door), TALKMAN_RUNNING: join(temp, "running") },
  });
  context = await chromium.launchPersistentContext(join(temp, "profile"), {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 900, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--host-resolver-rules=MAP site.test 127.0.0.1"],
  });
});

after(async () => {
  await context?.close();
  await pi?.stop();
  server?.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** Waits until something is so. */
async function eventually(test, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 50));
  }
}

/** How the page looks, as far as the tweaks touch it. */
const looks = (page) =>
  page.evaluate(() => ({
    h1: getComputedStyle(document.querySelector("h1")).color,
    title: document.querySelector("h1").getAttribute("title"),
    lead: document.querySelector("p").textContent,
    size: getComputedStyle(document.querySelector("p")).fontSize,
    items: [...document.querySelectorAll("li")].map((li) => li.textContent),
    banner: Boolean(document.querySelector(".banner")),
  }));
const PLAIN = { h1: "rgb(0, 0, 0)", title: null, lead: "Old words", size: "16px", items: ["One", "Two"], banner: true };
const TWEAKED = { h1: "rgb(220, 38, 38)", title: "Hello", lead: "New words", size: "30px", items: ["One", "Two", "Three"], banner: false };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test("on a site of the internet, Talkman's toolbar is there, the page is pictured, an ask changes it, a reload keeps it, and undo takes it back", { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`http://site.test:${sitePort}/`);
  // The toolbar: Talkman's own element, with what it draws inside.
  assert.ok(await eventually(() => page.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot?.childElementCount))), "the toolbar was not drawn");
  // The page is pictured for the model, in its site's folder.
  const pictured = join(sites, host, "page.html");
  assert.ok(await eventually(() => existsSync(pictured) && readFileSync(pictured, "utf8").includes("Welcome to the test site")), "the picture of the page was not written");
  const picture = readFileSync(pictured, "utf8");
  assert.doesNotMatch(picture, /talkman-overlay/);
  assert.match(picture, /^ *<h1 class="title">Welcome to the test site<\/h1>$/m);
  assert.deepEqual(await looks(page), PLAIN);

  await pi.prompt("make it red");
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the page did not change: ${JSON.stringify(await looks(page))}`);
  // The model was told the page and its site's folder.
  const asked = pi.requests().find((request) => JSON.stringify(request.messages).includes("make it red"));
  assert.match(JSON.stringify(asked.messages), new RegExp(`Page: http://site\\.test:${sitePort}/ \\(its files are in ${host.replace(/\./g, "\\.")}/\\)`));

  mkdirSync(SHOTS, { recursive: true });
  // The toolbar shows while the pointer is near it.
  await page.mouse.move(450, 590);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SHOTS, "tweaked.png") });

  // After a reload the tweaks are put on again.
  await page.reload();
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the tweaks were not put on again: ${JSON.stringify(await looks(page))}`);
  // And the picture is of the page with them on.
  assert.ok(await eventually(() => readFileSync(pictured, "utf8").includes("New words")), "the picture is not of the tweaked page");

  await pi.prompt("/undo");
  assert.ok(await eventually(async () => same(await looks(page), PLAIN)), `undo did not take the change back: ${JSON.stringify(await looks(page))}`);
});

test("what is pointed at on a site is told with a selector that finds it and how it looks", { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`http://site.test:${sitePort}/`);
  assert.ok(await eventually(() => page.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot?.childElementCount))));
  const at = `http://127.0.0.1:${door}`;
  await fetch(`${at}/point`, { method: "POST", body: JSON.stringify({ on: true }) });
  const box = await page.evaluate(() => {
    const { left, top, width, height } = document.querySelector("li:nth-of-type(2)").getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 };
  });
  let line = null;
  await eventually(async () => {
    await page.mouse.move(box.x, box.y + 1);
    await page.mouse.move(box.x, box.y);
    line = (await (await fetch(`${at}/pointed`)).json()).line;
    return line && /selector/.test(line);
  });
  assert.match(line ?? "", /<li> "Two" \(selector: li:nth-of-type\(2\); look: 16px\/400 #000/);
  await fetch(`${at}/point`, { method: "POST", body: JSON.stringify({ on: false }) });
  await page.close();
});

test("on this machine's own pages the extension does nothing: they bring the page script in with their tag", { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${sitePort}/`);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => Boolean(document.querySelector("talkman-overlay"))), false);
});

test("on a site, the X puts the toolbar away altogether, and the extension's button in Chrome's toolbar brings it back and puts it away again", { skip }, async () => {
  const page = await context.newPage();
  await page.goto(`http://site.test:${sitePort}/`);
  /** Whether anything of the toolbar can be seen: the bar itself and its last button, which is all a folded bar shows. */
  const seen = () =>
    page.evaluate(() => {
      const bar = document.querySelector("talkman-overlay")?.shadowRoot?.querySelector(".toolbar");
      if (!bar) return null;
      const end = bar.querySelector('[data-tool="end"]');
      return getComputedStyle(bar).display !== "none" && end.checkVisibility();
    });
  // The page script lives in the extension's own world, not the page's: whether Talkman rests is read off its last button.
  const resting = () => page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('[data-tool="end"]').getAttribute("aria-label") === "Start Talkman");
  assert.ok(await eventually(async () => (await seen()) === true), "the toolbar was not there");
  await page.mouse.move(450, 590);
  await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('[data-tool="end"]').click());
  assert.ok(await eventually(resting), "pi did not put Talkman away");
  assert.ok(await eventually(async () => (await seen()) === false), "something of the toolbar is still there");
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, "hidden.png") });

  // Headless Chromium has no toolbar of its own to click, so the extension's button is clicked from its service worker.
  const [worker] = context.serviceWorkers().length ? context.serviceWorkers() : [await context.waitForEvent("serviceworker")];
  const click = () =>
    worker.evaluate(async () => {
      // Without the "tabs" permission a tab's address is not told, so the tab is the one in front.
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      chrome.action.onClicked.dispatch(tab);
    });
  await page.bringToFront();
  await click();
  assert.ok(await eventually(async () => !(await resting())), "the extension's button did not start Talkman again");
  assert.ok(await eventually(async () => (await seen()) === true), "the toolbar did not come back");
  await page.mouse.move(450, 590);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SHOTS, "back.png") });

  await click();
  assert.ok(await eventually(resting), "the extension's button did not put Talkman away");
  assert.ok(await eventually(async () => (await seen()) === false), "the toolbar did not go");
  // Left started, for the tests after this one.
  await click();
  assert.ok(await eventually(async () => !(await resting())), "Talkman was not started again");
  await page.close();
});
