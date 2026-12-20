// Talkman on any website: the folder each site's tweaks are kept in, read back, and watched.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { copyNotes, folderFor, inside, MOST_PICTURE, NOTES, NOTES_HEADINGS, removeOwnNotes, Sites, sitesDir } from "../site.ts";

const made: string[] = [];
const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-sites-")));
  made.push(dir);
  return dir;
}
/** Waits until something is so. */
async function eventually<T>(test: () => T, ms = 3000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const found = test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 20));
  }
}

test("a site's folder is named for its host, with its port when that is not the usual one", () => {
  assert.equal(folderFor("https://www.Example.com/pricing?a=1"), "www.example.com");
  assert.equal(folderFor("http://example.com:80/"), "example.com");
  assert.equal(folderFor("http://site.test:8080/x"), "site.test_8080");
  assert.equal(folderFor("https://[2001:db8::1]:8443/"), "2001-db8--1_8443");
  assert.equal(folderFor("file:///etc/passwd"), null);
  assert.equal(folderFor("not an address"), null);
});

test("the sites' folder is in Talkman's own, unless TALKMAN_SITES names another", () => {
  const was = process.env.TALKMAN_SITES;
  try {
    process.env.TALKMAN_SITES = "/somewhere/else";
    assert.equal(sitesDir(), "/somewhere/else");
    delete process.env.TALKMAN_SITES;
    assert.match(sitesDir(), /[/\\]sites$/);
  } finally {
    if (was === undefined) delete process.env.TALKMAN_SITES;
    else process.env.TALKMAN_SITES = was;
  }
});

test("a site's folder is made with its files, and what is in them is left alone after", () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  assert.equal(existsSync(join(dir, "example.com", "tweaks.css")), true);
  assert.equal(readFileSync(join(dir, "example.com", "changes.json"), "utf8").trim(), "[]");
  writeFileSync(join(dir, "example.com", "tweaks.css"), "h1 { color: red; }\n");
  sites.ensure("example.com");
  assert.equal(readFileSync(join(dir, "example.com", "tweaks.css"), "utf8"), "h1 { color: red; }\n");
});

test("a site's tweaks are read: its stylesheet and its changes", () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  writeFileSync(join(dir, "example.com", "tweaks.css"), "h1 { color: red; }");
  writeFileSync(join(dir, "example.com", "changes.json"), JSON.stringify([{ select: "h1", text: "Hi" }]));
  assert.deepEqual(sites.tweaks("example.com"), { host: "example.com", css: "h1 { color: red; }", changes: [{ select: "h1", text: "Hi" }], dials: [] });
  // A site with no folder has none.
  assert.deepEqual(sites.tweaks("other.com"), { host: "other.com", css: "", changes: [], dials: [] });
});

test("changes that cannot be read keep the last that could, and say why", () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  writeFileSync(join(dir, "example.com", "changes.json"), JSON.stringify([{ select: "h1", text: "Hi" }]));
  sites.tweaks("example.com");
  writeFileSync(join(dir, "example.com", "changes.json"), '[{"select": "h1", ');
  const broken = sites.tweaks("example.com");
  assert.deepEqual(broken.changes, [{ select: "h1", text: "Hi" }]);
  assert.match(broken.bad ?? "", /./);
  writeFileSync(join(dir, "example.com", "changes.json"), '{"select": "h1"}');
  assert.match(sites.tweaks("example.com").bad ?? "", /list/);
  writeFileSync(join(dir, "example.com", "changes.json"), "[]");
  const mended = sites.tweaks("example.com");
  assert.deepEqual(mended.changes, []);
  assert.equal("bad" in mended, false);
});

test("a site's dials are read with its tweaks; dials that cannot be read keep the last that could, and say why", () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  // No dials file is made with the others: until there are dials there is none.
  assert.equal(existsSync(join(dir, "example.com", "dials.json")), false);
  const group = { id: "title", title: "Title", controls: { size: { type: "slider", var: "--tm-title-size", value: 40, min: 16, max: 96, unit: "px" } } };
  writeFileSync(join(dir, "example.com", "dials.json"), JSON.stringify([group]));
  assert.deepEqual(sites.tweaks("example.com").dials, [group]);
  writeFileSync(join(dir, "example.com", "dials.json"), JSON.stringify([{ ...group, id: "Bad Id" }]));
  const broken = sites.tweaks("example.com");
  assert.deepEqual(broken.dials, [group]);
  assert.match(broken.dialsBad ?? "", /id/);
  writeFileSync(join(dir, "example.com", "dials.json"), "[]");
  assert.equal("dialsBad" in sites.tweaks("example.com"), false);
});

