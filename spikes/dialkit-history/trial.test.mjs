// The trial, in a real headless Chromium. One DialKit panel, "Talkman", for everything: no row per change;
// dial folders only when the stand-in dial agent adds them, accumulating; one Copy (Talkman's handoff), one
// version strip, one reset arrow (back to where the selected version started: files and dials). Talkman's own
// toolbar, from a real channel, undoes and redoes, and a dial move (one gesture) is a step of the same line
// as the agent changes. Nothing asks a model.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { startServer } from "./server.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const SHOTS = join(import.meta.dirname, "shots");
mkdirSync(SHOTS, { recursive: true });
const DIAL_DELAY = 500;

let server;
let browser;
let page;
const errors = [];
let START;

before(async () => {
  server = await startServer({ dialDelay: DIAL_DELAY });
  START = { html: server.read("card.html"), css: server.read("card.css") };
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
const STRIP = '.dialkit-versions[data-panel="talkman"]';
const drawn = () =>
  page.evaluate(
    (STRIP) => [...document.querySelectorAll(`${STRIP} .dialkit-version-thumb`)].map((node) => ({ key: node.dataset.version, label: node.querySelector(".dialkit-version-thumb-label")?.textContent, active: node.dataset.active === "true" })),
    STRIP,
  );
/** The folder titles DialKit draws in the panel: one per dial group. */
const folders = () => page.evaluate(() => [...document.querySelectorAll(".dialkit-root .dialkit-folder:not(.dialkit-folder-root) > .dialkit-folder-header .dialkit-folder-title")].map((n) => n.textContent));
/**
 * Anything of ours that is not a dial: DialKit action buttons (.dialkit-button), toggles (an Off/On switch is
 * a radio group), and any row shown at the panel's top level (the hidden row must not show).
 */
const ours = () =>
  page.evaluate(() => {
    const inner = document.querySelector(".dialkit-root .dialkit-folder-root > .dialkit-folder-content > .dialkit-folder-inner");
    const topRows = [...(inner?.children ?? [])].filter((node) => !node.matches(".dialkit-folder") && node.getClientRects().length > 0);
    return {
      buttons: document.querySelectorAll(".dialkit-root button.dialkit-button").length,
      toggles: document.querySelectorAll('.dialkit-root [role="radiogroup"], .dialkit-root .dialkit-segmented').length,
      topRows: topRows.length,
    };
  });
const NONE = { buttons: 0, toggles: 0, topRows: 0 };
const state = () => fetch(`${server.url}state`).then((r) => r.json());
const version = async (name) => (await state()).versions.find((v) => v.name === name);
const selected = async () => {
  const now = await state();
  return now.versions.find((v) => v.id === now.selected);
};
/** The dial values the server holds for a version: { "folder key": { key: value } }. */
const dialsOf = (v) => Object.fromEntries(v.dials.filter((g) => g.shown).map((g) => [title(g.key), g.values]));
/** The title DialKit makes from a folder key (its formatLabel): a space before each capital, the first made capital. */
const title = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim();
/** DialKit's live value of a dial, by folder title and key. */
const dial = async (folder, key) => {
  const v = await selected();
  const group = v.dials.find((g) => title(g.key) === folder);
  return (await live())[`${group.key}.${key}`];
};
const settled = async () => {
  await page.waitForTimeout(60);
  await page.evaluate(() => window.ready());
};
const live = () => page.evaluate(() => window.DialKit.DialStore.getValues("talkman"));
const thumb = (key) => page.locator(`${STRIP} .dialkit-version-thumb[data-version="${key}"] .dialkit-version-thumb-frame`);
const agent = async (n) => {
  await page.click(`[data-change="${n}"]`);
  await settled();
};
/** Waits for the dial agent's folder for a change, which comes a moment after it. */
const dialsFor = async (title) => {
  assert.ok(await eventually(async () => (await folders()).includes(title)), `no folder "${title}" came: ${JSON.stringify(await folders())}`);
  await settled();
};
const css = () => server.read("card.css");
const html = () => server.read("card.html");
const DARK = /background: var\(--dial-card-background/;
const BIG = /font-size: 18px/;
const ROUND = /border-radius: var\(--dial-card-radius/;
const SHADOW = /box-shadow/;
const reset = () => page.locator('.dialkit-root button[aria-label="Reset Talkman to original values"]');
const copy = () => page.locator('.dialkit-root button.dialkit-action[data-action="copy"]');
const card = (property) => page.evaluate((property) => getComputedStyle(document.querySelector(".card"))[property], property);
/** Types a colour into a DialKit colour dial's hex field, as he would. */
const setColour = async (label, hex) => {
  const field = page.locator(`.dialkit-root input[aria-label="${label} color value"]`);
  await field.click();
  await field.fill(hex);
  await field.press("Enter");
  await page.mouse.click(640, 700); // off the field
  await settled();
};
/** Clicks a DialKit slider at a point along it (DialKit jumps there). Returns the value it took. */
const setSlider = async (label, fraction) => {
  const slider = page.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`);
  const box = await slider.boundingBox();
  await page.mouse.click(box.x + box.width * fraction, box.y + box.height / 2);
  await page.mouse.move(640, 700);
  await settled();
  return Number(await slider.getAttribute("aria-valuenow"));
};
/** Puts the pointer near the bottom, where Talkman's toolbar shows. */
const showToolbar = async () => {
  await page.mouse.move(900, 785);
  await eventually(() => page.evaluate(() => getComputedStyle(document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar")).opacity === "1"), 3000);
};
const undoKey = async (redo = false) => {
  await page.mouse.click(640, 700); // the page, not a field
  await page.keyboard.press(redo ? "ControlOrMeta+Shift+z" : "ControlOrMeta+z");
};
const heard = (type) => server.heard.filter((said) => said.type === type).length;
/**
 * Drags a DialKit slider for real: pressed at one point, moved in many small steps, let go at another. With
 * `rest`, it stops halfway for that long, still held, as a hand does to look.
 */
const drag = async (label, from, to, moves = 24, rest = 0) => {
  const slider = page.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`);
  const box = await slider.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * from, y);
  await page.mouse.down();
  for (let k = 1; k <= moves; k++) {
    await page.mouse.move(box.x + box.width * (from + ((to - from) * k) / moves), y);
    if (rest && k === Math.floor(moves / 2)) await page.waitForTimeout(rest);
  }
  await page.mouse.up();
  await page.mouse.move(640, 700);
  await settled();
  return Number(await slider.getAttribute("aria-valuenow"));
};
const sliderAt = async (label) => Number(await page.locator(`.dialkit-root [role="slider"][aria-label="${label}"]`).getAttribute("aria-valuenow"));
/** The kinds of the steps in a version's line, and how many of them are in effect. */
const line = (v) => ({ kinds: v.steps.map((s) => s.kind), at: v.at });
/** What Talkman's toolbar was last told (its light). */
const told = () => page.evaluate(() => window.__talkman.state.line);
const RGB = (hex) => `rgb(${[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(", ")})`;

test("as it starts: one panel titled Talkman with Copy and the version strip, no dials, the reset arrow drawn and greyed, the toolbar on the page", async () => {
  await page.goto(server.url);
  await page.waitForFunction(() => document.querySelector(".card"));
  await settled();
  assert.equal(await page.locator(".dialkit-root .dialkit-folder-title-root").textContent(), "Talkman");
  assert.equal(await page.locator(".dialkit-root .dialkit-folder-root").count(), 1, "one panel");
  assert.deepEqual((await drawn()).map((v) => v.label), ["V1"]);
  assert.equal(await copy().count(), 1);
  assert.equal(await copy().isDisabled(), false);
  assert.deepEqual(await folders(), []);
  assert.deepEqual(await ours(), NONE);
  // The hidden row makes DialKit draw its reset arrow from the start; nothing differs yet, so it is greyed.
  assert.equal(await reset().count(), 1);
  assert.equal(await reset().isDisabled(), true);
  assert.ok(await eventually(() => page.evaluate(() => Boolean(window.__talkman?.state))), "the toolbar never heard the channel");
  await showToolbar();
  const bar = await page.evaluate(() => document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar").getBoundingClientRect().width > 0);
  assert.equal(bar, true);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(SHOTS, "start.png") });
});

test("a change with no dials adds nothing to the panel, but the reset arrow comes alive (only Talkman changed)", async () => {
  await agent(1);
  await page.waitForTimeout(DIAL_DELAY * 2);
  await settled();
  assert.match(html(), /Spring sale/);
  assert.deepEqual(await folders(), []);
  assert.deepEqual(await ours(), NONE);
  assert.equal(await reset().isDisabled(), false);
  assert.equal((await drawn()).length, 1, "a change never makes a version");
});

test("a change with dials: its folder comes a moment later, named by the words, and its dial drives the card; a typed colour is one step", async () => {
  await page.click('[data-change="3"]');
  assert.deepEqual(await folders(), [], "the dials come from the dial agent, a moment after the change, not with it");
  await dialsFor("Make the card background dark");
  assert.equal(await card("backgroundColor"), RGB("#1f2328"));
  await setColour("Background", "#0b3d91");
  assert.equal(await card("backgroundColor"), RGB("#0b3d91"));
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card background dark"].background === "#0b3d91"), "the server did not get the dial value");
  // The typed value, committed with Enter and then the field left: one step, after the two changes.
  assert.deepEqual(line(await version("V1")), { kinds: ["change", "change", "dials"], at: 3 });
  assert.equal(await told(), "Background #1f2328 → #0b3d91");
  assert.deepEqual(await ours(), NONE);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, "first-dials.png") });
});

