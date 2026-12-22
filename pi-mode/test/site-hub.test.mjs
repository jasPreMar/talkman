// Talkman's hub for websites (site/hub.ts): one pi for each tab of the browser, started when a tab that is
// in view asks for it, each in a folder of its own with its own session and its own tweaks, and stopped when
// the tab is closed, when no page has been heard from for a while, and when the hub ends.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { alive, eventually, EXTENSION, hub, hubProgram, mine, post, prepare, remove, tabs } from "./hubs.mjs";

const CSS = "h1 { color: red !important; }\n";
const SCRIPT = [{ says: "make it red", then: [{ write: { path: "www.example.com/tweaks.css", content: CSS } }, { text: "" }] }];

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/** A hub of the test's own, closed and taken away at the end. */
async function started(more = {}, script = SCRIPT) {
  const prepared = await prepare(script);
  const running = await hub(prepared, more);
  open.push(async () => {
    await running.close();
    await remove(prepared);
  });
  return { prepared, running };
}

test("a tab in view that asks is given a pi of its own, started for it, in a folder of its own", async () => {
  const { prepared, running } = await started();
  const port = await mine(running.at, "tabaaaa001");
  assert.equal(typeof port, "number");
  const [one] = await tabs(running.at);
  assert.equal(one.tab, "tabaaaa001");
  assert.equal(one.port, port);
  assert.equal(one.folder, join(prepared.sites, "tabs", "tabaaaa001"));
  assert.ok(alive(one.pid));
  // The notes for the model are in the tab's folder, where pi looks for a project's notes.
  assert.match(readFileSync(join(one.folder, "AGENTS.md"), "utf8"), /changes\.json/);
  // Its channel answers, as a pi in site mode does.
  const answer = await fetch(`http://127.0.0.1:${port}/mine?site=1`, { headers: { Origin: EXTENSION } });
  assert.equal((await answer.json()).port, port);
  assert.ok(running.lines.some((line) => /tabaaaa001/.test(line) && /started/.test(line)), running.lines.join("\n"));
});

test("the same tab asking again is given the same pi; asks at once share one start; another tab gets another", async () => {
  const { running } = await started();
  const [first, again] = await Promise.all([mine(running.at, "tabaaaa001"), mine(running.at, "tabaaaa001")]);
  assert.equal(first, again);
  assert.equal(await mine(running.at, "tabaaaa001"), first);
  assert.equal((await tabs(running.at)).length, 1);
  const other = await mine(running.at, "tabbbbb002");
  assert.notEqual(other, first);
  const listed = await tabs(running.at);
  assert.equal(listed.length, 2);
  const [a, b] = ["tabaaaa001", "tabbbbb002"].map((tab) => listed.find((one) => one.tab === tab));
  assert.notEqual(a.pid, b.pid);
  assert.notEqual(a.folder, b.folder);
});

test("an ask from one tab changes that tab's files only", async () => {
  const { running } = await started();
  const portA = await mine(running.at, "tabaaaa001");
  await mine(running.at, "tabbbbb002");
  const [a, b] = ["tabaaaa001", "tabbbbb002"].map((tab) => join(running.sites, "tabs", tab));
  await post(`http://127.0.0.1:${portA}/site`, { url: "https://www.example.com/" });
  await post(`http://127.0.0.1:${portA}/say`, { type: "ask", text: "make it red" });
  assert.ok(await eventually(() => existsSync(join(a, "www.example.com", "tweaks.css")) && readFileSync(join(a, "www.example.com", "tweaks.css"), "utf8") === CSS), "tab A's stylesheet was not written");
  assert.equal(existsSync(join(b, "www.example.com", "tweaks.css")), false);
});

test("a tab out of view never starts a pi, but is given the one it has", async () => {
  const { running } = await started();
  assert.equal(await mine(running.at, "tabaaaa001", false), null);
  assert.deepEqual(await tabs(running.at), []);
  const port = await mine(running.at, "tabaaaa001", true);
  assert.equal(await mine(running.at, "tabaaaa001", false), port);
});

test("a closed tab's pi is stopped, and its folder stays", async () => {
  const { running } = await started();
  await mine(running.at, "tabaaaa001");
  const [one] = await tabs(running.at);
  assert.equal((await post(`${running.at}/gone`, { tab: "tabaaaa001" })).status, 200);
  assert.ok(await eventually(() => !alive(one.pid)), "the pi is still there");
  assert.deepEqual(await tabs(running.at), []);
  assert.ok(existsSync(one.folder));
  assert.ok(running.lines.some((line) => /tabaaaa001/.test(line) && /ended/.test(line)), running.lines.join("\n"));
});

