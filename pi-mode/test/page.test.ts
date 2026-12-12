// The channel between pi and the page, by itself: no pi, no model, no browser.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { Channel } from "../page.ts";
import { listen } from "./listen.mjs";

const PAGE = "http://localhost:3400";

const open: Channel[] = [];
afterEach(() => {
  for (const channel of open.splice(0)) channel.close();
});

/** A channel on any free port, with what the page said and how many pages are listening. */
async function channel() {
  const heard: unknown[] = [];
  const pages: number[] = [];
  const made = new Channel({ heard: (said) => heard.push(said), pages: (count) => pages.push(count) });
  open.push(made);
  const port = await made.open(0);
  return { made, heard, pages, at: `http://127.0.0.1:${port}` };
}

test("the page's script is served, to be put in a page with one tag", async () => {
  const { at } = await channel();
  const script = await fetch(`${at}/pablo.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(await script.text(), /EventSource/);
});

test("a page that starts listening is told how things stand at once", async () => {
  const { made, at } = await channel();
  made.tell({ working: true, file: "src/page.jsx" });
  const page = await listen(`${at}/events`, PAGE);
  assert.deepEqual(await page.next(), { working: true, file: "src/page.jsx", line: null, at: null });
  page.close();
});

test("every page listening is told each change, whole", async () => {
  const { made, at } = await channel();
  const one = await listen(`${at}/events`, PAGE);
  const two = await listen(`${at}/events`, "http://127.0.0.1:5173");
  await one.next();
  await two.next();
  made.tell({ working: true });
  made.tell({ file: "src/button.jsx" });
  made.tell({ working: false, file: null, line: "Changed src/button.jsx." });
  for (const page of [one, two]) {
    assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null });
    assert.deepEqual(await page.next(), { working: true, file: "src/button.jsx", line: null, at: null });
    assert.deepEqual(await page.next(), { working: false, file: null, line: "Changed src/button.jsx.", at: null });
    page.close();
  }
});

test("telling what is already so tells nothing", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.tell({ working: false });
  made.tell({ working: true });
  assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null });
  page.close();
});

test("how many pages are listening is reported as they come and go", async () => {
  const { pages, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.deepEqual(pages, [1]);
  page.close();
  for (let tries = 0; tries < 50 && pages.length < 2; tries += 1) await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(pages, [1, 0]);
});

test("what a page says reaches pi", async () => {
  const { heard, at } = await channel();
  const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: PAGE, "Content-Type": "text/plain" }, body: JSON.stringify({ type: "hello", url: `${PAGE}/` }) });
  assert.equal(said.status, 200);
  assert.equal(said.headers.get("access-control-allow-origin"), PAGE);
  assert.deepEqual(heard, [{ type: "hello", url: `${PAGE}/` }]);
});

test("what a page says must be an object with a type", async () => {
  const { heard, at } = await channel();
  for (const body of ["not json", JSON.stringify("words"), JSON.stringify({ url: "x" }), "x".repeat(200_000)]) {
    const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: PAGE }, body });
    assert.equal(said.status, 400);
  }
  assert.deepEqual(heard, []);
});

test("a page that is not on this machine is told nothing and cannot speak", async () => {
  const { heard, at } = await channel();
  const elsewhere = "https://example.com";
  const events = await fetch(`${at}/events`, { headers: { Origin: elsewhere } });
  assert.equal(events.status, 403);
  const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: elsewhere }, body: JSON.stringify({ type: "hello" }) });
  assert.equal(said.status, 403);
  assert.deepEqual(heard, []);
});

test("a closed channel no longer answers, and can be opened again", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.close();
  await assert.rejects(fetch(`${at}/pablo.js`));
  const port = await made.open(0);
  assert.equal((await fetch(`http://127.0.0.1:${port}/pablo.js`)).status, 200);
});

test("a port something else has is said to be busy", async () => {
  const { at } = await channel();
  const second = new Channel({ heard: () => {}, pages: () => {} });
  open.push(second);
  await assert.rejects(second.open(Number(new URL(at).port)), { code: "EADDRINUSE" });
});

test("a page is told where in the file the edit is, and again when only that changes", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.tell({ working: true, file: "src/page.jsx", at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  assert.deepEqual(await page.next(), { working: true, file: "src/page.jsx", line: null, at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  made.tell({ at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  made.tell({ at: { path: "/app/src/page.jsx", lines: [[4, 6]], written: true } });
  assert.deepEqual(await page.next(), { working: true, file: "src/page.jsx", line: null, at: { path: "/app/src/page.jsx", lines: [[4, 6]], written: true } });
  page.close();
});

test("what finds an element's place in the code is served beside the page's script", async () => {
  const { at } = await channel();
  const script = await fetch(`${at}/element-source.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(await script.text(), /ElementSource/);
});
