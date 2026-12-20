// Talkman's extension on a page of a site that is not on this machine, end to end: a real Chromium with the
// extension loaded, a site served under another name with a strict Content Security Policy, and Talkman's
// hub for websites, which starts a pi for each tab with the scripted stand-in as its model.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { build } from "../build.mjs";
import { alive, eventually, hub, post, prepare, remove, tabs } from "../../pi-mode/test/hubs.mjs";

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
const TAB_SHOTS = "/tmp/talkman-tabs";

let server;
let sitePort;
let prepared;
let running;
let context;
let host;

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
  const css = `html[data-talkman-path="/"] h1.title { color: rgb(220, 38, 38) !important; }\n.lead { font-size: 30px; }\n`;
  const changes = JSON.stringify([
    { select: "p.lead", text: "New words" },
    { select: "ul.links", add: "<li>Three</li>", where: "last" },
    { select: ".banner", remove: true },
    { select: "h1", attrs: { title: "Hello" } },
  ]);
  const blue = `h1.title { color: rgb(37, 99, 235) !important; }\n`;
  const blueChanges = JSON.stringify([{ select: "p.lead", text: "Blue words" }]);
  prepared = await prepare([
    { says: "make it red", then: [{ calls: [{ name: "write", arguments: { path: `${host}/tweaks.css`, content: css } }, { name: "write", arguments: { path: `${host}/changes.json`, content: changes } }] }, { text: "" }] },
    { says: "make it blue", then: [{ calls: [{ name: "write", arguments: { path: `${host}/tweaks.css`, content: blue } }, { name: "write", arguments: { path: `${host}/changes.json`, content: blueChanges } }] }, { text: "" }] },
  ]);
  running = await hub(prepared);
  const extension = build({ out: join(prepared.root, "extension"), door: running.port });
  context = await chromium.launchPersistentContext(join(prepared.root, "profile"), {
    channel: "chromium",
    headless: true,
    deviceScaleFactor: 2,
    viewport: { width: 900, height: 600 },
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--host-resolver-rules=MAP site.test 127.0.0.1"],
  });
});

after(async () => {
  await context?.close();
  await running?.close();
  server?.close();
  if (prepared) await remove(prepared);
});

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
const BLUE = { h1: "rgb(37, 99, 235)", title: null, lead: "Blue words", size: "16px", items: ["One", "Two"], banner: true };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toolbar = (page) => eventually(() => page.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot?.childElementCount)));
/** What the stand-in was asked, one entry for each request. */
const requests = () => {
  const log = join(prepared.home, "requests.jsonl");
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
};

/** Opens the site in a new tab, and gives the page with the pi the hub started for it. */
async function opened(path = "/") {
  const before = new Set((await tabs(running.at)).map((one) => one.tab));
  const page = await context.newPage();
  await page.goto(`http://site.test:${sitePort}${path}`);
  assert.ok(await toolbar(page), "the toolbar was not drawn");
  const pi = await eventually(async () => (await tabs(running.at)).find((one) => !before.has(one.tab) && one.port));
  assert.ok(pi, "no pi was started for the tab");
  return { page, pi, at: `http://127.0.0.1:${pi.port}`, files: join(pi.folder, host) };
}

/** Asks a tab's pi something, as the line typed in the page's status panel does, and waits for the run to be over. */
async function ask(tab, text) {
  const from = requests().length;
  await post(`${tab.at}/say`, { type: "ask", text });
  // The edit, and what the model says after it.
  await eventually(() => requests().length >= from + 2);
  await new Promise((done) => setTimeout(done, 300));
}

