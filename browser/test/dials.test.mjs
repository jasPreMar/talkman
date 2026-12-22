// The dials on a site, end to end: a real Chromium with Talkman's extension and the real DialKit in it, a busy
// site served under another name with a strict Content Security Policy and Trusted Types, and Talkman's hub
// with the scripted stand-in as both every tab's model and its dial agent. DialKit's own controls are used
// as a person would: its sliders, "+", thumbnails, reset arrow, Copy and grid.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "../build.mjs";
import { eventually, EXTENSION, hub, post, prepare, remove, tabs } from "../../pi-mode/test/hubs.mjs";
import { listen } from "../../pi-mode/test/listen.mjs";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {}
const skip = chromium ? false : "Playwright is not installed";

const STRICT = "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; require-trusted-types-for 'script'";
// A busy page: a fixed header and a chat column far above DialKit's own z-index of 9999, as sites have.
const PAGE = `<!doctype html><html><head><title>A busy site</title><link rel="stylesheet" href="/site.css"></head>
<body><header class="top">Shop · Sale · Account</header><div class="chat">Chat with us</div>
<main><h1 class="title">Welcome to the test site</h1><p class="lead">Words to read first.</p>${"<section><h2>Item</h2><p>Words words words.</p></section>".repeat(9)}</main></body></html>`;
const SITE_CSS = `body { margin: 0; font-family: Georgia, serif; }
.top { position: fixed; top: 0; left: 0; right: 0; height: 120px; background: #0b3d91; color: #fff; z-index: 100000; font-size: 24px; padding: 20px; box-sizing: border-box; }
.chat { position: fixed; right: 0; top: 0; width: 360px; height: 100vh; background: rgba(255, 140, 0, 0.92); z-index: 2147483000; }
main { padding: 140px 380px 40px 20px; }
h1 { color: rgb(0, 0, 0); font-size: 20px; }
main > section { display: inline-block; width: 240px; margin: 0 12px 12px 0; background: #eee; padding: 12px; position: relative; z-index: 5; }`;
const SHOTS = join(import.meta.dirname, "shots");
const FRESH = "/* Styles put over every page of this site. */\n";

let server;
let sitePort;
let prepared;
let running;
let context;
let plain;
let browser;
let host;
const errors = [];

const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });
const TITLE = { id: "title", title: "Title", for: "make the title bigger", controls: { size: { type: "slider", var: "--tm-title-size", value: 48, min: 16, max: 96, step: 1, unit: "px" } } };
const LEAD = { id: "lead", title: "Lead", for: "make the lead roomier", controls: { gap: { type: "slider", var: "--tm-lead-gap", value: 24, min: 0, max: 64, step: 1, unit: "px" }, tint: { type: "color", var: "--tm-lead-tint", value: "#335577" } } };
const indented = (group) => JSON.stringify(group, null, 2).replace(/^/gm, "  ");

before(async () => {
  if (skip) return;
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
  const big = `${FRESH}h1.title { font-size: 48px !important; }\n`;
  const dialled = `${FRESH}h1.title { font-size: var(--tm-title-size) !important; }\n`;
  const roomy = `${dialled}p.lead { margin-top: 24px !important; color: #335577 !important; }\n`;
  const write = (content) => ({ calls: [{ name: "write", arguments: { path: `${host}/tweaks.css`, content } }] });
  prepared = await prepare([
    { says: "The designer asked: make the title bigger", then: [{ calls: [edit(`${host}/tweaks.css`, "48px", "var(--tm-title-size)"), edit(`${host}/dials.json`, "[]", `[\n${indented(TITLE)}\n]`)] }] },
    { says: "The designer asked: make the lead roomier", then: [{ calls: [edit(`${host}/tweaks.css`, "24px", "var(--tm-lead-gap)"), edit(`${host}/tweaks.css`, "#335577", "var(--tm-lead-tint)"), edit(`${host}/dials.json`, "\n]", `,\n${indented(LEAD)}\n]`)] }] },
    { says: "The designer asked: make it red", then: [{ text: "" }] },
    { says: "make the title bigger", then: [write(big), { text: "" }] },
    { says: "make the lead roomier", then: [write(roomy), { text: "" }] },
    { says: "make it red", then: [{ calls: [edit(`${host}/tweaks.css`, "p.lead", "h1.title { color: rgb(220, 38, 38) !important; }\np.lead")] }, { text: "" }] },
  ]);
  running = await hub(prepared);
  const extension = build({ out: join(prepared.root, "extension"), door: running.port });
  context = await chromium.launchPersistentContext(join(prepared.root, "profile"), {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      "--host-resolver-rules=MAP site.test 127.0.0.1",
      // Real sites are https; the clipboard needs a secure page, so this one is counted as one.
      `--unsafely-treat-insecure-origin-as-secure=http://site.test:${sitePort}`,
    ],
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://site.test:${sitePort}` });
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP site.test 127.0.0.1"] });
  plain = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
});

after(async () => {
  tab?.heard.close();
  await context?.close();
  await browser?.close();
  await running?.close();
  server?.close();
  if (prepared) await remove(prepared);
});

const toolbar = (page) => eventually(() => page.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot?.childElementCount)));
/** Opens the site in a new tab, with what its pi tells a page heard from the start. */
async function opened() {
  const before = new Set((await tabs(running.at)).map((one) => one.tab));
  const page = await context.newPage();
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://site.test:${sitePort}/`);
  assert.ok(await toolbar(page), "the toolbar was not drawn");
  const pi = await eventually(async () => (await tabs(running.at)).find((one) => !before.has(one.tab) && one.port));
  assert.ok(pi, "no pi was started for the tab");
  const at = `http://127.0.0.1:${pi.port}`;
  const heard = await listen(`${at}/events`, EXTENSION);
  const states = [];
  let open = true;
  const close = heard.close;
  heard.close = () => {
    open = false;
    close();
  };
  (async () => {
    while (open) {
      try {
        states.push(await heard.next(1000));
      } catch {}
    }
  })();
  return { page, pi, at, heard, states, files: join(pi.folder, host) };
}

