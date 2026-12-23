// The pattern agent run once: a second pi, given the new decisions and a copy of the book to work on.
//
// It works on a copy in a folder of its own, so the book is never seen half written, and what it made is read
// before any of it is taken (book.ts). A page with something wrong is sent back to it to put right.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { converse, remove } from "../child.ts";
import type { Handed } from "./agent.ts";
import { bodyOf, faults, type Page, read, type Verdicts } from "./book.ts";
import { type Decision, toldAll } from "./record.ts";

export type Asked = {
  /** Decisions already read, for what the new ones follow on from. */
  earlier: Decision[];
  fresh: Decision[];
  /** Each page as it is, by its name. */
  pages: Map<string, string>;
  verdicts: Verdicts;
  /** How each page stands, in words, by its name. */
  stands: Map<string, string>;
  /** The whole book is to be gone over, and there is nothing new. */
  tidy?: boolean;
  /** Whether a decision is in the record. */
  known: (id: string) => boolean;
  provider?: string;
  model?: string;
};
/** What came of it: the pages it wrote or changed that nothing is wrong with, and why it failed when it did. */
export type Wrote = { pages: Page[]; faulty: string[]; failed?: string };

const AGENT = join(dirname(fileURLToPath(import.meta.url)), "agent.ts");
const REPAIRS = 2;
/** The longest a pass may take before it is ended, in ms. */
const longest = () => Number(process.env.TALKMAN_PATTERNS_LONGEST) || 300_000;

/** What is asked when the book is gone over. */
const TIDY = `There are no new decisions. Go over the whole book, as one rests after a day's work: read every page that is not retired, and leave the book clearer than it was, with nothing true lost.

First, see how the pages belong together. A book of small patterns with nothing above them is a list and not yet a language.
- Ask of each page: what larger thing is this for? Finish the sentence "without this, ... is not whole", and look at what you put there. If the book has a page for it, that is its "Part of".
- Where two or more pages finish it with the same thing and the book has no page for that, the larger pattern is missing, and is yours to write. Its situation is wider than any of theirs, its problem is the one they all answer a piece of, and it rests on the decisions they were seen in. Hold it against the four questions. When it passes, write it. When you see its forces but are not sure, write it as a hunch. When it says only what they have in common, leave it. Then name it in the "Part of" of each.
- Hold each "Part of" there is against the test for it: with this one gone, is the larger one left wanting in its own situation? If not, take the link away.
- A page that is for nothing larger you can name stays alone.

Then, each page by itself.
- Two pages that say the same become one: bring the evidence of both together, and retire the other.
- Two pages that go against each other: find from their evidence what tells the cases apart, and say it in both.
- A page that newer decisions have overtaken is put right, or retired.
- A page that says two things is split.
- Hold each page against what a pattern is, by the four questions. One that is a fix, a feature, a choice of form or a recipe is retired, or becomes the wider pattern it is a case of. One that has no "When" is given it.
- Hold each "Why" against what a reason is. A page with no "Why" is given one if its evidence shows it, and retired if there is none to give. Where only a part of a page has a reason, keep that part and cut what is only liked.
- A page is not retired for being old, rare or seen once. A hunch you still cannot settle stays a hunch.
- Cut words, and sharpen each "When" until it says where the page applies and where it does not. Do not make a page vaguer to make it shorter.
The words of a page that is good are left alone. Use only what the pages hold.`;

/** What the agent is asked. */
export function askOf(asked: Asked): string {
  const pages = [...asked.pages].filter(([name]) => !asked.verdicts.dropped[name]).map(([name, text]) => read(name, text));
  const parts: string[] = [];
  parts.push(pages.length ? `The book holds these pages, in patterns/:\n${pages.map((page) => `- ${page.name}.md: ${page.title}. ${page.about}${page.larger.length ? ` Part of ${page.larger.map((larger) => `${larger}.md`).join(", ")}.` : ""}${asked.stands.has(page.name) ? ` (${asked.stands.get(page.name)})` : ""}`).join("\n")}` : "The book is empty.");
  const dropped = Object.entries(asked.verdicts.dropped);
  if (dropped.length) parts.push(`The designer turned these down. They are not their taste: do not write them again, under this name or another.\n${dropped.map(([name, one]) => `- ${name}.md: ${one.title}`).join("\n")}`);
  if (asked.tidy) return [...parts, TIDY].join("\n\n");
  if (asked.earlier.length) parts.push(`You have read these already. They are here only for what the new ones follow on from:\n\n${toldAll(asked.earlier)}`);
  parts.push(`New decisions, in order:\n\n${toldAll(asked.fresh)}`);
  parts.push("Bring the book up to date with the new decisions.");
  return parts.join("\n\n");
}