test("on a site of the internet, Talkman's toolbar is there, the page is pictured, an ask changes it, a reload keeps it, and undo takes it back", { skip }, async () => {
  const tab = await opened();
  const { page } = tab;
  // On a site that has kept no place for it, the toolbar rests at the top in the middle: a site's own bars and buttons are more often at the bottom.
  assert.ok(await eventually(() => page.evaluate(() => document.querySelector("talkman-overlay")?.shadowRoot?.querySelector(".toolbar")?.dataset.place === "t")), "the toolbar was not at the top");
  // The More panel has its tools and Theme, and no DialKit switch yet: a site cannot have dials.
  assert.deepEqual(await page.evaluate(() => {
    const more = document.querySelector("talkman-overlay").shadowRoot.querySelector('.menu[data-menu="more"]');
    return [Boolean(more.querySelector('[data-item="theme"]')), Boolean(more.querySelector('[data-item="dials"]'))];
  }), [true, false]);
  // The page is pictured for the model, in its site's folder, in the tab's own folder.
  const pictured = join(tab.files, "page.html");
  assert.ok(await eventually(() => existsSync(pictured) && readFileSync(pictured, "utf8").includes("Welcome to the test site")), "the picture of the page was not written");
  const picture = readFileSync(pictured, "utf8");
  assert.doesNotMatch(picture, /talkman-overlay/);
  assert.match(picture, /^ *<h1 class="title">Welcome to the test site<\/h1>$/m);
  assert.deepEqual(await looks(page), PLAIN);

  await ask(tab, "make it red");
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the page did not change: ${JSON.stringify(await looks(page))}`);
  // The model was told the page and its site's folder, by its whole path in the tab's own folder.
  const asked = requests().find((request) => JSON.stringify(request.messages).includes("make it red"));
  assert.ok(JSON.stringify(asked.messages).includes(JSON.stringify(`Page: http://site.test:${sitePort}/ (its files are in ${tab.files}/)`).slice(1, -1)), JSON.stringify(asked.messages));

  mkdirSync(SHOTS, { recursive: true });
  // The toolbar shows while the pointer is near it.
  await page.mouse.move(450, 10);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SHOTS, "tweaked.png") });

  // After a reload the tweaks are put on again, by the same pi: a reload is the same tab.
  await page.reload();
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the tweaks were not put on again: ${JSON.stringify(await looks(page))}`);
  assert.ok(await eventually(() => readFileSync(pictured, "utf8").includes("New words")), "the picture is not of the tweaked page");
  assert.deepEqual((await tabs(running.at)).find((one) => one.tab === tab.pi.tab).pid, tab.pi.pid);

  await post(`${tab.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => same(await looks(page), PLAIN)), `undo did not take the change back: ${JSON.stringify(await looks(page))}`);
  await page.close();
});

