// The dials on a website: the dials tool of dials/tool.ts, for site mode.
//
// On a site there is no code to bake, and the dials are a file of the site's own (dials.json, see dials.ts):
// a dial sets a CSS variable that tweaks.css reads. So most of what the dials tool does for an app is not
// needed here, and what is left is small:
//
// - After a run that changed a site's stylesheet, with the dials on, the dial agent (dials/side.ts, with the
//   site's rules) works on copies of the stylesheet and the dials file, and may rewrite a value into a var()
//   and add the dial for it. What it made is checked by reading it (siteCheck) and written into the run's own
//   step, so one undo takes the request and its dials back. It never slows the request, and a new step stops it.
// - A dial move a page tells is written into the dials file as one step of the line, which says its values.
//   Undo, redo, reset and versions then move the file as any other, and the page is sent it.
// - Before a run's step is made, a dial whose variable the stylesheet no longer reads is taken out of the
//   dials file, in the same step: the main agent may write a plain value where a dial was.
//
// It knows nothing of pi or of a page: the mode gives it what it needs.
import { basename, dirname, join, relative } from "node:path";
import { disk, type History, type Move, type Step } from "../steps.ts";
import { type Kept, lineOf, type Model, type Outcome, type Told as Shown, WROTE } from "../dials/tool.ts";
import { type Asked, type Made, makeDials, sweep, type Tried } from "../dials/side.ts";
import { DIALS, prune, readDials, siteCheck, type Told, withValues } from "./dials.ts";

const CSS = "tweaks.css";
/** What a site's dials file is when there is none yet: what the dial agent is given to add to. */
const NONE = "[]\n";
/** Talkman's ids for a site's groups, as the page knows them: the group's id after this. */
const OURS = "talkman:";

export type SiteNeeds = {
  history: () => History;
  live: () => boolean;
  tell: (told: Shown) => void;
  notice: (text: string, level?: "info" | "warning") => void;
  keep: (kept: Kept) => void;
  moved: (move: Move) => void;
  record: (outcome: Outcome) => void;
  /** The folder of the site the designer is on, or null while no page has said. */
  site: () => string | null;
  /** Where pi runs: paths are said from it. */
  cwd: string;
};

/** The dial agent at work for one step, on copies of the step's sites' stylesheets and dials files. */
type Side = { control: AbortController; turn: number; files: Asked["files"]; model: string | null; at: number; done: Promise<void>; made: Made | null; about?: string; up: boolean };

/** What the dial agent is told when its work cannot be used, read from the files; null when it can, or added nothing. */
export function siteComplaint(cwd: string, files: Asked["files"], texts: Map<string, string | null>, tried: Tried[]): string | null {
  const fix = "Put it right so that the page looks exactly as it did and every dial is read, changing nothing else. If you cannot, put both files back exactly as they were.";
  let changed = false;
  for (const [folder, pair] of pairsOf(files)) {
    const css = texts.get(pair.css.path) ?? pair.css.after;
    const dials = texts.get(pair.dials.path) ?? pair.dials.after;
    if (css === pair.css.after && dials === pair.dials.after) continue;
    changed = true;
    const checked = siteCheck({ cssBefore: pair.css.after, cssAfter: css, dialsBefore: pair.dials.after, dialsAfter: dials });
    if (!checked.ok) return `Your edit in ${relative(cwd, folder) || "."} was not accepted: ${checked.why}.\n${fix}`;
  }
  if (changed) return null;
  const failed = tried.find((call) => call.tool === "edit" && !call.ok);
  if (!failed) return null;
  return `Your edit of ${failed.path ?? "the file"} failed: ${failed.why ?? "no reason was given"}\nThe file is as it was. Make the edit again with text exactly as it is in the file now, changing nothing else, or leave the file as it is.`;
}

/** The dial agent's files, by their site's folder: the stylesheet and the dials file of each. */
function pairsOf(files: Asked["files"]): Map<string, { css: Asked["files"][number]; dials: Asked["files"][number] }> {
  const out = new Map<string, { css: Asked["files"][number]; dials: Asked["files"][number] }>();
  for (const file of files) {
    const folder = dirname(file.path);
    const pair = out.get(folder) ?? ({} as { css: Asked["files"][number]; dials: Asked["files"][number] });
    if (basename(file.path) === CSS) pair.css = file;
    else pair.dials = file;
    out.set(folder, pair);
  }
  return out;
}

