// The channel in site mode, by itself: a browser's extension is let in, a page of any site says where it is,
// and every page listening is sent a site's tweaks. No pi, no model, no browser.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { Channel, type LineKind } from "../page.ts";
import { write } from "../running.ts";
import { listen } from "./listen.mjs";

/** What a browser gives as the origin of what an extension asks. */
const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const SITE = "https://www.example.com/pricing";

const open: Channel[] = [];
const made: string[] = [];
afterEach(() => {
  for (const channel of open.splice(0)) channel.close();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-site-page-")));
  made.push(dir);
  return dir;
}
async function eventually<T>(test: () => T, ms = 3000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 20));
  }
}

/** A channel on any free port: in site mode, with its sites' folder, unless `site` is false. */
async function channel({ site = true, running }: { site?: boolean; running?: { dir: string; cwd: string } } = {}) {
  const dir = folder();
  const logged: { kind: LineKind; text: string }[] = [];
  const made = new Channel({ heard: () => {}, pages: () => {} }, { ...(site ? { site: { dir } } : {}), ...(running ? { running } : {}) });
  open.push(made);
  const port = running ? await made.join(0) : await made.open(0);
  const log = made.log.bind(made);
  made.log = (kind: LineKind, text: string, more = {}) => {
    logged.push({ kind, text });
    log(kind, text, more);
  };
  return { made, dir, logged, port, at: `http://127.0.0.1:${port}` };
}

const post = (url: string, body: unknown, origin = EXTENSION) => fetch(url, { method: "POST", headers: { Origin: origin }, body: typeof body === "string" ? body : JSON.stringify(body) });

test("a channel not in site mode lets no extension in", async () => {
  const { at } = await channel({ site: false });
  assert.equal((await fetch(`${at}/events`, { headers: { Origin: EXTENSION } })).status, 403);
  assert.equal((await post(`${at}/site`, { url: SITE })).status, 403);
  // And with no records it knows of no pi in site mode.
  assert.deepEqual(await (await fetch(`${at}/mine?site=1`, { headers: { Origin: EXTENSION } })).json(), { port: null });
});

test("a channel in site mode lets an extension in, as a page of this machine is", async () => {
  const { at, port } = await channel();
  const asked = await fetch(`${at}/mine?site=1`, { headers: { Origin: EXTENSION } });
  assert.equal(asked.status, 200);
  assert.equal(asked.headers.get("access-control-allow-origin"), EXTENSION);
  assert.deepEqual(await asked.json(), { port });
  const page = await listen(`${at}/events`, EXTENSION);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  page.close();
  // A page from somewhere else is still not let in.
  assert.equal((await fetch(`${at}/mine?site=1`, { headers: { Origin: "https://www.example.com" } })).status, 403);
});

test("a pi in site mode says so in its record, and any channel sends an extension to the one started last", async () => {
  const records = join(folder(), "running");
  const plain = await channel({ site: false, running: { dir: records, cwd: "/work/app" } });
  assert.equal(JSON.parse(readFileSync(join(records, `${process.pid}.json`), "utf8")).site, undefined);
  // Two more pis, kept by other living processes' numbers.
  write(records, { pid: process.ppid, cwd: "/sites", port: 4100, started: 10, site: true });
  assert.deepEqual(await (await fetch(`${plain.at}/mine?site=1`, { headers: { Origin: EXTENSION } })).json(), { port: 4100 });
  const sited = await channel({ running: { dir: records, cwd: "/sites" } });
  assert.equal(JSON.parse(readFileSync(join(records, `${process.pid}.json`), "utf8")).site, true);
  for (const at of [plain.at, sited.at]) assert.deepEqual(await (await fetch(`${at}/mine?site=1`, { headers: { Origin: EXTENSION } })).json(), { port: sited.port });
});

