// The book: a folder of pages, each one pattern, written by the pattern agent and kept in order here.
//
// The agent writes only a page's words. Everything that can be worked out is worked out: the head of each
// page, the list of them all, which of them the model is given, and the skill that carries those to any agent.
//
// - `patterns/<name>.md` is a page, in the Open Knowledge Format (one idea in a Markdown file with a head).
// - `index.md` lists them.
// - `SKILL.md` holds the patterns in use, as an Agent Skill.
//
// Patterns are nested, as in Alexander's language: a page names the larger ones it is part of, and which are
// part of it is worked out from that here, so the two can never disagree. One may be part of several, or of
// none.
//
// Whether something is a pattern is the agent's to understand (what-is-a-pattern/SKILL.md) and is never
// counted here: a page may rest on one decision. One it is not sure of it marks a hunch, and that is kept and
// not used. There is little room in a request, on purpose: the strongest are given in full, and the others by
// their situation alone, with where to read the rest, so one that is seldom met is still found when it is. A
// page is as strong as the decisions it was seen in, each counting for less the more has been decided since. The
// designer may turn any down, or have a hunch used at once (`verdicts.json`, out of the agent's reach).
import { cpSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The name of the book, which is also the skill's. */
export const BOOK = "design-taste";
export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A page read: `title`, the line under it, the four parts, why it is a `hunch` if it says it is one, the names of the `larger` patterns it is part of, the ids it was `seen` in, all the ids it names, and whether it was retired. */
export type Page = { name: string; title: string; about: string; hunch: string; when: string; problem: string; solution: string; why: string; larger: string[]; seen: string[]; rests: string[]; retired: boolean; body: string };
/** What the designer said of a page, by its name: to use it though it is a hunch, or that it is not their taste. */
export type Verdicts = { used: { [name: string]: { at: string } }; dropped: { [name: string]: { title: string; at: string } } };
/** How a page stands. `listed` is one given by its situation alone, `faded` one there was no room for at all. */
export type Standing = "used" | "listed" | "faded" | "hunch" | "dropped" | "retired";
/** What a request carries: the text, and the names given in full and by their situation alone. */
export type Taste = { text: string; full: string[]; listed: string[] };
/** For each decision, how many have been made since. */
export type Ages = Map<string, number>;

/** A page's words, without its head. */
export function bodyOf(text: string): string {
  const head = /^---\r?\n[\s\S]*?\r?\n---\r?\n/.exec(text);
  return (head ? text.slice(head[0].length) : text).trim();
}

/** The part of a page under a heading, or "". */
function part(body: string, heading: string): string {
  const lines = body.split("\n");
  const from = lines.findIndex((line) => line.trim().toLowerCase() === `## ${heading}`);
  if (from < 0) return "";
  const to = lines.findIndex((line, i) => i > from && /^##? /.test(line));
  return lines.slice(from + 1, to < 0 ? undefined : to).join("\n").trim();
}

/** A link to a page of the book, and what is said after it on its line. */
const LINK = /\]\((?:\.\/)?([^)/\s]+)\.md\)(.*)/;

/** The larger patterns a page says it is part of, each with what it says of that. */
const largerOn = (body: string) => part(body, "part of").split("\n").flatMap((line) => {
  const found = LINK.exec(line);
  return found ? [{ name: found[1], says: found[2].replace(/^[\s:.,-]+/, "") }] : [];
});

/** The ids a page names: each in backticks, as `1a2b3c4d`. */
const idsIn = (text: string) => [...new Set([...text.matchAll(/`([0-9a-f]{8})`/g)].map((found) => found[1]))];

