// The dials on the real DialKit, on a real development server: Talkman's mount, a panel in the shape the side
// agent is told to write, the page layer following it and setting it, the bake, and what DialKit keeps of a
// panel once it is gone. Everything is Talkman's own code and DialKit's own; nothing is pretended.
//
// It works on a copy of the blank app made in a folder of its own beside this file, with the blank app's
// packages linked in, and a development server of its own on port 3417. The blank app itself, and anything
// running from it, is never touched. The copy is taken away afterwards.
//
// It needs the blank app's packages (`pnpm install` in spikes/blank-app, which brings DialKit) and Playwright
// with a browser; where either is missing it is skipped. No pi and no model.
//
//   cd spikes/dials && node --test
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bake, check, heard as heardFor } from "../../pi-mode/dials/bake.ts";
import { look, mountPath, mountText, MOUNT } from "../../pi-mode/dials/setup.ts";
import { Channel } from "../../pi-mode/page.ts";
import { History } from "../../pi-mode/steps.ts";

const here = dirname(fileURLToPath(import.meta.url));
const blank = join(here, "..", "blank-app");
const PORT = 3417;

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = !chromium
  ? "Playwright is not installed"
  : !existsSync(join(blank, "node_modules", "next"))
    ? "the blank app's packages are not installed"
    : !existsSync(join(blank, "node_modules", "dialkit", "package.json"))
      ? "DialKit is not installed in the blank app"
      : false;

/** The card as a request leaves it: plain code, its corner in a Tailwind class. */
const plain = ({ radius, tint, align, gap, words = "Words" }) => `export function Card() {
  return (
    <section data-t="card" className="rounded-[${radius}px]" style={{ background: "${tint}", opacity: 1, textAlign: "${align}", display: "grid", gap: ${gap}, padding: 16 }} data-pop={JSON.stringify({ type: "spring", visualDuration: 0.3, bounce: 0.2 })}>
      <p data-t="title">Card</p>
      <p data-t="words">${words}</p>
    </section>
  );
}
`;

/** The same card as the side agent is told to dial it: one call, each value read as NAME.key or NAME.folder.key. */
const dialled = ({ radius, tint, align, gap, words = "Words" }) => `"use client";
import { useDialKit } from "dialkit";

export function Card() {
  const card = useDialKit("Card", { radius: [${radius}, 0, 40], solid: true, tint: "${tint}", align: { type: "select", options: ["left", "center", "right"], default: "${align}" }, inner: { gap: [${gap}, 0, 32] }, pop: { type: "spring", visualDuration: 0.3, bounce: 0.2 } }, { id: "talkman:card" });
  return (
    <section data-t="card" style={{ borderRadius: card.radius, background: card.tint, opacity: card.solid ? 1 : 0.5, textAlign: card.align, display: "grid", gap: card.inner.gap, padding: 16 }} data-pop={JSON.stringify(card.pop)}>
      <p data-t="title">Card</p>
      <p data-t="words">${words}</p>
    </section>
  );
}
`;

const FIRST = { radius: 12, tint: "#ff5500", align: "left", gap: 8 };
const SECOND = { radius: 20, tint: "#118844", align: "center", gap: 4 };
const SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.2 };
/** What the store holds for a card dialled from these starting values: flat, by path. */
const starting = ({ radius, tint, align, gap }) => ({ radius, solid: true, tint, align, "inner.gap": gap, pop: SPRING });

/** The root layout as the app has it before it is set up: Talkman's page layer in its head, and nothing of DialKit. */
const LAYOUT = (port) => `import "./globals.css";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>{process.env.NODE_ENV === "development" && <script src="http://127.0.0.1:${port}/talkman.js" async />}</head>
      <body>{children}</body>
    </html>
  );
}
`;
const PAGE = `import { Card } from "./card";

export default function Page() {
  return (
    <main data-t="main" style={{ padding: 32, width: 400 }}>
      <Card />
    </main>
  );
}
`;

let dir;
let cardPath;
let layoutPath;
let channel;
let next;
let browser;
let tab;
let log = "";
/** What the page said to pi. */
const said = [];
/** What went wrong on the page: errors, and any word of hydration. */
const troubles = [];