test("dials accumulate across changes, each driving the card; each move is one step; the toolbar and the panel do not overlap", async () => {
  await agent(6);
  await dialsFor("Make the card corners rounder");
  await agent(4); // no dials
  await agent(2);
  await dialsFor("Add a button that says Buy now");
  assert.deepEqual(await folders(), ["Make the card background dark", "Make the card corners rounder", "Add a button that says Buy now"]);
  const radius = await drag("Radius", 0.3, 0.75);
  assert.equal(await card("borderRadius"), `${radius}px`);
  await setColour("Colour", "#1a7f37");
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".buy")).backgroundColor), RGB("#1a7f37"));
  // The select: DialKit's own dropdown. Opening it and choosing is one step.
  await page.locator(".dialkit-root .dialkit-select-trigger").click();
  await page.locator(".dialkit-select-dropdown").getByText("Square", { exact: true }).click();
  await settled();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".buy")).borderTopLeftRadius), "0px");
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Add a button that says Buy now"].shape === "square"));
  assert.equal(await told(), "Shape pill → square");
  assert.deepEqual(await ours(), NONE);
  // Changes and dial moves in one line, in the order they were made: one step for each.
  assert.deepEqual(line(await version("V1")), { kinds: ["change", "change", "dials", "change", "change", "change", "dials", "dials", "dials"], at: 9 });
  assert.equal(dialsOf(await version("V1"))["Make the card corners rounder"].radius, radius);
  await showToolbar();
  const apart = await page.evaluate(() => {
    const a = document.querySelector("talkman-overlay").shadowRoot.querySelector(".toolbar").getBoundingClientRect();
    const b = document.querySelector(".dialkit-panel").getBoundingClientRect();
    return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  });
  assert.equal(apart, true);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(SHOTS, "dials-accumulated.png") });
});

