import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { refusal } from "../memory/agent.ts";
import { Book, faults, type Page, read } from "../memory/book.ts";
import { PATTERN_RULES } from "../memory/rules.ts";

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
const body = ({ hunch = "", solution = "Take weight away before adding any.", why = "The eye goes to what differs, and when all is loud nothing does.", ids = ["0a1b2c3d", "4e5f6a7b"], more = "" } = {}) => `# Quiet first
Emphasis comes from removing.
${hunch && `\n${hunch}\n`}
## When
One thing on a screen has to lead.

## Problem
Everything asks to be looked at.

## Solution
${solution}

## Why
${why}

## Seen in
${ids.map((id) => `- \`${id}\` The border went.`).join("\n")}
${more}`;
const shelf = (...pages: Page[]) => new Map(pages.map((page) => [page.name, page]));
const known = (id: string) => ids.includes(id);
const agesOf = (ages: { [id: string]: number }) => () => new Map(Object.entries(ages));

test("a page is read into its parts, with or without a head", () => {
  const page = read("quiet-first", `---\ntype: x\ntitle: "Other"\n---\n\n${body()}`);
  assert.equal(page.title, "Quiet first");
  assert.equal(page.about, "Emphasis comes from removing.");
  assert.equal(page.when, "One thing on a screen has to lead.");
  assert.equal(page.hunch, "");
  assert.equal(page.problem, "Everything asks to be looked at.");
  assert.equal(page.solution, "Take weight away before adding any.");
  assert.equal(page.why, "The eye goes to what differs, and when all is loud nothing does.");
  assert.deepEqual(page.rests, ids);
  assert.deepEqual(faults(page, shelf(page), known), []);
});

test("what a page rests on is checked: a decision not in the record, no decision, a missing part, a link to no page", () => {
  const wrong = (text: string) => faults(read("one", text), shelf(read("one", text)), known).join("\n");
  assert.match(wrong(body({ ids: ["ffffffff"] })), /not decisions in the record: ffffffff/);
  assert.match(wrong(body().replace(/- `.*\n/g, "")), /names no decision/);
  assert.match(wrong(body().replace("## Problem", "## Trouble")), /no "## Problem"/);
  assert.match(wrong(body({ why: "" })), /no "## Why"/, "a page that gives no reason is no pattern");
  assert.match(wrong(body({ why: "", hunch: "Hunch: it may be only a liking." })), /no "## Why"/, "nor is a hunch");
  assert.match(wrong(body({ more: "\n## Related\n- See [Two](two.md)." })), /links to two\.md/);
  assert.match(wrong(body({ solution: "x".repeat(700) })), /700 characters/);
  assert.equal(wrong("# One\nRetired: it is a case of [One](one.md).\n"), "");
});

