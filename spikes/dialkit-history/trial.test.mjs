// The trial, in a real headless Chromium: Talkman's history on the server, DialKit on the page showing and
// steering it. Nothing asks a model.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startServer } from "./server.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOTS = join(import.meta.dirname, "shots");
mkdirSync(SHOTS, { recursive: true });

let server;
let browser;
let page;
const errors = [];

before(async () => {
  server = await startServer();
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: server.url.replace(/\/$/, "") });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
});

after(async () => {
  await browser?.close();
  await server?.close();
});

const eventually = async (check, ms = 8000) => {
  const until = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 50));
  }
};
const store = (fn, ...args) => page.evaluate(([fn, args]) => window.DialKit.DialStore[fn](...args), [fn, args]);
const presets = async () => (await store("getPresets", "talkman:changes")).map((p) => ({ id: p.id, name: p.name }));
const active = () => store("getActivePresetId", "talkman:changes");
/** The versions DialKit draws in the Changes panel's strip, as their labels. */
const drawn = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('.dialkit-versions[data-panel="talkman:changes"] .dialkit-version-thumb')].map((node) => ({
      key: node.dataset.version,
      label: node.querySelector(".dialkit-version-thumb-label")?.textContent,
      active: node.dataset.active === "true",
      picture: node.querySelector("img")?.getAttribute("src") ?? null,
    })),
  );
const state = () => fetch(`${server.url}state`).then((r) => r.json());
const settled = () => page.evaluate(() => window.ready());
const title = () => page.evaluate(() => document.querySelector(".card .title")?.textContent);
const action = (label) => page.locator(".dialkit-root button", { hasText: new RegExp(`^${label}$`) });

test("with no panel registered, DialKit's root draws nothing at all", async () => {
  await page.goto(`${server.url}?panels=none`);
  await page.waitForTimeout(800);
  const root = await page.evaluate(() => {
    const node = document.querySelector(".dialkit-root");
    return { there: Boolean(node), display: node && getComputedStyle(node).display, box: node?.getBoundingClientRect().width };
  });
  assert.deepEqual(root, { there: true, display: "none", box: 0 });
  await page.screenshot({ path: join(SHOTS, "empty.png") });
});

test("Changes panel with no change yet: only the base version, named 'Before any change'", async () => {
  await page.goto(server.url);
  await page.waitForFunction(() => document.querySelector(".card"));
  await settled();
  assert.deepEqual(await presets(), []);
  assert.equal(await active(), null);
  assert.equal(await store("getBaseName", "talkman:changes"), "Before any change");
  assert.deepEqual((await drawn()).map((v) => v.label), ["Before any change"]);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(SHOTS, "empty-changes.png") });
});

test("three agent changes are three versions, in the store and drawn, the last one selected", async () => {
  for (const n of [1, 2, 3]) {
    await page.click(`[data-change="${n}"]`);
    assert.ok(await eventually(async () => (await state()).at === n));
    await eventually(async () => (await presets()).length === n);
  }
  await settled();
  const names = (await presets()).map((p) => p.name);
  assert.deepEqual(names, ["change the title to Spring sale", "add a button that says Buy now", "make the card background dark"]);
  assert.equal(await active(), (await presets())[2].id);
  const strip = await drawn();
  assert.deepEqual(strip.map((v) => v.label), ["Before any change", ...names]);
  assert.deepEqual(strip.map((v) => v.active), [false, false, false, true]);
  assert.equal(await title(), "Spring sale");
  // DialKit takes a picture of the whole page (not of the panel) when a version has stayed selected for
  // 0.9 s. These changes came quicker than that, so only the base and the last one get a picture: the
  // versions in between stay blank until someone selects them and stays there.
  assert.ok(await eventually(async () => (await drawn()).filter((v) => v.picture).length === 2));
  await page.waitForTimeout(1500);
  const strip2 = await drawn();
  assert.deepEqual(strip2.map((v) => Boolean(v.picture)), [true, false, false, true]);
  assert.notEqual(strip2[0].picture, strip2[3].picture, "the pictures should differ, since the page differs");
  for (const [k, v] of strip2.entries()) if (v.picture) writeFileSync(join(SHOTS, `thumb-${k}.webp`), Buffer.from(v.picture.split(",")[1], "base64"));
  await page.screenshot({ path: join(SHOTS, "three-changes.png") });
});