test("a real slider drag is ONE step, though DialKit told of dozens of values; Cmd/Ctrl+Z through the toolbar puts the dial, the card and the server back; redo sets it forward", async () => {
  const n = (await version("V1")).steps.length;
  const was = await sliderAt("Radius");
  await page.evaluate(() => {
    window.ticks = 0;
    window.DialKit.DialStore.subscribe("talkman", () => (window.ticks += 1));
  });
  // Something else has focus, as after a press of a button on the page: the slider takes it as it is pressed.
  await page.locator('[data-change="1"]').focus();
  // Held still halfway for longer than the settle after a key (SETTLE_MS in page.js): still one move.
  const now = await drag("Radius", 0.75, 0.15, 30, 800);
  assert.notEqual(now, was);
  const ticks = await page.evaluate(() => window.ticks);
  assert.ok(ticks >= 10, `DialKit told of only ${ticks} values during the drag`);
  const v = await version("V1");
  assert.equal(v.steps.length, n + 1, `one drag made ${v.steps.length - n} steps`);
  assert.deepEqual([v.steps.at(-1).kind, v.steps.at(-1).asked], ["dials", `Radius ${was} → ${now}`]);
  assert.equal(dialsOf(v)["Make the card corners rounder"].radius, now);
  assert.equal(await told(), `Radius ${was} → ${now}`);
  const undos = heard("undo");
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius === was), "the server's value did not go back");
  await settled();
  assert.equal(heard("undo"), undos + 1, "one undo, said once");
  assert.equal(await sliderAt("Radius"), was, "the dial did not go back");
  assert.equal(await dial("Make the card corners rounder", "radius"), was);
  assert.equal(await card("borderRadius"), `${was}px`, "the card did not go back");
  assert.equal(await told(), `Took back: Radius ${now} → ${was}`);
  assert.equal(await page.evaluate(() => window.__talkman.state.redo), true, "the toolbar is told a redo waits");
  assert.match(html(), /Buy now/, "the undo took back more than the move");
  await undoKey(true);
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius === now));
  await settled();
  assert.equal(await sliderAt("Radius"), now);
  assert.equal(await card("borderRadius"), `${now}px`);
  assert.equal(await told(), `Put back: Radius ${was} → ${now}`);
  assert.equal((await version("V1")).steps.length, n + 1);
});