before(async () => {
  if (skip) return;
  // A copy left by a run that was stopped is taken away first.
  for (const name of readdirSync(here)) if (name.startsWith(".app-")) rmSync(join(here, name), { recursive: true, force: true });
  dir = mkdtempSync(join(here, ".app-"));
  for (const name of ["package.json", "pnpm-lock.yaml", "tsconfig.json", "postcss.config.mjs"]) copyFileSync(join(blank, name), join(dir, name));
  symlinkSync(join(blank, "node_modules"), join(dir, "node_modules"), "dir");
  // Turbopack compiles only what is under its root, and the packages are the blank app's: the root holds both.
  writeFileSync(join(dir, "next.config.mjs"), `export default { turbopack: { root: ${JSON.stringify(join(here, ".."))} } };\n`);
  mkdirSync(join(dir, "app"));
  channel = new Channel({ heard: (one) => said.push(one), pages: () => {} });
  const port = await channel.open(0);
  layoutPath = join(dir, "app", "layout.tsx");
  cardPath = join(dir, "app", "card.tsx");
  writeFileSync(join(dir, "app", "globals.css"), `@import "tailwindcss";\n`);
  writeFileSync(layoutPath, LAYOUT(port));
  writeFileSync(join(dir, "app", "page.tsx"), PAGE);
  writeFileSync(cardPath, plain(FIRST));
  next = spawn(join(dir, "node_modules", ".bin", "next"), ["dev", "-p", String(PORT)], { cwd: dir, stdio: ["ignore", "pipe", "pipe"], detached: true });
  next.stdout.on("data", (part) => (log += part));
  next.stderr.on("data", (part) => (log += part));
  for (let waited = 0; waited < 60_000 && !/Ready/.test(log) && next.exitCode === null; waited += 250) await new Promise((done) => setTimeout(done, 250));
  assert.match(log, /Ready/, `the development server did not start:\n${log}`);
  browser = await chromium.launch();
  tab = await browser.newPage();
  tab.on("pageerror", (error) => troubles.push(`page error: ${error.message}`));
  tab.on("console", (message) => {
    if (message.type() === "error" || /hydrat/i.test(message.text())) troubles.push(`${message.type()}: ${message.text()}`);
  });
});