test("the picture of a page is written into its site's folder, and cut short when long", () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  sites.picture("example.com", "<h1>Hi</h1>\n");
  assert.match(readFileSync(join(dir, "example.com", "page.html"), "utf8"), /<h1>Hi<\/h1>/);
  sites.picture("example.com", `${"<p>words</p>\n".repeat(MOST_PICTURE / 10)}`);
  const kept = readFileSync(join(dir, "example.com", "page.html"), "utf8");
  assert.ok(kept.length <= MOST_PICTURE + 200);
  assert.match(kept, /cut/i);
});

test("a change to a site's stylesheet or changes is heard, once, with the site's tweaks; its picture is not", async () => {
  const dir = folder();
  const sites = new Sites(dir);
  sites.ensure("example.com");
  const heard: unknown[] = [];
  closing.push(sites.watch((tweaks) => heard.push(tweaks)));
  await new Promise((done) => setTimeout(done, 100));
  writeFileSync(join(dir, "example.com", "page.html"), "<h1>Hi</h1>");
  await new Promise((done) => setTimeout(done, 200));
  assert.deepEqual(heard, []);
  writeFileSync(join(dir, "example.com", "tweaks.css"), "h1 { color: red; }");
  writeFileSync(join(dir, "example.com", "changes.json"), "[]");
  await eventually(() => heard.length);
  await new Promise((done) => setTimeout(done, 150));
  assert.deepEqual(heard, [{ host: "example.com", css: "h1 { color: red; }", changes: [], dials: [] }]);
  // Its dials too.
  writeFileSync(join(dir, "example.com", "dials.json"), "[]\n");
  assert.ok(await eventually(() => heard.length === 2));
  // A site whose folder is made after the watching began is heard too.
  sites.ensure("new.example");
  writeFileSync(join(dir, "new.example", "tweaks.css"), "p { margin: 0; }");
  assert.ok(await eventually(() => heard.some((one) => (one as { host: string }).host === "new.example")));
});

test("the notes for the model are copied into the sites' folder, over what was there", () => {
  const dir = folder();
  writeFileSync(join(dir, "AGENTS.md"), "old");
  copyNotes(dir);
  const notes = readFileSync(join(dir, "AGENTS.md"), "utf8");
  assert.equal(notes, readFileSync(NOTES, "utf8"));
  assert.match(notes, /tweaks\.css/);
  assert.match(notes, /changes\.json/);
  assert.match(notes, /page\.html/);
});

test("a file is inside the sites' folder only where it truly is: not by `..`, not through a link out, not beside it", () => {
  const root = folder();
  const sites = join(root, "tabs", "tab0000001");
  mkdirSync(join(sites, "www.example.com"), { recursive: true });
  mkdirSync(join(root, "www.example.com"), { recursive: true });
  assert.equal(inside(join(sites, "www.example.com", "tweaks.css"), sites), true);
  // One not made yet, in a folder not made yet.
  assert.equal(inside(join(sites, "new.example.com", "tweaks.css"), sites), true);
  assert.equal(inside(join(sites, "..", "..", "www.example.com", "tweaks.css"), sites), false);
  assert.equal(inside(join(root, "www.example.com", "tweaks.css"), sites), false);
  assert.equal(inside(`${sites}-other/tweaks.css`, sites), false);
  assert.equal(inside(sites, sites), false);
  symlinkSync(join(root, "www.example.com"), join(sites, "linked"));
  assert.equal(inside(join(sites, "linked", "tweaks.css"), sites), false);
  // A link that leads nowhere yet could lead anywhere.
  symlinkSync(join(root, "nowhere.css"), join(sites, "dangling.css"));
  assert.equal(inside(join(sites, "dangling.css"), sites), false);
  // The sites' folder named through a link is the same folder.
  symlinkSync(sites, join(root, "sites-link"));
  assert.equal(inside(join(sites, "www.example.com", "tweaks.css"), join(root, "sites-link")), true);
});

test("Talkman's own notes are known by their first line, as this Talkman writes them and as one before did", () => {
  assert.equal(NOTES_HEADINGS.includes(readFileSync(NOTES, "utf8").split("\n")[0]), true);
  const dir = folder();
  writeFileSync(join(dir, "AGENTS.md"), "# Talkman on a live website\n\nold\n");
  assert.equal(removeOwnNotes(dir), true);
  assert.equal(existsSync(join(dir, "AGENTS.md")), false);
  copyNotes(dir);
  assert.equal(removeOwnNotes(dir), true);
  assert.equal(existsSync(join(dir, "AGENTS.md")), false);
  writeFileSync(join(dir, "AGENTS.md"), "# Notes of someone's own\n# Talkman on a live website\n");
  assert.equal(removeOwnNotes(dir), false);
  assert.equal(existsSync(join(dir, "AGENTS.md")), true);
  // No notes at all is nothing to take away.
  assert.equal(removeOwnNotes(folder()), false);
});
