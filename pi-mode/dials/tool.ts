// The dials tool: while it is on, each run that changed files is followed by a panel of DialKit dials made
// for that change by a side agent, and what was dialled is written into plain code when the next run starts.
//
// This is the tool's state and what it does at each moment of the mode: switched, after a run, before a run,
// around an undo or a redo, when the mode goes off, and when pi closes. It is given the few things it needs
// from the mode (the history, the page, the terminal, the session) and knows nothing else of pi.
//
// The model is never asked to say whether a panel was made: the files are read (bake.ts), and what the page
// and the terminal are told comes from them. Why there was no panel is worked out from the files and the side
// agent's process, said, and kept with the session.
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { type Baked, disk, type History, type Layer, type LayerFile, type Move, movedOf, type Step, type Values } from "../steps.ts";
import { fileOf } from "../paths.ts";
import { bake, check, type Dial, heard, lineIn, type Values as Dialled } from "./bake.ts";
import { merge } from "./carry.ts";
import { Held } from "./held.ts";
import { type App, current, importOf, install, look, mountPath, mountText, sources } from "./setup.ts";
import { type Asked, filesOf, longest, type Made, makeDials, sweep, type Tried } from "./side.ts";

/** The session entry: whether the tool is on, and the model the side agent uses when not the session's. */
export const DIALS = "talkman-dials";
export type Kept = { on: boolean; provider?: string; model?: string };

/** The session entry kept for each side agent: what it was for, with which model, how long it took, and how it ended. */
export const MADE = "talkman-dials-made";
/**
 * How a side agent ended. `new change` and `stopped` were stopped by Talkman: a new step was made, or the
 * step was moved from, or the tool, the mode or the session was left (`by`). `edits failed` tried edits and
 * none was made; `no edit` tried none. With no panel, what it did is kept to see why afterwards: `tried`, each
 * tool call, and `wrote`, each copy it changed, cut to `WROTE` characters.
 */
export type Outcome = {
  files: string[];
  model: string | null;
  seconds: number;
  outcome: "panel" | "no edit" | "edits failed" | "refused" | "too long" | "new change" | "file changed" | "dial moved" | "not started" | "stopped";
  /** Dials from before stayed up when it ended: what it made was to take their place. */
  up?: boolean;
  /** What the designer said of the dials themselves, when it was started for that. */
  about?: string;
  /** Why, in full: for a refusal, what the check found and its line. */
  why?: string;
  /** Why in a few words, said to the designer, where `why` says more. */
  brief?: string;
  exit?: number | null;
  /** What pi's own process said when it refused the prompt. */
  refused?: string;
  by?: string;
  tried?: Tried[];
  wrote?: { path: string; text: string }[];
  /** How many times the side agent was asked to put its work right, and what it was sent each time. */
  repairs?: number;
  complaints?: string[];
};
/** The most of a copy's text kept in the record. */
export const WROTE = 20_000;

/** What a page is told of the tool. */
export type Told = { dials?: "on" | "making" | "none"; dialsWhy?: string; dialSet?: Values };
/** The model pi is on now, as pi names it. */
export type Model = { provider: string; id: string } | undefined;

export type Needs = {
  /** The history as it is now: the mode makes a new one when the session changes. */
  history: () => History;
  /** Whether the mode is on. Off, the tool does nothing and tells nothing. */
  live: () => boolean;
  /** Tells the page. */
  tell: (told: Told) => void;
  /** Says a line in the terminal and on the page's status panel. */
  notice: (text: string, level?: "info" | "warning") => void;
  /** Keeps the tool's state with the session. */
  keep: (kept: Kept) => void;
  /** Says a step made outside a run, as a run's outcome is said. */
  stepped: (step: Step) => void;
  /** Says a dial move, as a run's outcome is said. */
  moved: (move: Move) => void;
  /** Keeps how a side agent ended with the session. */
  record: (outcome: Outcome) => void;
  /** The app's folder: where pi was started. */
  cwd: string;
  /** A folder beside the app's files that no dev server watches: the record of a panel that is up is kept in it. */
  beside: string;
};