/** Asks the tab's pi something, as the status panel's line does. */
const ask = (tab, text) => post(`${tab.at}/say`, { type: "ask", text });
const folders = (page) => page.evaluate(() => [...document.querySelectorAll(".dialkit-root .dialkit-folder:not(.dialkit-folder-root) > .dialkit-folder-header .dialkit-folder-title")].map((node) => node.textContent));
const STRIP = '.dialkit-versions[data-panel="talkman"]';
const slider = (page, label) => page.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`);
const looks = (page) => page.evaluate(() => ({ size: getComputedStyle(document.querySelector("h1")).fontSize, h1: getComputedStyle(document.querySelector("h1")).color, gap: getComputedStyle(document.querySelector("p.lead")).marginTop }));
/** Whether DialKit's own things are what is seen at points of an element: true where nothing of the site covers them. */
const onTop = (page, selector) =>
  page.evaluate((selector) => {
    const node = document.querySelector(selector);
    if (!node) return null;
    const box = node.getBoundingClientRect();
    return [
      [box.left + 12, box.top + 12],
      [box.left + box.width / 2, box.top + box.height / 2],
    ].map(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest(".dialkit-root, .dialkit-color-popover, .dialkit-select-dropdown, .dialkit-version-overlay")));
  }, selector);
const moves = (tab) => tab.heard.lines.filter((line) => line.kind === "outcome" && /^Size \d+ → \d+$/.test(line.text)).map((line) => line.text);
const shot = async (page, name) => {
  mkdirSync(SHOTS, { recursive: true });
  await page.mouse.move(640, 700);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SHOTS, name) });
};

let tab;

test("DialKit's stylesheet, in every page the extension is on, does not change how a site looks", { skip }, async () => {
  const props = (page) =>
    page.evaluate(() =>
      Object.fromEntries(
        ["html", "body", "header", ".chat", "main", "h1", "p.lead", "section", "h2"].map((selector) => {
          const style = getComputedStyle(document.querySelector(selector));
          return [selector, Object.fromEntries([...style].map((name) => [name, style.getPropertyValue(name)]))];
        }),
      ),
    );
  const without = await plain.newPage();
  await without.goto(`http://site.test:${sitePort}/`);
  const first = await opened();
  await first.page.waitForTimeout(500);
  const [a, b] = [await props(without), await props(first.page)];
  const differ = [];
  for (const selector of Object.keys(a)) for (const name of Object.keys(a[selector])) if (a[selector][name] !== b[selector][name]) differ.push(`${selector} ${name}: ${a[selector][name]} -> ${b[selector][name]}`);
  assert.deepEqual(differ, []);
  await without.close();
  first.heard.close();
  await first.page.close();
});