/** How many dials a dials file has. */
const countOf = (text: string | null) => {
  const read = readDials(text);
  return read.ok ? read.groups.reduce((n, group) => n + Object.keys(group.controls).length, 0) : 0;
};

export class SiteDials {
  private readonly needs: SiteNeeds;
  private kept: Kept = { on: false };
  private side: Side | null = null;
  private running = false;
  private words: string[] = [];
  private requests: string[] = [];
  /** The steps made in the run under way. */
  private fresh = new Set<Step>();
  /** The turns a dial agent was started for. */
  private tried = new Set<number>();
  /** Values told while a run was under way: written as a move once it has settled. */
  private waiting: Told | null = null;

  constructor(needs: SiteNeeds) {
    this.needs = needs;
  }

  /** What dial agents of a pi that was killed left in the temp folder goes. Nothing of the dials is in a file that is not the site's own. */
  recover(): string | null {
    sweep();
    return null;
  }

  get on(): boolean {
    return this.kept.on;
  }

  restore(kept: Kept | undefined): void {
    this.kept = kept ? { ...kept } : { on: false };
  }

  show(): void {
    if (!this.needs.live()) return;
    this.needs.tell(this.kept.on ? { dials: this.side ? "making" : "on", dialsWhy: undefined } : { dials: undefined, dialsWhy: undefined, dialSet: undefined });
  }

  /** On, the panel is up with the site's dials; off, it goes, and the dials' values stay in the files. */
  async toggle(_model?: Model): Promise<void> {
    if (!this.kept.on) {
      this.kept.on = true;
      this.save();
      this.show();
      this.needs.notice("Dials are on.");
      return;
    }
    await this.stopSide("off");
    this.requests = [];
    this.kept.on = false;
    this.save();
    this.needs.tell({ dials: undefined, dialsWhy: undefined, dialSet: undefined });
    this.needs.notice("Dials are off.");
  }

  name(provider?: string, model?: string): void {
    this.kept = provider ? { ...this.kept, provider, model } : { on: this.kept.on };
    this.needs.notice(provider ? `The dials are made with ${model ? `${provider}/${model}` : provider}.` : "The dials are made with the session's model.");
    this.save();
  }

  asked(text: string): void {
    this.words.push(text);
  }

  async beforeRun(): Promise<void> {
    this.running = true;
  }

  request(text: string): boolean {
    if (!this.kept.on || !this.needs.live()) return false;
    if (text.trim()) this.requests.push(text.trim());
    return true;
  }

  moveLines(text: string): string {
    return text;
  }

  /** A site's dials are never in the way of a run: nothing is baked. */
  reach(): void {}

  get unbaked(): boolean {
    return false;
  }

  /**
   * Values a page tells for the site's dials, once for each move of the designer's: by the page's id for each
   * group. Those that differ from the file are one move, written into it as a step. While a run is under way
   * they wait for it to settle, so the run's step is its own.
   */
  values(told: Record<string, Record<string, unknown>>): void {
    if (!this.kept.on || !this.needs.live()) return;
    const byGroup: Told = {};
    for (const [id, values] of Object.entries(told)) if (id.startsWith(OURS)) byGroup[id.slice(OURS.length)] = values;
    if (this.running) {
      this.waiting = { ...this.waiting };
      for (const [id, values] of Object.entries(byGroup)) this.waiting[id] = { ...this.waiting[id], ...values };
      return;
    }
    this.write(byGroup);
  }

  private write(told: Told): void {
    const folder = this.needs.site();
    if (!folder) return;
    const path = join(folder, DIALS);
    const moved = withValues(disk.read(path), told);
    if (!moved) return;
    // What the dial agent is making is for dials as they were: it is given up.
    if (this.side) void this.stopSide("dial moved");
    const history = this.needs.history();
    history.touch(path);
    disk.write(path, moved.text);
    if (history.end(undefined, moved.move)) this.needs.moved(moved.move);
  }

  /** Before a run's step is made: a dial whose variable no stylesheet the run touched reads any more goes, in the same step. */
  closing(): void {
    const history = this.needs.history();
    for (const path of history.touching) {
      if (basename(path) !== CSS) continue;
      const dials = join(dirname(path), DIALS);
      const pruned = prune(disk.read(path) ?? "", disk.read(dials));
      if (pruned === null) continue;
      history.touch(dials);
      disk.write(dials, pruned);
    }
  }