test("arrow keys on a focused slider: a quick run of presses is one step; Cmd/Ctrl+Z pressed straight after a press waits for the move, then the toolbar takes it back", async () => {
  const slider = page.locator('.dialkit-root [role="slider"][aria-label="Radius"]');
  await slider.focus();
  const a = await sliderAt("Radius");
  const n = (await version("V1")).steps.length;
  // Tapped at a person's pace: a press, a pause of 150ms, a press, ...
  for (let k = 0; k < 3; k++) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(150);
  }
  await settled();
  assert.equal(await sliderAt("Radius"), a + 3);
  assert.equal((await version("V1")).steps.length, n + 1, "three quick presses are one move");
  assert.equal(await told(), `Radius ${a} → ${a + 3}`);
  // One more press, and the undo key at once, before the page could have sent it.
  const undos = heard("undo");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ControlOrMeta+z");
  assert.ok(await eventually(async () => heard("undo") === undos + 1), "the toolbar never said undo");
  await settled();
  const v = await version("V1");
  assert.deepEqual([v.steps.length, v.at], [n + 2, n + 1], "the press was not a step of its own, taken back");
  assert.equal(dialsOf(v)["Make the card corners rounder"].radius, a + 3);
  assert.equal(await sliderAt("Radius"), a + 3);
  assert.equal(heard("undo"), undos + 1, "the undo was said twice");
  await undoKey(true);
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius === a + 4));
  await settled();
  assert.equal(await card("borderRadius"), `${a + 4}px`);
});

