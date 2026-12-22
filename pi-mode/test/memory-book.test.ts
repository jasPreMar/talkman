import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { refusal } from "../memory/agent.ts";
import { Book, faults, read } from "../memory/book.ts";

const made: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-memory-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ids = ["0a1b2c3d", "4e5f6a7b"];
const body = ({ solution = "Take weight away before adding any.", ids = ["0a1b2c3d", "4e5f6a7b"], more = "" } = {}) => `# Quiet first
Emphasis comes from removing.

## Problem
Everything asks to be looked at.

## Solution
${solution}

## Seen in
${ids.map((id) => `- \`${id}\` The border went.`).join("\n")}
${more}`;
const known = (id: string) => ids.includes(id);
const agesOf = (ages: { [id: string]: number }) => () => new Map(Object.entries(ages));

test("a page is read into its parts, with or without a head", () => {
  const page = read("quiet-first", `---\ntype: x\ntitle: "Other"\n---\n\n${body()}`);
  assert.equal(page.title, "Quiet first");
  assert.equal(page.about, "Emphasis comes from removing.");
  assert.equal(page.problem, "Everything asks to be looked at.");
  assert.equal(page.solution, "Take weight away before adding any.");
  assert.deepEqual(page.rests, ids);
  assert.deepEqual(faults(page, new Set(["quiet-first"]), known), []);
});

test("what a page rests on is checked: a decision not in the record, no decision, a missing part, a link to no page", () => {
  const wrong = (text: string) => faults(read("one", text), new Set(["one"]), known).join("\n");
  assert.match(wrong(body({ ids: ["ffffffff"] })), /not decisions in the record: ffffffff/);
  assert.match(wrong(body().replace(/- `.*\n/g, "")), /names no decision/);
  assert.match(wrong(body().replace("## Problem", "## Trouble")), /no "## Problem"/);
  assert.match(wrong(body({ more: "\n## Related\n- See [Two](two.md)." })), /links to two\.md/);
  assert.match(wrong(body({ solution: "x".repeat(700) })), /700 characters/);
  assert.equal(wrong("# One\nRetired: it is a case of [One](one.md).\n"), "");
});

test("a page on one decision is a hunch and is not carried, until another agrees or the designer has it used", () => {
  const book = new Book(folder());
  const hunch = body({ ids: ids.slice(0, 1) });
  assert.deepEqual(book.put([read("quiet-first", hunch), read("other", hunch)], new Map(), "agent"), ["quiet-first", "other"]);
  const file = join(book.dir, "patterns", "quiet-first.md");
  assert.match(readFileSync(file, "utf8"), /^---\ntype: Design Pattern\n[\s\S]*status: draft\n/);
  assert.equal(book.taste(), null);
  assert.match(readFileSync(join(book.dir, "SKILL.md"), "utf8"), /Nothing has been settled yet/);
  book.put([read("quiet-first", body())], book.texts(), "agent");
  assert.match(readFileSync(file, "utf8"), /status: stable\n/);
  assert.deepEqual(book.taste()!.full, ["quiet-first"]);
  assert.match(readFileSync(join(book.dir, "SKILL.md"), "utf8"), /^---\nname: design-taste\n[\s\S]*Take weight away/);
  assert.match(readFileSync(join(book.dir, "index.md"), "utf8"), /# In use\n\n\* \[Quiet first\]\(patterns\/quiet-first\.md\)/);
  book.judge("other", true);
  assert.deepEqual(book.taste()!.full, ["other", "quiet-first"]);
});

test("a page put right is carried as it now is, and so is one changed or taken out by hand", () => {
  const book = new Book(folder());
  book.put([read("quiet-first", body())], new Map(), "agent");
  assert.match(book.taste()!.text, /Take weight away/);
  book.put([read("quiet-first", body({ solution: "Something else." }))], book.texts(), "agent");
  assert.match(book.taste()!.text, /Something else/);
  const file = join(book.dir, "patterns", "quiet-first.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("Something else.", "By hand, this."));
  assert.match(book.taste()!.text, /By hand, this/);
  rmSync(file);
  assert.equal(book.taste(), null);
});

test("a page turned down is not carried and is not written again", () => {
  const book = new Book(folder());
  book.put([read("quiet-first", body())], new Map(), "agent");
  book.judge("quiet-first", false);
  assert.equal(book.taste(), null);
  assert.equal(book.standings()[0].standing, "dropped");
  assert.deepEqual(book.put([read("quiet-first", body({ solution: "Again." }))], book.texts(), "agent"), []);
});

test("room is short: the pages seen most and latest are carried in full, then some by their problem, and the rest fade", () => {
  const wide = (seen: string[]) => body({ ids: seen, solution: "x".repeat(550) });
  const old = ["00000001", "00000002"];
  const book = new Book(folder(), agesOf({ "00000001": 2_000, "00000002": 2_000, "0a1b2c3d": 1, "4e5f6a7b": 0 }));
  const pages = Array.from({ length: 45 }, (_, i) => read(`p-${String(i).padStart(2, "0")}`, wide(i === 44 ? ids : old)));
  book.put(pages, new Map(), "agent");
  const { full, listed, text } = book.taste()!;
  assert.equal(full[0], "p-44", "the one met lately is first");
  assert.ok(full.length >= 8 && listed.length > 5 && full.length + listed.length < 45, `${full.length} ${listed.length}`);
  assert.ok(text.length < 8_700, String(text.length));
  assert.equal(book.standings().find(({ page }) => page.name === "p-43")!.standing, "faded");
});

test("before a tidying the pages are copied as they were", () => {
  const memory = folder();
  const book = new Book(memory);
  book.put([read("quiet-first", body())], new Map(), "agent");
  book.put([read("quiet-first", "# Quiet first\nRetired: it says little.")], book.texts(), "agent", true);
  assert.equal(book.taste(), null);
  assert.match(readFileSync(join(memory, "before-tidying", "quiet-first.md"), "utf8"), /Take weight away/);
});

test("a page changed by hand while the agent worked stays as the hand left it", () => {
  const book = new Book(folder());
  book.put([read("quiet-first", body())], new Map(), "agent");
  const started = book.texts();
  const file = join(book.dir, "patterns", "quiet-first.md");
  writeFileSync(file, `${readFileSync(file, "utf8")}\nBy hand.\n`);
  assert.deepEqual(book.put([read("quiet-first", body({ solution: "The agent's." }))], started, "agent"), []);
  assert.match(readFileSync(file, "utf8"), /By hand/);
});

test("the pattern agent reads only the book and writes only pages", () => {
  const dir = folder();
  assert.equal(refusal(dir, "read", "patterns/a.md"), null);
  assert.equal(refusal(dir, "ls", undefined), null);
  assert.equal(refusal(dir, "write", "patterns/a-page.md"), null);
  for (const path of ["index.md", "patterns/A.md", "patterns/a/b.md", "patterns/../x.md", "../x.md", "/etc/x.md", undefined]) assert.match(refusal(dir, "write", path)!, /^Refused/, String(path));
  assert.match(refusal(dir, "read", "/etc/hosts")!, /^Refused/);
  assert.match(refusal(dir, "bash", undefined)!, /^Refused/);
  assert.equal(existsSync(join(dir, "patterns")), false);
});
