// Talkman for websites (TALKMAN_SITE=1), run through pi itself with the scripted stand-in: the model is told
// which page the designer is on, and edits that site's files. Without it nothing of this is there.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { start } from "./rpc.mjs";

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const SITE = "https://www.example.com/pricing";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/** pi started in a sites' folder of the test's own, in site mode unless `site` is false. */
async function sites(script, { site = true } = {}) {
  const port = await freePort();
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-sites-")));
  const pi = await start({ cwd: dir, script, env: { TALKMAN_PAGE_PORT: String(port), TALKMAN_SITES: dir, TALKMAN_SITE: site ? "1" : undefined } });
  open.push(async () => {
    await pi.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return { pi, dir, at: `http://127.0.0.1:${port}` };
}

const post = (url, body, origin = EXTENSION) => fetch(url, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) });
/** What the model was last asked, as it was given it. */
const asked = (pi) => {
  const users = pi.requests().at(-1).messages.filter((message) => message.role === "user");
  const content = users.at(-1).content;
  return typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n");
};

test("the model is told which page the designer is on, and in which folder its site's files are", async () => {
  const { pi, dir, at } = await sites([{ says: "bigger", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  // The notes for the model are where pi finds a project's notes.
  assert.match(readFileSync(join(dir, "AGENTS.md"), "utf8"), /changes\.json/);
  const answer = await post(`${at}/site`, { url: SITE, html: "<h1>Plans</h1>\n" });
  assert.equal(answer.status, 200);
  assert.equal(existsSync(join(dir, "www.example.com", "tweaks.css")), true);
  await pi.prompt("make the heading bigger");
  assert.equal(asked(pi), `Page: ${SITE} (its files are in www.example.com/)\nmake the heading bigger`);
  // With something pointed at, the page comes first.
  await pi.prompt("/point on");
  await fetch(`${at}/say`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify({ type: "pointed", tag: "h1", text: "Plans", select: "main h1" }) });
  await pi.prompt("bigger still");
  assert.equal(asked(pi), `Page: ${SITE} (its files are in www.example.com/)\nPointed at: <h1> "Plans" (selector: main h1)\nbigger still`);
});

test("a page of a site is sent its tweaks when the model writes them", async () => {
  const css = "h1 { color: red !important; }\n";
  const { pi, at } = await sites([{ says: "red", then: [{ calls: [{ name: "write", arguments: { path: "www.example.com/tweaks.css", content: css } }] }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, EXTENSION);
  open.push(async () => page.close());
  await post(`${at}/site`, { url: SITE });
  await pi.prompt("make it red");
  const until = Date.now() + 3000;
  while (!page.tweaks.some((one) => one.css === css) && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
  assert.ok(page.tweaks.some((one) => one.css === css), "the page was not sent the new stylesheet");
  // Taken back, the page is sent the stylesheet as it was.
  const before = page.tweaks.length;
  await pi.prompt("/undo");
  while (page.tweaks.length === before && Date.now() < until + 3000) await new Promise((done) => setTimeout(done, 20));
  assert.notEqual(page.tweaks.at(-1).css, css);
});

test("without TALKMAN_SITE, nothing of it is there: no extension is let in, no page of a site is taken, no page line", async () => {
  const { pi, dir, at } = await sites([{ says: "bigger", then: [{ text: "" }] }], { site: false });
  await pi.prompt("/talkman");
  assert.equal(existsSync(join(dir, "AGENTS.md")), false);
  assert.equal((await post(`${at}/site`, { url: SITE })).status, 403);
  assert.equal((await post(`${at}/site`, { url: SITE }, "http://localhost:3400")).status, 404);
  assert.equal((await fetch(`${at}/events`, { headers: { Origin: EXTENSION } })).status, 403);
  await pi.prompt("make the heading bigger");
  assert.equal(asked(pi), "make the heading bigger");
});