test("a page may rest on one decision; one the agent marks a hunch is kept and not carried, until the mark goes or the designer has it used", () => {
  const book = new Book(folder());
  const hunch = body({ ids: ids.slice(0, 1), hunch: "Hunch: it is not clear yet why this holds." });
  book.put([read("quiet-first", hunch), read("other", hunch)], new Map(), "agent");
  const file = join(book.dir, "patterns", "quiet-first.md");
  assert.match(readFileSync(file, "utf8"), /^---\ntype: Design Pattern\n[\s\S]*status: draft\n/);
  assert.equal(book.taste(), null);
  assert.equal(book.standings()[0].standing, "hunch");
  assert.match(readFileSync(join(book.dir, "SKILL.md"), "utf8"), /Nothing has been settled yet/);
  book.put([read("quiet-first", body({ ids: ids.slice(0, 1) }))], book.texts(), "agent");
  assert.match(readFileSync(file, "utf8"), /status: stable\n/);
  assert.deepEqual(book.taste()!.full, ["quiet-first"]);
  assert.match(book.taste()!.text, /When: One thing on a screen has to lead\.\nProblem:/);
  assert.match(readFileSync(join(book.dir, "SKILL.md"), "utf8"), /^---\nname: design-taste\n[\s\S]*Take weight away/);
  assert.match(readFileSync(join(book.dir, "index.md"), "utf8"), /# In use\n\n\* \[Quiet first\]\(patterns\/quiet-first\.md\)/);
  book.judge("other", true);
  assert.deepEqual(book.taste()!.full, ["other", "quiet-first"]);
});

test("a request carries why each holds, and a page from before that was asked for is still used", () => {
  const book = new Book(folder());
  book.put([read("quiet-first", body()), read("older", body().replace(/## Why\n.*\n\n/, ""))], new Map(), "agent");
  assert.deepEqual(book.taste()!.full, ["older", "quiet-first"]);
  assert.equal(book.taste()!.text.match(/^Why: The eye goes to what differs/gm)?.length, 1);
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

test("the pages met most and latest are carried in full, and one seldom met still by its situation", () => {
  const wide = (seen: string[]) => body({ ids: seen, solution: "x".repeat(550) });
  const book = new Book(folder(), agesOf({ "00000001": 2_000, "0a1b2c3d": 1, "4e5f6a7b": 0 }));
  book.put(Array.from({ length: 45 }, (_, i) => read(`p-${String(i).padStart(2, "0")}`, wide(i === 44 ? ids : ["00000001"]))), new Map(), "agent");
  const { full, listed, text } = book.taste()!;
  assert.equal(full[0], "p-44", "the one met lately is first");
  assert.ok(full.length >= 7 && full.length < 12, String(full.length));
  assert.equal(full.length + listed.length, 45);
  assert.match(text, /- One thing on a screen has to lead\. \(patterns\/p-43\.md\)/);
});

test("what the agent judges by is a skill of its own, and is in its rules whole", () => {
  assert.match(readFileSync(new URL("../memory/what-is-a-pattern/SKILL.md", import.meta.url), "utf8"), /^---\nname: what-is-a-pattern\ndescription: .+\n---\n/);
  assert.match(PATTERN_RULES, /## Problem[\s\S]*# What a pattern is\n[\s\S]*What was pulling against what/);
  assert.match(PATTERN_RULES, /## Solution[\s\S]*## Why[\s\S]*## Part of[\s\S]*## Seen in/);
  assert.doesNotMatch(PATTERN_RULES, /^name: what-is/m);
});

const partOf = (...names: string[]) => `\n## Part of\n${names.map((name) => `- [${name}](${name}.md): it is not whole without this.`).join("\n")}\n`;
const called = (name: string, given: Parameters<typeof body>[0] = {}) => read(name, body(given).replace("Quiet first", name));

test("a page names the larger ones it is part of, and that is checked", () => {
  const small = called("small", { more: partOf("large") });
  assert.deepEqual(small.larger, ["large"]);
  assert.deepEqual(faults(small, shelf(small, called("large")), known), []);
  const wrong = (page: Page, ...others: Page[]) => faults(page, shelf(page, ...others), known).join("\n");
  assert.match(wrong(small), /links to large\.md/);
  assert.match(wrong(called("one", { more: partOf("one") })), /part of itself/);
  assert.match(wrong(small, called("large", { more: partOf("largest") }), called("largest", { more: partOf("small") })), /part of itself: small, large, largest, small/);
  assert.match(wrong(called("small", { more: "\n## Part of\n- [large](large.md)\n" }), called("large")), /does not say what large\.md lacks without it/);
  const gone = read("large", "# Large\nRetired: it says little.");
  assert.match(wrong(small, gone), /part of large\.md, which is retired/);
  assert.match(wrong(gone, small), /small\.md is still part of it/);
});

test("a request carries a larger pattern with those that are part of it after it, each once", () => {
  const book = new Book(folder(), agesOf({ "0a1b2c3d": 0, "4e5f6a7b": 0 }));
  book.put([called("a-part", { ids: ids.slice(0, 1), more: partOf("large", "other-large") }), called("large", { ids: ids.slice(0, 1) }), called("middle"), called("other-large", { ids: ids.slice(0, 1) }), called("z-part", { more: partOf("large") })], new Map(), "agent");
  const { full, text } = book.taste()!;
  assert.deepEqual([...full].sort(), ["a-part", "large", "middle", "other-large", "z-part"]);
  assert.deepEqual([...text.matchAll(/^(a-part|large|middle|other-large|z-part)$/gm)].map((found) => found[1]), ["large", "z-part", "a-part", "middle", "other-large"]);
  assert.match(text, /\na-part\nPart of: large; other-large\nWhen:/);
  assert.match(readFileSync(join(book.dir, "index.md"), "utf8"), /\* \[large\]\(patterns\/large\.md\) - .*\n {2}\* \[z-part\]/);
});

test("a part there is no room for is named by its situation under its larger one, and a larger one not in use leaves its parts standing alone", () => {
  const long = "x".repeat(590);
  const pages = Array.from({ length: 14 }, (_, i) => called(`p-${String(i).padStart(2, "0")}`, { solution: long, why: long }));
  const book = new Book(folder(), agesOf({ "0a1b2c3d": 0, "4e5f6a7b": 0 }));
  book.put([...pages, called("z-part", { more: partOf("p-00"), ids: ids.slice(0, 1) }), called("guess", { hunch: "Hunch: not clear." }), called("under-a-guess", { ids, more: partOf("guess") })], new Map(), "agent");
  const { full, listed, text } = book.taste()!;
  assert.ok(full.includes("p-00") && listed.includes("z-part"));
  assert.match(text, /\np-00\n[^]*?\nWhy: x+\n- Part of it: One thing on a screen has to lead\. \(patterns\/z-part\.md\)\n\np-01\n/);
  assert.equal(text.match(/z-part\.md/g)?.length, 1);
  assert.doesNotMatch(text, /Part of: guess/);
  assert.ok(listed.includes("under-a-guess"));
});

test("pages that go round, by a hand's mistake, are still all carried", () => {
  const book = new Book(folder());
  book.put([called("one", { more: partOf("two") }), called("two", { more: partOf("one") })], new Map(), "agent");
  assert.deepEqual([...book.taste()!.full].sort(), ["one", "two"]);
  assert.match(readFileSync(join(book.dir, "index.md"), "utf8"), /\[one\][^]*\[two\]|\[two\][^]*\[one\]/);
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