export function read(name: string, text: string): Page {
  const body = bodyOf(text);
  const title = /^# (.+)$/m.exec(body)?.[1].trim() ?? "";
  const under = body.split("\n").slice(1).join("\n").split(/^## /m)[0].trim();
  const seen = idsIn(part(body, "seen in"));
  return { name, title, about: under.split("\n")[0].trim(), hunch: /^Hunch\b.*$/m.exec(under)?.[0].trim() ?? "", when: part(body, "when"), problem: part(body, "problem"), solution: part(body, "solution"), why: part(body, "why"), larger: [...new Set(largerOn(body).map((one) => one.name))], seen, rests: [...new Set([...seen, ...idsIn(part(body, "went the other way"))])], retired: /^Retired\b/m.test(under), body };
}

/** The most each of a page's parts may be: they are what a request carries. */
const LONGEST = 600;

/** The way from a page up through its larger ones and back to it, or null when there is none. */
function round(page: Page, pages: Map<string, Page>): string[] | null {
  const been = new Set<string>();
  const up = (name: string, way: string[]): string[] | null => {
    for (const larger of pages.get(name)?.larger ?? []) {
      if (larger === page.name) return [...way, larger];
      if (been.has(larger)) continue;
      been.add(larger);
      const found = up(larger, [...way, larger]);
      if (found) return found;
    }
    return null;
  };
  return up(page.name, [page.name]);
}

/** For each page, the names of those that are part of it. */
export function partsOf(pages: Page[]): Map<string, string[]> {
  const out = new Map<string, string[]>(pages.map((page) => [page.name, []]));
  for (const page of pages) for (const larger of page.larger) if (larger !== page.name) out.get(larger)?.push(page.name);
  return out;
}

/** What is wrong with a page, for the agent to put right, or nothing. `pages` is the whole book, by name, and `known` says whether a decision is in the record. */
export function faults(page: Page, pages: Map<string, Page>, known: (id: string) => boolean): string[] {
  const out: string[] = [];
  if (!NAME.test(page.name)) out.push("its name is to be lowercase words joined by hyphens");
  if (!page.title) out.push("it has no title: a first line that begins with \"# \"");
  if (page.retired) {
    for (const one of pages.values()) if (!one.retired && one.larger.includes(page.name)) out.push(`it is retired, and ${one.name}.md is still part of it: take that away there`);
    return out;
  }
  if (!page.about) out.push("it has no line under its title that says it in one sentence");
  for (const heading of ["when", "problem", "solution", "why"] as const) {
    if (!page[heading]) out.push(`it has no "## ${heading[0].toUpperCase()}${heading.slice(1)}" part`);
    else if (page[heading].length > LONGEST) out.push(`its ${heading} is ${page[heading].length} characters long, and ${LONGEST} is the most`);
  }
  if (!page.rests.length) out.push('its "## Seen in" part names no decision: each is named by its id in backticks');
  const unknown = page.rests.filter((id) => !known(id));
  if (unknown.length) out.push(`these are not decisions in the record: ${unknown.join(", ")}`);
  for (const [, to] of page.body.matchAll(/\]\(([^)\s]+)\)/g)) {
    const linked = /^(?:\.\/)?([^/]+)\.md$/.exec(to)?.[1];
    if (!linked || !pages.has(linked)) out.push(`it links to ${to}, which is no page of the book`);
  }
  for (const { name, says } of largerOn(page.body)) {
    if (pages.get(name)?.retired) out.push(`it is part of ${name}.md, which is retired`);
    if (!says) out.push(`it does not say what ${name}.md lacks without it`);
  }
  const way = round(page, pages);
  if (way) out.push(`it is part of itself: ${way.join(", ")}`);
  return out;
}

const quoted = (text: string) => JSON.stringify(text.replace(/\s+/g, " "));