test("on a site, Reset puts the page back as the site serves it after two asks, and one Undo brings both back", { skip }, async () => {
  const tab = await opened();
  const { page } = tab;
  assert.deepEqual(await looks(page), PLAIN);
  await ask(tab, "make it red");
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the first ask did not change the page: ${JSON.stringify(await looks(page))}`);
  await ask(tab, "make it blue");
  assert.ok(await eventually(async () => same(await looks(page), BLUE)), `the second ask did not change the page: ${JSON.stringify(await looks(page))}`);

  // The page's Reset, as the More panel's button says it.
  await post(`${tab.at}/say`, { type: "reset" });
  assert.ok(await eventually(async () => same(await looks(page), PLAIN)), `reset did not put the page back: ${JSON.stringify(await looks(page))}`);
  await page.reload();
  await toolbar(page);
  await page.waitForTimeout(500);
  assert.deepEqual(await looks(page), PLAIN, "a reload after the reset shows the site as it serves it");

  await post(`${tab.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => same(await looks(page), BLUE)), `undo did not bring the changes back: ${JSON.stringify(await looks(page))}`);
  // Under it, the first change is still a step of its own.
  await post(`${tab.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => same(await looks(page), TWEAKED)), `the next undo did not go back to the first change: ${JSON.stringify(await looks(page))}`);
  await page.close();
});

test("two tabs on the same site are two Talkmans: what is asked in one changes that tab alone, and closing one ends only its own", { skip }, async () => {
  const a = await opened();
  const b = await opened();
  assert.notEqual(a.pi.pid, b.pi.pid);
  assert.notEqual(a.pi.folder, b.pi.folder);
  assert.deepEqual(await looks(a.page), PLAIN);
  assert.deepEqual(await looks(b.page), PLAIN);
  const bBefore = readFileSync(join(b.files, "tweaks.css"), "utf8");

  await ask(a, "make it red");
  assert.ok(await eventually(async () => same(await looks(a.page), TWEAKED)), `A did not change: ${JSON.stringify(await looks(a.page))}`);
  assert.deepEqual(await looks(b.page), PLAIN);
  assert.equal(readFileSync(join(b.files, "tweaks.css"), "utf8"), bBefore);
  assert.equal(existsSync(join(b.files, "changes.json")) ? readFileSync(join(b.files, "changes.json"), "utf8").trim() : "[]", "[]");

  await ask(b, "make it blue");
  assert.ok(await eventually(async () => same(await looks(b.page), BLUE)), `B did not change: ${JSON.stringify(await looks(b.page))}`);
  assert.deepEqual(await looks(a.page), TWEAKED);

  // Side by side, each as its own Talkman made it.
  mkdirSync(TAB_SHOTS, { recursive: true });
  const shots = [];
  for (const [name, tab] of [["a", a], ["b", b]]) {
    await tab.page.bringToFront();
    await tab.page.mouse.move(450, 10);
    await tab.page.waitForTimeout(600);
    const path = join(TAB_SHOTS, `tab-${name}.png`);
    await tab.page.screenshot({ path });
    shots.push(readFileSync(path).toString("base64"));
  }
  const both = await context.newPage();
  await both.setViewportSize({ width: 1840, height: 660 });
  const html = `<!doctype html><body style="margin:0;background:#e5e7eb;display:flex;gap:20px;padding:20px">${shots.map((shot, i) => `<figure style="margin:0"><img style="width:890px;display:block;box-shadow:0 1px 4px #0003" src="data:image/png;base64,${shot}"><figcaption style="font:14px system-ui;margin-top:6px">Tab ${"AB"[i]}</figcaption></figure>`).join("")}</body>`;
  writeFileSync(join(TAB_SHOTS, "both.html"), html);
  await both.goto(`file://${join(TAB_SHOTS, "both.html")}`);
  await both.screenshot({ path: join(TAB_SHOTS, "side-by-side.png") });
  await both.close();
  rmSync(join(TAB_SHOTS, "both.html"));

  // Undo in A takes back A's change only.
  await post(`${a.at}/say`, { type: "undo" });
  assert.ok(await eventually(async () => same(await looks(a.page), PLAIN)), `undo did not take A's change back: ${JSON.stringify(await looks(a.page))}`);
  assert.deepEqual(await looks(b.page), BLUE);

  // A reload of each keeps its own.
  await a.page.reload();
  await b.page.reload();
  assert.ok(await toolbar(a.page));
  assert.ok(await eventually(async () => same(await looks(b.page), BLUE)), `B's reload lost its change: ${JSON.stringify(await looks(b.page))}`);
  await a.page.waitForTimeout(500);
  assert.deepEqual(await looks(a.page), PLAIN);

  // Closing A ends A's Talkman, and B's goes on.
  await a.page.close();
  assert.ok(await eventually(() => !alive(a.pi.pid)), "A's pi was not stopped when its tab was closed");
  assert.ok(alive(b.pi.pid));
  assert.deepEqual((await tabs(running.at)).map((one) => one.tab).includes(b.pi.tab), true);
  assert.ok(existsSync(a.files), "A's files were taken away");
  await b.page.close();
});

test("what is pointed at on a site is told with a selector that finds it and how it looks", { skip }, async () => {
  const { page, at } = await opened();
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
  const before = new Set((await tabs(running.at)).map((one) => one.tab));
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${sitePort}/`);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => Boolean(document.querySelector("talkman-overlay"))), false);
  assert.deepEqual((await tabs(running.at)).filter((one) => !before.has(one.tab)), []);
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
  await page.mouse.move(450, 10);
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
  await page.mouse.move(450, 10);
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