test("selecting an earlier version through the store moves the files", async () => {
  const [first] = await presets();
  await store("loadPreset", "talkman:changes", first.id);
  assert.ok(await eventually(async () => (await state()).at === 1), "history did not go to step 1");
  assert.match(server.read("card.html"), /Spring sale/);
  assert.doesNotMatch(server.read("card.html"), /Buy now/);
  assert.doesNotMatch(server.read("card.css"), /background: #1f2328/);
  await eventually(async () => !(await title()) || (await page.evaluate(() => !document.querySelector(".buy"))));
});

test("clicking the base thumbnail in DialKit's own strip takes every change back", async () => {
  await page.click('.dialkit-versions[data-panel="talkman:changes"] .dialkit-version-thumb[data-version="base"] .dialkit-version-thumb-frame');
  assert.ok(await eventually(async () => (await state()).at === 0), "history did not go to step 0");
  assert.match(server.read("card.html"), /Autumn sale/);
  assert.ok(await eventually(async () => (await title()) === "Autumn sale"));
  assert.equal(await active(), null);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, "went-back.png") });
});

test("clicking a later thumbnail puts the changes forward again", async () => {
  const third = (await presets())[2];
  // The strip scrolls; the third version may be out of sight, so it is brought in first.
  const thumb = page.locator(`.dialkit-version-thumb[data-version="${third.id}"] .dialkit-version-thumb-frame`);
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  assert.ok(await eventually(async () => (await state()).at === 3), "history did not go to step 3");
  assert.match(server.read("card.css"), /background: #1f2328/);
  assert.equal(await active(), third.id);
});

test("the Undo and Redo buttons in the panel move history and the selected version with it", async () => {
  const ids = (await presets()).map((p) => p.id);
  await action("Undo").click();
  assert.ok(await eventually(async () => (await state()).at === 2));
  assert.ok(await eventually(async () => (await active()) === ids[1]), "the selected version did not follow undo");
  await action("Undo").click();
  assert.ok(await eventually(async () => (await active()) === ids[0]));
  assert.doesNotMatch(server.read("card.html"), /Buy now/);
  await action("Redo").click();
  assert.ok(await eventually(async () => (await state()).at === 2));
  assert.ok(await eventually(async () => (await active()) === ids[1]));
  assert.match(server.read("card.html"), /Buy now/);
  await settled();
  // Nothing went back and forth on its own: history stays where the buttons left it.
  await page.waitForTimeout(500);
  assert.equal((await state()).at, 2);
});

test("a new change after going back removes the versions that were cut off", async () => {
  const before = await presets();
  await action("Undo").click(); // at 1
  assert.ok(await eventually(async () => (await state()).at === 1));
  await page.click('[data-change="4"]');
  assert.ok(await eventually(async () => (await presets()).length === 2), `versions: ${JSON.stringify(await presets())}`);
  const after = await presets();
  assert.equal(after[0].id, before[0].id);
  assert.equal(after[1].name, "make the words a bit bigger");
  assert.equal(await active(), after[1].id);
  assert.deepEqual((await drawn()).map((v) => v.label), ["Before any change", "change the title to Spring sale", "make the words a bit bigger"]);
  const now = await state();
  assert.deepEqual([now.at, now.canRedo, now.steps.length], [2, false, 2]);
  assert.match(server.read("card.css"), /font-size: 18px/);
  assert.doesNotMatch(server.read("card.html"), /Buy now/);
});

test("moving the Card radius dial changes the card", async () => {
  const radius = () => page.evaluate(() => getComputedStyle(document.querySelector(".card")).borderTopLeftRadius);
  assert.equal(await radius(), "8px");
  const slider = page.locator('.dialkit-root .dialkit-slider-wrapper', { hasText: "Radius" }).first();
  const box = await slider.boundingBox();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  const value = await page.evaluate(() => window.DialKit.DialStore.getValues("talkman:card").radius);
  assert.ok(value > 8, `the radius dial did not move: ${value}`);
  assert.ok(await eventually(async () => (await radius()) === `${value}px`), `card radius ${await radius()}, dial ${value}`);
});

test("Copy handoff gives the words asked, a diff of each file, and the dial values", async () => {
  await action("Copy handoff").click();
  await page.waitForFunction(() => document.getElementById("handoff").textContent.length > 0);
  const text = await page.evaluate(() => document.getElementById("handoff").textContent);
  assert.match(text, /1\. Asked: "change the title to Spring sale"/);
  assert.match(text, /2\. Asked: "make the words a bit bigger"/);
  assert.doesNotMatch(text, /Buy now/, "a cut-off change must not be in the handoff");
  assert.match(text, /-\s+<h2 class="title">Autumn sale<\/h2>/);
  assert.match(text, /\+\s+<h2 class="title">Spring sale<\/h2>/);
  assert.match(text, /\+ \.words \{ margin: 0; font-size: 18px;/);
  assert.match(text, /Dial values \("Card"\): \{"radius":\d+,"accent":"#8250df"\}/);
  assert.equal(await page.evaluate(() => window.copied), true);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  await page.screenshot({ path: join(SHOTS, "handoff.png") });
  console.log(`--- handoff ---\n${text}`);
});

test("DialKit's 'All versions' grid opens and lists our versions", async () => {
  await page.evaluate(() => (document.getElementById("handoff").textContent = ""));
  await page.click('.dialkit-versions[data-panel="talkman:changes"] .dialkit-versions-button[data-icon]');
  await page.waitForSelector(".dialkit-version-overlay");
  await page.waitForTimeout(800);
  const cards = await page.evaluate(() => [...document.querySelectorAll(".dialkit-version-overlay [aria-label]")].map((n) => n.getAttribute("aria-label")));
  assert.ok(cards.includes("make the words a bit bigger"), JSON.stringify(cards));
  await page.screenshot({ path: join(SHOTS, "versions-open.png") });
  await page.keyboard.press("Escape");
});

test("DialKit's own '+' (New version) in the Changes panel makes a version that stands for no step", async () => {
  const before = (await state()).at;
  await page.click('.dialkit-versions[data-panel="talkman:changes"] .dialkit-versions-button[data-primary]');
  assert.ok(await eventually(async () => (await presets()).length === 3));
  await page.waitForTimeout(1500); // DialKit's "appshot" flies a picture of the page into the new slot
  // DialKit selects the stray version; the page ignores it, so the files stay where they were.
  assert.equal((await state()).at, before);
  assert.equal(await active(), (await presets())[2].id);
  // Undo puts the selection back on a real step; the stray version stays in the strip.
  await action("Undo").click();
  assert.ok(await eventually(async () => (await state()).at === before - 1));
  assert.ok(await eventually(async () => (await active()) === (await presets())[0].id));
  assert.equal((await presets()).length, 3);
  await action("Redo").click();
  assert.ok(await eventually(async () => (await active()) === (await presets())[1].id));
});

test("DialKit's own delete (x) on a step's version leaves the step in history but loses its version", async () => {
  const [first] = await presets();
  const node = page.locator(`.dialkit-version-thumb[data-version="${first.id}"]`);
  await node.hover();
  await node.locator(".dialkit-version-thumb-delete").click();
  assert.ok(await eventually(async () => !(await presets()).some((p) => p.id === first.id)));
  assert.equal((await state()).steps.length, 2, "history still has both steps");
  // Going to step 1 now has no version to select: the page asks DialKit to load a preset that is gone.
  await action("Undo").click();
  assert.ok(await eventually(async () => (await state()).at === 1));
  await settled();
  // loadPreset of a deleted id does nothing: DialKit still shows step 2's version selected while the files
  // are at step 1. The real thing would have to make the version again, or not let it be deleted.
  const step2 = (await presets()).find((p) => p.name === "make the words a bit bigger");
  assert.equal(await active(), step2.id);
  await action("Redo").click();
  assert.ok(await eventually(async () => (await state()).at === 2));
});

test("the '+' and the delete (x) can be hidden for the Changes panel only, by CSS", async () => {
  await page.goto(`${server.url}?tidy=1`);
  await page.waitForFunction(() => document.querySelector(".card"));
  await settled();
  const shown = await page.evaluate(() => {
    const look = (selector) => [...document.querySelectorAll(selector)].map((n) => getComputedStyle(n).display);
    return {
      changesPlus: look('.dialkit-versions[data-panel="talkman:changes"] .dialkit-versions-button[data-primary]'),
      changesDelete: look('.dialkit-versions[data-panel="talkman:changes"] .dialkit-version-thumb-delete'),
      cardPlus: look('.dialkit-versions[data-panel="talkman:card"] .dialkit-versions-button[data-primary]'),
    };
  });
  assert.ok(shown.changesPlus.every((d) => d === "none") && shown.changesPlus.length === 1, JSON.stringify(shown));
  assert.ok(shown.changesDelete.length > 0 && shown.changesDelete.every((d) => d === "none"), JSON.stringify(shown));
  assert.notEqual(shown.cardPlus[0], "none");
});

test("DialKit's own Copy button can be hidden by CSS on its data-action attribute", async () => {
  await page.goto(`${server.url}?hidecopy=1`);
  await page.waitForFunction(() => document.querySelector(".card"));
  await settled();
  const copies = await page.evaluate(() =>
    [...document.querySelectorAll('.dialkit-root button.dialkit-action[data-action="copy"]')].map((b) => getComputedStyle(b).display),
  );
  assert.deepEqual(copies, ["none", "none"]);
  // After a reload the page builds the versions again from the server's history; DialKit kept none
  // (no persist), and every picture but the selected one's is gone.
  assert.deepEqual((await presets()).map((p) => p.name), ["change the title to Spring sale", "make the words a bit bigger"]);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(SHOTS, "copy-hidden.png") });
});

test("no errors on the page", () => {
  assert.deepEqual(errors, []);
});