test("DialKit's own Randomize dice and a folder's reset arrow: one step each, taken back whole", async () => {
  const BUY = "Add a button that says Buy now";
  const n = (await version("V1")).steps.length;
  await page.locator(".dialkit-root .dialkit-folder-title", { hasText: BUY }).hover();
  await page.locator(`.dialkit-root button[aria-label="Randomize ${BUY}"]`).click();
  await settled();
  const rolled = dialsOf(await version("V1"))[BUY];
  assert.notDeepEqual(rolled, { colour: "#1a7f37", shape: "square" }, "the dice moved nothing");
  assert.equal((await version("V1")).steps.length, n + 1, "the dice is one step");
  await undoKey();
  assert.ok(await eventually(async () => same(dialsOf(await version("V1"))[BUY], { colour: "#1a7f37", shape: "square" })), "the dice was not taken back whole");
  await settled();
  assert.equal(await dial(BUY, "colour"), "#1a7f37");
  await page.locator(".dialkit-root .dialkit-folder-title", { hasText: BUY }).hover();
  await page.locator(`.dialkit-root button[aria-label="Reset ${BUY} to original values"]`).click();
  await settled();
  assert.deepEqual(dialsOf(await version("V1"))[BUY], { colour: "#8250df", shape: "pill" });
  assert.equal((await version("V1")).steps.length, n + 1, "the folder's reset is one step (and dropped the dice's redo)");
  assert.equal(await told(), "Colour #1a7f37 → #8250df, Shape square → pill");
  await undoKey();
  assert.ok(await eventually(async () => same(dialsOf(await version("V1"))[BUY], { colour: "#1a7f37", shape: "square" })));
  await settled();
  assert.equal(await told(), "Took back: Colour #8250df → #1a7f37, Shape pill → square");
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test("change → dial move → change, undone in reverse and redone in order; a new step after an undo drops the redo; the More panel's Undo and Redo do the same", async () => {
  await agent(7);
  await dialsFor("Give the card a soft shadow");
  const blur = await drag("Blur", 0.4, 0.8);
  assert.notEqual(blur, 32);
  await agent(5);
  const n = (await version("V1")).steps.length;
  assert.deepEqual(line(await version("V1")).kinds.slice(-3), ["change", "dials", "change"]);
  await undoKey();
  assert.ok(await eventually(async () => !/Today only/.test(html())), "the last change was not taken first");
  await settled();
  assert.equal(await dial("Give the card a soft shadow", "blur"), blur, "the move went with the change");
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Give the card a soft shadow"].blur === 32), "the move was not taken next");
  await settled();
  assert.ok(SHADOW.test(css()), "the change before the move went with it");
  assert.equal(await sliderAt("Blur"), 32);
  await undoKey();
  assert.ok(await eventually(async () => !SHADOW.test(css())));
  await settled();
  assert.ok(!(await folders()).includes("Give the card a soft shadow"), "the change's folder stayed");
  // Redo, in order: the change with its folder (at the dial's first value), then the move, then the change.
  await undoKey(true);
  await dialsFor("Give the card a soft shadow");
  assert.ok(SHADOW.test(css()));
  assert.equal(await dial("Give the card a soft shadow", "blur"), 32);
  await undoKey(true);
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Give the card a soft shadow"].blur === blur));
  await settled();
  assert.equal(await sliderAt("Blur"), blur);
  assert.match(await page.evaluate(() => getComputedStyle(document.querySelector(".card")).boxShadow), new RegExp(` ${blur}px`));
  await undoKey(true);
  assert.ok(await eventually(async () => /Today only/.test(html())));
  await settled();
  assert.equal((await version("V1")).at, n);
  // Back three again, then a dial move: the redo is gone, the shadow and its dials with it.
  for (let k = 0; k < 3; k++) {
    const at = (await version("V1")).at;
    await undoKey();
    assert.ok(await eventually(async () => (await version("V1")).at === at - 1));
  }
  await settled();
  const radius = await setSlider("Radius", 0.6);
  const v = await version("V1");
  assert.equal(v.canRedo, false, "a dial move after an undo kept the redo");
  assert.deepEqual([v.steps.length, v.at, v.steps.at(-1).kind], [n - 2, n - 2, "dials"]);
  await undoKey(true);
  await page.waitForTimeout(300);
  await settled();
  assert.equal(await told(), "Nothing to redo.");
  assert.ok(!SHADOW.test(css()));
  assert.ok(!(await folders()).includes("Give the card a soft shadow"));
  // The toolbar's own Undo and Redo, in its More panel.
  await showToolbar();
  await page.locator("talkman-overlay").locator('[data-tool="more"]').click();
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="undo"]').click();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius !== radius));
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="redo"]').click();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius === radius));
  await settled();
  // A key on a focused slider and, at once, the More panel's Undo: the click waits for the move, then takes it back.
  const k = (await version("V1")).steps.length;
  await page.locator('.dialkit-root [role="slider"][aria-label="Radius"]').focus();
  await page.keyboard.press("ArrowRight");
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="undo"]').click();
  assert.ok(await eventually(async () => (await version("V1")).at === k), "the click's undo did not come");
  await settled();
  assert.deepEqual([(await version("V1")).steps.length, (await version("V1")).at], [k + 1, k], "the key's move was not a step of its own, taken back");
  assert.equal(await sliderAt("Radius"), radius);
  await page.locator("talkman-overlay").locator('.menu[data-menu="more"] [data-item="redo"]').click();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card corners rounder"].radius === radius + 1), `the redo did not come: ${await told()} ${JSON.stringify(line(await version("V1")))} ${heard("redo")}`);
  await page.mouse.click(640, 700);
  await settled();
  assert.equal(await sliderAt("Radius"), radius + 1);
  await showToolbar();
  await page.locator("talkman-overlay").locator('[data-tool="more"]').click();
  await page.keyboard.press("Period"); // closes the More panel
  await settled();
  assert.equal(await sliderAt("Radius"), radius + 1);
  assert.equal((await folders()).length, 3);
});

test("Cmd/Ctrl+Z in DialKit's colour text field is the field's own; the value it leaves, once committed, is one step that Talkman's undo takes back", async () => {
  await setColour("Background", "#123456");
  const was = heard("undo");
  const n = (await version("V1")).steps.length;
  assert.equal(await told(), "Background #0b3d91 → #123456");
  await page.locator('.dialkit-root input[aria-label="Background color value"]').click();
  await page.keyboard.press("ControlOrMeta+z");
  await page.waitForTimeout(300);
  assert.equal(heard("undo"), was, "an undo in a DialKit text field reached Talkman");
  assert.equal((await version("V1")).steps.length, n, "the field's own undo, not yet committed, was a step");
  await page.keyboard.press("Tab");
  await page.mouse.click(640, 700);
  await settled();
  // The field's own undo took its text back to before the colour was typed; leaving the field committed it:
  // one step, as if he had typed the old colour.
  assert.equal(await dial("Make the card background dark", "background"), "#0b3d91");
  const v = await version("V1");
  assert.equal(v.steps.length, n + 1);
  assert.equal(await told(), "Background #123456 → #0b3d91");
  // Talkman's undo, outside the field, takes that step back; once more, the typed colour too.
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card background dark"].background === "#123456"));
  await settled();
  assert.equal(heard("undo"), was + 1);
  assert.equal(await card("backgroundColor"), RGB("#123456"));
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Make the card background dark"].background === "#0b3d91"));
  await settled();
  assert.equal(await card("backgroundColor"), RGB("#0b3d91"));
});