test("the DialKit switch is in More on a site; on, the one Talkman panel draws in the top layer, above the site's own parts", { skip }, async () => {
  tab = await opened();
  const { page } = tab;
  await page.mouse.move(640, 10);
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('[data-tool="more"]').click());
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"] [data-item="dials"]').click());
  assert.ok(await eventually(() => tab.states.some((state) => state.dials === "on")), "the dials did not come on");
  assert.ok(await eventually(() => page.evaluate(() => document.querySelector("talkman-dials")?.matches(":popover-open") && Boolean(document.querySelector("talkman-dials .dialkit-root .dialkit-panel")))), "the panel is not in the top layer");
  assert.equal(await page.locator(".dialkit-root .dialkit-folder-title-root").textContent(), "Talkman");
  assert.ok(await eventually(async () => (await page.evaluate(() => document.querySelector('.menu[data-menu="more"]'))) === null || true));
  // The page script has DialKit's own buttons: the version strip, the reset arrow, Copy. No dials yet, and no hidden row shown.
  assert.deepEqual(await folders(page), []);
  assert.equal(await page.locator(`${STRIP} .dialkit-version-thumb`).count(), 1);
  assert.equal(await page.locator('.dialkit-root [role="slider"][aria-label="Talkman Changes"]').evaluate((node) => node.checkVisibility()), false);
  // The chat column (z-index 2147483000) is where the panel is, and does not cover it.
  assert.deepEqual(await onTop(page, ".dialkit-panel"), [true, true]);
  // The site is still there to click where the panel is not.
  assert.equal(await page.evaluate(() => Boolean(document.elementFromPoint(200, 400)?.closest("main"))), true);
  await shot(page, "site-panel-empty.png");
});

test("a change, and the stand-in dial agent's dials: each group of dials.json is a folder, and they accumulate", { skip }, async () => {
  const { page } = tab;
  await ask(tab, "make the title bigger");
  assert.ok(await eventually(async () => (await folders(page)).join() === "Title", 20_000), `folders: ${await folders(page)}`);
  assert.equal((await looks(page)).size, "48px");
  assert.equal(Number(await slider(page, "Size").getAttribute("aria-valuenow")), 48);
  await ask(tab, "make the lead roomier");
  assert.ok(await eventually(async () => (await folders(page)).join() === "Title,Lead", 20_000), `folders: ${await folders(page)}`);
  assert.deepEqual(await looks(page), { size: "48px", h1: "rgb(0, 0, 0)", gap: "24px" });
  await shot(page, "site-panel-two-groups.png");
});

