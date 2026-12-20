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
const STRIP = '.dialkit-versions[data-panel="talkman"]';
/** The folder titles in the panel: one per dial group. */
const folders = (p) => p.evaluate(() => [...document.querySelectorAll(".dialkit-root .dialkit-folder:not(.dialkit-folder-root) > .dialkit-folder-header .dialkit-folder-title")].map((n) => n.textContent));
/** Anything of ours that is not a dial: action buttons, toggles, a row shown at the panel's top level. */
const ours = (p) =>
  p.evaluate(() => {
    const inner = document.querySelector(".dialkit-root .dialkit-folder-root > .dialkit-folder-content > .dialkit-folder-inner");
    return {
      buttons: document.querySelectorAll(".dialkit-root button.dialkit-button").length,
      toggles: document.querySelectorAll('.dialkit-root [role="radiogroup"], .dialkit-root .dialkit-segmented').length,
      topRows: [...(inner?.children ?? [])].filter((node) => !node.matches(".dialkit-folder") && node.getClientRects().length > 0).length,
    };
  });
const NONE = { buttons: 0, toggles: 0, topRows: 0 };
const reset = (p) => p.locator('.dialkit-root button[aria-label="Reset Talkman to original values"]');
/** An agent change: posted from the page's world, which is all that reaches the content script. */
const agent = (p, asked) => p.evaluate((asked) => window.postMessage({ talkmanTrial: "change", asked }, "*"), asked);
const slide = async (p, label, fraction) => {
  const box = await p.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`).boundingBox();
  await p.mouse.click(box.x + box.width * fraction, box.y + box.height / 2);
  await p.mouse.move(200, 600);
  return Number(await p.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`).getAttribute("aria-valuenow"));
};

test("the panel draws from a content script's isolated world: one Talkman panel, the dial agent's folder, no rows or buttons of ours", async () => {
  page = await open("/");
  const report = await trial(page);
  assert.deepEqual(report.versions, [{ name: "V1", at: 2, line: ["make the title red", "add a third link"], kinds: ["change", "change"], dials: { "Add a third link": { colour: "#0969da", style: "plain" } } }]);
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
  assert.equal(await page.locator(".dialkit-root .dialkit-folder-title-root").textContent(), "Talkman");
  assert.deepEqual(await page.evaluate((STRIP) => [...document.querySelectorAll(`${STRIP} .dialkit-version-thumb-label`)].map((n) => n.textContent), STRIP), ["V1"]);
  assert.deepEqual(await folders(page), ["Add a third link"]);
  assert.deepEqual(await ours(page), NONE);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(SHOTS, "site-panel.png") });
});

test("from the isolated world: dials only from the dial agent, Cmd/Ctrl+Z takes a change and its dials, '+' carries files and dials, reset to the version's start, thumbnails switch", async () => {
  await agent(page, "make the lead bigger");
  assert.ok(await eventually(async () => (await trial(page)).versions[0].at === 3));
  await page.waitForTimeout(600);
  assert.deepEqual(await folders(page), ["Add a third link"], "a change with no dials adds nothing");
  assert.equal((await trial(page)).versions.length, 1, "an agent change must not make a version");
  await agent(page, "make the corners rounder");
  assert.deepEqual(await folders(page), ["Add a third link"], "the dials come a moment after the change");
  assert.ok(await eventually(async () => (await folders(page)).length === 2), "the dial agent's folder never came");
  assert.deepEqual(await folders(page), ["Add a third link", "Make the corners rounder"]);
  const radius = await slide(page, "Radius", 0.8);
  assert.ok(await eventually(async () => (await trial(page)).versions[0].dials["Make the corners rounder"].radius === radius));
  // Undo takes the dial move first, then the change and its folder; redo brings both, with the value.
  await page.mouse.click(300, 500);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  assert.ok(await eventually(async () => (await folders(page)).length === 1));
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.ok(await eventually(async () => (await folders(page)).length === 2));
  assert.equal((await trial(page)).versions[0].dials["Make the corners rounder"].radius, radius);
  // "+": V2, selected, same files, same dials at the same values, an empty line, nothing to reset.
  await page.click(`${STRIP} .dialkit-versions-button[data-primary]`);
  assert.ok(await eventually(async () => (await trial(page)).versions.length === 2));
  const made = await trial(page);
  assert.equal(made.selected, "V2");
  assert.deepEqual(made.files, ["make the title red", "add a third link", "make the lead bigger", "make the corners rounder"]);
  assert.deepEqual(made.versions[1].dials, made.versions[0].dials);
  assert.deepEqual([made.versions[1].at, made.versions[1].line], [0, []]);
  assert.equal(await reset(page).isDisabled(), true);
  // While "+" flies its picture into the strip (about a second), DialKit ignores clicks on thumbnails.
  await page.waitForTimeout(1500);
  // In V2: a dial moved and a change made, then the reset arrow: back to how V2 started.
  await slide(page, "Radius", 0.1);
  await agent(page, "make the button round");
  assert.ok(await eventually(async () => (await trial(page)).files.length === 5));
  await reset(page).click();
  assert.ok(await eventually(async () => (await trial(page)).files.length === 4));
  assert.deepEqual((await trial(page)).versions[1].dials, made.versions[0].dials, "V2's dials are not as it started");
  // Back on V1 by its thumbnail: its files and its dials.
  await page.click(`${STRIP} .dialkit-version-thumb[data-version="base"] .dialkit-version-thumb-frame`);
  assert.ok(await eventually(async () => (await trial(page)).selected === "V1"));
  assert.equal((await trial(page)).files.length, 4);
  assert.equal(Number(await page.locator('.dialkit-root [role="slider"][aria-label="Radius"]').getAttribute("aria-valuenow")), radius);
  // "clear out the dials": the folders go.
  await page.evaluate(() => window.postMessage({ talkmanTrial: "clear" }, "*"));
  assert.ok(await eventually(async () => (await folders(page)).length === 0));
  // Reset: V1 started with nothing, so its changes and their dials go; the clear is taken back too, so
  // redoing the four changes brings both folders back.
  await reset(page).click();
  assert.ok(await eventually(async () => (await trial(page)).files.length === 0));
  assert.deepEqual(await folders(page), []);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  assert.ok(await eventually(async () => (await folders(page)).length === 2));
  assert.deepEqual(await ours(page), NONE);
});