/** Runs the pattern agent. It never throws and never rejects. */
export async function writePatterns(asked: Asked, signal: AbortSignal): Promise<Wrote> {
  const wrote: Wrote = { pages: [], faulty: [] };
  let dir: string;
  let book: string;
  try {
    dir = mkdtempSync(join(tmpdir(), `talkman-patterns-${process.pid}-`));
  } catch (error) {
    return { ...wrote, failed: (error as Error).message };
  }
  try {
    book = join(dir, "book");
    mkdirSync(join(book, "patterns"), { recursive: true });
    // Only the words: the heads are kept by Talkman.
    for (const [name, text] of asked.pages) if (!asked.verdicts.dropped[name]) writeFileSync(join(book, "patterns", `${name}.md`), `${bodyOf(text)}\n`);
    writeFileSync(join(dir, "ask.json"), JSON.stringify({ parent: process.pid, book, scratch: dir } satisfies Handed));
  } catch (error) {
    remove(dir);
    return { ...wrote, failed: (error as Error).message };
  }

  /** The pages written or changed, and what is wrong with each. */
  function look(): { page: Page; wrong: string[] }[] {
    const names = readdirSync(join(book, "patterns")).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3));
    const all = new Map(names.map((name) => [name, read(name, readFileSync(join(book, "patterns", `${name}.md`), "utf8"))]));
    const changed = [...all.values()].filter((page) => page.body !== bodyOf(asked.pages.get(page.name) ?? ""));
    return changed.map((page) => ({ page, wrong: [...(asked.verdicts.dropped[page.name] ? ["the designer turned this pattern down"] : []), ...faults(page, all, asked.known)] }));
  }

  /** Why the model could not be asked, if its last reply says so. */
  let trouble: string | undefined;
  const went = await converse(
    {
      name: "patterns",
      agent: AGENT,
      cwd: book,
      dir,
      env: { TALKMAN_PATTERNS_ASK: join(dir, "ask.json") },
      prompt: askOf(asked),
      provider: asked.provider,
      model: asked.model,
      longest: longest(),
      repairs: REPAIRS,
      heard(record) {
        if (record.type !== "message_end" || record.message?.role !== "assistant") return;
        trouble = record.message.stopReason === "error" ? record.message.errorMessage || "no reason given" : undefined;
      },
      judge() {
        if (trouble) return null;
        const wrong = look().filter((one) => one.wrong.length);
        return wrong.length ? `These pages are not right yet:\n${wrong.map(({ page, wrong }) => `- patterns/${page.name}.md: ${wrong.join("; ")}.`).join("\n")}\nPut them right.` : null;
      },
      leaving() {
        try {
          for (const { page, wrong } of look()) {
            if (wrong.length) wrote.faulty.push(page.name);
            else wrote.pages.push(page);
          }
        } catch {
          // Nothing of it can be read.
        }
      },
    },
    signal,
  );
  const failed = signal.aborted ? "stopped" : went.timedOut ? "it took too long" : trouble ?? went.refused ?? (went.started ? undefined : "pi could not be started");
  // A page may link to one that is left out for a fault: then it is left out as well.
  for (let left = true; left; ) {
    const bad = new Set(wrote.faulty.filter((name) => !asked.pages.has(name)));
    const keep = wrote.pages.filter((page) => ![...page.body.matchAll(/\]\((?:\.\/)?([^)/\s]+)\.md\)/g)].some(([, to]) => bad.has(to)));
    left = keep.length < wrote.pages.length;
    wrote.faulty.push(...wrote.pages.filter((page) => !keep.includes(page)).map((page) => page.name));
    wrote.pages = keep;
  }
  return failed ? { pages: [], faulty: [], failed } : wrote;
}
