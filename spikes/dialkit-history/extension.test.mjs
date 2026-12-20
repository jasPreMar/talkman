// The browser extension side: DialKit drawn by a content script on a site served under another name with a
// strict Content Security Policy and Trusted Types, as browser/test/site.test.mjs does for Talkman's own.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "./extension/build.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOTS = join(import.meta.dirname, "shots");
mkdirSync(SHOTS, { recursive: true });

const STRICT = "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";
const PAGE = `<!doctype html><html><head><title>A site</title><link rel="stylesheet" href="/site.css"></head>
<body><main><h1 class="title">Welcome to the test site</h1><p class="lead">Old words</p>
<p><a href="/x">A link</a> <button class="go">Go</button> <input class="field" value="typed"></p>
<ul class="links"><li>One</li><li>Two</li></ul><aside class="banner">Sale!</aside></main></body></html>`;
const SITE_CSS = "h1 { color: rgb(0, 0, 0); font-size: 20px; } p { color: rgb(51, 51, 51); }";
// A busy page: a fixed header and a fixed chat bubble far above DialKit's z-index of 9999, as sites have.
const BUSY = `<!doctype html><html><head><title>Busy</title><link rel="stylesheet" href="/busy.css"></head>
<body><header class="top">Shop · Sale · Account</header><div class="chat">Chat with us</div>
<main>${"<section><h2>Item</h2><p>Words words words.</p></section>".repeat(12)}</main></body></html>`;
const BUSY_CSS = `body { margin: 0; font-family: Georgia, serif; }
.top { position: fixed; top: 0; left: 0; right: 0; height: 160px; background: #0b3d91; color: #fff; z-index: 100000; font-size: 24px; padding: 20px; }
.chat { position: fixed; right: 0; top: 0; width: 360px; height: 100vh; background: rgba(255, 140, 0, 0.92); z-index: 2147483000; }
main { padding: 200px 20px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
section { background: #eee; padding: 12px; position: relative; z-index: 5; }`;

let server;
let port;
let folder;
let context;
let plain;
let browser;
const errors = [];

before(async () => {
  server = createServer((request, response) => {
    const css = { "/site.css": SITE_CSS, "/busy.css": BUSY_CSS }[request.url];
    if (css) {
      response.writeHead(200, { "Content-Type": "text/css" });
      return response.end(css);
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": STRICT });
    response.end(request.url.startsWith("/busy") ? BUSY : PAGE);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  port = server.address().port;
  folder = mkdtempSync(join(tmpdir(), "talkman-dialkit-ext-"));
  const extension = build(join(folder, "extension"));
  context = await chromium.launchPersistentContext(join(folder, "profile"), {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--host-resolver-rules=MAP site.test 127.0.0.1",
      // Real sites are https; the clipboard API needs a secure page, so this http one is counted as one.
      `--unsafely-treat-insecure-origin-as-secure=http://site.test:${port}`,
    ],
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://site.test:${port}` });
  // The same site without the extension, to compare how it looks.
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP site.test 127.0.0.1"] });
  plain = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
});

after(async () => {
  await context?.close();
  await browser?.close();
  server?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

const trial = (page) => page.evaluate(() => JSON.parse(document.documentElement.dataset.talkmanTrial ?? "null"));
const eventually = async (check, ms = 8000) => {
  const until = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 50));
  }
};
async function open(path) {
  const page = await context.newPage();
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://site.test:${port}${path}`);
  assert.ok(await eventually(async () => (await trial(page))?.mounted), "the content script did not mount DialKit");
  return page;
}
/** Every computed property of each host element: to see whether DialKit's stylesheet touched the page. */
const looks = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      ["html", "body", "main", "h1", "p.lead", "a", "button.go", "input.field", "ul", "li", "aside"].map((selector) => {
        const style = getComputedStyle(document.querySelector(selector));
        return [selector, Object.fromEntries([...style].map((name) => [name, style.getPropertyValue(name)]))];
      }),
    ),
  );

let page;

test("the panel draws from a content script's isolated world, with DialKit's styles applied", async () => {
  page = await open("/");
  const report = await trial(page);
  assert.deepEqual(report.presets, ["make the title red", "add a third link"]);
  // The page's own world does not see DialKit: it lives in the isolated world.
  assert.equal(await page.evaluate(() => typeof window.DialKit), "undefined");
  const drawn = await page.evaluate(() => {
    const panel = document.querySelector(".dialkit-panel");
    const box = panel.getBoundingClientRect();
    const style = getComputedStyle(panel);
    return { width: box.width, right: Math.round(window.innerWidth - box.right), position: style.position, background: style.backgroundColor, z: style.zIndex };
  });
  assert.ok(drawn.width > 200, JSON.stringify(drawn));
  assert.equal(drawn.position, "fixed");
  assert.equal(drawn.z, "9999");
  const labels = await page.evaluate(() => [...document.querySelectorAll('.dialkit-versions[data-panel="talkman:changes"] .dialkit-version-thumb-label')].map((n) => n.textContent));
  assert.deepEqual(labels, ["Before any change", "make the title red", "add a third link"]);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(SHOTS, "site-panel.png") });
});