  base(): null {
    return null;
  }

  inEffect(): [] {
    return [];
  }

  making(): Promise<void> | null {
    return this.side?.done ?? null;
  }

  get busy(): boolean {
    return Boolean(this.side);
  }

  async drop(): Promise<void> {
    await this.stopSide("session");
    this.requests = [];
  }

  async leave(): Promise<void> {
    await this.stopSide("closing");
    this.requests = [];
  }

  stepped(step: Step): void {
    this.fresh.add(step);
  }

  /**
   * A run has settled. Values told during it are written as a move. With the dials on, the dial agent is started
   * for the step this run made, once, or for what was said of the dials themselves. A dial agent for a step
   * that is no longer current is stopped; one that was done meanwhile is judged now.
   */
  settled(model: Model, how: { again?: boolean; panel?: boolean; keep?: boolean } = {}): void {
    this.running = false;
    if (how.again) return;
    const waiting = this.waiting;
    this.waiting = null;
    if (waiting) this.write(waiting);
    const words = this.words.join("\n");
    this.words = [];
    const fresh = this.fresh;
    this.fresh = new Set();
    const about = this.requests.join("\n");
    this.requests = [];
    const history = this.needs.history();
    const live = this.kept.on && this.needs.live();
    const made = Boolean(history.current && fresh.has(history.current));
    const side = this.side;
    let ended: Promise<void> = Promise.resolve();
    if (side && (history.turn !== side.turn || (about && how.panel && live))) ended = this.stopSide("new change");
    else if (side?.made) this.judge(side, side.made);
    if (!how.panel || !live) return;
    if (about) return this.start(made ? history.current : null, model, words, ended, about);
    if (!made || this.tried.has(history.turn)) return;
    this.start(history.current, model, words, ended);
  }