test("in the fake too, a dial move is one step of the line: a real drag is one step, Cmd/Ctrl+Z puts the dial back, redo forward, a change after an undo drops it", async () => {
  const fresh = await open("/");
  await agent(fresh, "make the corners rounder");
  assert.ok(await eventually(async () => (await folders(fresh)).length === 2), "the dial agent's folder never came");
  const slider = fresh.locator('.dialkit-root [role="slider"][aria-label="Radius"]');
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await fresh.mouse.move(box.x + box.width * 0.2, y);
  await fresh.mouse.down();
  for (let k = 1; k <= 20; k++) await fresh.mouse.move(box.x + box.width * (0.2 + (0.6 * k) / 20), y);
  await fresh.mouse.up();
  await fresh.mouse.move(200, 600);
  const radius = Number(await slider.getAttribute("aria-valuenow"));
  assert.ok(await eventually(async () => (await trial(fresh)).versions[0].at === 4), "the drag did not become a step");
  await fresh.waitForTimeout(500);
  const after = (await trial(fresh)).versions[0];
  assert.deepEqual(after.kinds, ["change", "change", "change", "dials"], "one drag, one step");
  assert.equal(after.line[3], `radius 12 → ${radius}`);
  assert.equal(after.dials["Make the corners rounder"].radius, radius);
  await fresh.mouse.click(300, 500);
  await fresh.keyboard.press("ControlOrMeta+z");
  assert.ok(await eventually(async () => Number(await slider.getAttribute("aria-valuenow")) === 12), "the dial did not go back");
  assert.deepEqual(await folders(fresh), ["Add a third link", "Make the corners rounder"], "the undo took the change too");
  await fresh.keyboard.press("ControlOrMeta+Shift+z");
  assert.ok(await eventually(async () => Number(await slider.getAttribute("aria-valuenow")) === radius));
  await fresh.keyboard.press("ControlOrMeta+z");
  assert.ok(await eventually(async () => (await trial(fresh)).versions[0].at === 3));
  await agent(fresh, "make the lead bigger");
  assert.ok(await eventually(async () => (await trial(fresh)).versions[0].at === 4));
  assert.deepEqual((await trial(fresh)).versions[0].kinds, ["change", "change", "change", "change"], "the change after the undo kept the move's redo");
  await fresh.close();
});

test("DialKit's own Copy, from the content script: the Talkman panel's gives the handoff; the page's world is untouched", async () => {
  await page.click('.dialkit-root button.dialkit-action[data-action="copy"]');
  assert.ok(await eventually(async () => (await trial(page)).copied?.from === "talkman"));
  const copied = (await trial(page)).copied.text;
  assert.match(copied, /handoff for version "V1"/);
  assert.match(copied, /4\. Asked: "make the corners rounder"/);
  assert.match(copied, /"make the corners rounder":\n {4}radius: \d+/);
  assert.match(copied, /"add a third link":\n {4}colour: "#0969da"\n {4}style: "plain"/);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), copied);
  // The wrapping is in the isolated world only: the page's own writeText is still the browser's.
  assert.match(await page.evaluate(() => Function.prototype.toString.call(navigator.clipboard.writeText)), /\[native code\]/);
  assert.equal(await page.evaluate(() => Object.hasOwn(navigator.clipboard, "writeText")), false);
});

