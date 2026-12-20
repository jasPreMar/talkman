// Talkman for websites (TALKMAN_SITE=1), run through pi itself with the scripted stand-in: the model is told
// which page the designer is on, and edits that site's files. Without it nothing of this is there.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const SITE = "https://www.example.com/pricing";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/** pi started in a sites' folder of the test's own, in site mode unless `site` is false. `dir` is a folder made before. */
async function sites(script, { site = true, dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-sites-"))) } = {}) {
  const port = await freePort();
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
  assert.equal(asked(pi), `Page: ${SITE} (its files are in ${dir}/www.example.com/)\nmake the heading bigger`);
  // With something pointed at, the page comes first.
  await pi.prompt("/point on");
  await fetch(`${at}/say`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify({ type: "pointed", tag: "h1", text: "Plans", select: "main h1" }) });
  await pi.prompt("bigger still");
  assert.equal(asked(pi), `Page: ${SITE} (its files are in ${dir}/www.example.com/)\nPointed at: <h1> "Plans" (selector: main h1)\nbigger still`);
});

test("an edit outside the sites' folder is refused with where to make it, and the model, asked again, makes it there", async () => {
  // As a tab's folder is, inside a folder that still has a site's folder of the same name from before tabs.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "talkman-old-sites-")));
  open.push(async () => rmSync(root, { recursive: true, force: true }));
  const old = join(root, "www.example.com");
  mkdirSync(old, { recursive: true });
  writeFileSync(join(old, "tweaks.css"), "h1 { color: blue; }\n");
  const dir = join(root, "tabs", "tab0000001");
  mkdirSync(dir, { recursive: true });
  // A way out that only looks to be inside: a link in the sites' folder to the old one.
  symlinkSync(old, join(dir, "linked"));
  const fresh = "/* Styles put over every page of this site. */\n";
  const made = "h1 { font-size: 3em !important; }\n";
  const { pi, at } = await sites([{ says: "bigger", then: [
    { calls: [
      { name: "edit", arguments: { path: join(old, "tweaks.css"), edits: [{ oldText: "blue", newText: "red" }] } },
      { name: "write", arguments: { path: "linked/tweaks.css", content: made } },
      { name: "write", arguments: { path: "../../www.example.com/tweaks.css", content: made } },
    ] },
    { edit: { path: "www.example.com/tweaks.css", oldText: fresh, newText: made } },
    { text: "" },
  ] }], { dir });
  await pi.prompt("/talkman");
  await post(`${at}/site`, { url: SITE });
  const ran = await pi.prompt("make the heading bigger");
  // The old files are as they were.
  assert.equal(readFileSync(join(old, "tweaks.css"), "utf8"), "h1 { color: blue; }\n");
  // The model was told why, and where to make it, and made it there.
  const told = JSON.stringify(pi.requests()[1].messages.filter((message) => message.role === "tool"));
  assert.equal(told.match(/outside the site's folder/g)?.length, 3, told);
  assert.ok(told.includes(`${join(dir, "www.example.com")}/`), told);
  assert.equal(readFileSync(join(dir, "www.example.com", "tweaks.css"), "utf8"), made);
  // What was refused is no change, and the edit made in its place answers for it.
  assert.deepEqual(notices(ran.records), ["Changed www.example.com/tweaks.css."]);
});

test("an edit only refused says that nothing changed", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "talkman-old-sites-")));
  open.push(async () => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "tabs", "tab0000001");
  mkdirSync(dir, { recursive: true });
  const { pi, at } = await sites([{ says: "bigger", then: [{ write: { path: join(root, "www.example.com", "tweaks.css"), content: "h1 {}\n" } }, { text: "" }] }], { dir });
  await pi.prompt("/talkman");
  await post(`${at}/site`, { url: SITE });
  const ran = await pi.prompt("make the heading bigger");
  assert.equal(existsSync(join(root, "www.example.com")), false);
  assert.equal(notices(ran.records).length, 1);
  assert.match(notices(ran.records)[0], /^Nothing changed\./);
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