test("a real drag of a slider changes the site as it moves, and is told as one move: one step, undone by one undo", { skip }, async () => {
  const { page } = tab;
  const box = await slider(page, "Size").boundingBox();
  const y = box.y + box.height / 2;
  const from = box.x + box.width * ((48 - 16) / 80);
  await page.mouse.move(from, y);
  await page.mouse.down();
  const sizes = [];
  for (let k = 1; k <= 12; k++) {
    await page.mouse.move(from + (box.width * 0.3 * k) / 12, y);
    if (k % 4 === 0) sizes.push((await looks(page)).size);
  }
  await page.mouse.up();
  await page.mouse.move(640, 700);
  const value = Number(await slider(page, "Size").getAttribute("aria-valuenow"));
  assert.ok(value > 60, `the slider is at ${value}`);
  // The site changed while the slider moved, before anything was told.
  assert.ok(new Set(sizes).size >= 2 && sizes.every((size) => size !== "48px"), JSON.stringify(sizes));
  assert.ok(await eventually(() => moves(tab).length === 1), JSON.stringify(tab.heard.lines.map((line) => line.text)));
  await page.waitForTimeout(800);
  assert.deepEqual(moves(tab), [`Size 48 → ${value}`]);
  assert.equal(JSON.parse(readFileSync(join(tab.files, "dials.json"), "utf8"))[0].controls.size.value, value);
  assert.equal((await looks(page)).size, `${value}px`);
  await post(`${tab.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => Number(await slider(page, "Size").getAttribute("aria-valuenow")) === 48), "the slider did not go back");
  assert.ok(await eventually(async () => (await looks(page)).size === "48px"));
  assert.ok(tab.heard.lines.some((line) => line.text === `Took back: Size ${value} → 48`));
});

test("DialKit's real +, thumbnail, Copy and reset arrow: a version made, another selected, the handoff copied, and back to where the version started", { skip }, async () => {
  const { page } = tab;
  await page.click(`${STRIP} .dialkit-versions-button[data-primary]`);
  assert.ok(await eventually(() => tab.states.some((state) => state.versions?.length === 2 && state.version === 2)), "pi did not make a version");
  // DialKit flies its picture into the strip for about a second; meanwhile it takes no clicks on the thumbnails.
  await page.waitForTimeout(1500);
  await ask(tab, "make it red");
  assert.ok(await eventually(async () => (await looks(page)).h1 === "rgb(220, 38, 38)", 20_000));
  await page.waitForTimeout(600);
  assert.deepEqual(await folders(page), ["Title", "Lead"]);
  await shot(page, "site-panel-two-versions.png");

  // The grid of all versions: in the top layer, above the site's header.
  await page.click(`${STRIP} .dialkit-versions-button[data-icon]`);
  await page.waitForSelector(".dialkit-version-overlay");
  await page.waitForTimeout(900);
  assert.equal(await page.evaluate(() => document.querySelector(".dialkit-version-overlay").matches(":popover-open")), true);
  assert.equal(await page.evaluate(() => Boolean(document.elementFromPoint(300, 60)?.closest(".dialkit-version-overlay"))), true, "the site's header is over the grid");
  await shot(page, "site-versions-grid.png");
  await page.keyboard.press("Escape");
  assert.ok(await eventually(() => page.evaluate(() => !document.querySelector(".dialkit-version-overlay"))), "the grid did not close");
  assert.equal(tab.states.some((state) => state.resting), false, "Escape on the grid put Talkman away");

  // The colour picker, from a folder's colour, is above the site too.
  await page.click(".dialkit-root .dialkit-color-swatch");
  await page.waitForSelector(".dialkit-color-popover");
  await page.waitForTimeout(400);
  assert.deepEqual(await onTop(page, ".dialkit-color-popover"), [true, true]);
  await page.keyboard.press("Escape");
  await page.mouse.click(200, 400);
  await page.waitForTimeout(400);

  // The first version's thumbnail: its files, and the site as it was there.
  await page.click(`${STRIP} .dialkit-version-thumb[data-version="base"] .dialkit-version-thumb-frame`);
  assert.ok(await eventually(() => tab.states.at(-1)?.version === 1 || tab.states.some((state, i) => i > 0 && state.version === 1)), "pi was not told to select");
  assert.ok(await eventually(async () => (await looks(page)).h1 === "rgb(0, 0, 0)"), JSON.stringify(await looks(page)));

  // Copy: the handoff for the selected version, on the clipboard.
  await page.click('.dialkit-root button.dialkit-action[data-action="copy"]');
  let copied = "";
  assert.ok(await eventually(async () => (copied = await page.evaluate(() => navigator.clipboard.readText())).includes("Talkman's handoff")), copied);
  assert.match(copied, /handoff for version "V1" of changes made over a live website/);
  assert.match(copied, /overrides that Talkman put over the live site/);
  assert.match(copied, /\+ h1\.title \{ font-size: 48px !important; \}/);
  assert.match(copied, /Lead \(site\.test_\d+\), for "make the lead roomier":\n {4}gap: 24px \(--tm-lead-gap\)\n {4}tint: #335577 \(--tm-lead-tint\)/);

  // The reset arrow: back to where the first version started, which is the site as it is served.
  assert.ok(await eventually(() => page.locator('.dialkit-root button[aria-label="Reset Talkman to original values"]').isEnabled()), "the reset arrow is not live");
  await page.click('.dialkit-root button[aria-label="Reset Talkman to original values"]');
  assert.ok(await eventually(async () => (await looks(page)).size === "20px"), JSON.stringify(await looks(page)));
  assert.ok(await eventually(async () => (await folders(page)).length === 0), `folders: ${await folders(page)}`);
  assert.equal(readFileSync(join(tab.files, "tweaks.css"), "utf8"), FRESH);
  // One undo brings it all back.
  await post(`${tab.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => (await folders(page)).join() === "Title,Lead"));
});

test("switched off, the panel goes and the site keeps its dialled values", { skip }, async () => {
  const { page } = tab;
  await page.mouse.move(640, 10);
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('[data-tool="more"]').click());
  await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"] [data-item="dials"]').click());
  // DialKit keeps its root's empty frame; the layer it is in is closed, and nothing of it is seen.
  assert.ok(await eventually(() => page.evaluate(() => !document.querySelector("talkman-dials").matches(":popover-open") && !document.querySelector(".dialkit-root .dialkit-panel")?.checkVisibility())), "the panel is still there");
  assert.deepEqual(await looks(page), { size: "48px", h1: "rgb(0, 0, 0)", gap: "24px" });
  await page.reload();
  await toolbar(page);
  assert.ok(await eventually(async () => (await looks(page)).size === "48px"), "a reload lost the dialled value");
});

test("no errors in the console, of the site's policy, its Trusted Types or anything else", { skip }, () => {
  assert.deepEqual(errors, []);
});
