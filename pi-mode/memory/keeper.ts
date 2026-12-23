// The design memory as the mode sees it: decisions go in, the pattern agent is set to work on them when
// there is enough to learn from, and what is settled comes out for the prompt.
//
// - A decision is written down at once, from the files, with the patterns the model had when it did the work
//   (record.ts). No model is asked.
// - The pattern agent reads what is new once there are enough decisions, beside the designer and never in
//   their way (side.ts). Its question is always what the book should have prevented.
// - What it makes of them is used in the next request (book.ts), and what comes of that is the next decisions:
//   the book is tested by the work itself.
// - After many decisions it goes over the whole book with nothing new to read, to make it smaller and clearer.
//
// The memory is one for all of a designer's apps, so several Talkmans may share it: one at a time reads.
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { alive } from "../running.ts";
import { Book, type Page, partsOf, read as readPage, save, type Standing } from "./book.ts";
import { type Decision, type Made, memoryDir, Record, told } from "./record.ts";
import { writePatterns, type Wrote } from "./side.ts";

/** How far the record has been read, how many decisions have been read since the book was last gone over, and what the designer set. */
type State = { read?: number; since?: number; off?: boolean; provider?: string; model?: string };
type Level = "info" | "warning";
/** The part of pi's ui that is used. */
export type Ui = { select(title: string, options: string[]): Promise<string | undefined>; notify(text: string, level?: Level): void };

export type Needs = {
  /** The mode is on: only then does anything run. */
  live: () => boolean;
  /** The model the designer is on, when the pattern agent can be given it. */
  model: () => { provider: string; id: string } | undefined;
  notice: (text: string, level?: Level) => void;
  /** Told the names of the pages a pass added, once they are in the book. */
  learned?: (names: string[]) => void;
  dir?: string;
  /** Runs the pattern agent: another may be given for a test. */
  write?: typeof writePatterns;
};

/** How many new decisions there are to be before they are read, how long after the first is looked, in ms, and after how many the book is gone over. */
const batch = () => Number(process.env.TALKMAN_PATTERNS_BATCH) || 5;
const wait = () => Number(process.env.TALKMAN_PATTERNS_WAIT) || 20_000;
const tidyAfter = () => Number(process.env.TALKMAN_PATTERNS_TIDY) || 40;
/** The most read in one go, and how many before them are shown again. */
const MOST = 40;
const MOST_CHARACTERS = 60_000;
const EARLIER = 6;