/** Said when values dialled in are not in the code. */
export const NOT_KEPT = "The dialled values were not kept.";
/** Said when a panel was begun and none is up, and why is not known. */
export const NO_PANEL = "No panel was made for this change.";
/** What the designer is told when a side agent ended with no panel. Nothing when Talkman stopped it. */
export function lineOf(ended: Outcome): string | null {
  const line = lineFor(ended);
  if (!line || !ended.up) return line;
  // Dials stayed up: nothing new was made is only worth saying when something was asked of the dials.
  if (ended.outcome === "no edit") return ended.about ? `${AS_WERE}: nothing was changed in them.` : null;
  return line.replace(/^No panel: /, `${AS_WERE}: `);
}
/** How a line starts when dials from before are still up. */
const AS_WERE = "The dials are as they were";
function lineFor(ended: Outcome): string | null {
  switch (ended.outcome) {
    case "no edit":
      return "No panel: no dials were added for this change.";
    case "edits failed":
      return "No panel: the dials could not be written.";
    case "refused":
      return `No panel: ${ended.brief ?? ended.why}.`;
    case "too long":
      return `No panel: making it took longer than ${longest() / 1000} seconds.`;
    case "file changed":
      return "No panel: the file changed before the panel was ready.";
    case "dial moved":
      return "No panel: a dial was moved while the new ones were being made.";
    case "not started":
      if (ended.why) return `No panel: ${ended.why}.`;
      if (ended.refused) return `No panel: pi refused to make it: ${ended.refused}.`;
      return ended.exit == null ? "No panel: pi could not be started to make it." : `No panel: the pi making it ended before it answered (exit code ${ended.exit}).`;
    default:
      return null;
  }
}
/** What `/dials why` prints of a side agent's record: how it ended, each call it made, and the first 40 lines of each copy it wrote. */
export function whyOf(last: Outcome | undefined): string {
  if (!last) return "No side agent has made dials in this session.";
  const lines = [`Last side agent: ${last.outcome}, ${last.seconds} s, ${last.model ?? "the session's model"}`, `Files: ${last.files.join(", ") || "none"}`];
  const said = lineOf(last);
  if (said) lines.push(said);
  if (last.why) lines.push(`Why: ${last.why}`);
  if (last.refused) lines.push(`Refused by pi: ${last.refused}`);
  if (last.by) lines.push(`Stopped by: ${last.by}`);
  if (last.tried) lines.push(last.tried.length ? "Tried:" : "Tried: nothing", ...last.tried.map((call) => `  ${call.tool}${call.path ? ` ${call.path}` : ""}: ${call.ok ? "ok" : `failed: ${call.why}`}`));
  if (last.repairs !== undefined) lines.push(`Repairs: ${last.repairs}`);
  for (const [n, complaint] of (last.complaints ?? []).entries()) lines.push(`Repair ${n + 1} asked:`, ...complaint.split("\n").map((line) => `  ${line}`));
  for (const file of last.wrote ?? []) lines.push(`Wrote ${file.path}:`, ...file.text.trimEnd().split("\n").slice(0, 40).map((line) => `  ${line}`));
  return lines.join("\n");
}
/**
 * What the side agent is told when its work cannot be used, or null when it can, or when it chose to add
 * nothing. Built only from the files and from check's reason or the failed call's error, never from what the
 * model said.
 */
export function complaintOf(cwd: string, files: Asked["files"], texts: Map<string, string | null>, tried: Tried[]): string | null {
  const fix = "Correct the file so that it is valid code in the required shape, changing nothing else. If you cannot, put the file back exactly as it was.";
  let changed = false;
  for (const file of files) {
    const text = texts.get(file.path);
    if (text == null || text === file.after) continue;
    changed = true;
    const checked = check(file.after, text, file.from);
    // The step's own text cannot be read: nothing the side agent does can put that right.
    if (!checked.ok && checked.why.startsWith("the step's file")) return null;
    const why = checked.ok ? (checked.dials.length ? null : "no useDialKit with a talkman: id was added") : (checked.where ?? checked.why);
    if (!why) continue;
    const name = relative(cwd, file.path);
    const line = checked.ok ? undefined : checked.line;
    const shown = line === undefined ? "" : `\nLine ${line} as written:\n${text.split("\n")[line - 1] ?? ""}`;
    return `Your edit of ${name} was not accepted: ${why}.${shown}\n${fix}`;
  }
  if (changed) return null;
  const failed = tried.find((call) => (call.tool === "edit" || call.tool === "write") && !call.ok);
  if (!failed) return null;
  return `Your edit of ${failed.path ?? "the file"} failed: ${failed.why ?? "no reason was given"}\nThe file is as it was. Make the edit again with text exactly as it is in the file now, changing nothing else, or leave the file as it is.`;
}

/** A copy's text as the record keeps it: no longer than `WROTE`, with a mark where it was cut. */
const cut = (text: string) => (text.length > WROTE ? `${text.slice(0, WROTE)}\n[cut: ${text.length - WROTE} more characters]` : text);

/** Said when dial code is left in a file, since it was changed around the dials in a way they cannot be read from. */
export const STUCK = "Some dial code could not be taken out: its file was changed around it.";
const ASKED_MEANWHILE = "No panel: something was asked while the app was being set up.";

/**
 * The side agent at work on copies of a step's files. `made` is what it made, kept when it was done while a
 * run was under way, to be judged once the run has settled. `at` is when it was started; `model` the one asked.
 */
type Side = { control: AbortController; turn: number; files: Asked["files"]; model: string | null; at: number; done: Promise<void>; made: Made | null; about?: string };
/** Setting an app up: the install, then Talkman's file rendered from the root. */
type Setting = { install: AbortController; root: AbortController | null; rooting: Promise<unknown> | null };

export class DialTool {
  private readonly needs: Needs;
  private kept: Kept = { on: false };
  /** An app being set up, from `/dials` until the tool is on or has said why not. */
  private setting: Setting | null = null;
  /** A run is under way: from before it starts until it has settled. */
  private running = false;
  /** Where Talkman's file is in this app, once known. */
  private mount: string | null = null;
  /** The side agent, from the end of the request it is for until its panel goes up or is given up. */
  private side: Side | null = null;
  /**
   * The step whose panel was baked when a run started, to be given back if the run changes nothing. The bake
   * is recorded as final all the same, so a pi killed meanwhile leaves plain code the session agrees with.
   */
  private giving: Step | null = null;
  /** The steps made in the run under way, wherever in it: the last of them may want a panel when it settles. */
  private fresh = new Set<Step>();
  /** The steps a side agent was started for, each by the history's turn it was current at. */
  private tried = new Set<number>();
  /**
   * The panel baked when a run started, as the bake left it: its dials are laid over the run's change when it
   * has settled, so the designer keeps them.
   */
  private carry: Layer | null = null;
  /** What the designer said of the dials themselves in the run under way, as the model passed it on. */
  private requests: string[] = [];
  /** What was asked in the run under way, for the side agent. */
  private words: string[] = [];
  /**
   * A run is under way and has not reached for a file yet, so the panel that was up when it started is still
   * up. Something said that needs no file leaves it so.
   */
  private waiting = false;
  /** Each file the bake changes, as it was and as it is, so lines the page told of it can be moved. */
  private moves = new Map<string, { before: string; after: string }>();