test("DialKit's version pictures under the page's strict CSP", async () => {
  // The picture is an SVG drawn into an <img> from a data: address. The page's rules allow images only
  // from itself, but that <img> is made by the content script.
  await page.waitForTimeout(1500);
  const pictures = await page.evaluate(() => [...document.querySelectorAll(".dialkit-version-thumb img")].map((img) => img.src.slice(0, 22)));
  console.log("pictures in the strips:", pictures, "CSP violations seen:", (await trial(page)).violations ?? []);
  assert.ok(pictures.length >= 2 && pictures.every((src) => src.startsWith("data:image/webp")), `no pictures: ${JSON.stringify(pictures)}`);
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

/** Whether DialKit's own things are what is seen at points of an element: true where nothing covers them. */
const onTop = (p, selector) =>
  p.evaluate((selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const box = node.getBoundingClientRect();
    const points = [
      [box.left + 12, box.top + 12],
      [box.left + box.width / 2, box.top + box.height / 2],
    ];
    return points.map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".dialkit-root, .dialkit-color-popover, .dialkit-select-dropdown, .dialkit-version-overlay")));
  }, selector);

test("on a busy page (header and chat bubble above z-index 9999) the panel is covered; in the top layer it is on top", async () => {
  const busy = await open("/busy");
  await busy.waitForTimeout(800);
  assert.deepEqual(await onTop(busy, ".dialkit-panel"), [false, false], "a fixed element at z-index 2147483000 should cover DialKit's 9999");
  await busy.close();
  const top = await open("/busy?talkman-top");
  await top.waitForTimeout(800);
  assert.deepEqual(await onTop(top, ".dialkit-panel"), [true, true]);
  // The page under the popover is still usable where the panel is not.
  assert.equal(await top.evaluate(() => Boolean(document.elementFromPoint(200, 400)?.closest("section"))), true);
  await reset(top).click();
  assert.ok(await eventually(async () => (await trial(top)).versions[0].at === 0));
  await top.close();
});

test("in the top layer: DialKit's colour picker and select dropdown show above our popover; the versions grid does not", async () => {
  const top = await open("/busy?talkman-top");
  await top.waitForTimeout(800);
  // Colour picker: DialKit puts it inside its own root (here, inside our popover) and makes it a popover too.
  await top.click(".dialkit-color-swatch");
  await top.waitForSelector(".dialkit-color-popover");
  await top.waitForTimeout(400);
  const picker = await top.evaluate(() => {
    const node = document.querySelector(".dialkit-color-popover");
    return { insideOurPopover: Boolean(node.closest(".talkman-top-layer")), ownPopover: node.matches(":popover-open") };
  });
  console.log("colour picker:", picker, "seen at its points:", await onTop(top, ".dialkit-color-popover"));
  assert.deepEqual(await onTop(top, ".dialkit-color-popover"), [true, true], "the colour picker is covered");
  await top.screenshot({ path: join(SHOTS, "site-top-layer-picker.png") });
  await top.keyboard.press("Escape");
  await top.mouse.click(300, 600);
  await top.waitForTimeout(300);
  // Select dropdown.
  await top.click(".dialkit-select-trigger");
  await top.waitForSelector(".dialkit-select-dropdown");
  await top.waitForTimeout(400);
  console.log("select dropdown seen at its points:", await onTop(top, ".dialkit-select-dropdown"));
  assert.deepEqual(await onTop(top, ".dialkit-select-dropdown"), [true, true], "the select dropdown is covered");
  await top.keyboard.press("Escape");
  await top.mouse.click(300, 600);
  await top.waitForTimeout(300);
  // "All versions" grid: DialKit appends it to document.body, not in its root, with no popover.
  await top.click(`${STRIP} .dialkit-versions-button[data-icon]`);
  await top.waitForSelector(".dialkit-version-overlay");
  await top.waitForTimeout(900);
  const grid = await top.evaluate(() => ({
    parent: document.querySelector(".dialkit-version-overlay").parentElement.tagName,
    z: getComputedStyle(document.querySelector(".dialkit-version-overlay")).zIndex,
  }));
  // At the top-left of the screen the page's header (z-index 100000) is over the grid.
  const seen = await top.evaluate(() => document.elementFromPoint(300, 60)?.className);
  console.log("versions grid:", grid, "element seen at 300,60:", seen);
  assert.equal(grid.parent, "BODY");
  assert.notEqual(seen, "dialkit-version-overlay", "the grid was expected to be under the page's header");
  await top.screenshot({ path: join(SHOTS, "site-top-layer-grid.png") });
  await top.keyboard.press("Escape");
  await top.close();
  assert.deepEqual(errors, []);
});