const STANDINGS: { [S in Standing]: string } = { used: "in use", listed: "in use, by its situation only", faded: "no room for it", hunch: "a hunch, not used yet", dropped: "left out", retired: "retired" };
const USE = "Use it";
const LEAVE = "Leave it out";
const BACK = "Back";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export class Keeper {
  readonly book: Book;
  private readonly dir: string;
  private readonly record: Record;
  private readonly needs: Needs;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private reading: AbortController | null = null;
  /** After a pass that failed, where the record ended: it is tried again once enough has come after it. */
  private failedAt = 0;
  /** A going over that failed is not tried again by itself in this session. */
  private untidied = false;
  /** The patterns the model was last given. */
  private had: string[] = [];
  /** What was last said to have gone wrong, so that it is said once. */
  private trouble = "";

  constructor(needs: Needs) {
    this.needs = needs;
    this.dir = needs.dir ?? memoryDir();
    this.record = new Record(this.dir);
    this.book = new Book(this.dir, () => {
      const all = this.record.after();
      return new Map(all.map((one, i) => [one.decision.id, all.length - 1 - i]));
    });
  }

  private state(): State {
    try {
      return (JSON.parse(readFileSync(join(this.dir, "state.json"), "utf8")) as State) ?? {};
    } catch {
      return {};
    }
  }
  private set(more: State): void {
    mkdirSync(this.dir, { recursive: true });
    save(join(this.dir, "state.json"), `${JSON.stringify({ ...this.state(), ...more }, null, 2)}\n`);
  }

  get on(): boolean {
    return process.env.TALKMAN_PATTERNS !== "0" && !this.state().off;
  }

  /** Writes a decision down. A memory that cannot be written stops nothing: it is said once. */
  made(app: string, made: Made): void {
    try {
      if (this.on && this.record.add(app, { ...made, had: this.had })) this.wake();
    } catch (error) {
      this.failed(`A decision could not be written down: ${(error as Error).message}`);
    }
  }

  /** What the request about to be made carries, or null. */
  taste(): string | null {
    this.had = [];
    try {
      const taste = this.on ? this.book.taste() : null;
      this.had = taste?.full ?? [];
      return taste?.text ?? null;
    } catch {
      return null;
    }
  }

  /** Something happened: it is looked at in a while, together with what happens until then. */
  wake(): void {
    if (this.timer || !this.on) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.look();
    }, wait());
    this.timer.unref();
  }

  /** The session is over. A pass under way is dropped, and what it was reading is read the next time. */
  close(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.reading?.abort();
  }

  private failed(text: string): void {
    if (text === this.trouble) return;
    this.trouble = text;
    this.needs.notice(text, "warning");
  }

  private async look(): Promise<void> {
    try {
      if (!this.needs.live() || this.reading || !this.on) return;
      const { read = 0, since = 0 } = this.state();
      const enough = this.record.after(Math.max(read, this.failedAt)).length >= batch();
      if (!enough && (since < tidyAfter() || this.untidied)) return;
      const said = await this.work(!enough);
      if (said) this.needs.notice(said);
    } catch (error) {
      this.failed(`The pattern agent could not work: ${(error as Error).message}`);
    }
  }

  /** One pass of the pattern agent, over what is new or, to `tidy`, over the book. Gives what to say of it, or null when there is nothing to. */
  private async work(tidy: boolean): Promise<string | null> {
    if (this.reading || !this.lock()) return null;
    const reading = (this.reading = new AbortController());
    try {
      const { read = 0, since = 0, provider, model } = this.state();
      const all = this.record.after();
      // A record that was begun again is shorter than what was read of the one before.
      const start = all.length && read > all[all.length - 1].end ? 0 : read;
      const unread = all.filter((one) => one.end > start);
      const pages = this.book.texts();
      if (tidy ? !pages.size : !unread.length) return null;
      const fresh: typeof unread = [];
      let size = 0;
      for (const one of tidy ? [] : unread) {
        size += told(one.decision).length;
        if (fresh.length && (fresh.length === MOST || size > MOST_CHARACTERS)) break;
        fresh.push(one);
      }
      const before = all.length - unread.length;
      const ids = new Set(all.map((one) => one.decision.id));
      const on = provider && model ? { provider, id: model } : this.needs.model();
      const wrote: Wrote = await (this.needs.write ?? writePatterns)(
        {
          earlier: all.slice(Math.max(0, before - EARLIER), before).map((one) => one.decision),
          fresh: fresh.map((one) => one.decision),
          pages,
          verdicts: this.book.verdicts(),
          stands: new Map(this.book.standings().map(({ page, standing }) => [page.name, STANDINGS[standing]])),
          tidy,
          known: (id) => ids.has(id),
          provider: on?.provider,
          model: on?.id,
        },
        reading.signal,
      );
      if (wrote.failed) {
        if (tidy) this.untidied = true;
        else this.failedAt = all[all.length - 1].end;
        if (!reading.signal.aborted) this.failed(`The pattern agent could not read your decisions: ${wrote.failed}`);
        return null;
      }
      const put = new Set(wrote.pages.length ? this.book.put(wrote.pages, pages, `Talkman's pattern agent${on ? ` (${on.id})` : ""}`, tidy) : []);
      this.set(tidy ? { since: 0 } : { read: fresh[fresh.length - 1].end, since: since + fresh.length });
      this.trouble = "";
      // What was left over, or came meanwhile, and whether the book is due to be gone over.
      this.wake();
      const written = wrote.pages.filter((page) => put.has(page.name));
      const fresher = written.filter((page) => !pages.has(page.name) && !page.retired).map((page) => page.name);
      const added = fresher.length;
      if (added) this.needs.learned?.(fresher);
      const retired = written.filter((page) => page.retired).length;
      const changed = written.filter((page) => {
        const was = pages.has(page.name) ? readPage(page.name, pages.get(page.name)!) : null;
        return was && !page.retired && (was.problem !== page.problem || was.solution !== page.solution || was.why !== page.why || was.larger.join() !== page.larger.join());
      }).length;
      const said = [...(added ? [count(added, "new pattern")] : []), ...(changed ? [`${changed} put right`] : []), ...(retired ? [`${retired} retired`] : [])];
      return said.length ? `${tidy ? "The patterns were gone over" : "From your decisions"}: ${said.join(", ")}. /patterns shows them.` : null;
    } finally {
      this.reading = null;
      this.unlock();
    }
  }

  /** Reads everything that has not been read, one pass after another, and then goes over the book. Gives why it stopped, or null when it is done. */
  async readAll(passed: (left: number) => void = () => {}): Promise<string | null> {
    for (let left = Infinity; ; ) {
      this.trouble = "";
      await this.work(false);
      clearTimeout(this.timer);
      this.timer = undefined;
      const now = this.record.after(this.state().read ?? 0).length;
      if (this.trouble) return this.trouble;
      if (now >= left) return "Another Talkman is reading, or nothing could be read.";
      passed((left = now));
      if (!left) break;
    }
    await this.work(true);
    this.close();
    return this.trouble || null;
  }

  private get lockFile() {
    return join(this.dir, "reading.lock");
  }
  /** Takes the right to read, unless another Talkman that is still running has it. */
  private lock(): boolean {
    mkdirSync(this.dir, { recursive: true });
    for (let tries = 0; tries < 2; tries += 1) {
      try {
        writeFileSync(this.lockFile, String(process.pid), { flag: "wx" });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        if (this.held()) return false;
        this.unlock();
      }
    }
    return false;
  }
  private held(): boolean {
    try {
      const pid = Number(readFileSync(this.lockFile, "utf8"));
      return pid > 0 && pid !== process.pid && alive(pid);
    } catch {
      return false;
    }
  }
  private unlock(): void {
    try {
      unlinkSync(this.lockFile);
    } catch {
      // Not there.
    }
  }

  /** What a page rests on, counted from the record. */
  private ground(page: Page, decisions: Map<string, Decision>): string {
    const on = page.seen.map((id) => decisions.get(id)).filter((one): one is Decision => Boolean(one));
    const [sittings, apps] = [new Set(on.map((one) => one.session)).size, new Set(on.map((one) => one.app)).size];
    return `Seen in ${count(on.length, "decision")}${on.length > 1 ? `, in ${count(sittings, "sitting")} and ${count(apps, "app")}` : ""}.`;
  }

  /** `/patterns`: see its description in extension.ts. */
  async command(args: string, ui: Ui): Promise<void> {
    const say = (text: string, level: Level = "info") => this.needs.notice(text, level);
    const [word = "", ...rest] = args.trim().split(/\s+/);
    if (word === "off" || word === "on") {
      this.set({ off: word === "off" });
      if (word === "off") this.close();
      if (process.env.TALKMAN_PATTERNS === "0") return say("The patterns are switched off by TALKMAN_PATTERNS=0.", "warning");
      return say(word === "on" ? "Your decisions are written down, and patterns are made of them." : "Your decisions are no longer written down, and no pattern is used. What there is stays.");
    }
    if (word === "model") {
      const [provider, model] = rest;
      if (Boolean(provider) !== Boolean(model)) return say("/patterns model <provider> <id> names the model that writes the patterns, and /patterns model goes back to the one you are on.", "warning");
      this.set({ provider, model });
      return say(model ? `${model} writes the patterns.` : "The model you are on writes the patterns.");
    }
    if (word === "use" || word === "drop") {
      const page = rest.length === 1 ? this.book.judge(rest[0], word === "use") : null;
      if (!page) return say(`There is no pattern to ${word} by that name. /patterns lists them.`, "warning");
      return say(word === "use" ? `In use: ${page.title}.` : `Left out: ${page.title}.`);
    }
    if (word === "now" || word === "tidy") {
      const tidy = word === "tidy";
      if (!this.on) return say("The patterns are switched off. /patterns on switches them on.", "warning");
      if (this.reading) return say("The pattern agent is already reading.");
      const unread = this.record.after(this.state().read ?? 0).length;
      if (tidy ? !this.book.pages.length : !unread) return say(tidy ? "There are no patterns yet." : "There is no decision it has not read.");
      say(tidy ? "The pattern agent is going over the book." : `The pattern agent is reading ${count(unread, "decision")}.`);
      this.trouble = "";
      // Not waited for: pi goes on meanwhile.
      void this.work(tidy).then(
        (said) => (said ? say(said) : this.trouble ? undefined : say("The pattern agent is done. No pattern changed.")),
        (error) => this.failed(`The pattern agent could not work: ${(error as Error).message}`),
      );
      return;
    }
    if (word) return say("/patterns shows them. /patterns now, tidy, on, off, use <name>, drop <name> and model <provider> <id> do the rest.", "warning");
    await this.show(ui);
  }

  private async show(ui: Ui): Promise<void> {
    const order: Standing[] = ["used", "listed", "hunch", "faded", "retired", "dropped"];
    for (;;) {
      const listed = this.book
        .standings()
        .sort((a, b) => order.indexOf(a.standing) - order.indexOf(b.standing))
        .map((one) => ({ ...one, row: `${one.page.title || one.page.name} (${STANDINGS[one.standing]})` }));
      const unread = this.record.after(this.state().read ?? 0).length;
      const waiting = unread ? ` ${count(unread, "decision")} not read yet.` : "";
      const off = this.on ? "" : " They are switched off.";
      if (!listed.length) return this.needs.notice(`There are no patterns yet.${waiting || " They are made from what you decide while you design."}${off}`);
      const picked = await ui.select(`Your patterns, in ${this.book.dir}.${waiting}${off}`, listed.map((one) => one.row));
      const one = listed.find((candidate) => candidate.row === picked);
      if (!one) return;
      const { page, standing } = one;
      const live = new Map(listed.filter((each) => !["dropped", "retired"].includes(each.standing)).map((each) => [each.page.name, each.page]));
      const parts = partsOf([...live.values()]);
      const names = (heading: string, some: string[]) => {
        const titles = some.flatMap((name) => live.get(name)?.title ?? []);
        return titles.length ? `${heading}: ${titles.join("; ")}\n\n` : "";
      };
      const said = page.retired ? page.body.split("\n").slice(1).join("\n").trim() : `${page.hunch ? `${page.hunch}\n\n` : ""}${page.when ? `When: ${page.when}\n\n` : ""}Problem: ${page.problem}\n\nSolution: ${page.solution}\n\n${page.why ? `Why: ${page.why}\n\n` : ""}${names("Part of", page.larger)}${names("Made of", parts.get(page.name) ?? [])}${this.ground(page, new Map(this.record.after().map((each) => [each.decision.id, each.decision])))}`;
      const verdict = await ui.select(`${page.title || page.name}\n\n${said}`, [...(standing === "hunch" || (standing === "dropped" && !page.retired) ? [USE] : []), ...(standing === "dropped" || page.retired ? [] : [LEAVE]), BACK]);
      if (verdict === undefined) return;
      if (verdict !== BACK) this.book.judge(page.name, verdict === USE);
    }
  }
}