  /** The record on disk of the panel that is up, for a pi that is killed with one up. */
  private readonly held: Held;
  /** Whether the tool is wanted on: set at once by each switch, which then waits its turn. */
  private wanted = false;
  /** The switches, one after another. */
  private switching: Promise<void> = Promise.resolve();

  constructor(needs: Needs) {
    this.needs = needs;
    this.held = new Held(join(needs.beside, "dials"), needs.cwd);
  }

  /**
   * Puts back what a pi that was killed with a panel up left in the files, and says the values were not
   * kept, and removes what its side agents left in the temp folder. Looked for when pi starts.
   */
  recover(): string | null {
    // What side agents of a killed pi left in the temp folder goes too.
    sweep();
    const found = this.held.recover();
    const line = found.left.length ? STUCK : found.lost ? NOT_KEPT : null;
    if (line) this.needs.notice(line, "warning");
    return line;
  }

  /** The record on disk follows what may be in the files: the current step's files while its panel is up, else none. */
  private hold(): void {
    const history = this.needs.history();
    const layer = history.current?.layer;
    try {
      if (history.layerOn && layer) this.held.on(layer.files, history.moved, movedOf(layer.first, layer.latest));
      else this.held.off();
    } catch {
      // A record that cannot be written leaves the panel up: what pi does when it closes still bakes it.
    }
  }

  get on(): boolean {
    return this.kept.on;
  }

  /** The state the session had. A session carried on does not bring a panel back live. */
  restore(kept: Kept | undefined): void {
    this.kept = kept ? { ...kept } : { on: false };
    this.wanted = this.kept.on;
  }

  /** Tells the page how the tool stands: when the mode comes on, and when the session is read. */
  show(): void {
    if (!this.needs.live()) return;
    this.needs.tell(this.kept.on ? { dials: "on", dialsWhy: undefined } : { dials: undefined, dialsWhy: undefined, dialSet: undefined });
  }

  /**
   * `/dials`, or a page that says `dials`. What is wanted is set at once, so a second switch made while the
   * first still waits undoes it; each then happens in turn. Setting an app up goes on after this returns:
   * pi is never held up by it.
   */
  toggle(model: Model): Promise<void> {
    const next = !this.wanted;
    this.wanted = next;
    this.switching = this.switching.then(() => (next ? this.switchOn(model) : this.switchOff()));
    return this.switching;
  }

  private async switchOn(model: Model): Promise<void> {
    if (this.kept.on || this.setting) return;
    const app = look(this.needs.cwd);
    if (!app.ok) {
      this.wanted = false;
      this.needs.tell({ dials: "none", dialsWhy: app.why });
      this.needs.notice(app.why, "warning");
      return;
    }
    if (!app.missing.length && app.mount && app.rooted && current(app.mount, disk.read(app.mount))) return this.turnOn(app);
    void this.setUp(app, model);
  }

  private async switchOff(): Promise<void> {
    if (this.setting) {
      this.setting.install.abort();
      this.setting.root?.abort();
      return;
    }
    if (this.kept.on) await this.turnOff();
  }

  /** `/dials model <provider> <id>` names the model the side agent uses; `/dials model` alone puts back the session's. */
  name(provider?: string, model?: string): void {
    if (provider) {
      this.kept = { ...this.kept, provider, model };
      this.needs.notice(`The dials are made with ${model ? `${provider}/${model}` : provider}.`);
    } else {
      this.kept = { on: this.kept.on };
      this.needs.notice("The dials are made with the session's model.");
    }
    this.save();
  }

  /** The model the side agent is to use: the one named with `/dials model`, else the session's. */
  private modelFor(model: Model): { provider?: string; model?: string } {
    if (this.kept.provider) return { provider: this.kept.provider, model: this.kept.model };
    return model ? { provider: model.provider, model: model.id } : {};
  }