test("a pi that no page has been heard from for a while is stopped; one that is heard from is kept", async () => {
  const { running } = await started({ idle: 1500 });
  await mine(running.at, "tabaaaa001");
  await mine(running.at, "tabbbbb002");
  const [a, b] = ["tabaaaa001", "tabbbbb002"].map((tab) => running.tabs().find((one) => one.tab === tab));
  // Only B's page says it is there.
  const until = Date.now() + 3500;
  while (Date.now() < until) {
    await post(`${running.at}/here`, { tab: "tabbbbb002" });
    await new Promise((done) => setTimeout(done, 300));
  }
  assert.ok(await eventually(() => !alive(a.pid), 3000), "A's pi was not stopped");
  assert.ok(alive(b.pid), "B's pi was stopped though its page is there");
  assert.deepEqual((await tabs(running.at)).map((one) => one.tab), ["tabbbbb002"]);
});

test("past the most at once, starting another stops the one heard from longest ago", async () => {
  const { running } = await started({ most: 2 });
  await mine(running.at, "tabaaaa001");
  await mine(running.at, "tabbbbb002");
  await post(`${running.at}/here`, { tab: "tabaaaa001" });
  const b = running.tabs().find((one) => one.tab === "tabbbbb002");
  await mine(running.at, "tabccccc03");
  assert.ok(await eventually(() => !alive(b.pid)), "B's pi was not stopped");
  assert.deepEqual((await tabs(running.at)).map((one) => one.tab).sort(), ["tabaaaa001", "tabccccc03"]);
});

test("the hub lets in only this machine's pages and the extension, and lists its tabs only to this machine", async () => {
  const { running } = await started();
  const asked = await fetch(`${running.at}/mine?site=1&tab=tabaaaa001&visible=0`, { headers: { Origin: "https://www.example.com" } });
  assert.equal(asked.status, 403);
  // Asked under another name, as a page elsewhere could by pointing a name of its own at this machine.
  const elsewhere = await new Promise((done, fail) => request(`${running.at}/mine?site=1&tab=tabaaaa001&visible=0`, { headers: { Host: "evil.example.com", Origin: EXTENSION } }, (answer) => done(answer.statusCode)).on("error", fail).end());
  assert.equal(elsewhere, 403);
  const fromExtension = await fetch(`${running.at}/mine?site=1&tab=tabaaaa001&visible=0`, { headers: { Origin: EXTENSION } });
  assert.equal(fromExtension.headers.get("access-control-allow-origin"), EXTENSION);
  assert.equal((await fetch(`${running.at}/tabs`, { headers: { Origin: EXTENSION } })).status, 403);
  // A tab's name is a few letters and numbers, never a path.
  assert.equal((await fetch(`${running.at}/mine?site=1&tab=..%2F..&visible=1`, { headers: { Origin: EXTENSION } })).status, 400);
});

test("a hub that ends stops every tab's pi: none is left running", async () => {
  const prepared = await prepare(SCRIPT);
  open.push(() => remove(prepared));
  const running = await hubProgram(prepared);
  open.push(async () => running.child.kill("SIGKILL"));
  await mine(running.at, "tabaaaa001");
  await mine(running.at, "tabbbbb002");
  const pids = (await tabs(running.at)).map((one) => one.pid);
  assert.equal(pids.length, 2);
  running.child.kill("SIGTERM");
  await running.exited;
  assert.ok(await eventually(() => pids.every((pid) => !alive(pid)), 5000), "a tab's pi was left running");
  assert.match(running.out(), /tab/);
});