let V1;
let V2;
test("DialKit's real '+': V2 selected with the same files and dials at the same values and an empty line; V1 exactly as left, its undo still works", async () => {
  // An edit made just before the press, which natively would go with the new version and not stay in V1.
  const radius = await setSlider("Radius", 0.4);
  // And a move in the same moment as the press, before the page has read it (set through DialStore, then
  // DialKit's real "+" button clicked in the same task): natively it would go only to the new version. DialKit's
  // "+" first takes a picture (async), so in practice the page has sent the move before the version is made.
  const shape = `${(await selected()).dials.find((g) => title(g.key) === "Add a button that says Buy now").key}.shape`;
  await page.evaluate(
    ([shape, STRIP]) => {
      window.DialKit.DialStore.updateValue("talkman", shape, "rounded");
      document.querySelector(`${STRIP} .dialkit-versions-button[data-primary]`).click();
    },
    [shape, STRIP],
  );
  assert.ok(await eventually(async () => (await state()).versions.length === 2), "the server was not told of the new version");
  await settled();
  const now = await state();
  [V1, V2] = now.versions;
  assert.equal(V2.name, "V2");
  assert.equal(now.selected, V2.id);
  assert.equal(dialsOf(V1)["Make the card corners rounder"].radius, radius, "V1 kept the edit made just before '+'");
  assert.equal(dialsOf(V1)["Add a button that says Buy now"].shape, "rounded", "V1 kept the move made at the press");
  assert.deepEqual(line(V1).kinds.slice(-2), ["dials", "dials"], "both were steps of V1's line");
  assert.equal(V1.at, V1.steps.length);
  assert.deepEqual(dialsOf(V2), dialsOf(V1), "V2 starts with the same dial values");
  assert.deepEqual([V2.at, V2.steps.length, V2.marks], [0, 0, 0], "V2 starts with an empty line");
  assert.deepEqual(await folders(), ["Make the card background dark", "Make the card corners rounder", "Add a button that says Buy now"]);
  assert.equal(await card("borderRadius"), `${radius}px`);
  // Its start is its defaults: nothing differs, so the reset arrow is greyed.
  assert.equal(await reset().isDisabled(), true);
  V1 = { files: { html: html(), css: css() }, dials: dialsOf(V1), at: V1.at, steps: V1.steps.length };
  await page.waitForTimeout(1500); // DialKit flies a picture of the page into the new slot
  assert.deepEqual((await drawn()).map((v) => [v.label, v.active]), [["V1", false], ["V2", true]]);
  await page.screenshot({ path: join(SHOTS, "saved-second-version.png") });

  // In V2: a dial moved and a change, then back to V1 by its real thumbnail.
  await setColour("Background", "#6e2b00");
  await agent(5);
  assert.deepEqual(line(await version("V2")), { kinds: ["dials", "change"], at: 2 });
  await thumb("base").click();
  assert.ok(await eventually(async () => (await state()).selected === "base"));
  await settled();
  assert.deepEqual({ html: html(), css: css() }, V1.files, "V1's files as left");
  assert.deepEqual(dialsOf(await version("V1")), V1.dials);
  for (const [folder, set] of Object.entries(V1.dials)) for (const [key, value] of Object.entries(set)) assert.deepEqual(await dial(folder, key), value, `${folder}.${key} in DialKit`);
  assert.equal(await card("backgroundColor"), RGB(V1.dials["Make the card background dark"].background));
  // V1's own undo: takes back its last step, the move made at the press.
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Add a button that says Buy now"].shape === "square"));
  await settled();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".buy")).borderTopLeftRadius), "0px");
  await undoKey(true);
  assert.ok(await eventually(async () => dialsOf(await version("V1"))["Add a button that says Buy now"].shape === "rounded"));
  await settled();
  // And back to V2: its files, dials and line.
  await thumb(V2.tag).click();
  assert.ok(await eventually(async () => (await state()).selected === V2.id));
  await settled();
  assert.match(html(), /Today only/);
  assert.equal(await card("backgroundColor"), RGB("#6e2b00"));
  assert.equal(await dial("Make the card background dark", "background"), "#6e2b00");
  assert.deepEqual(line(await version("V2")), { kinds: ["dials", "change"], at: 2 });
});