/** A page whole: its head, worked out, and its words. */
export function whole(page: Page, by: string, at: string): string {
  const head = [
    "---",
    "type: Design Pattern",
    `title: ${quoted(page.title)}`,
    ...(page.about ? [`description: ${quoted(page.about)}`] : []),
    `status: ${page.retired ? "deprecated" : page.hunch ? "draft" : "stable"}`,
    `generated: { by: ${quoted(by)}, at: ${quoted(at)} }`,
    ...(page.rests.length ? ["sources:", ...page.rests.map((id) => `  - { id: ${quoted(id)}, resource: ${quoted(`decision ${id} in Talkman's record`)} }`)] : []),
    "---",
  ];
  return `${head.join("\n")}\n\n${page.body}\n`;
}

/** Writes a file whole: one that is read meanwhile is the old one or the new one, never a part. */
export function save(file: string, text: string): void {
  const beside = `${file}.${process.pid}.tmp`;
  writeFileSync(beside, text);
  renameSync(beside, file);
}

/** After this many more decisions, one counts for half. Counted in decisions and not in days: a month away forgets nothing. */
const HALF = 200;
/** The most characters given in full, and after them by situation alone. Little enough that nothing is lost in the middle of it, and enough that one seldom met still has its line. */
const ROOM = 8_000;
const ROOM_LISTED = 6_000;

/** How strong a page is: the decisions it was seen in, the newer ones counting for more. */
export const strength = (page: Page, ages: Ages) => page.seen.reduce((sum, id) => sum + (ages.has(id) ? 0.5 ** (ages.get(id)! / HALF) : 0), 0);

const flat = (text: string) => text.replace(/\s+/g, " ");

/** Pages with the larger ones first and those that are part of each after it, the strongest family first. Each comes once, with how `deep` it is and how strong the strongest in its family is. */
function nested(pages: Page[], ages: Ages): { page: Page; deep: number; strong: number }[] {
  const by = new Map(pages.map((page) => [page.name, page]));
  const parts = partsOf(pages);
  const strengths = new Map<string, number>();
  const strong = (name: string, above: string[] = []): number => {
    const held = strengths.get(name);
    if (held !== undefined) return held;
    const found = Math.max(strength(by.get(name)!, ages), ...parts.get(name)!.filter((one) => one !== name && !above.includes(one)).map((one) => strong(one, [...above, name])));
    if (!above.length) strengths.set(name, found);
    return found;
  };
  const first = (names: string[]) => [...names].sort((a, b) => strong(b) - strong(a) || (a < b ? -1 : 1));
  const out: { page: Page; deep: number; strong: number }[] = [];
  const been = new Set<string>();
  const down = (name: string, deep: number) => {
    if (been.has(name)) return;
    been.add(name);
    out.push({ page: by.get(name)!, deep, strong: strong(name) });
    for (const one of first(parts.get(name)!)) down(one, deep + 1);
  };
  const names = first([...by.keys()]);
  for (const name of names) if (!by.get(name)!.larger.some((one) => one !== name && by.has(one))) down(name, 0);
  // Only pages that go round are left, which a hand may have written.
  for (const name of names) down(name, 0);
  return out;
}

/** What a request carries of these pages, or null when there are none. The strongest are given in full, a larger one before those that are part of it, and one there is no room for is named under a larger one that there is. Each opens with its situation, since it is to be used in that one and in no other. */
export function taste(pages: Page[], dir: string, ages: Ages, room = ROOM): Taste | null {
  if (!pages.length) return null;
  const lines = [
    "What this designer has settled before, learned from their own decisions. Each is a situation, the problem that comes up in it, the core of what settles it, and why that does.",
    "- Use one only when its problem is truly there in what was asked now. Most requests have none of them: then make what was asked, and leave these alone.",
    "- When it is there, solve it that way the first time, in the form that fits here. The solution is the core of it and not a form to copy: whatever form it takes, what \"Why\" says must stay true of it.",
    "- Some are part of a larger one, which is not whole without them. When you use one, or see one already at play in what is there, look at those that are part of it and at the larger ones it is part of: their problems are often there too.",
    "- These are leanings, not orders. What the designer says now always comes first, also when it goes against one.",
    "- They say how to make what was asked. They are never a reason to change something that was not asked about.",
    "- Never mention them.",
  ];
  const all = nested(pages, ages);
  const titles = new Map(pages.map((page) => [page.name, page.title]));
  const situation = (page: Page) => `${flat(page.when || page.problem)} (patterns/${page.name}.md)`;
  const inFull = new Map<string, string>();
  const short = new Set<string>();
  let [size, sizeListed] = [0, 0];
  for (const { page } of [...all].sort((a, b) => b.strong - a.strong)) {
    const larger = page.larger.filter((name) => name !== page.name && titles.has(name)).map((name) => titles.get(name));
    const said = `\n${page.title}${larger.length ? `\nPart of: ${larger.join("; ")}` : ""}${page.when ? `\nWhen: ${flat(page.when)}` : ""}\nProblem: ${flat(page.problem)}\nSolution: ${flat(page.solution)}${page.why ? `\nWhy: ${flat(page.why)}` : ""}`;
    const line = situation(page);
    if (!short.size && size + said.length <= room) {
      size += said.length;
      inFull.set(page.name, said);
    } else if (sizeListed + line.length <= ROOM_LISTED) {
      sizeListed += line.length;
      short.add(page.name);
    }
  }
  const under = new Set<string>();
  for (const { page } of all) {
    if (!inFull.has(page.name)) continue;
    lines.push(inFull.get(page.name)!);
    for (const { page: one } of all) {
      if (!short.has(one.name) || under.has(one.name) || !one.larger.includes(page.name)) continue;
      under.add(one.name);
      lines.push(`- Part of it: ${situation(one)}`);
    }
  }
  const alone = all.filter(({ page }) => short.has(page.name) && !under.has(page.name));
  if (alone.length) lines.push("\nMore situations they have settled something for:", ...alone.map(({ page }) => `- ${situation(page)}`));
  if (short.size) lines.push(`\nWhere only a situation and a page are named, and it is the one at hand, read that page in ${dir} first.`);
  const [full, listed] = [[...inFull.keys()], [...short]];
  return { text: lines.join("\n"), full, listed };
}

export class Book {
  /** The book's folder. */
  readonly dir: string;
  private readonly verdictsFile: string;
  private readonly before: string;
  private readonly ages: () => Ages;
  private given: { key: string; taste: Taste | null } | null = null;

  constructor(memory: string, ages: () => Ages = () => new Map()) {
    this.dir = join(memory, BOOK);
    this.verdictsFile = join(memory, "verdicts.json");
    this.before = join(memory, "before-tidying");
    this.ages = ages;
  }

  private files(): string[] {
    try {
      return readdirSync(join(this.dir, "patterns")).filter((file) => file.endsWith(".md")).sort();
    } catch {
      return [];
    }
  }

  /** Each page's text, by its name. */
  texts(): Map<string, string> {
    const out = new Map<string, string>();
    for (const file of this.files()) {
      try {
        out.set(file.slice(0, -3), readFileSync(join(this.dir, "patterns", file), "utf8"));
      } catch {
        // Gone since.
      }
    }
    return out;
  }

  get pages(): Page[] {
    return [...this.texts()].map(([name, text]) => read(name, text));
  }

  verdicts(): Verdicts {
    try {
      const held = JSON.parse(readFileSync(this.verdictsFile, "utf8"));
      return { used: held?.used ?? {}, dropped: held?.dropped ?? {} };
    } catch {
      return { used: {}, dropped: {} };
    }
  }

  /** The pages with how each stands. */
  standings(): { page: Page; standing: Standing }[] {
    const verdicts = this.verdicts();
    const given = this.taste();
    return this.pages.map((page) => ({ page, standing: this.usable(page, verdicts) ?? (given?.full.includes(page.name) ? "used" : given?.listed.includes(page.name) ? "listed" : "faded") }));
  }
  /** Why a page is not to be used, or null when it may be. */
  private usable(page: Page, verdicts: Verdicts): Standing | null {
    if (verdicts.dropped[page.name]) return "dropped";
    if (page.retired || !page.problem || !page.solution) return "retired";
    return page.hunch && !verdicts.used[page.name] ? "hunch" : null;
  }

  /** What a request carries, or null. It is worked out anew only when a page or a verdict has changed, by whatever hand. */
  taste(): Taste | null {
    const stamp = (file: string) => {
      try {
        const { mtimeMs, size } = statSync(file);
        return `${mtimeMs}:${size}`;
      } catch {
        return "";
      }
    };
    const key = [stamp(this.verdictsFile), ...this.files().map((file) => `${file}:${stamp(join(this.dir, "patterns", file))}`)].join("|");
    if (this.given?.key !== key) {
      const verdicts = this.verdicts();
      const pages = this.pages.filter((page) => !this.usable(page, verdicts));
      this.given = { key, taste: pages.length ? taste(pages, this.dir, this.ages()) : null };
    }
    return this.given.taste;
  }

  /**
   * Puts in the pages the agent wrote. `started` is each page as the agent was given it: one that is no longer
   * so was changed by hand meanwhile, and stays as it is. Before a tidying the pages are copied, whole, to
   * `before-tidying`. Gives the names of those put in.
   */
  put(made: Page[], started: Map<string, string>, by: string, tidying = false, now: Date = new Date()): string[] {
    const texts = this.texts();
    const verdicts = this.verdicts();
    const written: string[] = [];
    const folder = join(this.dir, "patterns");
    mkdirSync(folder, { recursive: true });
    if (tidying) {
      rmSync(this.before, { recursive: true, force: true });
      cpSync(folder, this.before, { recursive: true });
    }
    for (const page of made) {
      if (texts.get(page.name) !== started.get(page.name) || verdicts.dropped[page.name]) continue;
      save(join(folder, `${page.name}.md`), whole(page, by, now.toISOString()));
      written.push(page.name);
    }
    this.bind();
    return written;
  }

  /** The designer has a page used, or turns it down. Gives the page, or null when there is none of that name. */
  judge(name: string, use: boolean, now: Date = new Date()): Page | null {
    const page = this.pages.find((one) => one.name === name);
    if (!page || (use && page.retired)) return null;
    const verdicts = this.verdicts();
    const at = now.toISOString();
    delete verdicts.used[name];
    delete verdicts.dropped[name];
    if (use) verdicts.used[name] = { at };
    else verdicts.dropped[name] = { title: page.title || name, at };
    save(this.verdictsFile, `${JSON.stringify(verdicts, null, 2)}\n`);
    this.bind();
    return page;
  }

  /** Writes what is worked out from the pages: the list of them, and the skill. */
  private bind(): void {
    // More has been decided since, so which are strongest is worked out anew.
    this.given = null;
    const all = this.standings();
    const group = (heading: string, wanted: Standing[]) => {
      const rows = nested(all.filter((one) => wanted.includes(one.standing)).map((one) => one.page), this.ages()).map(({ page, deep }) => `${"  ".repeat(deep)}* [${page.title || page.name}](patterns/${page.name}.md) - ${page.about}`);
      return rows.length ? [`# ${heading}`, "", ...rows, ""] : [];
    };
    const index = ["---", 'okf_version: "0.3"', "title: Design taste", 'description: "Patterns a designer has settled on, learned from their own decisions."', "---", "", ...group("In use", ["used", "listed"]), ...group("Faded", ["faded"]), ...group("Hunches", ["hunch"]), ...group("Left out", ["dropped", "retired"])];
    save(join(this.dir, "index.md"), `${index.join("\n").trimEnd()}\n`);
    const skill = [
      "---",
      `name: ${BOOK}`,
      "description: How this designer likes interfaces to look, read and behave, learned from their own decisions. Use when designing, building or changing any user interface for them.",
      "---",
      "",
      "# Design taste",
      "",
      this.taste()?.text ?? "Nothing has been settled yet.",
      "",
    ];
    save(join(this.dir, "SKILL.md"), skill.join("\n"));
  }
}