test("a page of a site says where it is: its folder is made, its picture written, and every page is sent its tweaks", async () => {
  const { made, dir, at } = await channel();
  const page = await listen(`${at}/events`, EXTENSION);
  await page.next();
  const answer = await post(`${at}/site`, { url: SITE, html: "<h1>Plans</h1>\n" });
  assert.equal(answer.status, 200);
  assert.deepEqual(await answer.json(), { host: "www.example.com" });
  assert.equal(readFileSync(join(dir, "www.example.com", "page.html"), "utf8"), "<h1>Plans</h1>\n");
  assert.equal(existsSync(join(dir, "www.example.com", "tweaks.css")), true);
  assert.deepEqual(made.sitePage, { url: SITE, host: "www.example.com", folder: "www.example.com" });
  await eventually(() => page.tweaks.length);
  assert.deepEqual(page.tweaks[0], { host: "www.example.com", css: readFileSync(join(dir, "www.example.com", "tweaks.css"), "utf8"), changes: [], dials: [] });
  // Without a picture, the one there is kept.
  assert.equal((await post(`${at}/site`, { url: SITE })).status, 200);
  assert.equal(readFileSync(join(dir, "www.example.com", "page.html"), "utf8"), "<h1>Plans</h1>\n");
  page.close();
});

test("what is not a page of a site, and what is too long, is not taken", async () => {
  const { made, at } = await channel();
  assert.equal((await post(`${at}/site`, { url: "file:///etc/passwd" })).status, 400);
  assert.equal((await post(`${at}/site`, "not json")).status, 400);
  assert.equal((await post(`${at}/site`, { url: SITE, html: "x".repeat(3_500_000) })).status, 400);
  assert.equal(made.sitePage, null);
});

test("when a site's files are written, every page is sent its tweaks; changes that cannot be read are said once", async () => {
  const { dir, at, logged } = await channel();
  const page = await listen(`${at}/events`, EXTENSION);
  await page.next();
  await post(`${at}/site`, { url: SITE });
  await eventually(() => page.tweaks.length);
  await new Promise((done) => setTimeout(done, 100));
  writeFileSync(join(dir, "www.example.com", "tweaks.css"), "h1 { color: red; }");
  assert.ok(await eventually(() => page.tweaks.some((one: { css: string }) => one.css === "h1 { color: red; }")));
  writeFileSync(join(dir, "www.example.com", "changes.json"), "[{");
  assert.ok(await eventually(() => page.tweaks.some((one: { bad?: string }) => one.bad)));
  writeFileSync(join(dir, "www.example.com", "changes.json"), "[{");
  writeFileSync(join(dir, "www.example.com", "tweaks.css"), "h1 { color: blue; }");
  await eventually(() => page.tweaks.some((one: { css: string }) => one.css === "h1 { color: blue; }"));
  const troubles = logged.filter((one) => one.kind === "trouble");
  assert.equal(troubles.length, 1);
  assert.match(troubles[0].text, /www\.example\.com\/changes\.json cannot be read/);
  page.close();
});

test("dials that cannot be read are said once, and the page keeps the last dials that could be", async () => {
  const { dir, at, logged } = await channel();
  const page = await listen(`${at}/events`, EXTENSION);
  await page.next();
  await post(`${at}/site`, { url: SITE });
  await eventually(() => page.tweaks.length);
  const group = { id: "title", title: "Title", controls: { size: { type: "slider", var: "--tm-title-size", value: 40, min: 16, max: 96, unit: "px" } } };
  writeFileSync(join(dir, "www.example.com", "dials.json"), JSON.stringify([group]));
  assert.ok(await eventually(() => page.tweaks.some((one: { dials?: unknown[] }) => one.dials?.length === 1)));
  writeFileSync(join(dir, "www.example.com", "dials.json"), "[{");
  assert.ok(await eventually(() => page.tweaks.some((one: { dialsBad?: string }) => one.dialsBad)));
  assert.deepEqual(page.tweaks.at(-1)?.dials, [group]);
  writeFileSync(join(dir, "www.example.com", "tweaks.css"), "h1 { color: blue; }");
  await eventually(() => page.tweaks.some((one: { css: string }) => one.css === "h1 { color: blue; }"));
  const troubles = logged.filter((one) => one.kind === "trouble");
  assert.equal(troubles.length, 1);
  assert.match(troubles[0].text, /www\.example\.com\/dials\.json cannot be read/);
  page.close();
});