test("in V2, a dial moved and a change with dials made, then DialKit's real reset arrow: files and dials as V2 started; redo brings back every step, dial moves of carried dials too", async () => {
  const start = V1; // V2 started as V1 was left
  await agent(7);
  await dialsFor("Give the card a soft shadow");
  const blur = await setSlider("Blur", 0.9);
  const radius = await setSlider("Radius", 0.1);
  assert.equal(await reset().isDisabled(), false);
  await reset().click();
  assert.ok(await eventually(async () => html() === start.files.html && css() === start.files.css), "the files are not as V2 started");
  await settled();
  const v2 = await version("V2");
  assert.deepEqual(dialsOf(v2), start.dials, "the dials are not as V2 started");
  // The reset is no step of its own: a jump to the line's start, with every step waiting to be redone.
  assert.deepEqual([v2.at, v2.marks, v2.steps.length, v2.canRedo], [0, 0, 5, true]);
  assert.deepEqual(await folders(), ["Make the card background dark", "Make the card corners rounder", "Add a button that says Buy now"], "the shadow's dials went with its change");
  assert.equal(await card("backgroundColor"), RGB(start.dials["Make the card background dark"].background));
  assert.equal(await reset().isDisabled(), true);
  assert.equal(await told(), `Back to where "V2" started`);
  await page.screenshot({ path: join(SHOTS, "after-reset.png") });
  // Getting back: Talkman's redo, one step at a time, in the order they were made.
  const redone = async (at) => {
    await undoKey(true);
    assert.ok(await eventually(async () => (await version("V2")).at === at), `redo ${at} did not come`);
    await settled();
  };
  await redone(1);
  assert.equal(await dial("Make the card background dark", "background"), "#6e2b00", "the move of a carried dial was not got back");
  assert.equal(await card("backgroundColor"), RGB("#6e2b00"));
  await redone(2);
  assert.match(html(), /Today only/);
  await redone(3);
  await dialsFor("Give the card a soft shadow");
  assert.equal(await dial("Give the card a soft shadow", "blur"), 32);
  await redone(4);
  assert.equal(await dial("Give the card a soft shadow", "blur"), blur);
  await redone(5);
  assert.equal(await dial("Make the card corners rounder", "radius"), radius);
  assert.equal(await card("borderRadius"), `${radius}px`);
  assert.equal(await reset().isDisabled(), false);
});

test("the reset arrow with only Talkman file changes (no dial moved): the files go back to the version's start", async () => {
  await reset().click();
  assert.ok(await eventually(async () => html() === V1.files.html && css() === V1.files.css));
  await settled();
  assert.equal(await reset().isDisabled(), true);
  await agent(5); // a change with no dials: only the files differ from V2's start
  const v2 = await version("V2");
  assert.deepEqual(line(v2), { kinds: ["change"], at: 1 }, "the change after the reset dropped the redo");
  const moved = await live();
  assert.deepEqual(dialsOf(v2), V1.dials, "no dial moved");
  assert.equal(moved.talkmanChanges, v2.marks);
  assert.equal(await reset().isDisabled(), false, "only files changed, and the arrow is live");
  await reset().click();
  assert.ok(await eventually(async () => html() === V1.files.html && css() === V1.files.css), "the files did not go back");
  await settled();
  assert.deepEqual([(await version("V2")).at, await reset().isDisabled()], [0, true]);
});

test("'clear out the dials': the folders go, their values stay in the design; the reset arrow brings them back", async () => {
  const before = await card("backgroundColor");
  await page.click("#clear-dials");
  await settled();
  assert.deepEqual(await folders(), []);
  assert.equal(await card("backgroundColor"), before, "the cleared dials' values stay in the design");
  assert.equal(await copy().count(), 1, "Copy and the strip stay with no dials");
  assert.equal(await page.locator(STRIP).count(), 1);
  assert.equal(await reset().isDisabled(), false);
  await reset().click();
  assert.ok(await eventually(async () => (await folders()).length === 3), "the reset did not bring the dials back");
  await settled();
  assert.deepEqual(dialsOf(await version("V2")), V1.dials);
});

test("the 'All versions' grid; Escape there is taken by Talkman's toolbar, not DialKit (a fight, kept as found)", async () => {
  const ends = heard("end");
  await page.click(`${STRIP} .dialkit-versions-button[data-icon]`);
  await page.waitForSelector(".dialkit-version-overlay");
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, "versions-grid.png") });
  await page.keyboard.press("Escape");
  assert.ok(await eventually(async () => heard("end") === ends + 1), "Escape did not reach Talkman");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".dialkit-version-overlay").count(), 1, "DialKit's grid closed on Escape: the fight is gone, update the README");
  await page.click(".dialkit-version-overlay-close");
  await page.waitForSelector(".dialkit-version-overlay", { state: "detached" });
  await settled();
});