test("Undo, Redo and a thumbnail click work from the isolated world", async () => {
  await page.locator(".dialkit-root button", { hasText: /^Undo$/ }).click();
  assert.ok(await eventually(async () => (await trial(page)).at === 1));
  await page.locator(".dialkit-root button", { hasText: /^Redo$/ }).click();
  assert.ok(await eventually(async () => (await trial(page)).at === 2));
  await page.click('.dialkit-version-thumb[data-version="base"] .dialkit-version-thumb-frame');
  assert.ok(await eventually(async () => (await trial(page)).at === 0));
});

test("clipboard copy works from the content script (Copy handoff, and DialKit's own Copy)", async () => {
  await page.locator(".dialkit-root button", { hasText: /^Redo$/ }).click();
  await page.locator(".dialkit-root button", { hasText: /^Copy handoff$/ }).click();
  assert.ok(await eventually(async () => (await trial(page)).copied));
  const copied = (await trial(page)).copied;
  assert.match(copied, /Asked: "make the title red"/);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), copied);
  await page.click('.dialkit-root button.dialkit-action[data-action="copy"]');
  assert.ok(await eventually(async () => (await page.evaluate(() => navigator.clipboard.readText())).startsWith("Update the")));
  console.log("DialKit's own Copy gave:", JSON.stringify(await page.evaluate(() => navigator.clipboard.readText())));
});

test("DialKit's version pictures under the page's strict CSP", async () => {
  // The picture is an SVG drawn into an <img> from a data: address. The page's rules allow images only
  // from itself, but that <img> is made by the content script.
  await page.waitForTimeout(1500);
  const pictures = await page.evaluate(() => [...document.querySelectorAll(".dialkit-version-thumb img")].map((img) => img.src.slice(0, 22)));
  console.log("pictures in the strip:", pictures, "CSP violations seen:", (await trial(page)).violations ?? []);
  assert.ok(pictures.length >= 1 && pictures.every((src) => src.startsWith("data:image/webp")), `no pictures: ${JSON.stringify(pictures)}`);
});

test("DialKit's stylesheet does not change how the host page looks", async () => {
  const without = await plain.newPage();
  await without.goto(`http://site.test:${port}/`);
  const a = await looks(without);
  const b = await looks(page);
  const differ = [];
  for (const selector of Object.keys(a)) for (const name of Object.keys(a[selector])) if (a[selector][name] !== b[selector][name]) differ.push(`${selector} ${name}: ${a[selector][name]} -> ${b[selector][name]}`);
  assert.deepEqual(differ, []);
  await without.close();
});

test("no console errors under the strict CSP and Trusted Types", () => {
  assert.deepEqual(errors, []);
});

test("on a busy page with a header and chat bubble above z-index 9999, the panel is covered; in the top layer it is on top", async () => {
  const busy = await open("/busy");
  await busy.waitForTimeout(800);
  const onTop = (p) =>
    p.evaluate(() => {
      const box = document.querySelector(".dialkit-panel").getBoundingClientRect();
      const points = [
        [box.left + 30, box.top + 20],
        [box.left + box.width / 2, box.top + box.height / 2],
      ];
      return points.map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".dialkit-root")));
    });
  assert.deepEqual(await onTop(busy), [false, false], "a fixed element at z-index 2147483000 should cover DialKit's 9999");
  await busy.screenshot({ path: join(SHOTS, "site-busy-covered.png") });
  const top = await open("/busy?talkman-top");
  await top.waitForTimeout(800);
  assert.deepEqual(await onTop(top), [true, true]);
  // The page under the popover is still usable where the panel is not.
  assert.equal(await top.evaluate(() => Boolean(document.elementFromPoint(200, 400)?.closest("section"))), true);
  await top.locator(".dialkit-root button", { hasText: /^Undo$/ }).click();
  assert.ok(await eventually(async () => (await trial(top)).at === 1));
  await top.screenshot({ path: join(SHOTS, "site-busy-top-layer.png") });
  assert.deepEqual(errors, []);
});