after(async () => {
  await browser?.close();
  channel?.close();
  try {
    if (next) process.kill(-next.pid);
  } catch {
    // Already gone.
  }
  if (next && next.exitCode === null) await new Promise((done) => next.once("exit", done));
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Waits until `test` gives something true, or says what it gave last. */
async function until(what, test, within = 20_000) {
  const end = Date.now() + within;
  let last;
  do {
    last = await test();
    if (last) return last;
    await new Promise((done) => setTimeout(done, 25));
  } while (Date.now() < end);
  assert.fail(`${what}: not within ${within} ms (last: ${JSON.stringify(last)})`);
}

/** The card as drawn: its corner, colour, opacity, alignment and gap. */
const drawn = () =>
  tab.evaluate(() => {
    const card = document.querySelector('[data-t="card"]');
    if (!card) return null;
    const style = getComputedStyle(card);
    return { radius: style.borderTopLeftRadius, background: style.backgroundColor, opacity: style.opacity, align: style.textAlign, gap: style.rowGap, pop: card.dataset.pop ?? null };
  });
/** What the store holds for the card, or null when it has no such panel. */
const stored = () => tab.evaluate(() => (window.__talkmanDials?.getPanel("talkman:card") ? window.__talkmanDials.getValues("talkman:card") : null));
/** The values pi was told for the card, in order. */
const toldCard = () => said.filter((one) => one.type === "dialValues" && one.values["talkman:card"]).map((one) => one.values["talkman:card"]);
const rgb = (hex) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
/** The radius slider of the real panel. */
const slider = () => tab.locator('.dialkit-slider[aria-label="Radius"]');

/** Drags the radius slider the way a person does, to a point along it, and gives the value it then shows. */
async function dragRadius(fraction) {
  const box = await slider().boundingBox();
  const now = Number(await slider().getAttribute("aria-valuenow"));
  const y = box.y + box.height / 2;
  await tab.mouse.move(box.x + box.width * (now / 40), y);
  await tab.mouse.down();
  for (let step = 1; step <= 8; step++) await tab.mouse.move(box.x + box.width * (now / 40 + ((fraction - now / 40) * step) / 8), y);
  await tab.mouse.up();
  return Number(await slider().getAttribute("aria-valuenow"));
}

test("a. look says the app can have dials; the mount, rendered from the root, puts DialKit's root on the page and its store on the window, with no error and no hydration warning", { skip, timeout: 120_000 }, async () => {
  const app = look(dir);
  assert.equal(app.ok, true, JSON.stringify(app));
  assert.deepEqual([app.dir, app.manager, app.missing, app.mount, app.rooted], [dir, "pnpm", [], null, false]);
  const path = mountPath(app);
  assert.equal(path, join(dir, "talkman-dials.tsx"));
  assert.equal(mountText(app), MOUNT);
  writeFileSync(path, mountText(app));
  assert.deepEqual([look(dir).mount, look(dir).rooted], [path, false]);
  // The one line the root rules ask for: the mount imported and rendered once, inside the body.
  writeFileSync(layoutPath, readFileSync(layoutPath, "utf8").replace(`import "./globals.css";`, `import "./globals.css";\nimport TalkmanDials from "../talkman-dials";`).replace("<body>{children}</body>", "<body>{children}<TalkmanDials /></body>"));
  assert.equal(look(dir).rooted, true);

  await tab.goto(`http://localhost:${PORT}/`, { waitUntil: "load" });
  await tab.waitForFunction(() => window.__talkman && window.__talkmanDials, null, { timeout: 30_000 });
  const store = await tab.evaluate(() => {
    const store = window.__talkmanDials;
    return { calls: ["getPanels", "getPanel", "getValues", "getDefaults", "updateValues", "resetValues", "subscribe", "subscribeGlobal"].filter((name) => typeof store[name] === "function"), panels: store.getPanels() };
  });
  assert.deepEqual(store, { calls: ["getPanels", "getPanel", "getValues", "getDefaults", "updateValues", "resetValues", "subscribe", "subscribeGlobal"], panels: [] });
  assert.equal(await tab.locator(".dialkit-root").count(), 1, "DialRoot is on the page");
  await tab.waitForTimeout(500);
  assert.deepEqual(troubles, []);
});

test("b. a panel written as the rules say passes the check, renders, and is told to pi soon after it appears, with every dial's starting value", { skip, timeout: 120_000 }, async () => {
  const checked = check(plain(FIRST), dialled(FIRST));
  assert.deepEqual(checked, { ok: true, dials: [{ id: "talkman:card", name: "card", title: "Card", paths: ["radius", "solid", "tint", "align", "inner.gap", "pop"] }], client: true });
  channel.tell({ dials: "on" });
  await tab.waitForFunction(() => window.__talkman.state?.dials === "on");
  said.length = 0;
  writeFileSync(cardPath, dialled(FIRST));
  await tab.locator('.dialkit-panel [aria-label="Card"]').waitFor({ timeout: 20_000 });
  const appeared = Date.now();
  // The card looks as it did before it was dialled.
  assert.deepEqual(await until("the card is drawn from the dials", async () => (await stored()) && (await drawn())), { radius: "12px", background: rgb(FIRST.tint), opacity: "1", align: "left", gap: "8px", pop: JSON.stringify(SPRING) });
  const told = await until("pi is told the panel", () => toldCard()[0]);
  assert.ok(Date.now() - appeared < 1500, `told ${Date.now() - appeared} ms after it appeared`);
  assert.deepEqual(told, starting(FIRST));
  assert.deepEqual(heardFor({ "talkman:card": told }, checked.dials), { "talkman:card": starting(FIRST) });
  assert.deepEqual(troubles, []);
});

test("c. a dial dragged on the real panel changes what is drawn, and pi is told the new value within a second", { skip, timeout: 60_000 }, async () => {
  said.length = 0;
  const value = await dragRadius(0.75);
  const moved = Date.now();
  assert.notEqual(value, FIRST.radius, "the slider moved");
  await until("the card is drawn with the new corner", async () => (await drawn()).radius === `${value}px`, 2000);
  const told = await until("pi is told the new value", () => toldCard().find((values) => values.radius === value), 1000);
  assert.ok(Date.now() - moved <= 1000, `told ${Date.now() - moved} ms after the move`);
  assert.deepEqual(told, { ...starting(FIRST), radius: value });
  assert.deepEqual(troubles, []);
});

test("d. values pi sets go into the store: the card is drawn with them and the panel shows them", { skip, timeout: 60_000 }, async () => {
  channel.tell({ dialSet: { "talkman:card": { radius: 6, tint: "#3366ff", "inner.gap": 20 } } });
  await until("the card is drawn with the values set", async () => {
    const now = await drawn();
    return now.radius === "6px" && now.background === rgb("#3366ff") && now.gap === "20px";
  }, 3000);
  assert.equal(await slider().getAttribute("aria-valuenow"), "6");
  assert.equal(await tab.locator('.dialkit-color-value[aria-label="Tint color value"]').inputValue(), "#3366ff");
  assert.deepEqual(await stored(), { ...starting(FIRST), radius: 6, tint: "#3366ff", "inner.gap": 20 });
  channel.tell({ dialSet: undefined });
  assert.deepEqual(troubles, []);
});

test("e. what was dialled is baked into plain code that draws the dialled look; with nothing moved, the step's own text comes back", { skip, timeout: 60_000 }, async () => {
  // What pi holds as the latest: what it was told, with what it set over it.
  const told = toldCard().at(-1);
  const latest = heardFor({ "talkman:card": { ...told, radius: 6, tint: "#3366ff", "inner.gap": 20 } }, check(plain(FIRST), dialled(FIRST)).dials);
  const baked = bake(plain(FIRST), dialled(FIRST), latest);
  assert.ok(baked, "the file bakes");
  assert.doesNotMatch(baked, /dialkit|useDialKit|use client/);
  writeFileSync(cardPath, baked);
  await until("the card is drawn from the baked file, with the panel gone", async () => {
    const now = await drawn();
    return now.radius === "6px" && now.background === rgb("#3366ff") && now.gap === "20px" && !(await tab.locator('.dialkit-panel [aria-label="Card"]').count());
  }, 20_000);
  assert.deepEqual(await drawn(), { radius: "6px", background: rgb("#3366ff"), opacity: "1", align: "left", gap: "20px", pop: JSON.stringify(SPRING) });
  assert.equal(await tab.evaluate(() => window.__talkmanDials.getPanels().length), 0);

  // Nothing moved: Talkman's history, here over the file held in memory, puts the step's text back byte for byte, the class and all.
  const files = new Map([["card", dialled(FIRST)]]);
  const history = new History({ read: (path) => files.get(path) ?? null, write: (path, text) => files.set(path, text), remove: (path) => files.delete(path) });
  history.touch("card", "");
  files.set("card", plain(FIRST));
  history.end();
  files.set("card", dialled(FIRST));
  history.setLayer({ files: [{ path: "card", plain: plain(FIRST), dialled: dialled(FIRST) }], first: { "talkman:card": starting(FIRST) }, latest: { "talkman:card": starting(FIRST) } });
  history.bakeLayer((plainText, now, values) => bake(plainText, now, values));
  assert.equal(files.get("card"), plain(FIRST));
  assert.deepEqual(troubles, []);
});

test("f. a new panel with the same id and other starting values starts at its own values, not what was dialled on the last one; and after a reload", { skip, timeout: 120_000 }, async () => {
  // As between two requests: a run starts and ends, and the side agent writes a new panel under the same id.
  channel.tell({ working: true });
  await tab.waitForFunction(() => window.__talkman.state?.working === true);
  channel.tell({ working: false });
  await tab.waitForFunction(() => window.__talkman.state?.working === false);
  assert.equal(check(plain(SECOND), dialled(SECOND)).ok, true);
  said.length = 0;
  writeFileSync(cardPath, dialled(SECOND));
  await tab.locator('.dialkit-panel [aria-label="Card"]').waitFor({ timeout: 20_000 });
  const want = { radius: "20px", background: rgb(SECOND.tint), opacity: "1", align: "center", gap: "4px", pop: JSON.stringify(SPRING) };
  const told = await until("pi is told the new panel", () => toldCard()[0], 3000);
  assert.deepEqual(told, starting(SECOND), "what pi is first told is the new panel's starting values");
  await tab.waitForTimeout(400);
  assert.deepEqual(await stored(), starting(SECOND));
  assert.deepEqual(await drawn(), want);
  assert.equal(await slider().getAttribute("aria-valuenow"), "20");
  assert.equal(toldCard().every((values) => values.radius === 20 && values.tint === SECOND.tint), true, JSON.stringify(toldCard()));

  // A full reload: the store starts again, and nothing kept by DialKit comes back.
  said.length = 0;
  await tab.reload({ waitUntil: "load" });
  await tab.waitForFunction(() => window.__talkman && window.__talkmanDials?.getPanel("talkman:card"), null, { timeout: 30_000 });
  await tab.waitForFunction(() => window.__talkman.state?.dials === "on");
  assert.deepEqual(await until("pi is told the panel again", () => toldCard()[0], 3000), starting(SECOND));
  assert.deepEqual(await stored(), starting(SECOND));
  assert.deepEqual(await until("the card is drawn", drawn), want);
  assert.deepEqual(troubles, []);
});

test("g. an edit elsewhere in the dialled file, swapped in while a dial has just been moved, keeps the moved value", { skip, timeout: 60_000 }, async () => {
  said.length = 0;
  const value = await dragRadius(0.25);
  assert.notEqual(value, SECOND.radius, "the slider moved");
  // At once, before the page layer has looked again: words elsewhere in the file change.
  writeFileSync(cardPath, dialled({ ...SECOND, words: "Other words" }));
  await tab.locator('[data-t="words"]', { hasText: "Other words" }).waitFor({ timeout: 20_000 });
  await tab.waitForTimeout(600);
  assert.equal((await stored()).radius, value);
  assert.equal((await drawn()).radius, `${value}px`);
  assert.equal(await slider().getAttribute("aria-valuenow"), String(value));
  assert.equal(toldCard().at(-1)?.radius, value, JSON.stringify(toldCard()));
  assert.equal(toldCard().some((values) => values.radius === SECOND.radius), false, "pi is never told the file's start again");
  assert.deepEqual(troubles, []);
});
