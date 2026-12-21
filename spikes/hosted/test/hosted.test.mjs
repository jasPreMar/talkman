// Talkman on another machine, end to end: an app's development server, pi with no terminal and the scripted
// stand-in for a model, and the one address in front of them, all started by start.mjs; and a real browser that
// reaches them by a name that is not this machine's, as a cloud workspace's link is. What is asked is typed into
// the toolbar's own line. Run: node --test (in spikes/hosted)
//
// It works on a copy of the blank app in a folder of its own beside this file, with the blank app's packages
// linked in, and a development server of its own on port 3416. The copy is taken away afterwards.
//
// It needs pi, the blank app's packages and Playwright with a browser; where any is missing it is skipped.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { serve } from "../../../pi-mode/test/standin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const blank = join(here, "..", "..", "blank-app");
const START = join(here, "..", "start.mjs");
const DEV_PORT = 3416;
/** The name the browser reaches the one address by: not this machine's, as a workspace's link is not. */
const NAME = "preview.test";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const hasPi = (() => {
  try {
    execFileSync(process.env.PI_BIN || "pi", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const skip = !chromium ? "Playwright is not installed" : !hasPi ? "pi is not installed" : !existsSync(join(blank, "node_modules", "next")) ? "the blank app's packages are not installed" : false;

const PAGE = (words) => `"use client";

import { useState } from "react";

export default function Page() {
  const [count, setCount] = useState(0);
  return (
    <main style={{ padding: 40 }}>
      <h1 data-t="title">${words}</h1>
      <button data-t="count" onClick={() => setCount(count + 1)}>Pressed {count}</button>
    </main>
  );
}
`;
const LAYOUT = `export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head />
      <body>{children}</body>
    </html>
  );
}
`;
/** What the stand-in does when asked: one edit of the title, typed a few letters at a time as a model types. */
const SCRIPT = [{ says: "say goodbye", then: [{ edit: { path: "app/page.tsx", oldText: `<h1 data-t="title">Hello</h1>`, newText: `<h1 data-t="title">Goodbye</h1>` } }, { text: "Done." }] }];

let dir;
let home;
let model;
let started;
let out = "";
let address;
let browser;
let tab;
const troubles = [];

before(async () => {
  if (skip) return;
  for (const name of readdirSync(here)) if (name.startsWith(".app-")) rmSync(join(here, name), { recursive: true, force: true });
  dir = mkdtempSync(join(here, ".app-"));
  for (const name of ["package.json", "tsconfig.json"]) copyFileSync(join(blank, name), join(dir, name));
  symlinkSync(join(blank, "node_modules"), join(dir, "node_modules"), "dir");
  // Turbopack compiles only what is under its root, and the packages are the blank app's: the root holds both.
  writeFileSync(join(dir, "next.config.mjs"), `export default { turbopack: { root: ${JSON.stringify(join(here, "..", ".."))} } };\n`);
  mkdirSync(join(dir, "app"));
  writeFileSync(join(dir, "app", "layout.tsx"), LAYOUT);
  writeFileSync(join(dir, "app", "page.tsx"), PAGE("Hello"));
  // pi is given a settings folder of its own with only the stand-in in it, as the mode's tests give it.
  home = mkdtempSync(join(tmpdir(), "talkman-hosted-"));
  model = await serve(SCRIPT, { delay: 300, typing: 40 });
  writeFileSync(join(home, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: [{ id: "scripted" }] } } }));
  const env = { ...process.env, PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1", TALKMAN_RUNNING: join(home, "running"), TALKMAN_PAGE_PORT: "0", TALKMAN_VOICE_PORT: "0", NEXT_TELEMETRY_DISABLED: "1" };
  started = spawn(process.execPath, [START, "--dev", `${join(dir, "node_modules", ".bin", "next")} dev -p ${DEV_PORT}`, "--dev-port", String(DEV_PORT), "--port", "0", "--host", "127.0.0.1", "--provider", "standin", "--model", "scripted", "--no-session"], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
  started.stdout.on("data", (part) => (out += part));
  started.stderr.on("data", (part) => (out += part));
  for (let waited = 0; waited < 90_000 && !address && started.exitCode === null; waited += 250) {
    address = /Talkman is at (http:\/\/\S+)/.exec(out)?.[1];
    if (!address) await new Promise((done) => setTimeout(done, 250));
  }
  assert.ok(address, `start.mjs gave no address:\n${out}`);
  // The browser is given no proxy for the web: where one is set (as in a cloud container) it takes the hot
  // reload's open line there too, for a name that is not this machine's, and never reaches the one address.
  const direct = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy/i.test(name)));
  browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1`], env: direct });
  tab = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  tab.on("pageerror", (error) => troubles.push(`page error: ${error.message}`));
});

after(async () => {
  await browser?.close();
  if (started && started.exitCode === null) {
    started.kill("SIGINT");
    await new Promise((done) => started.once("exit", done));
  }
  await model?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  if (home) rmSync(home, { recursive: true, force: true });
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
  assert.fail(`${what}: not within ${within} ms (last: ${JSON.stringify(last)})\n${out.slice(-3000)}`);
}

test("a page reached by a name that is not this machine's has the toolbar, finds its pi, and what is typed into it is made and drawn without loading the page again", { skip, timeout: 180_000 }, async () => {
  const port = new URL(address).port;
  await tab.goto(`http://${NAME}:${port}/`);
  // The toolbar is drawn, and the page has found its pi.
  await until("the toolbar is drawn", () => tab.evaluate(() => Boolean(document.querySelector("talkman-overlay")?.shadowRoot?.querySelector(".toolbar"))));
  await until("the page found its pi", () => tab.evaluate(() => window.__talkman?.state !== null && window.__talkman?.state !== undefined));
  // What the page holds, which a fresh load would lose. A click before React has taken the page over does nothing.
  await until("the page answers a click", async () => {
    await tab.click('[data-t="count"]');
    return (await tab.textContent('[data-t="count"]')) !== "Pressed 0";
  });
  await tab.click('[data-t="count"]');
  await tab.evaluate(() => (window.__kept = true));
  assert.equal(await tab.textContent('[data-t="count"]'), "Pressed 2");

  // The panel is opened and what is wanted typed on its last line, as the designer would.
  const seen = [];
  await tab.exposeFunction("__seen", (what) => seen.push(what));
  await tab.evaluate(() => {
    const root = document.querySelector("talkman-overlay").shadowRoot;
    // What each outline says, and whether it lies over the title, looked at each time the page is drawn.
    const look = () => {
      const title = document.querySelector('[data-t="title"]')?.getBoundingClientRect();
      for (const mark of root.querySelectorAll(".mark:not(.out)")) {
        const box = mark.getBoundingClientRect();
        const over = title && box.left < title.right && box.right > title.left && box.top < title.bottom && box.bottom > title.top;
        window.__seen(`${getComputedStyle(mark, "::after").content}${over ? " over the title" : ""}`);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await tab.evaluate(() => window.__talkman.say("ask", { text: "say goodbye" }));
  await until("the file is changed", () => readFileSync(join(dir, "app", "page.tsx"), "utf8").includes("Goodbye"), 60_000);
  await until("the page shows the change", () => tab.evaluate(() => document.querySelector('[data-t="title"]')?.textContent === "Goodbye"), 30_000);
  // Drawn by the hot reload: the page was not loaded again, so what it held is still there.
  assert.equal(await tab.evaluate(() => window.__kept), true);
  assert.equal(await tab.textContent('[data-t="count"]'), "Pressed 2");
  // pi says it is done, and what the outline over the title said.
  await until("pi is done", () => tab.evaluate(() => window.__talkman.state?.working === false && /page\.tsx/.test(window.__talkman.state?.line ?? "")), 30_000);
  assert.equal(await tab.evaluate(() => window.__talkman.state.line), "Changed app/page.tsx.");
  // The outline lay over the title while it was changed, and said so. That it was changed is not looked for:
  // with the stand-in the run is over a few milliseconds after the edit, and the outline goes before the page
  // is looked at again, at an address of this machine's as much as here.
  const said = [...new Set(seen)];
  assert.ok(said.includes('"Changing…" over the title'), said.join(", "));
  assert.deepEqual(troubles, []);
});

test("with Inspect on, what is under the pointer has a box and is told to pi through the one address", { skip, timeout: 60_000 }, async () => {
  await tab.evaluate(() => window.__talkman.post("/tool", { tool: "inspect" }));
  await until("Inspect is on", () => tab.evaluate(() => window.__talkman.state?.pointing === true));
  const title = await tab.locator('[data-t="title"]').boundingBox();
  await tab.mouse.move(title.x + 5, title.y + 5);
  await tab.mouse.move(title.x + 10, title.y + 8);
  const label = await until("the box is drawn, with its label", () =>
    tab.evaluate(() => {
      const root = document.querySelector("talkman-overlay").shadowRoot;
      const box = root.querySelector(".point");
      return box && getComputedStyle(box).display !== "none" ? root.querySelector(".label").textContent.replace(/\s+/g, " ").trim() : null;
    }),
  );
  assert.match(label, /<h1>/);
  const pointed = await until("pi is told what is pointed at", async () => {
    const answer = await tab.evaluate(() => fetch(`${window.__talkmanDoor}/pointed`).then((one) => one.json()));
    return answer.line && /h1/i.test(answer.line) ? answer.line : null;
  });
  assert.match(pointed, /Goodbye/);
  // Where it was written is found too: through the app's own server, at the one address.
  assert.match(pointed, /page\.tsx/);
  await tab.evaluate(() => window.__talkman.post("/tool", { tool: "point" }));
});

test("the typed line in the toolbar's panel reaches pi through the one address", { skip, timeout: 60_000 }, async () => {
  // The panel's own line, typed into and sent with Enter.
  const before = readFileSync(join(dir, "app", "page.tsx"), "utf8");
  await tab.evaluate(() => {
    const area = document.querySelector("talkman-overlay").shadowRoot.querySelector("textarea.ask");
    area.value = "say hello again";
    area.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  // The stand-in says "ok" to anything it has no script for: the panel shows what was asked.
  await until("the panel shows what was asked", () => tab.evaluate(() => [...document.querySelector("talkman-overlay").shadowRoot.querySelectorAll(".panel .lines *")].some((line) => line.textContent.includes("say hello again"))), 30_000);
  assert.equal(readFileSync(join(dir, "app", "page.tsx"), "utf8"), before);
});