  /**
   * Installs DialKit where it is missing, writes Talkman's file, and has the side agent render it from the
   * app's root. The file and the root's line are one step. A run asked for meanwhile is never held up: the
   * root's part gives way to it, and the tool stays off.
   */
  private async setUp(app: App & { ok: true }, model: Model): Promise<void> {
    const setting: Setting = { install: new AbortController(), root: null, rooting: null };
    this.setting = setting;
    this.needs.tell({ dials: "making", dialsWhy: undefined });
    const off = (line?: string) => {
      this.wanted = false;
      this.needs.tell({ dials: undefined, dialsWhy: undefined });
      if (line) this.needs.notice(line, "warning");
    };
    try {
      if (app.missing.length) {
        try {
          await install(app, setting.install.signal);
        } catch (error) {
          return off(setting.install.signal.aborted ? undefined : `dialkit could not be installed: ${(error as Error).message}`);
        }
        const now = look(this.needs.cwd);
        if (!now.ok || now.missing.length) return off(`dialkit could not be installed: ${now.ok ? "it is still missing." : now.why}`);
        this.needs.notice("Installed dialkit.");
        app = now;
      }
      if (this.running) return off(ASKED_MEANWHILE);
      const path = mountPath(app);
      // Missing, or written by an older Talkman: Talkman's file is written as this one has it.
      const was = app.mount ? disk.read(path) : null;
      const wrote = !app.mount || !current(path, was);
      if (wrote) disk.write(path, mountText(app));
      const before = new Map<string, string | null>();
      if (!app.rooted) {
        for (const file of sources(app.dir)) if (file !== path) before.set(file, disk.read(file));
        setting.root = new AbortController();
        setting.rooting = makeDials({ cwd: this.needs.cwd, words: "", files: [{ path, before: null, after: disk.read(path) ?? "" }], root: path, ...this.modelFor(model) }, setting.root.signal);
        await setting.rooting;
        const changed = [...before].filter(([file, text]) => disk.read(file) !== text);
        const now = look(this.needs.cwd);
        if (setting.root.signal.aborted || !now.ok || !now.rooted) {
          // Nothing of it stays: the root as it was, and no file of Talkman's that was not there before.
          for (const [file, text] of changed) if (text !== null) disk.write(file, text);
          if (wrote && was === null) disk.remove(path);
          else if (wrote) disk.write(path, was!);
          if (setting.root.signal.aborted) return off(this.running ? ASKED_MEANWHILE : undefined);
          return off("No panel: the app's root was not found.");
        }
        before.clear();
        for (const [file, text] of changed) before.set(file, text);
      }
      // Talkman's file and the root's line are one step, as if one run had made them.
      const history = this.needs.history();
      if (wrote) history.touch(path, was);
      for (const [file, text] of before) history.touch(file, text);
      const step = history.end();
      if (step) this.needs.stepped(step);
      this.turnOn(app);
    } finally {
      this.setting = null;
    }
  }

  /** What the designer asked, typed or spoken, as pi was given it. */
  asked(text: string): void {
    this.words.push(text);
  }

  /**
   * A run is about to start. What the root's part of setting up was doing gives way to it. A panel that is up
   * stays up until the run reaches for a file (`reach`): what it will be baked to is worked out now, so that
   * lines a page told can be moved to where they will be. A side agent goes on: it touches nothing of the
   * designer's.
   */
  async beforeRun(): Promise<void> {
    this.running = true;
    this.moves.clear();
    const setting = this.setting;
    if (setting?.root && setting.rooting) {
      setting.root.abort();
      await setting.rooting;
    }
    const history = this.needs.history();
    // A run started before the last one's give-back was judged finds the dials already out: it carries on.
    if (!history.layerOn) return;
    this.waiting = true;
    this.foresee();
  }

  /** Whether the panel is still up in a run that has not reached for a file: a page tells lines with the dials in. */
  get unbaked(): boolean {
    return this.waiting && this.needs.history().layerOn;
  }

  /**
   * The run under way is about to read or change a file, or to call any tool but the dials': the panel that
   * is up is baked first, so the model reads and edits plain code. If it was baked whole, it may be given
   * back when the run has settled. Does nothing once done, and in a run that started with no panel up.
   */
  reach(): void {
    if (!this.waiting) return;
    this.waiting = false;
    const history = this.needs.history();
    if (!history.layerOn) return;
    const baked = this.bakeNow();
    if (baked && !baked.stuck.length && !baked.lost.length && !baked.beside.length && this.kept.on && this.needs.live()) {
      this.giving = history.current;
      this.carry = history.current?.layer ?? null;
    }
  }