test("a hub started again carries a tab's session on: a change made before can still be taken back", async () => {
  const prepared = await prepare(SCRIPT);
  open.push(() => remove(prepared));
  const first = await hub(prepared);
  const port = await mine(first.at, "tabaaaa001");
  const folder = join(prepared.sites, "tabs", "tabaaaa001");
  const css = join(folder, "www.example.com", "tweaks.css");
  await post(`http://127.0.0.1:${port}/site`, { url: "https://www.example.com/" });
  const before = readFileSync(css, "utf8");
  await post(`http://127.0.0.1:${port}/say`, { type: "ask", text: "make it red" });
  assert.ok(await eventually(() => readFileSync(css, "utf8") === CSS), "the stylesheet was not written");
  // The run is over once the stand-in has been asked twice: the edit, and what it says after.
  await eventually(() => readFileSync(join(prepared.home, "requests.jsonl"), "utf8").trim().split("\n").length >= 2);
  await new Promise((done) => setTimeout(done, 300));
  await first.close();
  const sessions = () => readdirSync(join(prepared.home, "sessions"), { recursive: true }).filter((name) => String(name).endsWith(".jsonl"));
  assert.equal(sessions().length, 1);

  const second = await hub(prepared);
  open.push(() => second.close());
  const again = await mine(second.at, "tabaaaa001");
  await post(`http://127.0.0.1:${again}/site`, { url: "https://www.example.com/" });
  await post(`http://127.0.0.1:${again}/say`, { type: "undo" });
  assert.ok(await eventually(() => readFileSync(css, "utf8") === before), `undo did not take the change back: ${readFileSync(css, "utf8")}`);
  // The same session, carried on: no second one was begun.
  assert.equal(sessions().length, 1);
});

test("a tab's pi listens for a voice though no terminal is there: without a model to hear with, it says so", async () => {
  const { running } = await started();
  const port = await mine(running.at, "tabaaaa001");
  const [one] = running.tabs();
  assert.ok(await eventually(() => one.notices.some((notice) => /cannot hear yet/.test(notice))), `it did not say what it lacks: ${JSON.stringify(one.notices)}`);
  assert.ok(!one.notices.some((notice) => /not at a terminal/.test(notice)), JSON.stringify(one.notices));
  assert.equal(typeof port, "number");
});

test("the hub starts a tab's pi with its microphone off: it tries to hear only once its page asks", async () => {
  const prepared = await prepare(SCRIPT);
  const running = await hub(prepared, { env: { ...prepared.env, TALKMAN_VOICE_START: undefined } });
  open.push(async () => {
    await running.close();
    await remove(prepared);
  });
  const port = await mine(running.at, "tabaaaa001");
  // What a tab's pi has said, as the hub now lists it.
  const notices = () => running.tabs()[0].notices;
  await new Promise((done) => setTimeout(done, 1500));
  assert.ok(!notices().some((notice) => /cannot hear|Listening/.test(notice)), `it started listening: ${JSON.stringify(notices())}`);
  await post(`http://127.0.0.1:${port}/say`, { type: "voice" });
  assert.ok(await eventually(() => notices().some((notice) => /cannot hear yet/.test(notice))), `the page's microphone did not turn it on: ${JSON.stringify(notices())}`);
});

test("a hub that starts takes away Talkman's own notes left in the sites' folder from before tabs, and nothing else", async () => {
  const prepared = await prepare(SCRIPT);
  open.push(() => remove(prepared));
  // What a single pi in the sites' folder left there: its notes, as they began before and as they begin now, and a site's folder.
  mkdirSync(join(prepared.sites, "www.example.com"), { recursive: true });
  writeFileSync(join(prepared.sites, "www.example.com", "tweaks.css"), "h1 { color: blue; }\n");
  for (const first of ["# Talkman on a live website", readFileSync(new URL("../site/AGENTS.md", import.meta.url), "utf8").split("\n")[0]]) {
    writeFileSync(join(prepared.sites, "AGENTS.md"), `${first}\n\nThe designer is looking at a live website.\n`);
    const running = await hub(prepared);
    await running.close();
    assert.equal(existsSync(join(prepared.sites, "AGENTS.md")), false, `notes beginning "${first}" were left`);
  }
  assert.equal(readFileSync(join(prepared.sites, "www.example.com", "tweaks.css"), "utf8"), "h1 { color: blue; }\n");
});

test("a hub leaves notes in the sites' folder that are not Talkman's", async () => {
  const prepared = await prepare(SCRIPT);
  open.push(() => remove(prepared));
  mkdirSync(prepared.sites, { recursive: true });
  writeFileSync(join(prepared.sites, "AGENTS.md"), "# My own notes\n\nTalkman on a live website is mentioned here.\n");
  const running = await hub(prepared);
  await running.close();
  assert.equal(readFileSync(join(prepared.sites, "AGENTS.md"), "utf8"), "# My own notes\n\nTalkman on a live website is mentioned here.\n");
});
