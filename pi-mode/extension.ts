// Talkman as a mode of pi. `/talkman` switches it on and off.
//
// While it is on, pi has Talkman's role in place of its own, with tools that only read and edit; a run is over
// when its edits are made, without the model being asked again; everything written for one thing asked is
// one step that `/undo` and `/redo` move without asking the model; and when a run ends, one line says what
// changed, worked out from the files and not from what the model said.
//
// While it is on, the designer's own page can also listen: it is told when pi is working, the file being
// edited and where in it, and each line the mode shows, and it can say things back. A change is written into
// its file while the model is still typing it, so the app shows it building, and the model is asked for no
// summary of its reasoning, which would hold each edit back.
//
// This file is only the wiring to pi. The history is in steps.ts, the words in outcome.ts, the rules in
// rules.ts, how a tool's path is read in paths.ts, where in a file an edit is in where.ts, the channel
// to the page in page.ts, what writes a change while it is still being typed in stream/, and what is asked
// of the model's reasoning in quiet.ts. What is learned from the designer's decisions is in memory/.
import { createEditToolDefinition, createReadToolDefinition, createWriteToolDefinition, type ExtensionAPI, type ExtensionContext, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { constants, readFileSync, writeFileSync } from "node:fs";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { type TSchema, Type } from "typebox";
import { join, relative, resolve } from "node:path";
import { dialled, ended, note, recovered, selected, went } from "./outcome.ts";
import { settingsFile } from "./keys.ts";
import { usedOf } from "./usage.ts";
import { Channel, type Drawing, type Picture, PORT } from "./page.ts";
import type { Said, SaidOf } from "./said.ts";
import { type Comment, describeComments, describeMarks, describeShapes } from "./pointed.ts";
import { fileOf } from "./paths.ts";
import { rangesOf } from "./lines.ts";
import { lineTools } from "./linetools.ts";
import { shown } from "./shown.ts";
import { changed, found, pathOf } from "./where.ts";
import { RULES, RULES_BY_LINE } from "./rules.ts";
import { quiet } from "./quiet.ts";
import { phaseOf, started } from "./phase.ts";
import { runningDir } from "./running.ts";
import { copyNotes, inside, sitesDir } from "./site.ts";
import { disk, type Move, type Moved, type Step } from "./steps.ts";
import { type Kept as HistoryKept, Versions } from "./versions.ts";
import { handoff, siteHandoff } from "./handoff.ts";
import { Records } from "./stream/record.ts";
import { type Early, Speculator } from "./stream/speculate.ts";
import { swapping } from "./stream/swap.ts";
import { autoEffort } from "./route/auto.ts";
import { chosenEffort, offeredEfforts } from "./route/effort.ts";
import { DEFAULT_TIERS, routing } from "./route/router.ts";
import { alsoFrom, tiersFrom } from "./route/tiers.ts";
import { asked as askedFor, type Choice, choicesFrom, offered } from "./picker.ts";
import { DIALS, DialTool, type Kept as DialsKept, MADE, type Outcome, type Told as DialsTold, whyOf } from "./dials/tool.ts";
import { outOf } from "./dials/held.ts";
import { Keeper } from "./memory/keeper.ts";
import { Shelf } from "./memory/listed.ts";
import type { Made } from "./memory/record.ts";
import { SiteDials } from "./site/tool.ts";

/** What the model may use while the mode is on: reading, searching, editing, and going back. */
const READ_AND_EDIT = ["read", "grep", "find", "edit", "write"];
const BACK = ["undo", "redo", "reset"];
/** The tool the model passes on what is said of the dials with. It is the model's only while the dials are on. */
const TO_DIALS = "dials";
/** pi's own, for when what was active before the mode is not known. */
const USUAL = ["read", "bash", "edit", "write"];
const WRITES = new Set(["edit", "write"]);
/**
 * Edits are made by line and not by matching text (see lines.ts and linetools.ts). A trial, switched on with
 * TALKMAN_EDIT=lines, so that the two ways can be measured side by side. Without it nothing here is different.
 */
const BY_LINE = process.env.TALKMAN_EDIT === "lines";
/**
 * A change is written into its file while the model is still typing it, so that the app shows it building
 * (see stream/). TALKMAN_STREAM=0 switches that off, and pi's own tools are then given nothing of it. It does
 * not go with the edit by line, and needs the app to have TypeScript: where it cannot be, the mode works as
 * it does without. Asked for by name, with TALKMAN_STREAM=1, the mode also says once why it cannot be.
 */
/**
 * Talkman for websites in the browser, with TALKMAN_SITE=1 (see site.ts): pi is in the folder kept for sites,
 * and each site's stylesheet and changes stand in for its source. Without it nothing here is different.
 */
const SITE = process.env.TALKMAN_SITE === "1";
// A site's files are no code that could be drawn while it is typed.
const STREAM = !SITE && process.env.TALKMAN_STREAM !== "0";
const STREAM_ASKED = !SITE && process.env.TALKMAN_STREAM === "1";
/**
 * How long the next piece of a change waits for the page to say that it drew the last one, in ms, when the
 * page says nothing: a piece that changes nothing to see is never said to be drawn.
 */
const HOLD = 400;
/**
 * While the mode is on the model is asked for no summary of its reasoning (see quiet.ts). With TALKMAN_QUIET=0
 * it is asked as pi asks.
 */
const QUIET = process.env.TALKMAN_QUIET !== "0";
const STATUS = "talkman";
/** Where pi's footer says which page is listening. */
const PAGE_STATUS = "talkman-page";
/** What other extensions can listen for: everything a page says. */
const PAGE_SAID = "talkman:page";
/** The footer slot that says pointing is on. */
const POINT_STATUS = "talkman-point";
/**
 * What other extensions are told when the mode is switched on or off: `{ on, ctx, until }`. `ctx` is a way to
 * pi's footer and notices. What one of them starts in answer it adds to `until`, and the switch waits for it.
 */
const MODE_SET = "talkman:mode";
/**
 * What the hearing says on pi's shared events when it starts or stops listening, or starts or stops hearing what
 * the computer plays: `{ on, computer }`, where `computer` is "on", "off", or "none" when it cannot be heard at all.
 */
const VOICE_SET = "talkman:voice";
/**
 * Whether pi was started with a model named. Then a new session is not put on the model that plays the
 * standard tier: whoever names one means it.
 */
const MODEL_NAMED = process.argv.some((arg) => /^--(model|models|provider)(=|$)/.test(arg));
/** What is kept in the session: the steps, the mode with the tools pi had before it, and notes not yet given. */
const HISTORY = "talkman-history";
const MODE = "talkman-mode";
const NOTE = "talkman-note";
/** What a page says of DialKit's versions. */
type VersionSaid = SaidOf<"version" | "select" | "remove" | "rename">;
/** How long an undo waits for a run it stopped to be over. */
const STOP_WAIT_MS = 10_000;

type Mode = { on: boolean; own?: string[] };
type Note = { text?: string; told?: boolean };
/** One run, or the part of it that answers one thing asked. */
type Run = { tried: Map<string, boolean>; calls: Map<string, string>; back: boolean };
const fresh = (): Run => ({ tried: new Map(), calls: new Map(), back: false });

/** A file's text, or null when it cannot be read: then it is simply not shown. */
function textOf(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** The words of what was asked. A voice that went on speaking asked the same again with more after it: only the last is kept. */
const wordsOf = (asked: { words: string }[]) => asked.filter((one, i) => !(asked[i + 1]?.words ?? "").startsWith(one.words)).map((one) => one.words).join("\n");

export default function talkman(pi: ExtensionAPI): void {
  // Asked first, so that where the run is has moved before any handler here reads it.
  /** Where pi's run is, shared with the routing and the hearing. */
  const piRun = phaseOf(pi);
  let on = false;
  /** The tools pi had before the mode was switched on, to give back when it is switched off. */
  let own: string[] | undefined;
  /** The versions, each a line of the history; `history()` is the selected one's, which undo and redo walk. */
  let versions = new Versions(disk, [], undefined, outOf);
  const history = () => versions.line;
  /** What was asked since the last step was made, for the next step to keep. */
  let askedSince: { words: string; pointed?: string }[] = [];
  /** What the model is to be told at its next turn about changes taken back or put forward. */
  let notes: string[] = [];
  /** For each file, whether its last edit could not be made ("" is an edit that never had a file). */
  let run = fresh();
  /** Those waiting for a run that was stopped to be over, to be given the step it left. */
  let settling: ((step: Step | null) => void)[] = [];
  /** Those waiting for the run under way to be over, to do what was asked of the versions meanwhile. */
  let idle: (() => void)[] = [];

  /** pi's footer and notices, as last given: what a page says arrives outside any of pi's own events. */
  let ui: ExtensionContext["ui"] | undefined;
  /** pi itself, as last given: what a page asks for is done as if asked at the terminal. */
  let last: ExtensionContext | undefined;
  /** How many pages are listening, and whether the one last heard from shows an error of its development server's. */
  let listening = 0;
  let failing = false;
  /** The page last heard from, as the footer names it. */
  let pageName = "";
  /**
   * Whether a page is watching that would say when a piece of a change fails on it. Only then is anything
   * drawn early. A page that shows an error already is not: its development server may load it afresh at
   * the next change to a file, and a piece is no file to be loaded on.
   */
  const watched = () => listening > 0 && !failing;
  /** The one that writes early is told whether a page is watching, and what waited for one goes on. */
  function watch() {
    if (!early) return;
    early.watch(watched());
    early.flush();
    soon();
  }
  /** A page put Talkman away: the mode is off, and the channel stays so that the page can start it again. */
  let resting = false;
  /** A line said when pi started, kept for the first page to say hello. */
  let unshown: string | null = null;
  const channel = new Channel({
    heard(said: Said) {
      if (said.type === "hello") {
        try {
          pageName = new URL(said.url).host;
        } catch {
          pageName = "";
        }
        ui?.setStatus(PAGE_STATUS, pageName ? `page · ${pageName}` : "page");
        // Kept in the session's record, so that whether a page was listening can be read afterwards.
        pi.appendEntry(PAGE_STATUS, { pages: listening, page: pageName });
        channel.log("notice", pageName ? `Page joined: ${pageName}` : "Page joined.");
        // What was put back when pi started, before any page was there to be shown it.
        if (unshown) channel.log("notice", unshown, { level: "warning" });
        unshown = null;
      }
      if (said.type === "hello" || said.type === "page") {
        const was = failing;
        failing = said.failing === true;
        if (failing !== was) channel.log(failing ? "trouble" : "notice", failing ? "The page is showing an error of its development server's." : "The page no longer shows an error.");
        watch();
      }
      // The page has drawn a piece and did not fail on it: the next piece need not wait any longer.
      if (said.type === "drawn" && early) {
        early.drawn(said.piece);
        early.flush();
        soon();
      }
      // Something went wrong on the page while a change is drawn early. Whatever the cause, what was written
      // early is taken back at once: the app is whole again, and the change is made when the tool makes it.
      if (said.type === "error" && early?.showing()) {
        channel.log("trouble", `The page failed while a change was drawn, and what was drawn was taken back: ${said.message}`);
        early.standDown();
      }
      // Pointing may be switched from the page or from another tool: pi shows how it stands either way.
      if (said.type === "point") ui?.setStatus(POINT_STATUS, said.on ? "pointing" : undefined);
      if (said.type === "keys" && ui) notice(ui, `Hold to point: ${said.keys.map((one) => one.join(" + ")).join(", or ")}. Saved.`, "info");
      // A page may ask for the last change to be taken back or put back, or for every change to be, as `/undo`, `/redo` and `/reset` do.
      if ((said.type === "undo" || said.type === "redo" || said.type === "reset") && on && last) void go(said.type, last);
      // A page may pick the model, from those offered.
      if (said.type === "model" && on && last) void pick(said.id, last).catch((error) => ui?.notify(`The model could not be changed: ${error}`, "warning"));
      // A page may pick the effort: auto, or a fixed one.
      if (said.type === "effort" && on && last) {
        const picked = chosenEffort(said.level);
        if (picked) effort.choose(picked, last);
      }
      // A page may send what was drawn on it with the pencil.
      if (said.type === "drawing" && on && last) sendDrawing(said, last);
      // A page may switch the dials tool, as `/dials` does.
      if (said.type === "dials" && on && last) void dials.toggle(last.model);
      if (said.type === "dialValues" && on) dials.values(said.values);
      // A page may make, select, remove and rename versions, while the dials are on: they are DialKit's.
      if ((said.type === "version" || said.type === "select" || said.type === "remove" || said.type === "rename") && on && last && dials.on) void versioned(said, last);
      // What is typed on the status panel's line is asked as if typed here. While pi works it is what it does next.
      if (said.type === "ask" && on && last && said.text.trim()) pi.sendUserMessage(said.text.trim(), last.isIdle() ? undefined : { deliverAs: "followUp" });
      // And the comments left on it.
      if (said.type === "comments" && on && last) sendComments(said.comments, last);
      // A page's End puts Talkman away: the mode is off, as `/talkman` leaves it, but the page is still answered,
      // so that it can start Talkman again.
      if (said.type === "end" && on && last) {
        const ctx = last;
        setTimeout(async () => {
          resting = true;
          await switchMode(false, ctx);
          if (on) resting = false;
        }, 0);
      }
      // A page's Stop stops what pi is doing, as Escape here does. The mode stays on. A run is stopped where its
      // phase is kept, so that the routing and the hearing know it was; anything else pi is busy with, by pi.
      if (said.type === "stop" && on && last && !last.isIdle() && !piRun.stop()) last.abort();
      if (said.type === "start" && !on && resting && last) {
        const ctx = last;
        setTimeout(() => void switchMode(true, ctx), 0);
      }
      pi.events.emit(PAGE_SAID, said);
    },
    pages(count) {
      const had = listening;
      listening = count;
      if (count === 0) ui?.setStatus(PAGE_STATUS, undefined);
      if (count === 0 && had > 0) pi.appendEntry(PAGE_STATUS, { pages: 0 });
      watch();
    },
    patterns: () => (listable() ? shelf.list() : null),
    handoff: () => (on ? handoffText() : null),
    }, { keysFile: settingsFile(), running: { dir: runningDir(), cwd: process.cwd() }, ...(SITE ? { site: { dir: sitesDir() } } : {}) });
  // The notes that tell the model what a site's files are, where pi finds a project's notes.
  if (SITE) copyNotes(sitesDir());
  /** In site mode, the folder of the site of the page the designer is on, by its whole path, or null while no page has said. */
  function siteFolder(): string | null {
    const page = SITE ? channel.sitePage : null;
    return page ? resolve(sitesDir(), page.folder) : null;
  }
  /**
   * In site mode, the line that says which page the designer is on and where its site's files are, or null
   * while none has said. The folder is named by its whole path: pi shows the model notes from the folders
   * above this one too, and a folder of the same name may be beside them, from before.
   */
  function pageLine(): string | null {
    const folder = siteFolder();
    return folder ? `Page: ${channel.sitePage!.url} (its files are in ${folder}/)` : null;
  }
  /** In site mode, whether a write to this file is refused: it is not in the sites' folder. */
  const outside = (file: string) => SITE && !inside(file, sitesDir());
  /**
   * What the mode says in the terminal is also a line of the page's status panel: whoever looks only at the
   * page sees it there. What says how a run ended is not said here, but as an outcome.
   */
  function notice(to: ExtensionContext["ui"], text: string, level: "info" | "warning" | "error" = "info") {
    to.notify(text, level);
    channel.log("notice", text, { level });
  }
  // A page is told whether pi is listening for a voice. Until the hearing says so, this pi has none.
  channel.tell({ hearing: "none" });
  /** What the hearing last said, to say in the status panel only what is new. */
  let heardAs = "";
  pi.events.on(VOICE_SET, (data) => {
    const { on: hears, computer, mics, mic, speaking } = data as { on?: boolean; computer?: string; mics?: unknown; mic?: unknown; speaking?: boolean };
    // While a voice is heard the page's light says so.
    channel.tell({ speaking: hears && speaking === true ? true : undefined });
    // The microphones there are to choose from, where the hearing can say.
    const known = (Array.isArray(mics) ? mics : []).filter((one): one is { id: string; name: string } => Boolean(one) && typeof one.id === "string" && typeof one.name === "string").map(({ id, name }) => ({ id, name }));
    channel.tell({ hearing: hears ? undefined : "off", computer: computer === "on" || computer === "off" ? computer : undefined, mics: known.length ? known : undefined, mic: known.length && typeof mic === "string" ? mic : undefined });
    const now = !hears ? "Not listening." : computer === "on" ? "Listening, and hearing the computer too." : "Listening.";
    if (now !== heardAs && (hears || heardAs)) channel.log("notice", now);
    heardAs = now;
  });
  /** What a page is told of whether a change can be put back, and whether there is any change to reset. */
  const redo = () => (history().canRedo ? (true as const) : undefined);
  const reset = () => (history().canReset ? (true as const) : undefined);

  /** What a page is told of the versions: only while the dials are on, since they are DialKit's. */
  const tellVersions = () => channel.tell(on && dials.on ? { versions: versions.list, version: versions.selected } : { versions: undefined, version: undefined });
  /** The handoff for the version selected: the files with the dials that are up written in as plain values. On a site, its overrides. */
  function handoffText(): string {
    const name = versions.list.find((one) => one.id === versions.selected)?.name ?? "";
    if (SITE) return siteHandoff({ name, trail: versions.trail(), first: versions.first, now: disk.read, cwd: resolve(sitesDir()) });
    const base = dials.base();
    const now = (path: string) => base?.files.find((file) => file.path === path)?.plain ?? disk.read(path);
    return handoff({ name, trail: versions.trail(), first: versions.first, now, dials: dials.inEffect(), cwd: process.cwd() });
  }

  // The design memory (see memory/keeper.ts): it is told of every decision, and gives what is settled for the prompt.
  const memory = new Keeper({
    live: () => on,
    // The model that stands for the routing is this pi's own, and another pi does not know it.
    model: () => (last?.model && last.model.provider !== "talkman" ? { provider: last.model.provider, id: last.model.id } : undefined),
    notice: (text, level) => (ui ? notice(ui, text, level) : channel.log("notice", text, { level })),
  });
  // The patterns as a page lists them (see memory/listed.ts). The book is looked at every little while, while a
  // page is there to be told: a pattern may come from this pi's pattern agent or from another Talkman's.
  const shelf = new Shelf(memory.book);
  // What is in the book now is what there was: only what comes after this is new.
  shelf.look();
  const listable = () => on && memory.on;
  const lookAtPatterns = () => {
    if (channel.isOpen) channel.tell({ patterns: (listable() && shelf.look()) || undefined });
  };
  const lookingAtPatterns = setInterval(lookAtPatterns, Number(process.env.TALKMAN_PATTERNS_LOOK) || 2000);
  lookingAtPatterns.unref();
  /** Writes a decision of the designer's down, under the app it was made in, or the website. */
  const decided = (made: Made) => memory.made(siteFolder() ?? process.cwd(), made);
  /** A change taken back or put back, whether they pressed for it or said it. */
  function decidedBack(kind: "undo" | "redo" | "reset", moved: Moved | null, said: string) {
    if (moved?.moved) decided({ kind, asked: wordsOf(askedSince), what: moved.dial ? `${kind === "undo" ? "A dial back" : "A dial forward"}: ${dialled(moved.dial)}` : said });
  }

  /** The tools the model has while the mode is on. */
  const modeToolNames = () => [...READ_AND_EDIT, ...BACK, ...(dials.on ? [TO_DIALS] : [])];
  // The dials tool (see dials/tool.ts), or on a site its own (site/tool.ts). Here it is only given what it needs and told when things happen.
  const needs = {
    history,
    live: () => on,
    tell: (told: DialsTold) => channel.tell(told),
    notice: (text: string, level?: "info" | "warning") => (ui ? notice(ui, text, level) : channel.log("notice", text, { level })),
    keep(kept: DialsKept) {
      pi.appendEntry(DIALS, kept);
      tellVersions();
      // The model can pass on what is said of the dials only while they are on.
      if (on && pi.getActiveTools().includes(TO_DIALS) !== kept.on) pi.setActiveTools(modeToolNames());
    },
    record: (outcome: Outcome) => pi.appendEntry(MADE, outcome),
    moved(move: Move) {
      const said = dialled(move);
      decided({ kind: "dial", what: said });
      ui?.notify(said, "info");
      channel.log("outcome", said, { ok: true });
      if (last) show(last, said);
    },
    cwd: process.cwd(),
  };
  const dials: DialTool | SiteDials = SITE ? new SiteDials({ ...needs, site: () => siteFolder() }) : new DialTool({
    ...needs,
    stepped(step) {
      const line = ended({ step, failed: [], aborted: false, cwd: process.cwd() });
      ui?.notify(line, "info");
      channel.log("outcome", line, { ok: true });
      if (last) show(last, line);
    },
    beside: join(process.cwd(), "node_modules", ".cache", "talkman"),
  });

  pi.registerFlag("talkman", { description: "Start in Talkman mode", type: "boolean", default: false });

  // The model picker. The status panel offers the models that play the tiers in the tier settings, and a
  // click picks one for the session, as `/model` would. It is the designer's convenience: nothing in the
  // mode asks which model is in use. Only those pi knows and is signed in to are offered, and where the
  // settings cannot be read, none is.
  let choices: Choice[] = [];
  try {
    const settings = readFileSync(process.env.TALKMAN_TIERS || DEFAULT_TIERS, "utf8");
    choices = choicesFrom(tiersFrom(settings), alsoFrom(settings));
  } catch {
    // The routing says what is wrong with them.
  }
  /** Those of them pi can use now: the ones it knows and is signed in to. Only these are offered. */
  let usable: Choice[] = [];
  async function findUsable(ctx: ExtensionContext) {
    try {
      const all = await ctx.modelRegistry.getAvailable();
      usable = choices.filter((choice) => all.some((model) => model.provider === choice.provider && model.id === choice.model));
    } catch {
      usable = [];
    }
  }
  /** Tells the pages the model in use and those offered. */
  const tellModel = (ctx: ExtensionContext) => channel.tell({ model: on ? offered(usable, ctx.model) : undefined });
  /** The name a model is shown by: its label where it is one of those offered. */
  const modelName = (model: { provider: string; id: string; name?: string }) => askedFor(choices, `${model.provider}/${model.id}`)?.label ?? model.name ?? model.id;
  /** Puts the session on one of the models offered. Gives whether it is now on it. */
  async function setModel(choice: Choice, ctx: ExtensionContext): Promise<boolean> {
    const model = ctx.modelRegistry.find(choice.provider, choice.model);
    if (!model) {
      notice(ctx.ui, `pi does not know the model ${choice.id}.`, "warning");
      return false;
    }
    if (ctx.model && ctx.model.provider === model.provider && ctx.model.id === model.id) return true;
    if (await pi.setModel(model)) return true;
    notice(ctx.ui, `pi is not signed in to ${choice.label}'s provider (${choice.provider}), so the model stays as it is.`, "warning");
    return false;
  }
  /** A page asks for a model. A run stays with the model it began on, so it is picked only between runs. */
  async function pick(id: string, ctx: ExtensionContext) {
    const choice = askedFor(usable, id);
    if (!choice) return;
    if (!ctx.isIdle()) {
      notice(ctx.ui, "The model can be changed when pi has finished.", "warning");
      return;
    }
    await setModel(choice, ctx);
  }
  pi.on("model_select", async (event, ctx) => {
    if (!on) return;
    channel.log("notice", `Model: ${modelName(event.model)}`);
    tellModel(ctx);
    tellEffort();
  });

  // Sending each ask to the right size of model (a trial): it does something only when talkman/auto is the model chosen.
  const route = routing(pi);
  // An effort called auto: how hard the model thinks is chosen for each ask, whatever the model. Off unless
  // chosen (`/effort auto`, or TALKMAN_EFFORT=auto). A selector switches it through this.
  const effort = autoEffort(pi);
  // The effort selector, beside the model picker: the status panel offers auto and a few fixed efforts, and a
  // click picks one, as `/effort` would.
  // A model that cannot be told how hard to think is offered none.
  const tellEffort = () => channel.tell({ effort: on && last?.model?.reasoning ? offeredEfforts(effort.auto(), effort.effort()) : undefined });
  effort.onChange(tellEffort);

  // Writing early. While the model is still typing an edit, what its file will most likely hold is written
  // each time that is safe, so the app's own dev server shows the change building. pi's own tool then runs
  // as it always did, on the file as it truly is, and what it writes is the change. Until then what is in
  // the file is ahead of the truth: what a change is measured from, and what undo goes back to, is asked of
  // `truly`.
  /** The one that writes early, from when the mode is first on. Null when nothing is written early. */
  let early: Speculator | null = null;
  let asked = false;
  /** Asked for by name, it has said that no page is there to draw a change on while it is typed. */
  let saidNoPage = false;
  /** A folder beside the app's files that no dev server watches. */
  const beside = join(process.cwd(), "node_modules", ".cache", "talkman");
  /** Each write is made there and put in the file's place whole. */
  const files = swapping(beside);
  /**
   * What each file truly holds while a part of a change is in it, kept there on disk. A pi that is closed
   * takes back what it has drawn. One that is killed outright cannot, and this is what the next one goes by.
   */
  const records = new Records(beside, process.cwd());
  /** A try at writing early that came too soon after the last is made when its time comes. */
  let later: ReturnType<typeof setTimeout> | undefined;

  /**
   * Puts back every file that a pi which is gone left holding a part of a change, and says so. It is looked
   * for when pi starts, with the mode on or off and whatever is switched off, and when the mode is switched on.
   */
  function mend(ctx: ExtensionContext) {
    const line = recovered(records.recover(), ctx.cwd);
    if (line) notice(ctx.ui, line, "warning");
  }

  /** Makes ready to write early, the first time the mode is on. Where that cannot be, it says why if it was asked for by name. */
  function ready(ctx: ExtensionContext) {
    if (!STREAM || asked) return;
    asked = true;
    if (BY_LINE) {
      if (STREAM_ASKED) notice(ctx.ui, "TALKMAN_STREAM does nothing together with TALKMAN_EDIT=lines: changes are not drawn while they are typed.", "warning");
      return;
    }
    const cwd = ctx.cwd;
    const made = new Speculator({
      appDir: cwd,
      files,
      record: records,
      resolve: (path) => fileOf(path, cwd),
      hold: HOLD,
      watched: watched(),
      // The page is told that a change is being drawn early, with the lines drawn so far as they are in what
      // was written, and the number of the piece. It keeps its outline where it is meanwhile, listens for
      // the page failing, and says when the piece is drawn. When what was drawn is taken back it is told
      // that nothing is being edited, and the outline goes.
      wrote(write: Early) {
        const lines = write.text === null ? [] : changed(write.truly, write.text);
        channel.tell(lines.length ? { file: relative(cwd, write.path), at: { path: write.path, lines, written: false, early: true, piece: write.piece } } : { at: null });
      },
    });
    if (made.available) early = made;
    else if (STREAM_ASKED) notice(ctx.ui, "This app has no TypeScript to check half-written code with, so changes are not drawn while they are typed.", "warning");
  }
  function soon() {
    if (later !== undefined || !early) return;
    const wait = early.due();
    if (wait === null) return;
    later = setTimeout(() => {
      later = undefined;
      early?.flush();
      soon();
    }, wait);
  }
  /** What a file truly holds: what is written early is not yet the file. Null when it is not there. */
  const truly = (path: string): string | null => {
    const held = early?.held(path);
    return held ? held.text : textOf(path);
  };
  /**
   * What a tool is to take a file to hold where that is not what is in it: the file as it truly is. Null
   * where the file is to be read. Where there truly is no file it fails as reading one that is not there does.
   */
  const ahead = (path: string): string | null => {
    const held = early?.held(path);
    if (!held) return null;
    if (held.text === null) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: "ENOENT" });
    return held.text;
  };
  /**
   * pi's own edit and write reach the files through here, unless writing early is switched off. They are
   * given the file as it truly is, so each does exactly what it would have done, and what they write is put
   * in place whole. With the mode off, and where nothing is written early, this is what pi does by itself.
   */
  const io = {
    async readFile(path: string): Promise<Buffer> {
      const text = ahead(path);
      return text === null ? readFile(path) : Buffer.from(text, "utf8");
    },
    async writeFile(path: string, content: string): Promise<void> {
      if (on && early) {
        files.keep(path, content);
        // What the file holds now is the tool's own, and true: it goes off the record.
        records.release(path);
      } else await writeFile(path, content, "utf-8");
    },
    async access(path: string): Promise<void> {
      ahead(path);
      await access(path, constants.R_OK | constants.W_OK);
    },
    async mkdir(dir: string): Promise<void> {
      await mkdir(dir, { recursive: true });
    },
  };

  /** The mode's line in pi's footer. A line that says what happened is also told to the page. */
  const show = (ctx: ExtensionContext, line?: string) => {
    ctx.ui.setStatus(STATUS, on ? (line ? `talkman · ${line}` : "talkman") : undefined);
    if (on && line) channel.tell({ line, redo: redo(), reset: reset() });
  };

  /** Tells other extensions the mode was switched, and waits for what they do about it. */
  async function announce(ctx: ExtensionContext) {
    const until: Promise<unknown>[] = [];
    pi.events.emit(MODE_SET, { on, ctx, until });
    await Promise.allSettled(until);
  }

  /** The channel to the page is open while the mode is on, and only then. The mode works the same without it. */
  async function page(ctx: ExtensionContext) {
    ui = ctx.ui;
    last = ctx;
    if (!on && resting && channel.isOpen) {
      channel.rest();
      ctx.ui.setStatus(POINT_STATUS, undefined);
      return;
    }
    resting = false;
    channel.wake();
    if (!on) {
      channel.close();
      ctx.ui.setStatus(POINT_STATUS, undefined);
      channel.tell({ working: false, file: null, line: null, at: null });
      return;
    }
    if (channel.isOpen) return;
    const port = Number(process.env.TALKMAN_PAGE_PORT ?? PORT);
    // Another pi in the mode, for another app, may have the port: this one then answers on a port of its own,
    // and its app's page is sent there (see page.ts).
    try {
      await channel.join(port);
    } catch (error) {
      notice(ctx.ui, `The page will not be told what pi does: ${error}`, "warning");
    }
  }
  /**
   * Tells the page the file an edit is to, and the lines it will replace when the call's arguments say: the
   * file as it is now is searched for each text to be replaced. A whole file to be written says nothing of where.
   */
  function point(file: string, cwd: string, args: unknown) {
    const edits = (args as { edits?: unknown } | undefined)?.edits;
    const text = Array.isArray(edits) ? textOf(file) : null;
    // An edit by line says where it is by number; one by text is searched for.
    const named = Array.isArray(edits) ? rangesOf(edits as { from?: unknown; to?: unknown }[]) : [];
    const lines = named.length ? named : text === null ? [] : found(text, edits as { oldText?: unknown }[]);
    channel.tell({ file: relative(cwd, file), at: lines.length ? { path: file, lines, written: false } : null });
  }
  /** The mode's tools are active: only the mode makes undo and redo so. */
  const modeTools = () => pi.getActiveTools().some((name) => BACK.includes(name));

  /**
   * The mode, the steps and the notes as the session's current branch has them. pi has already put back the
   * tools the session last had, which may be the mode's own, so what pi had before the mode is read from
   * the session and never from what is active now.
   */
  async function restore(ctx: ExtensionContext, reason: string) {
    // A panel of the history being left is taken down before the history is read again.
    if (dials.busy) await dials.drop();
    const entries: HistoryKept[] = [];
    let mode: Mode | undefined;
    let dialsKept: DialsKept | undefined;
    notes = [];
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "custom") continue;
      if (entry.customType === HISTORY) entries.push(entry.data as HistoryKept);
      if (entry.customType === MODE) mode = entry.data as Mode;
      if (entry.customType === DIALS) dialsKept = entry.data as DialsKept;
      if (entry.customType === NOTE) {
        const kept = entry.data as Note;
        if (kept.told) notes = [];
        else if (kept.text) notes.push(kept.text);
      }
    }
    versions = new Versions(disk, entries, (entry) => pi.appendEntry(HISTORY, entry), outOf);
    askedSince = [];
    dials.restore(dialsKept);
    channel.tell({ redo: redo(), reset: reset() });
    run = fresh();
    const flag = pi.getFlag("talkman") === true;
    // The flag is for the start of pi. After that the session says, so moving in its tree does not switch the mode back on.
    const was = on;
    on = mode ? (flag && reason === "startup") || mode.on : flag && reason !== "tree";
    own = mode?.own ?? (modeTools() ? USUAL : pi.getActiveTools());
    if (on !== was) changeOver();
    if (on) ready(ctx);
    if (on) pi.setActiveTools(modeToolNames());
    else if (modeTools()) pi.setActiveTools(own);
    if (on !== (mode?.on ?? false)) pi.appendEntry(MODE, { on, own } satisfies Mode);
    if (on || was) show(ctx);
    await page(ctx);
    dials.show();
    tellVersions();
    // A new session started in the mode begins on the model that plays the standard tier, unless one was
    // named. A session carried on has the mode on record, and keeps the model it had.
    if (on) await findUsable(ctx);
    if (on && !mode && reason === "startup" && !MODEL_NAMED && usable[0]?.id === choices[0]?.id) await setModel(usable[0], ctx);
    tellModel(ctx);
    tellEffort();
    if (on !== was) await announce(ctx);
  }

  pi.on("session_start", async (event, ctx) => {
    mend(ctx);
    ui = ctx.ui;
    unshown = dials.recover();
    await restore(ctx, event.reason);
    // What was decided the last time and not read then.
    memory.wake();
  });
  pi.on("session_tree", async (_event, ctx) => restore(ctx, "tree"));

  pi.registerCommand("talkman", {
    description: "Switch Talkman mode on or off: small changes to a running app, one undoable step for each thing asked",
    handler: async (args, ctx) => {
      const asked = args.trim().toLowerCase();
      await switchMode(asked === "on" ? true : asked === "off" ? false : !on, ctx);
    },
  });

  /** Switches the mode, from `/talkman` or from a page's End. */
  async function switchMode(next: boolean, ctx: ExtensionContext) {
      // A run is all in the mode or all out of it, so that what it writes is never half a step.
      if (!ctx.isIdle()) {
        notice(ctx.ui, "Talkman mode can be switched when pi has finished.", "warning");
        return;
      }
      // Nothing of the dials is left in a file once the mode is off. Done first, so the switch itself is as it was.
      if (!next && on && dials.busy) await dials.leave();
      if (next !== on) {
        on = next;
        changeOver();
        if (on) {
          own = modeTools() ? USUAL : pi.getActiveTools();
          pi.setActiveTools(modeToolNames());
          mend(ctx);
          ready(ctx);
        } else {
          pi.setActiveTools(own ?? USUAL);
        }
        pi.appendEntry(MODE, { on, own } satisfies Mode);
        ctx.ui.setStatus(STATUS, on ? "talkman" : undefined);
        await page(ctx);
        dials.show();
        tellVersions();
        if (on) await findUsable(ctx);
        tellModel(ctx);
        tellEffort();
        await announce(ctx);
      }
      notice(ctx.ui, on ? "Talkman mode is on. Say what to change. /undo and /redo move one change at a time, and /talkman leaves." : "Talkman mode is off.", "info");
  }

  /** What was written since the last thing asked is one step, and one line says what changed. */
  function close(ctx: ExtensionContext, aborted: boolean, over = true): Step | null {
    // On a site, a dial whose variable the run took out of the stylesheet goes with it, in the same step.
    if (dials instanceof SiteDials) dials.closing();
    const step = history().end(askedSince.map((one) => one.words).filter(Boolean).join("\n") || undefined);
    if (step) decided({ kind: "change", asked: wordsOf(askedSince), pointed: askedSince.map((one) => one.pointed).filter(Boolean).join("\n"), changes: step.changes });
    askedSince = [];
    // The dials tool is told of every step, partway through a run or at its end.
    if (step) dials.stepped(step);
    const failed = [...run.tried].filter(([, bad]) => bad).map(([path]) => path);
    const line = ended({ step, failed, aborted, cwd: ctx.cwd });
    // An answer in words, or the model going back, is not announced: only what was done to the files, or tried.
    if (step || run.tried.size) ctx.ui.notify(line, step && !failed.length ? "info" : "warning");
    // The page is told the run is over and what it did at once, so it never sees one without the other.
    const said = step || !run.back;
    if (said || run.tried.size) channel.log("outcome", line, step && !failed.length ? { ok: true } : {});
    channel.tell({ file: null, at: null, redo: redo(), reset: reset(), ...(over ? { working: false } : {}), ...(said ? { line } : {}) });
    if (said) show(ctx, line);
    run = fresh();
    return step;
  }

  async function go(kind: "undo" | "redo" | "reset", ctx: ExtensionContext) {
    if (!ctx.isIdle()) {
      // Only an undo or a reset, in the mode, stops a run. An undo takes back what that run wrote, and nothing
      // before it; a reset takes back that and every change before it.
      if (kind === "redo" || !on || !started(piRun.phase)) {
        notice(ctx.ui, "pi is working. Try again when it has finished.", "warning");
        return;
      }
      const settled = new Promise<Step | null>((done) => settling.push(done));
      piRun.stop();
      const step = await Promise.race([settled, new Promise<null>((done) => setTimeout(() => done(null), STOP_WAIT_MS).unref())]);
      if (!step && kind === "undo") {
        const line = "Stopped before it changed anything.";
        ctx.ui.notify(line, "info");
        channel.log("outcome", line);
        show(ctx, line);
        return;
      }
    }
    await dials.beforeMove(kind);
    const moved = kind === "undo" ? history().undo() : kind === "redo" ? history().redo() : history().reset();
    const said = went(kind, moved, ctx.cwd);
    ctx.ui.notify(said, moved?.moved ? "info" : "warning");
    channel.log("outcome", said, moved?.moved ? { ok: true } : {});
    show(ctx, said);
    decidedBack(kind, moved, said);
    dials.afterMove();
    // A dial moved back or forward changes nothing the model reads.
    if (moved?.moved && !moved.dial) {
      const text = note(kind, moved, ctx.cwd);
      notes.push(text);
      pi.appendEntry(NOTE, { text } satisfies Note);
    }
  }

  /** What a page says of the versions is done one at a time, in the order it was said. */
  let versioning: Promise<void> = Promise.resolve();
  function versioned(said: VersionSaid, ctx: ExtensionContext): Promise<void> {
    versioning = versioning.then(() => version(said, ctx)).catch((error) => notice(ctx.ui, `The versions could not be changed: ${error}`, "warning"));
    return versioning;
  }
  /**
   * A version made ("+"), selected, removed or renamed. A new one waits for the run under way and a panel being
   * made, so that they go with the version they were asked in. Selecting and removing stop the run, as undo does.
   */
  async function version(said: VersionSaid, ctx: ExtensionContext) {
    if (said.type === "rename") {
      if (versions.rename(said.id, said.name)) tellVersions();
      return;
    }
    if (said.type === "version") {
      for (;;) {
        const making = dials.making();
        if (!ctx.isIdle()) await new Promise<void>((done) => idle.push(done));
        else if (making) await making;
        else break;
      }
    } else if (!ctx.isIdle()) {
      if (!started(piRun.phase)) return notice(ctx.ui, "pi is working. Try again when it has finished.", "warning");
      const settled = new Promise<Step | null>((done) => settling.push(done));
      piRun.stop();
      await Promise.race([settled, new Promise<null>((done) => setTimeout(() => done(null), STOP_WAIT_MS).unref())]);
    }
    if (!on || !dials.on) return;
    if (said.type === "remove" && versions.list[0]?.id === said.id) return notice(ctx.ui, "The first version cannot be removed.", "warning");
    await dials.beforeMove(said.type);
    if (said.type === "version") {
      const made = versions.add(said.name, dials.base());
      dials.afterMove();
      channel.log("notice", `Started ${versions.list.find((one) => one.id === made)?.name}.`);
    } else {
      const moved = said.type === "select" ? versions.select(said.id) : versions.remove(said.id);
      if (moved && (said.type === "select" || moved.moved || moved.left.length)) {
        dials.afterMove();
        const now = versions.list.find((one) => one.id === versions.selected)?.name ?? "";
        const text = selected(now, moved, ctx.cwd);
        ctx.ui.notify(text, moved.left.length ? "warning" : "info");
        channel.log("outcome", text, moved.moved ? { ok: true } : {});
        show(ctx, text);
        decided({ kind: "version", what: said.type === "remove" ? `Removed a version. ${text}` : text });
        if (moved.moved) {
          const told = note("select", moved, ctx.cwd);
          notes.push(told);
          pi.appendEntry(NOTE, { text: told } satisfies Note);
        }
      }
    }
    tellVersions();
    channel.tell({ redo: redo(), reset: reset() });
  }

  pi.registerCommand("dials", {
    description: "Switch the dials on or off (Talkman mode): after each change, a panel of dials for it. /dials model <provider> <id> names the model that makes them; /dials why says what the last one to make them did",
    handler: async (args, ctx) => {
      ui = ctx.ui;
      last = ctx;
      const [word, provider, model] = args.trim().split(/\s+/);
      if (word === "model") return dials.name(provider, model);
      if (word === "why") {
        // Read from the session's record, so it is there after a reload or in a session taken up again.
        const made = ctx.sessionManager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === MADE);
        ctx.ui.notify(whyOf((made.at(-1) as { data?: Outcome } | undefined)?.data), "info");
        return;
      }
      if (!on) {
        notice(ctx.ui, "The dials are part of Talkman mode. Switch the mode on with /talkman first.", "warning");
        return;
      }
      await dials.toggle(ctx.model);
    },
  });

  pi.registerCommand("patterns", {
    description: "Show the patterns learned from your decisions, and leave out what is not your taste. /patterns now reads what is new; tidy goes over the whole book; on and off switch it; use <name> and drop <name> settle one; model <provider> <id> names the model that writes them",
    handler: async (args, ctx) => {
      ui = ctx.ui;
      last = ctx;
      await memory.command(args, ctx.ui);
    },
  });

  // Pointing: the page shows what is under the pointer, and what is pointed at goes to the model with what
  // is asked. It is on while a key is held on the page. Which key is recorded on the page too, where every
  // key is seen: a terminal is not told of a key such as Option pressed by itself. The switch and the keys
  // are the channel's, so any other tool may use the same ones.
  pi.registerCommand("point", {
    description: "Set the keys to hold for pointing at something on the page (Talkman mode). /point on and /point off switch pointing without a key",
    handler: async (args, ctx) => {
      ui = ctx.ui;
      if (!on || !channel.isOpen) {
        notice(ctx.ui, "Pointing is part of Talkman mode. Switch the mode on with /talkman first.", "warning");
        return;
      }
      const asked = args.trim().toLowerCase();
      if (asked === "on" || asked === "off") {
        channel.point(asked === "on");
        return;
      }
      if (channel.recording) {
        channel.record(false);
        return;
      }
      if (!listening) {
        notice(ctx.ui, "No page is listening. Open the app's page in a browser, then /point again.", "warning");
        return;
      }
      channel.record(true);
      const now = channel.keys.map((one) => one.join(" + ")).join(", or ");
      notice(ctx.ui, `Press the keys to hold for pointing on the page, then Save there. Now: ${now}.`, "info");
    },
  });
  // The pencil: a page sends pictures of itself, with the notes drawn on it, without them, and the notes
  // alone; where each stroke is; and what each note was drawn round or on. The model is given them as one
  // message, and the drawing is itself what is asked. The pictures go only when there are some and the model
  // in use is listed as taking pictures: where each stroke is, and what was drawn over, which says where each
  // thing is written, go either way. Ink is white on what is dark and black on what is light, so
  // its colour alone does not pick it out of the page: the page without it, and it alone, do.
  const DRAWN_WITH = "Notes are drawn on the page by hand, in white on what is dark and black on what is light. Do what they ask.";
  const DRAWN_WITHOUT = "Notes were drawn on the page.";
  /** The pictures of a drawing, in the order they are given, each with the words that say what it is. */
  const PICTURES = [["picture", "the page with the notes"], ["clean", "the page without them"], ["ink", "the notes alone"]] as const;
  /** The pictures of a drawing there are, in their order, and the line that says what they are. */
  function picturesOf(sketch: Partial<Drawing>): { images: Picture[]; line: string | null } {
    const there = PICTURES.filter(([name]) => sketch[name]);
    const images = there.map(([name]) => sketch[name] as Picture);
    const words = there.map(([, words]) => words);
    const line = !words.length ? null : words.length === 1 ? `The picture is ${words[0]}.` : `Pictures, in order: ${words.join(", ")}.`;
    return { images, line };
  }
  /** The words of the drawing last given to pi: they are said to the panel here, and not again as something asked. */
  let drawnWords: string | null = null;
  function sendDrawing(said: Drawing, ctx: ExtensionContext) {
    const lines = describeMarks(said.marks);
    const shapes = describeShapes(said.shapes);
    const given = picturesOf(said);
    const takes = ctx.model?.input?.includes("image") === true;
    const { images, line } = takes ? given : { images: [], line: null };
    const had = given.images.length > 0;
    if (!images.length && !lines && !shapes) return notice(ctx.ui, had ? "This model takes no pictures, and nothing on the page was drawn over. Nothing was sent." : "The picture could not be taken, and nothing on the page was drawn over. Nothing was sent.", "warning");
    channel.log("asked", "Sent a drawing.");
    if (!images.length) notice(ctx.ui, `${had ? "This model takes no pictures." : "The picture could not be taken."} pi was told what was drawn over.`, "warning");
    for (const one of lines?.split("\n") ?? []) channel.log("pointed", one);
    const words = [...(images.length ? [DRAWN_WITH, line!] : [DRAWN_WITHOUT]), ...(shapes ? [shapes] : []), ...(lines ? [lines] : [])].join("\n");
    drawnWords = words;
    const content = images.length ? [{ type: "text" as const, text: words }, ...images.map((one) => ({ type: "image" as const, data: one.data, mimeType: one.mimeType }))] : words;
    // While pi works, the drawing is what it does next.
    pi.sendUserMessage(content, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
  }
  // Comments: a page sends those left on it, one or all together. They are what is asked, as a drawing is.
  const COMMENTED = "Comments were left on the page. Do what they ask.";
  function sendComments(comments: Comment[], ctx: ExtensionContext) {
    const lines = describeComments(comments);
    if (!lines) return;
    channel.log("asked", `Sent ${comments.length} comment${comments.length === 1 ? "" : "s"}.`);
    for (const one of lines.split("\n")) channel.log("pointed", one);
    const words = `${COMMENTED}\n${lines}`;
    drawnWords = words;
    pi.sendUserMessage(words, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
  }
  // What is pointed at is put ahead of what is asked, typed or spoken, at the start of a run or within one.
  // Ink on the page goes with what is asked next, typed or spoken, as one message, and the page then rubs it
  // out: nobody has to press Send. What was drawn over goes always, the picture when the model takes pictures.
  const ALONG_WITH = "Notes are drawn on the page by hand, in white on what is dark and black on what is light, and go with what is asked.";
  const ALONG_WITHOUT = "Notes were drawn on the page, and go with what is asked.";
  /**
   * The drawing that last went with something asked, and those words. A voice that goes on speaking asks the
   * same words again with more after them, and by then the page has no ink: the drawing is carried over.
   */
  let carried: { text: string; sketch: Drawing } | null = null;
  async function sketchFor(text: string): Promise<Drawing | null> {
    const fresh = await channel.drawing();
    const again = !fresh && carried && text.length > carried.text.length && text.startsWith(carried.text) ? carried.sketch : null;
    const sketch = fresh ?? again;
    carried = sketch ? { text, sketch } : null;
    return sketch;
  }
  pi.on("input", async (event, ctx) => {
    // A drawing was said to the panel when it was sent, and nothing is pointed at with it but what it was drawn over.
    if (event.source === "extension" && drawnWords !== null && event.text === drawnWords) {
      drawnWords = null;
      askedSince.push({ words: "", pointed: event.text });
      return { action: "continue" as const };
    }
    const words = Boolean(event.text.trim()) && !event.text.startsWith("/");
    // A panel that is up is baked before anything is told of where things are written: the page told those
    // lines of the files with their dials in, so they are moved to where they are once baked.
    const baked = on && words && ctx.isIdle();
    if (baked) await dials.beforeRun();
    const moved = (text: string | null) => (baked && text ? dials.moveLines(text) : text);
    const line = on ? moved(channel.told()) : null;
    // The status panel is sent what was asked, as pi was given it, and what was pointed at with it.
    if (on && words) channel.log("asked", event.text);
    if (on && words) dials.asked(event.text);
    const asked: (typeof askedSince)[number] = { words: event.text };
    if (on && words) askedSince.push(asked);
    if (!on || !words) return { action: "continue" as const };
    const sketch = await sketchFor(event.text.trim());
    const drawn = sketch ? moved(describeMarks(sketch.marks)) : null;
    const shapes = sketch ? describeShapes(sketch.shapes ?? []) : null;
    const given = sketch ? picturesOf(sketch) : { images: [], line: null };
    const takes = ctx.model?.input?.includes("image") === true;
    const { images, line: told } = takes ? given : { images: [], line: null };
    if (given.images.length && !takes) notice(ctx.ui, "This model takes no pictures. pi was told what was drawn over.", "warning");
    asked.pointed = [line, shapes, drawn].filter(Boolean).join("\n") || undefined;
    const page = pageLine();
    if (!page && !line && !drawn && !shapes && !images.length) return { action: "continue" as const };
    for (const one of [...(line?.split("\n") ?? []), ...(drawn?.split("\n") ?? [])]) channel.log("pointed", one);
    const along = drawn || shapes || images.length ? [...(images.length ? [ALONG_WITH, told!] : [ALONG_WITHOUT]), ...(shapes ? [shapes] : []), ...(drawn ? [drawn] : [])] : [];
    const text = [...(page ? [page] : []), ...(line ? [line] : []), ...along, event.text].join("\n");
    return { action: "transform" as const, text, ...(images.length ? { images: [...(event.images ?? []), ...images.map((one) => ({ type: "image" as const, data: one.data, mimeType: one.mimeType }))] } : {}) };
  });

  pi.registerCommand("undo", { description: "Take back the last change Talkman mode made, without asking the model", handler: async (_args, ctx) => go("undo", ctx) });
  pi.registerCommand("redo", { description: "Put back the change last taken back, without asking the model", handler: async (_args, ctx) => go("redo", ctx) });
  pi.registerCommand("reset", { description: "Put every file back as it was before Talkman mode's first change, in one step that /undo takes back", handler: async (_args, ctx) => go("reset", ctx) });
  pi.registerShortcut("alt+z", { description: "Take back the last change (Talkman mode)", handler: async (ctx) => go("undo", ctx) });
  pi.registerShortcut("alt+shift+z", { description: "Put the change back (Talkman mode)", handler: async (ctx) => go("redo", ctx) });

  // In the mode a run is over when its edits are made. pi would ask the model once more after every edit, which
  // is a second wait for whatever is said next, and a reply in words that the designer was never to get. pi ends
  // a run only when every tool call of a reply says so, and a call that fails says nothing: so a reply that also
  // looks at a file is carried on, and so is one with an edit that could not be made, for the model to put right.
  // The tools are pi's own, unchanged, and with the mode off they are exactly pi's own.
  //
  // In the mode an edit also shows the model the file as it now is (see shown.ts), made or not, so that it has
  // no reason to read the file again before its next edit. A whole file just written needs no showing.
  const reach = STREAM && !BY_LINE ? { operations: io } : undefined;
  function inMode<T extends TSchema, D, S>(own: ToolDefinition<T, D, S>): ToolDefinition<T, D, S> {
    return {
      ...own,
      async execute(id, input, signal, onUpdate, ctx) {
        if (!on) return own.execute(id, input, signal, onUpdate, ctx);
        const cwd = ctx?.cwd ?? process.cwd();
        const named = (input as { path?: unknown }).path;
        const file = typeof named === "string" && named ? fileOf(named, cwd) : "";
        const was = file ? truly(file) : null;
        const path = own.name === "edit" ? file : "";
        const before = path ? was : null;
        let result: Awaited<ReturnType<typeof own.execute>>;
        try {
          result = await own.execute(id, input, signal, onUpdate, ctx);
        } catch (error) {
          // What was drawn of it early is taken back.
          if (file) early?.failed(id, file);
          // Not made: pi's own reason, and the file as it is, so the model can put the edit right without reading first.
          const now = path && !signal?.aborted ? textOf(path) : null;
          const more = now === null ? "" : shown(null, now);
          if (!more || !(error instanceof Error)) throw error;
          throw new Error(`${error.message}\n\n${more}`, { cause: error });
        }
        if (result.isError) return result;
        // The page is told the lines that changed, from the file itself, for it to show once it has drawn them.
        const made = file ? textOf(file) : null;
        if (file) early?.ran(id, file, made);
        const lines = made === null ? [] : changed(was, made);
        if (lines.length) channel.tell({ file: relative(cwd, file), at: { path: file, lines, written: true } });
        const now = path ? made : null;
        const more = now === null ? "" : shown(before, now);
        return { ...result, content: more ? [...result.content, { type: "text" as const, text: more }] : result.content, terminate: true };
      },
    };
  }
  const usual = [inMode(createEditToolDefinition(process.cwd(), reach)), inMode(createWriteToolDefinition(process.cwd(), reach))] as const;
  pi.registerTool(usual[0]);
  pi.registerTool(usual[1]);

  // Editing by line (the trial): while the mode is on, read, edit and write are the ones in linetools.ts, and
  // when it is off they are pi's own again, exactly. One tool answers to each name at a time, so they are
  // changed over when the mode is switched.
  const byLine = BY_LINE
    ? lineTools(process.cwd(), {
        read: textOf,
        save: (file, text) => writeFileSync(file, text),
        changed(file, cwd, was, made) {
          const lines = changed(was, made);
          if (lines.length) channel.tell({ file: relative(cwd, file), at: { path: file, lines, written: true } });
        },
      })
    : [];
  function changeOver() {
    if (!BY_LINE) return;
    for (const tool of on ? byLine : [createReadToolDefinition(process.cwd()), ...usual]) pi.registerTool(tool as never);
  }

  // The model goes back with a tool, so that going back is one undo and never old code typed in again.
  const TOOL_WORDS = {
    undo: ["Undo", "Take back the last change made to the files, whole, as it was before that change.", "Take back the last change to the files"],
    redo: ["Redo", "Put back the change that was last taken back.", "Put back the change last taken back"],
    reset: [
      "Reset",
      "Put every file back as it was before the first change, taking back every change at once. Only when asked to start over or to take everything back; to take back one change, use undo.",
      "Take back every change, only when asked to start over",
    ],
  } as const;
  for (const kind of ["undo", "redo", "reset"] as const) {
    const [label, description, promptSnippet] = TOOL_WORDS[kind];
    pi.registerTool({
      name: kind,
      label,
      description,
      promptSnippet,
      defaultActive: false,
      parameters: Type.Object({}),
      async execute(_id, _params, _signal, _onUpdate, ctx) {
        if (history().writing) throw new Error(`You have already edited files in this reply, so ${kind} cannot be used now. Put them right with the edit tool.`);
        const moved = kind === "undo" ? history().undo() : kind === "redo" ? history().redo() : history().reset();
        const said = went(kind, moved, ctx.cwd);
        run.back = true;
        ctx.ui.notify(said, moved?.moved ? "info" : "warning");
        channel.log("outcome", said, moved?.moved ? { ok: true } : {});
        show(ctx, said);
        decidedBack(kind, moved, said);
        return { content: [{ type: "text", text: said }], details: {} };
      },
    });
  }

  // What the designer says of the dials themselves changes no file: the model passes it on with this tool, and
  // the side agent that makes the dials is given it when the run has settled.
  pi.registerTool({
    name: TO_DIALS,
    label: "Dials",
    description: "Pass on what the designer said about the dials: the on-screen controls (sliders, switches, selects, colours) they are given for fine-tuning by hand what was just changed. Use it when they want a control to be of another kind, to have another range or steps, a control for something more, or fewer controls. It changes no file and nothing in the design.",
    promptSnippet: "Pass on what the designer said about the dials (the on-screen controls for fine-tuning)",
    promptGuidelines: [
      "The designer has dials: on-screen controls for fine-tuning by hand what was last changed. You do not see them, and they are not in the code you read. When a thought is about the dials themselves (a slider in place of a select, another range, a dial for something more, fewer of them), do not edit a file for it: call the dials tool once with what they want, in their words, and nothing else.",
    ],
    defaultActive: false,
    parameters: Type.Object({ request: Type.String({ description: "What the designer wants of the dials, in their own words." }) }),
    async execute(_id, params) {
      const taken = dials.request(String((params as { request?: unknown }).request ?? ""));
      return { content: [{ type: "text", text: taken ? "Passed on. Say nothing about it." : "The dials are off." }], details: {} };
    },
  });

  pi.on("before_agent_start", async (event) => {
    // A panel the dials tool has up is baked before the run reads anything.
    await dials.beforeRun();
    if (on) {
      // The role opens the prompt in place of pi's own opening. pi's is for a coding assistant, and brings rules
      // with it that tell the model to reply and to name files, which is the opposite of the role.
      const options = event.systemPromptOptions;
      options.customPrompt = BY_LINE ? RULES_BY_LINE : RULES;
      // What pi says about using each tool the model has goes with its own opening, so it is given again here.
      const guidance = [...new Set(options.selectedTools.flatMap((name) => options.toolGuidelines[name] ?? []))];
      if (guidance.length) (options.sections ??= {}).editing = guidance.map((rule) => `- ${rule}`).join("\n");
      // What the designer has settled before.
      const taste = memory.taste();
      if (taste) (options.sections ??= {}).taste = taste;
    }
    if (!notes.length) return undefined;
    const told = notes.join("\n");
    notes = [];
    pi.appendEntry(NOTE, { told: true } satisfies Note);
    return { message: { customType: NOTE, content: told, display: false } };
  });

  pi.on("agent_start", async () => {
    if (on) channel.tell({ working: true, file: null, line: null, at: null });
  });

  // Something else asked while a run is under way joins that run. What was written before it is a step of
  // its own, so each thing asked can be taken back by itself.
  pi.on("message_start", async (event, ctx) => {
    if (on && event.message.role === "user" && (history().writing || run.tried.size)) {
      // What was asked last is what joins the run: it goes with the step after this one.
      const joining = askedSince.pop();
      close(ctx, false, false);
      if (joining) askedSince = [joining];
    }
  });

  // While the model is still typing an edit, the text it means to replace says where the edit will be. The
  // page is told then, which is seconds before the edit is made: what is being changed shows while it waits.
  pi.on("message_update", async (event, ctx) => {
    if (!on) return;
    const typed = event.assistantMessageEvent;
    if (typed.type !== "toolcall_start" && typed.type !== "toolcall_delta" && typed.type !== "toolcall_end") return;
    const call = typed.type === "toolcall_end" ? typed.toolCall : typed.partial.content[typed.contentIndex];
    if (call?.type !== "toolCall") return;
    // The one that writes early is told of every call: a reply with any other tool in it is not drawn early.
    early?.update(call.id, call.name, call.arguments, typed.type === "toolcall_end");
    soon();
    if (!WRITES.has(call.name)) return;
    if (STREAM_ASKED && early && listening === 0 && !saidNoPage) {
      saidNoPage = true;
      notice(ctx.ui, "No page that has Talkman's tag is open, so changes are not drawn while they are typed.", "warning");
    }
    const path = pathOf(call.arguments, typed.type === "toolcall_end");
    const given = path ? fileOf(path, ctx.cwd) : "";
    // A write outside the sites' folder is refused, so nothing of it is shown.
    const file = given && outside(given) ? "" : given;
    // Once something of the change is drawn, the page has been told the lines as they are drawn.
    if (file && !early?.showing(file)) point(file, ctx.cwd, call.arguments);
  });

  // When a turn is over every tool of its reply has run or never will: the reply was stopped, or failed, or a
  // call was refused before it ran. What is still there from writing early is taken back. pi ends the turn
  // of a run it stops before it closes, so this is also what puts a file back when pi is closed mid-edit.
  pi.on("turn_end", async () => void early?.takeBack());

  // While the mode is on the model is asked for no summary of its reasoning. With the mode off the request is pi's own.
  pi.on("before_provider_request", (event) => (on && QUIET ? quiet(event.payload) : undefined));
  // What a reply's headers say of the model's limit is told to the page, for the ring round its light.
  pi.on("after_provider_response", (event) => {
    const used = usedOf(event.headers ?? {});
    if (used !== null) channel.tell({ usage: used });
  });

  // Before a write: keep what the file holds. The path is made whole, so pi writes exactly the file that was kept.
  // In site mode a write anywhere but the sites' folder is refused, with where to make it. It fails as an edit
  // that could not be made does, so the run is carried on and the model makes it there.
  pi.on("tool_call", async (event, ctx) => {
    if (!on || !WRITES.has(event.toolName)) return undefined;
    const input = event.input as { path?: unknown };
    if (typeof input.path !== "string" || !input.path) return undefined;
    const file = fileOf(input.path, ctx.cwd);
    if (outside(file)) return { block: true, reason: `This is outside the site's folder. A site's files are in ${siteFolder() ?? resolve(sitesDir())}/: make the change there.` };
    input.path = file;
    // What is kept is the file as it truly is, not as it is drawn.
    history().touch(file, truly(file));
    return undefined;
  });

  // Whether each edit was made is taken from where pi reports every call, the ones it refuses before they run included.
  pi.on("tool_execution_start", async (event, ctx) => {
    if (on) began(event.toolName, event.args, ctx.cwd);
    if (!on || !WRITES.has(event.toolName)) return;
    const path = (event.args as { path?: unknown } | undefined)?.path;
    const given = typeof path === "string" && path ? fileOf(path, ctx.cwd) : "";
    // One refused for being outside the sites' folder is as one that had no file: no file of the site's was
    // touched, and an edit made after it answers for it.
    const file = given && outside(given) ? "" : given;
    run.calls.set(event.toolCallId, file);
    if (file && !early?.showing(file)) point(file, ctx.cwd, event.args);
  });

  pi.on("tool_execution_end", async (event) => {
    if (!on || !WRITES.has(event.toolName)) return;
    const path = run.calls.get(event.toolCallId) ?? "";
    // An edit that is made answers for one before it that had no file to its name: the model tried again.
    if (!event.isError) run.tried.delete("");
    run.tried.set(path, event.isError);
  });

  /** The status panel is sent each tool of the model's as it begins: that it began, and on what. Not that it was done. */
  function began(tool: string, args: unknown, cwd: string) {
    const given = (args ?? {}) as { path?: unknown; pattern?: unknown };
    const file = typeof given.path === "string" && given.path ? relative(cwd, fileOf(given.path, cwd)) : "";
    const verb = ({ read: "Reading", edit: "Editing", write: "Writing" } as Record<string, string>)[tool];
    if (verb) channel.log("doing", file ? `${verb} ${file}` : `${verb} a file`);
    else if (tool === "grep") channel.log("doing", typeof given.pattern === "string" && given.pattern ? `Searching for ${given.pattern}` : "Searching");
    else if (tool === "find") channel.log("doing", typeof given.pattern === "string" && given.pattern ? `Looking for files named ${given.pattern}` : "Looking for files");
  }

  // What the model writes in words is sent to the status panel as the model's own, and a reply that failed
  // with the reason the model's service gave. Neither is said anywhere as what happened to the files.
  pi.on("message_end", async (event) => {
    if (!on || event.message.role !== "assistant") return;
    const message = event.message as { content?: unknown; stopReason?: string; errorMessage?: string };
    const text = Array.isArray(message.content) ? message.content.map((part) => ((part as { type?: string }).type === "text" ? ((part as { text?: string }).text ?? "") : "")).join(" ") : "";
    if (text.trim()) channel.log("model", text);
    if (message.stopReason === "error") channel.log("trouble", `The model could not be asked: ${message.errorMessage || "no reason given"}`);
  });

  pi.on("agent_settled", async (event, ctx) => {
    const waiting = settling;
    settling = [];
    // A run stopped only to be started again on a larger model is not over: it changed nothing, and
    // nothing is said of it, here or on the page.
    if (route.moving()) {
      history().end();
      run = fresh();
      dials.settled(ctx.model, { again: true });
      for (const done of waiting) done(null);
      return;
    }
    const step = on || history().writing ? close(ctx, event.aborted) : null;
    // The dials tool follows the step with a panel, once the outcome is said. Not a run that was stopped,
    // nor one an undo is waiting to take back.
    dials.settled(ctx.model, { panel: on && !event.aborted && !waiting.length, keep: on && !waiting.length });
    for (const done of waiting) done(step);
    channel.tell({ working: false, file: null, at: null });
    const after = idle;
    idle = [];
    for (const done of after) done();
  });

  // Nothing drawn early outlives the session it was drawn in.
  pi.on("session_shutdown", async () => {
    memory.close();
    clearInterval(lookingAtPatterns);
    await dials.leave();
    early?.takeBack();
    channel.close();
  });
}