  /** What the bake would make of each file of the panel that is up, with nothing written: only for moving lines. */
  private foresee(): void {
    this.moves.clear();
    const history = this.needs.history();
    const layer = history.layerOn ? history.current?.layer : null;
    if (!layer) return;
    for (const file of layer.files) {
      const before = disk.read(file.path);
      if (before === null || before === file.plain || !/["'`]talkman:/.test(before)) continue;
      const after = before === file.dialled && !history.moved ? file.plain : (bake(file.plain, before, layer.latest as Dialled) ?? bake(file.plain, before, {}) ?? (before === file.dialled ? file.plain : null));
      if (after !== null && after !== before) this.moves.set(file.path, { before, after });
    }
  }

  /**
   * What the designer said of the dials themselves, passed on by the model in a run. It reaches the side
   * agent when the run has settled. Gives whether the tool is on to take it.
   */
  request(text: string): boolean {
    if (!this.kept.on || !this.needs.live()) return false;
    if (text.trim()) this.requests.push(text.trim());
    return true;
  }

  /**
   * Lays the dials of the panel baked before a run over the files as the run left them, with no model: each
   * file gets what its dials added, where the run did not change those same lines and the result is still in
   * the strict shape. The result is the new step's panel, with the values the dials had. Gives the files
   * whose dials could not be laid, for the side agent to write again or leave out.
   */
  private carryOver(carry: Layer): LayerFile[] {
    const history = this.needs.history();
    const files: LayerFile[] = [];
    const left: LayerFile[] = [];
    for (const file of carry.files) {
      const now = disk.read(file.path);
      if (now === null) continue;
      const merged = merge(file.plain, file.dialled, now);
      const checked = merged === null || merged === now ? null : check(now, merged, this.fromOf(file.path));
      if (merged !== null && checked?.ok && checked.dials.length) files.push({ path: file.path, plain: now, dialled: merged });
      else left.push(file);
    }
    if (!files.length) return left;
    const wrote: string[] = [];
    try {
      for (const file of files) {
        disk.write(file.path, file.dialled);
        wrote.push(file.path);
      }
    } catch {
      for (const file of files) if (wrote.includes(file.path)) disk.write(file.path, file.plain);
      return carry.files;
    }
    const ids = new Set(dialsOf(files).map((dial) => dial.id));
    const own = (values: Values) => Object.fromEntries(Object.entries(values).filter(([id]) => ids.has(id)));
    const latest = own(carry.latest);
    history.setLayer({ files, first: own(carry.first), baked: latest, latest });
    this.hold();
    this.needs.tell({ dials: "on", dialSet: latest });
    return left;
  }

  /**
   * Lines a page told of where things are written, `(file:line`, moved to where they are now in the files the
   * last bake changed: the page showed them with their dials in.
   */
  moveLines(text: string): string {
    if (!this.moves.size) return text;
    return text.replace(/\(([^()\n]+):(\d+)(?=[,)])/g, (whole, file: string, line: string) => {
      const move = this.moves.get(fileOf(file, this.needs.cwd));
      return move ? `(${file}:${lineIn(move.before, move.after, Number(line))}` : whole;
    });
  }

  /**
   * Values a page tells for its panels, once for each move of the designer's. Those of a panel heard of for
   * the first time are where it starts: nothing is moved until they change. A telling that changes the others
   * is one move, a step of the line. Only Talkman's own panels are kept.
   */
  values(told: Values): void {
    const history = this.needs.history();
    let layer = history.current?.layer;
    if (!this.kept.on || !history.layerOn || !layer) return;
    const own = heard(told, dialsOf(layer.files)) as Values;
    const fresh = Object.keys(own).filter((id) => !(id in layer!.first));
    const was = history.moved;
    if (fresh.length) {
      const started = Object.fromEntries(fresh.map((id) => [id, own[id]]));
      history.setLayer({ ...layer, first: { ...layer.first, ...started }, latest: { ...layer.latest, ...started } });
      layer = history.current!.layer!;
    }
    const rest = Object.fromEntries(Object.entries(own).filter(([id]) => !fresh.includes(id)));
    const move = history.move({ ...layer.latest, ...rest });
    // The record keeps the values moved, for a pi killed with the panel up.
    if (history.moved || was) this.hold();
    if (!move) return;
    // What was last asked to be set is not to be set again: the page has moved on from it.
    this.needs.tell({ dialSet: undefined });
    this.needs.moved(move);
  }

  /**
   * The layer that is up, for a new version to start with: its plain text baked with the values in effect, so
   * that they are where the new version starts. `null` when no panel is up.
   */
  base(): Layer | null {
    const history = this.needs.history();
    const layer = history.current?.layer;
    if (!this.kept.on || !history.layerOn || !layer) return null;
    if (!history.moved) return { files: layer.files, first: layer.first, baked: layer.baked ?? layer.first, latest: layer.latest };
    const files = layer.files.map((file) => ({ ...file, plain: bake(file.plain, file.dialled, layer.latest as Dialled) }));
    // A file whose values cannot be written in keeps its plain text, and its values are still to be baked.
    const whole = files.every((file) => file.plain !== null);
    return { files: files.map((file, i) => ({ ...file, plain: file.plain ?? layer.files[i].plain })), first: layer.first, baked: whole ? layer.latest : (layer.baked ?? layer.first), latest: layer.latest };
  }

  /**
   * The dials in effect, for the handoff: each panel that is up, its values, and what was asked in the
   * request that first had it, in the line that is selected.
   */
  inEffect(): { id: string; name: string; asked?: string; values: Record<string, unknown> }[] {
    const history = this.needs.history();
    const layer = history.current?.layer;
    if (!this.kept.on || !history.layerOn || !layer) return [];
    const { steps, at } = history.line;
    return dialsOf(layer.files).map((dial) => {
      const from = steps.slice(0, at).find((step) => step.layer && dialsOf(step.layer.files).some((one) => one.id === dial.id));
      const values = { ...layer.first[dial.id], ...layer.latest[dial.id] };
      return { id: dial.id, name: dial.title, ...(from?.asked ? { asked: from.asked } : {}), values };
    });
  }

  /**
   * Writes what was dialled into plain code and takes the dials out. A file changed since by something else
   * is left alone, and the designer is told the values were not kept.
   */
  private bakeNow(): Baked | null {
    const history = this.needs.history();
    if (!history.layerOn) return null;
    const layer = history.current?.layer;
    const was = new Map((layer?.files ?? []).map((file) => [file.path, disk.read(file.path)]));
    // A file with no call of Talkman's left in it has no dials to take out.
    const baked = history.bakeLayer((plain, now, values) => (/["'`]talkman:/.test(now) ? bake(plain, now, values as Dialled) : now));
    this.moves.clear();
    for (const [path, before] of was) {
      const after = disk.read(path);
      if (before !== null && after !== null && before !== after) this.moves.set(path, { before, after });
    }
    this.hold();
    if (baked?.stuck.length) this.needs.notice(STUCK, "warning");
    else if (baked?.lost.length) this.needs.notice(NOT_KEPT, "warning");
    if (this.kept.on && this.needs.live()) this.needs.tell({ dialSet: undefined });
    return baked;
  }

  /**
   * After a run has settled: the panel baked when it started goes back up, as it was, if the run made no step
   * and each file is still exactly as baked. Otherwise the bake stays as it was recorded.
   */
  private giveBack(): void {
    const giving = this.giving;
    this.giving = null;
    if (!giving || !this.kept.on || !this.needs.live()) return;
    const history = this.needs.history();
    const layer = history.current?.layer;
    if (history.current !== giving || !layer || history.layerOn) return;
    if (layer.files.some((file) => disk.read(file.path) !== file.plain)) return;
    history.putOn();
    if (!history.layerOn) return;
    this.hold();
    this.needs.tell({ dials: "on", dialSet: layer.latest });
  }

  /**
   * The session is about to be read again (moving in its tree, or another session): the panel that is up
   * is taken down without baking, since what is recorded now goes to the session being moved to. Values
   * moved on it are said not to be kept.
   */
  async drop(): Promise<void> {
    await this.stopSide("session");
    this.giving = null;
    this.carry = null;
    this.requests = [];
    const history = this.needs.history();
    if (!history.layerOn) return;
    const moved = history.moved;
    history.takeOff();
    this.hold();
    if (moved) this.needs.notice(NOT_KEPT, "warning");
  }

  /** While a side agent makes a panel: what is over when it is done. `null` otherwise. */
  making(): Promise<void> | null {
    return this.side?.done ?? null;
  }

  /** The tool has something under way: a panel being set up, made, up, or to be given back. */
  get busy(): boolean {
    return Boolean(this.setting || this.side || this.giving || this.needs.history().layerOn);
  }

  /** The mode is going off, or pi is closing: nothing of the tool's is left in a file. */
  async leave(): Promise<void> {
    const setting = this.setting;
    if (setting) {
      setting.install.abort();
      setting.root?.abort();
      await setting.rooting;
    }
    await this.stopSide("closing");
    this.giving = null;
    this.carry = null;
    this.requests = [];
    this.bakeNow();
  }

  /** A step was made, at a run's end or partway through it when something else asked joined the run. */
  stepped(step: Step): void {
    this.fresh.add(step);
  }

  /**
   * A run has settled. The panel baked when it started is given back if it can be. A side agent for a step
   * that is no longer the current one is stopped, and one that was done meanwhile is judged now. With the
   * tool on and `panel`, a side agent is started for the current step if this run made it, it has no panel
   * and none was tried for it. Nothing waits for it: pi is already free, and the outcome already said.
   * `again` is a run stopped only to be started again: what was asked is kept for it.
   */
  settled(model: Model, how: { again?: boolean; panel?: boolean; keep?: boolean } = {}): void {
    this.running = false;
    // Something was said of the dials in a run that reached for no file, and a dial was moved since the last
    // bake: the values are baked now, as a run that reads would have, so the side agent starts from them.
    if (!how.again && how.panel && this.requests.length && this.unbaked && this.needs.history().moved) this.reach();
    this.waiting = false;
    if (how.again) return;
    const words = this.words.join("\n");
    this.words = [];
    const fresh = this.fresh;
    this.fresh = new Set();
    const about = this.requests.join("\n");
    this.requests = [];
    const carry = this.carry;
    this.carry = null;
    this.giveBack();
    const history = this.needs.history();
    const live = this.kept.on && this.needs.live();
    // Whether this run made the step that is now current. Asked before the dials are carried: a step given a panel is a new object.
    const made = Boolean(history.current && fresh.has(history.current));
    // The dials that were up are laid over the new change at once, with no model.
    let left: LayerFile[] = [];
    if (made && carry && !history.current?.layer && live && (how.keep ?? how.panel)) left = this.carryOver(carry);
    const side = this.side;
    let ended: Promise<void> = Promise.resolve();
    // A side agent is stopped when its step is no longer the current one, or when something is asked of the dials: it is asked anew.
    if (side && (history.turn !== side.turn || (about && how.panel && live))) ended = this.stopSide("new change");
    else if (side?.made) this.judge(side, side.made);
    if (!how.panel || !live) return;
    const step = history.current;
    if (about) {
      if (step) this.start(step, model, words, ended, { about, left, old: !made });
      else this.needs.notice("No dials: there is no change yet to make them for.", "warning");
      return;
    }
    if (!step || !made || this.tried.has(history.turn)) return;
    this.start(step, model, words, ended, { left });
  }

  /**
   * Starts a side agent on `step`, the current one, once the one before it (`after`) has ended: one at a time.
   * It is given the step's files and those of the panel that is up, each as plain code, and the dials that
   * are up or could not be carried (`left`) to write again. `about` is what was said of the dials themselves,
   * and `old` that the step is not of the run just over.
   */
  private start(step: Step, model: Model, words: string, after: Promise<void>, more: { about?: string; left?: LayerFile[]; old?: boolean } = {}): void {
    const history = this.needs.history();
    const up = history.layerOn ? (history.current?.layer ?? null) : null;
    // A panel that is there and not up cannot be made over: the tool is off, or its files were changed.
    if (step.layer && !up) return;
    // `old`: the step was made by an earlier request, so nothing in its files was changed for what is asked now.
    const files: Asked["files"] = filesOf(step.changes).map((file) => (more.old ? { ...file, before: file.after } : file));
    for (const file of up?.files ?? []) {
      const at = files.find((one) => one.path === file.path);
      if (at) at.after = file.plain;
      else files.push({ path: file.path, before: file.plain, after: file.plain });
    }
    const earlier = (up?.files ?? []).map((file) => ({ path: file.path, text: file.dialled }));
    for (const file of more.left ?? []) {
      const now = disk.read(file.path);
      if (now === null || earlier.some((one) => one.path === file.path)) continue;
      earlier.push({ path: file.path, text: file.dialled });
      if (!files.some((one) => one.path === file.path)) files.push({ path: file.path, before: now, after: now });
    }
    if (!files.length) return;
    for (const file of files) file.from = this.fromOf(file.path);
    const chosen = this.modelFor(model);
    const control = new AbortController();
    const named = chosen.provider ? (chosen.model ? `${chosen.provider}/${chosen.model}` : chosen.provider) : null;
    const side: Side = { control, turn: history.turn, files, model: named, at: Date.now(), done: Promise.resolve(), made: null, ...(more.about ? { about: more.about } : {}) };
    this.tried.add(history.turn);
    this.side = side;
    this.needs.tell({ dials: "making" });
    const asked: Asked = { cwd: this.needs.cwd, words, files, ...(earlier.length ? { earlier } : {}), ...(more.about ? { about: more.about } : {}), ...chosen };
    // A panel that was up and is not in what it made: it is told so once, unless the designer asked something of the dials.
    const had = more.about ? [] : dialsOf(up?.files ?? []).map((dial) => dial.id);
    let reminded = false;
    const judge = (texts: Map<string, string | null>, tried: Tried[]) => {
      const complaint = complaintOf(this.needs.cwd, files, texts, tried);
      if (complaint || reminded || !had.length) return complaint;
      const now = new Set(files.flatMap((file) => {
        const text = texts.get(file.path);
        const checked = text == null || text === file.after ? null : check(file.after, text, file.from);
        return checked?.ok ? checked.dials.map((dial) => dial.id) : [];
      }));
      // It added nothing: the dials that are up stay as they are.
      if (!now.size) return null;
      const gone = had.filter((id) => !now.has(id));
      if (!gone.length) return null;
      reminded = true;
      return `The designer already has ${gone.length === 1 ? "the panel" : "the panels"} ${gone.join(", ")}, and your edit leaves ${gone.length === 1 ? "it" : "them"} out. Write ${gone.length === 1 ? "it" : "them"} again as shown to you, starting at the values the code has now, and change nothing else. Leave a dial out only if the value it was for is no longer in the code.`;
    };
    side.done = (async () => {
      await after;
      // Started once pi has finished with this run's end: nothing of it is in the way of what pi does next.
      await new Promise((done) => setImmediate(done));
      if (control.signal.aborted) return;
      this.made(side, await makeDials(asked, control.signal, judge));
    })().catch((error) => {
      // Never left at "making": what could not be done is said.
      if (this.side !== side) return;
      this.side = null;
      this.ended(side, { outcome: "not started", exit: null, why: `it could not be started (${(error as Error)?.message ?? error})` });
      if (this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
    });
  }

  /** The side agent is done. Judged now, or once the run under way has settled. */
  private made(side: Side, made: Made): void {
    if (this.side !== side || side.control.signal.aborted) return;
    if (this.running) side.made = made;
    else this.judge(side, made);
  }

  /**
   * What the side agent made is put up as the step's panel only when every copy it changed is in the strict
   * shape, read from the files, the step is still the current one with no panel, and each real file still
   * holds the step's text. Then the dialled text is written into the real files. Otherwise there is no panel,
   * and why is said.
   */
  private judge(side: Side, made: Made): void {
    this.side = null;
    const history = this.needs.history();
    const end = (outcome: Omit<Outcome, "files" | "model" | "seconds">) => {
      this.ended(side, outcome);
      if (this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
    };
    const changed = side.files.flatMap((file) => {
      const text = made.texts.get(file.path);
      return text == null || text === file.after ? [] : [{ path: file.path, plain: file.after, dialled: text, from: file.from }];
    });
    // With no panel, what it did is recorded: each call, and each copy it changed.
    const did = { tried: made.tried, wrote: changed.map((file) => ({ path: relative(this.needs.cwd, file.path), text: cut(file.dialled) })) };
    const repairs = { repairs: made.repairs, complaints: made.complaints };
    const none = (outcome: Omit<Outcome, "files" | "model" | "seconds">) => end({ ...outcome, ...did, ...repairs });
    // The panel that is up, which what was made is to take the place of.
    const layer = history.current?.layer ?? null;
    const up = history.layerOn ? layer : null;
    if (history.turn !== side.turn || (layer && !up)) return none({ outcome: "new change" });
    // What was made starts each dial at the code's value: a dial moved since would be lost.
    if (up && history.moved) return none({ outcome: "dial moved" });
    if (!made.started) return none({ outcome: "not started", exit: made.exit, ...(made.why ? { why: made.why } : {}), ...(made.refused ? { refused: made.refused } : {}) });
    if (made.timedOut) return none({ outcome: "too long" });
    if (!changed.length) {
      const edits = made.tried.filter((call) => call.tool === "edit" || call.tool === "write");
      return none({ outcome: edits.length && edits.every((call) => !call.ok) ? "edits failed" : "no edit" });
    }
    for (const file of changed) {
      const checked = check(file.plain, file.dialled, file.from);
      if (!checked.ok) return none({ outcome: "refused", why: checked.where ?? checked.why, ...(checked.where ? { brief: checked.why } : {}) });
      if (!checked.dials.length) return none({ outcome: "refused", why: "no useDialKit with a talkman: id was added" });
    }
    const held = (path: string) => up?.files.find((file) => file.path === path);
    if (side.files.some((file) => disk.read(file.path) !== (held(file.path)?.dialled ?? file.after))) return none({ outcome: "file changed" });
    if (up?.files.some((file) => side.files.find((one) => one.path === file.path)?.after !== file.plain)) return none({ outcome: "file changed" });
    // The panel that was up comes off, and the new one goes on in its place.
    if (up) history.takeOff();
    const wrote: string[] = [];
    try {
      for (const file of changed) {
        disk.write(file.path, file.dialled);
        wrote.push(file.path);
      }
    } catch {
      // What was written goes back to the step's text: a panel is all there or not at all.
      for (const file of changed) if (wrote.includes(file.path)) disk.write(file.path, file.plain);
      if (up) history.putOn();
      this.hold();
      this.ended(side, { outcome: "file changed" });
      if (this.kept.on && this.needs.live()) {
        this.needs.notice(NO_PANEL, "warning");
        this.needs.tell({ dials: "on" });
      }
      return;
    }
    // A dial carried into the new panel starts where the code is: at what the one before it was last told.
    const first: Values = {};
    for (const dial of dialsOf(changed)) {
      const was = up?.latest[dial.id];
      if (was) first[dial.id] = Object.fromEntries(Object.entries(was).filter(([path]) => dial.paths.includes(path)));
    }
    history.setLayer({ files: changed.map(({ from: _, ...file }) => file), first, latest: structuredClone(first) });
    this.hold();
    this.ended(side, { outcome: "panel", repairs: made.repairs, complaints: made.complaints });
    this.needs.tell({ dials: "on", dialSet: undefined });
  }

  /** How a side agent ended is kept with the session, and said when there is a reason to say. */
  private ended(side: Side, outcome: Omit<Outcome, "files" | "model" | "seconds">): void {
    const up = outcome.outcome !== "panel" && this.needs.history().layerOn;
    const whole: Outcome = { files: side.files.map((file) => relative(this.needs.cwd, file.path)), model: side.model, seconds: Math.round((Date.now() - side.at) / 100) / 10, ...outcome, ...(up ? { up: true } : {}), ...(side.about ? { about: side.about } : {}) };
    try {
      this.needs.record(whole);
    } catch {
      // A session that cannot be written to does not stop the panel.
    }
    const line = lineOf(whole);
    if (line && this.kept.on && this.needs.live()) this.needs.notice(line, "warning");
  }

  /** Stops the side agent, if there is one: what it made can no longer be used. Nothing of it is in the files. */
  private async stopSide(by: string): Promise<void> {
    const side = this.side;
    if (!side) return;
    this.side = null;
    side.control.abort();
    this.ended(side, by === "new change" ? { outcome: "new change" } : { outcome: "stopped", by });
    await side.done;
    if (!this.side && this.kept.on && this.needs.live()) this.needs.tell({ dials: "on" });
  }

  /**
   * Before an undo, a redo, a reset, or a version made, selected or removed: a side agent at work is stopped.
   * A moved dial no longer loses its values to a redo: the move itself dropped what could be redone.
   */
  async beforeMove(kind: "undo" | "redo" | "reset" | "version" | "select" | "remove"): Promise<void> {
    await this.stopSide(kind);
    // A bake waiting to be given back is final: it was recorded so.
    this.giving = null;
    this.carry = null;
  }

  /**
   * After an undo or a redo, or another version selected. The step now current has its panel put back, with
   * the values in effect, when the tool is on. The tool goes off with Talkman's file, when that was what was taken back.
   */
  afterMove(): void {
    if (!this.kept.on || !this.needs.live()) return this.hold();
    if (this.mount === null) {
      const app = look(this.needs.cwd);
      this.mount = app.ok ? mountPath(app) : "";
    }
    // Talkman's file taken back, or put back as an older Talkman wrote it: the dials could not be read.
    if (!this.mount || !existsSync(this.mount) || !current(this.mount, disk.read(this.mount))) {
      this.hold();
      this.wanted = false;
      return void this.turnOff();
    }
    const history = this.needs.history();
    history.putOn();
    this.hold();
    const layer = history.current?.layer;
    this.needs.tell({ dials: "on", dialSet: history.layerOn && layer ? layer.latest : undefined });
  }

  /** Where a file of the app imports Talkman's useDialKit from. */
  private fromOf(path: string): string {
    if (this.mount === null) {
      const app = look(this.needs.cwd);
      this.mount = app.ok ? mountPath(app) : "";
    }
    return importOf(path, this.mount || join(this.needs.cwd, "talkman-dials"));
  }

  private save(): void {
    this.needs.keep({ ...this.kept });
  }

  private turnOn(app: App & { ok: true }): void {
    this.mount = mountPath(app);
    this.kept.on = true;
    this.save();
    // The current step's panel, if it has one, is put back as it was left.
    const history = this.needs.history();
    history.putOn();
    this.hold();
    const layer = history.current?.layer;
    this.needs.tell({ dials: "on", dialsWhy: undefined, dialSet: history.layerOn && layer ? layer.latest : undefined });
    this.needs.notice("Dials are on.");
  }

  private async turnOff(): Promise<void> {
    await this.stopSide("off");
    this.giving = null;
    this.carry = null;
    this.requests = [];
    this.bakeNow();
    this.kept.on = false;
    this.save();
    this.needs.tell({ dials: undefined, dialsWhy: undefined, dialSet: undefined });
    this.needs.notice("Dials are off.");
  }
}

/** The panels in a layer's files, as their configs say. */
function dialsOf(files: { plain: string; dialled: string }[]): Dial[] {
  return files.flatMap((file) => {
    const checked = check(file.plain, file.dialled);
    return checked.ok ? checked.dials : [];
  });
}