test("DialKit's real Copy writes Talkman's full handoff: version, words along the way, taken back, file diff, dial values by change (not each move)", async () => {
  await agent(5);
  await setColour("Background", "#3b0764");
  await agent(7);
  await dialsFor("Give the card a soft shadow");
  await undoKey();
  assert.ok(await eventually(async () => !SHADOW.test(css())));
  await settled();
  await copy().click();
  assert.ok(await eventually(() => page.evaluate(() => window.copied?.from === "talkman")), "the Copy was not swapped");
  const text = await page.evaluate(() => document.getElementById("handoff").textContent);
  console.log(`--- handoff ---\n${text}`);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  assert.match(text, /handoff for version "V2"/);
  assert.match(text, /In "V1":\n {4}1\. "change the title to Spring sale"\n {4}2\. "make the card background dark"\n {4}3\. "make the card corners rounder"\n {4}4\. "make the words a bit bigger"\n {4}5\. "add a button that says Buy now"\n/);
  assert.match(text, /In "V2" \(this version\):\n {4}6\. "change the kicker to Today only"\n\s+\(Taken back/);
  assert.match(text, /Taken back in "V2" and left out: "give the card a soft shadow"\.\)/);
  assert.match(text, /-\s+<h2 class="title">Autumn sale<\/h2>/);
  assert.match(text, /\+\s+<p class="kicker">Today only/);
  assert.doesNotMatch(text, /\+.*box-shadow/);
  assert.doesNotMatch(text, /→|dials\.json/, "the handoff lists the dial moves one by one, or the values file");
  assert.match(text, /"make the card background dark":\n {4}background: "#3b0764"\n/);
  assert.match(text, /"add a button that says Buy now":\n {4}colour: "#1a7f37"\n {4}shape: "rounded"\n/);
  assert.match(text, /"make the card corners rounder":\n {4}radius: \d+\n/);
  assert.doesNotMatch(text, /soft shadow":/, "a taken-back change's dials are not in the handoff");
  assert.doesNotMatch(text, /talkmanChanges/);
  await page.screenshot({ path: join(SHOTS, "handoff.png") });
  await page.evaluate(() => (document.getElementById("handoff").textContent = ""));
});

test("after a reload the versions, lines (with their dial moves), dials and values come back from the server, and undo walks the line", async () => {
  const before = await state();
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".card"));
  await settled();
  assert.deepEqual((await drawn()).map((v) => [v.label, v.active]), [["V1", false], ["V2", true]]);
  assert.deepEqual(await folders(), ["Make the card background dark", "Make the card corners rounder", "Add a button that says Buy now"]);
  assert.equal(await dial("Make the card background dark", "background"), "#3b0764");
  assert.equal(await card("backgroundColor"), RGB("#3b0764"));
  const now = await state();
  assert.deepEqual(now, before, "a reload changed what the server holds");
  assert.deepEqual(line(await version("V2")), { kinds: ["change", "dials", "change"], at: 2 });
  assert.deepEqual(await ours(), NONE);
  // The dial move is still a step: undo takes it back, redo puts it forward.
  await undoKey();
  assert.ok(await eventually(async () => dialsOf(await version("V2"))["Make the card background dark"].background === V1.dials["Make the card background dark"].background));
  await settled();
  assert.equal(await dial("Make the card background dark", "background"), V1.dials["Make the card background dark"].background);
  await undoKey(true);
  assert.ok(await eventually(async () => dialsOf(await version("V2"))["Make the card background dark"].background === "#3b0764"));
  await settled();
  assert.equal(await card("backgroundColor"), RGB("#3b0764"));
  await page.waitForTimeout(1500);
  await thumb("base").click();
  assert.ok(await eventually(async () => (await state()).selected === "base"));
  await settled();
  assert.equal(await dial("Make the card background dark", "background"), V1.dials["Make the card background dark"].background);
  await undoKey(true); // V2's redo is not V1's: V1 has none
  await page.waitForTimeout(300);
  assert.deepEqual([(await version("V1")).at, (await version("V1")).steps.length], [V1.at, V1.steps]);
});

test("no errors on the page", () => {
  assert.deepEqual(errors, []);
});