  /**
   * Starts the dial agent once the one before has ended. Its files are, for each site whose stylesheet `step`
   * changed (or, for what was said of the dials, the site the designer is on), the stylesheet before the step
   * and now, and the dials file as it is.
   */
  private start(step: Step | null, model: Model, words: string, after: Promise<void>, about?: string): void {
    const history = this.needs.history();
    const files: Asked["files"] = [];
    const folders = new Set((step?.changes ?? []).filter((change) => basename(change.path) === CSS && change.after !== null).map((change) => dirname(change.path)));
    if (!folders.size && about && this.needs.site()) folders.add(this.needs.site()!);
    for (const folder of folders) {
      const css = join(folder, CSS);
      const now = disk.read(css) ?? "";
      const change = step?.changes.find((one) => one.path === css);
      files.push({ path: css, before: change ? change.before : now, after: now });
      const dials = disk.read(join(folder, DIALS));
      files.push({ path: join(folder, DIALS), before: dials ?? NONE, after: dials ?? NONE });
    }
    if (!files.length) {
      if (about) this.needs.notice("No dials: there is no change yet to make them for.", "warning");
      return;
    }
    const chosen = this.kept.provider ? { provider: this.kept.provider, model: this.kept.model } : model ? { provider: model.provider, model: model.id } : {};
    const named = chosen.provider ? (chosen.model ? `${chosen.provider}/${chosen.model}` : chosen.provider) : null;
    const up = files.some((file) => basename(file.path) === DIALS && countOf(file.after) > 0);
    const side: Side = { control: new AbortController(), turn: history.turn, files, model: named, at: Date.now(), done: Promise.resolve(), made: null, ...(about ? { about } : {}), up };
    this.tried.add(history.turn);
    this.side = side;
    this.needs.tell({ dials: "making" });
    const asked: Asked = { cwd: this.needs.cwd, words, files, site: true, ...(about ? { about } : {}), ...chosen };
    // Earlier dials left out, when nothing was said of the dials: it is reminded once.
    let reminded = false;
    const judge = (texts: Map<string, string | null>, tried: Tried[]) => {
      const complaint = siteComplaint(this.needs.cwd, files, texts, tried);
      if (complaint || reminded || about) return complaint;
      const gone = files.filter((file) => basename(file.path) === DIALS && texts.get(file.path) !== file.after && countOf(texts.get(file.path) ?? null) < countOf(file.after));
      if (!gone.length) return null;
      reminded = true;
      return "Your edit leaves out dials the designer already has. Keep every earlier group in dials.json as it was, with its values, and its var() in tweaks.css, and change nothing else.";
    };
    side.done = (async () => {
      await after;
      await new Promise((done) => setImmediate(done));
      if (side.control.signal.aborted) return;
      const made = await makeDials(asked, side.control.signal, judge);
      if (this.side !== side || side.control.signal.aborted) return;
      if (this.running) side.made = made;
      else this.judge(side, made);
    })().catch((error) => {
      if (this.side !== side) return;
      this.side = null;
      this.ended(side, { outcome: "not started", exit: null, why: `it could not be started (${(error as Error)?.message ?? error})` });
      if (this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
    });
  }

  /**
   * What the dial agent made goes into the step it was made for, only when the step is still current, each
   * site's copies are in shape, and each real file still holds what the copies were made from.
   */
  private judge(side: Side, made: Made): void {
    this.side = null;
    const history = this.needs.history();
    const changed = side.files.flatMap((file) => {
      const text = made.texts.get(file.path);
      return text == null || text === file.after ? [] : [{ path: file.path, text }];
    });
    const did = { tried: made.tried, wrote: changed.map((file) => ({ path: relative(this.needs.cwd, file.path), text: file.text.length > WROTE ? `${file.text.slice(0, WROTE)}\n[cut: ${file.text.length - WROTE} more characters]` : file.text })), repairs: made.repairs, complaints: made.complaints };
    const end = (outcome: Omit<Outcome, "files" | "model" | "seconds">) => {
      this.ended(side, outcome.outcome === "panel" ? outcome : { ...outcome, ...did });
      if (this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
    };
    if (history.turn !== side.turn) return end({ outcome: "new change" });
    if (!made.started) return end({ outcome: "not started", exit: made.exit, ...(made.why ? { why: made.why } : {}), ...(made.refused ? { refused: made.refused } : {}) });
    if (made.timedOut) return end({ outcome: "too long" });
    if (!changed.length) {
      const edits = made.tried.filter((call) => call.tool === "edit");
      return end({ outcome: edits.length && edits.every((call) => !call.ok) ? "edits failed" : "no edit" });
    }
    for (const [, pair] of pairsOf(side.files)) {
      const checked = siteCheck({ cssBefore: pair.css.after, cssAfter: made.texts.get(pair.css.path) ?? pair.css.after, dialsBefore: pair.dials.after, dialsAfter: made.texts.get(pair.dials.path) ?? pair.dials.after });
      if (!checked.ok) return end({ outcome: "refused", why: checked.why });
    }
    // The real files are as the copies were made from: a dials file there was none of is still none.
    if (side.files.some((file) => (disk.read(file.path) ?? (basename(file.path) === DIALS ? NONE : null)) !== file.after)) return end({ outcome: "file changed" });
    try {
      history.amend(changed);
    } catch {
      return end({ outcome: "file changed" });
    }
    end({ outcome: "panel", repairs: made.repairs, complaints: made.complaints });
  }

  private ended(side: Side, outcome: Omit<Outcome, "files" | "model" | "seconds">): void {
    const whole: Outcome = { files: side.files.map((file) => relative(this.needs.cwd, file.path)), model: side.model, seconds: Math.round((Date.now() - side.at) / 100) / 10, ...outcome, ...(side.up && outcome.outcome !== "panel" ? { up: true } : {}), ...(side.about ? { about: side.about } : {}) };
    try {
      this.needs.record(whole);
    } catch {
      // A session that cannot be written to does not stop the dials.
    }
    const line = lineOf(whole);
    if (line && this.kept.on && this.needs.live()) this.needs.notice(line, "warning");
  }

  private async stopSide(by: string): Promise<void> {
    const side = this.side;
    if (!side) return;
    this.side = null;
    side.control.abort();
    this.ended(side, by === "new change" || by === "dial moved" ? { outcome: by } : { outcome: "stopped", by });
    await side.done;
    if (!this.side && this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
  }

  async beforeMove(kind: string): Promise<void> {
    await this.stopSide(kind);
  }

  /** After an undo, a redo, a reset or another version: the files moved, and the page is sent them as tweaks. */
  afterMove(): void {
    if (this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
  }

  private save(): void {
    this.needs.keep({ ...this.kept });
  }
}
