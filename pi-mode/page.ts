// The channel between pi and the designer's own page.
//
// pi is in a terminal and the app is in a browser beside it. Anything the mode is to show on the page, and
// anything the page is to say back, goes through here: a small server on this machine that serves one script
// (overlay.js), tells every page that listens how things stand, and takes what a page says. The app's page
// brings the script in with one tag, and the script finds its way back from its own address.
//
// It is plain HTTP: a page listens with EventSource and speaks with a POST, so nothing is installed. It can
// also ask for the handoff (GET /handoff), the text that DialKit's Copy gives.
// This file knows nothing of pi. extension.ts opens it with the mode and tells it what pi is doing.
//
// It also keeps the one switch for pointing, and what is pointed at. Anything on this machine may flip the
// switch (POST /point) and ask what is pointed at (GET /pointed): a page, pi, or another tool altogether.
// And it keeps the keys that are held to point (GET /keys, POST /keys), in a settings file when given one.
//
// More than one pi may be in the mode, each for a different app, and every app's tag names the same port. So
// each channel answers on a port of its own, and whichever has the tag's port answers there too: that is the
// front door. Any channel says which pi is a page's own (GET /mine, see running.ts), and the page then listens
// and speaks to that one alone.
//
// It keeps, too, the lines of the status panel: what was asked and what pi did, each said when it happened
// (`log`). They are no part of how things stand. Each is sent once, under a name of its own (`event: log`),
// and a page that joins late is sent those kept.
//
// Pointing is one of the tools a page has, of which one is on at a time (POST /tool): "point", with which
// nothing of Talkman's is over the page, and "inspect", which is pointing switched on.
//
// In site mode (`site`) the pages are of websites anywhere, reached through Talkman's extension for the
// browser, which speaks for them from an origin of its own: that is let in as this machine's pages are. A
// page says which site it is and how it is drawn (POST /site), and every page listening is sent a site's
// tweaks (`event: tweaks`) then, and each time the site's files are written (see site.ts).
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checked, DEFAULT_KEYS, type Keys, load, save } from "./keys.ts";
import { describeAll, type Shape, takenAll, takenComments, type Mark, takenMarks, takenShapes, type Pointed } from "./pointed.ts";
import { all, folderOf, forSites, nearest, portOf, remove, write } from "./running.ts";
import { folderFor, Sites, type Tweaks } from "./site.ts";
import type { Values } from "./steps.ts";

/** How things stand: what every page is told, whole, each time any of it changes. */
export type State = {
  /** pi is at work on something asked. */
  working: boolean;
  /** The file being edited, from the project's folder, or null. */
  file: string | null;
  /** The last line the mode showed: what changed, or what was taken back. */
  line: string | null;
  /** Where in `file` the edit is, or null when that is not known. */
  at: At | null;
  /** Pointing is switched on: the page shows what is under the pointer, and says what is pointed at. Not there when off. */
  pointing?: true;
  /** The pencil is the tool: a drag on the page draws a note. Never with `pointing`. Not there when it is not. */
  pencil?: true;
  /** Text is the tool: a click on the page starts a note that is typed. Never with `pointing` or `pencil`. Not there when it is not. */
  text?: true;
  /** The comment tool is on: a click on the page leaves a comment there. */
  comment?: true;
  /** The recorder of the keys held to point is open on the page. Not there when closed. */
  recording?: true;
  /** How many times the keys held to point have been saved since the channel was made: a page that sees it change asks for them anew. Not there until they are. */
  keysSaved?: number;
  /** A change was taken back and can be put back. Not there when none can. */
  redo?: true;
  /** There is a change in the files that a reset would take back: the page's Reset can be pressed. Not there when there is none. */
  reset?: true;
  /** Talkman rests: a page put it away, the mode is off, and the page may start it again. Not there otherwise. */
  resting?: true;
  /** How much of the model's limit is used, from 0 to 1, as the service last said. Not there until it has said. */
  usage?: number;
  /** pi is not listening for a voice: "off" when listening is switched off, "none" when this pi has no hearing at all. Not there while it listens. */
  hearing?: "off" | "none";
  /** A voice is being heard, now. Not there otherwise. */
  speaking?: true;
  /** The model in use, by its id, and those a page may pick from, each with the name to show it by. Not there when none is offered. */
  model?: { now: string; choices: { id: string; label: string }[] };
  /** Whether what the computer plays is heard as well as the microphone: "on" while it is, "off" when it is not and could be. Not there when this pi has no way to hear it. */
  computer?: "on" | "off";
  /** The microphones there are to listen with, and the one in use. Not there where pi cannot say. */
  mics?: { id: string; name: string }[];
  mic?: string;
  /** The dials: "on" while a panel is up or can be, "making" while one is made for the last change, "none" where this app cannot have them. Not there when the tool is off. */
  dials?: "on" | "making" | "none";
  /** Why the dials cannot be had here, in a few words, with "none". */
  dialsWhy?: string;
  /** Values a page is to put into its dials, for a panel that came back or a dial move taken back or put back. Not there otherwise. */
  dialSet?: Values;
  /** The versions, each by its id and name, in order, and the id of the one selected. Only while the dials are on. */
  versions?: { id: number; name: string }[];
  version?: number;
};

/** Whether what was sent is values for dials: an object of panels, each an object of dials. */
function isValues(given: unknown): given is Values {
  const plain = (one: unknown) => one !== null && typeof one === "object" && !Array.isArray(one);
  return plain(given) && Object.values(given as object).every(plain);
}

/**
 * Where an edit is: the file by its whole path, since a page may know its code by that and not from the
 * project's folder, and ranges of lines, counted from 1, both ends in. Before the edit is `written` the lines
 * are of the file as it still is; after, of the file as it now is, which the page may take a moment to draw.
 * With `early` the edit is not written yet, but as much of it as is typed has been put in the file for the
 * page to draw: the lines are of that, and `piece` is the number of what was put there, counted through all
 * that ever were. A page says `drawn` with that number when it has drawn the piece and nothing failed.
 */
export type At = { path: string; lines: [from: number, to: number][]; written: boolean; early?: boolean; piece?: number };

/** A picture a page sends: the picture itself in base64, and what kind it is. */
export type Picture = { data: string; mimeType: string };
/**
 * What a page drew: a picture of itself with the notes on it, the same without them, and the notes alone,
 * each when it could be taken; where each stroke is; and what each note was drawn round or on.
 */
export type Drawing = { picture: Picture | null; clean: Picture | null; ink: Picture | null; shapes: Shape[]; marks: Mark[] };
/** The tools, of which one is on at a time. With "point" nothing of the mode's is over the page; "inspect" is pointing; "pencil" draws notes. */
export const TOOLS = ["point", "inspect", "pencil", "text", "comment"] as const;
export type Tool = (typeof TOOLS)[number];

/**
 * A line of the status panel: something pi was given or did, said when it happened. `run` is the same for
 * every line of one pi and `n` counts them, so a page can tell a line it has from one it has not. `kind` says
 * what the line is: "asked" (what was asked), "pointed" (what was pointed at with it), "doing" (a tool of the
 * model's began), "outcome" (what changed, worked out from the files, with `ok` when a change was made),
 * "notice" (something the mode says, with its `level`), "model" (words the model wrote) and "trouble".
 */
export type Line = { run: string; n: number; at: number; kind: string; text: string; ok?: boolean; level?: string };

/** What a page says: a kind, and whatever goes with it. */
export type Said = { type: string; [more: string]: unknown };

/** One port every time, so the tag in the app's page never changes. */
export const PORT = 3418;
/** How often a channel that is not at the tag's port tries for it, in milliseconds. */
export const KNOCK = 1000;
/** How long the folder found for a page's port is taken to still be right, in milliseconds. */
const FOLDER_FOR = 2000;
/** How long what was pointed at is still told after the key is let go, in milliseconds: words spoken while pointing are heard a moment later. */
export const LINGER = 1500;
const HERE_DIR = dirname(fileURLToPath(import.meta.url));
/**
 * The scripts a page may fetch: the mode's own, and the one it uses to find where an element was written.
 * `/pablo.js` is the mode's own by the name it had when Talkman was called Pablo: an app that still has the old tag goes on working.
 */
const SCRIPTS: Record<string, string> = { "/talkman.js": join(HERE_DIR, "overlay.js"), "/pablo.js": join(HERE_DIR, "overlay.js"), "/source.js": join(HERE_DIR, "vendor", "bippy.js") };
/** The most lines of the status panel kept for a page that joins late, and the most letters in one. */
const MOST_LINES = 200;
const MOST_LINE = 400;
/** The most a page may say at once. */
const MAX_BYTES = 100_000;
/** The most a drawing may be: it carries three pictures of the page. */
const MAX_DRAWN = 8_000_000;
/** A picture as a page sends it: what kind, and the picture itself in base64. */
const PICTURE = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
/** The most a page of a site may send of itself: its picture is the whole page. */
const MAX_SITE = 3_000_000;
/** What a browser gives as the origin of what its extension asks. */
const EXTENSION = /^chrome-extension:\/\/[a-z0-9]+$/;
/** A page on this machine, by its own address or the one it asks for. */
const HERE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** Whether what a browser gives as a page's origin is a page on this machine. No origin is not a browser's page at all. */
function local(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === "http:" || url.protocol === "https:") && HERE.test(url.host);
  } catch {
    return false;
  }
}

export class Channel {
  private server: Server | null = null;
  /** The front door, when this channel answers at the tag's port as well as at its own. */
  private door: Server | null = null;
  /** The next try for the tag's port. */
  private knocking: ReturnType<typeof setInterval> | undefined;
  /** Where every pi in the mode keeps its record, and the folder this one was started in. Without it this is the only pi there is. */
  private running: { dir: string; cwd: string } | undefined;
  /** The folder last found for a page's port, and when. */
  private folders = new Map<number, { folder: string | null; at: number }>();
  private listening = new Set<ServerResponse>();
  /** In site mode, the sites' folder, and the stop of its watching while the channel is open. */
  private sites: Sites | undefined;
  private unwatch: (() => void) | undefined;
  /** What was last said to be wrong with each site's changes, so that it is said once. */
  private bad = new Map<string, string>();
  /** In site mode, the page of a site last said to be looked at: its address, its host, and its folder from the sites' folder. */
  sitePage: { url: string; host: string; folder: string } | null = null;
  private state: State = { working: false, file: null, line: null, at: null };
  private on: { heard: (said: Said) => void; pages: (count: number) => void; handoff?: () => string | null };

  /** `heard` is given what a page says. `pages` is given how many pages are listening, each time that changes. */
  /** The settings file the keys held to point are kept in, or none: they are then kept only while this lives. */
  private keysFile: string | undefined;
  /** How long after a page switches pointing off what was pointed at is still told, in milliseconds. */
  private linger: number;
  /** The keys held to point: each one key, or several held together. */
  keys: Keys[];

  constructor(on: { heard: (said: Said) => void; pages: (count: number) => void; handoff?: () => string | null }, options: { keysFile?: string; linger?: number; running?: { dir: string; cwd: string }; site?: { dir: string } } = {}) {
    this.on = on;
    if (options.site) this.sites = new Sites(options.site.dir);
    this.running = options.running;
    this.linger = options.linger ?? LINGER;
    this.keysFile = options.keysFile;
    this.keys = this.keysFile ? load(this.keysFile) : DEFAULT_KEYS.map((one) => [...one]);
  }

  /** Whether the recorder of keys is open. */
  get recording(): boolean {
    return this.state.recording === true;
  }

  /** Opens or closes the recorder of keys on every page. */
  record(to: boolean): boolean {
    this.tell({ recording: to ? true : undefined });
    return to;
  }

  /** Takes new keys to hold to point, keeps them, and tells every page. False when none of what was given is keys. */
  setKeys(given: unknown): boolean {
    const keys = checked(given);
    if (!keys.length) return false;
    this.keys = keys;
    if (this.keysFile) save(this.keysFile, keys);
    this.tell({ keysSaved: (this.state.keysSaved ?? 0) + 1 });
    this.on.heard({ type: "keys", keys });
    return true;
  }

  get isOpen(): boolean {
    return this.server !== null;
  }

  /** Whether pointing is switched on. */
  get pointing(): boolean {
    return this.state.pointing === true;
  }

  /** What a page last said it points at, while pointing is on: all that is locked, and what the pointer is over. */
  pointed: Pointed[] = [];
  /** What was pointed at when a page last switched pointing off, and when that was. */
  private left: { line: string; at: number } | null = null;

  /**
   * What a model is to be told with what is asked now: a line for each thing pointed at. Words spoken while
   * pointing reach pi a moment after they were said, and by then the key may have been let go, so for a
   * short while after a page switches pointing off this is still what was pointed at.
   */
  told(): string | null {
    if (this.pointing) return describeAll(this.pointed);
    // What a page keeps locked with pointing off is pointed at for as long as it is kept.
    const kept = this.pointed.length ? describeAll(this.pointed) : null;
    if (kept) return kept;
    return this.left && Date.now() - this.left.at <= this.linger ? this.left.line : null;
  }

  /** Switches pointing on or off, or over when not told which. Off, nothing is pointed at any more. Gives how it now is. */
  point(to?: boolean): boolean {
    const next = to ?? !this.pointing;
    if (next === this.pointing) return next;
    if (next) this.left = null;
    else this.pointed = [];
    // Pointing takes the pencil's place, in one telling.
    this.tell({ pointing: next ? true : undefined, ...(next ? { pencil: undefined, text: undefined, comment: undefined } : {}) });
    this.on.heard({ type: "point", on: next });
    return next;
  }

  /** The lines of the status panel, the newest last. */
  private lines: Line[] = [];
  private run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  private count = 0;

  /** Adds a line to the status panel, and sends it to every page listening. Words on several lines are put on one, and cut short. Nothing is kept while the channel is closed. */
  log(kind: string, text: string, more: { ok?: boolean; level?: string } = {}): void {
    const words = text.replace(/\s+/g, " ").trim();
    // With the channel closed there is no page to show a line to, now or later.
    if (!words || !this.server) return;
    const line: Line = { run: this.run, n: ++this.count, at: Date.now(), kind, text: words.length > MOST_LINE ? `${words.slice(0, MOST_LINE)}…` : words, ...more };
    this.lines.push(line);
    if (this.lines.length > MOST_LINES) this.lines.splice(0, this.lines.length - MOST_LINES);
    for (const page of this.listening) this.sendLine(page, line);
  }

  /** A page has notes drawn on it that were not sent: it says so, and says when they are gone. */
  inked = false;
  /** Whoever is waiting for a drawing that was asked for, by the number it was asked with. */
  private asked = new Map<number, (drawing: Drawing | null) => void>();
  private asks = 0;

  /**
   * Asks the page for what is drawn on it, to go with something asked: the picture and what was drawn over, or
   * null when no page has ink, and when none answers in `ms`. The page rubs its ink out once this has it.
   */
  drawing(ms = 5000): Promise<Drawing | null> {
    if (!this.inked || !this.listening.size) return Promise.resolve(null);
    const n = ++this.asks;
    for (const page of this.listening) page.write(`event: draw\ndata: ${JSON.stringify({ n })}\n\n`);
    return new Promise((done) => {
      const timer = setTimeout(() => {
        this.asked.delete(n);
        done(null);
      }, ms);
      this.asked.set(n, (drawing) => {
        clearTimeout(timer);
        this.asked.delete(n);
        done(drawing);
      });
    });
  }

  private sendLine(page: ServerResponse, line: Line): void {
    page.write(`event: log\ndata: ${JSON.stringify(line)}\n\n`);
  }

  /** The tool that is on. */
  get tool(): Tool {
    return this.pointing ? "inspect" : this.state.pencil ? "pencil" : this.state.text ? "text" : this.state.comment ? "comment" : "point";
  }

  /** Puts a tool on in place of the one that is. Gives the one now on. */
  setTool(to: Tool): Tool {
    if (to !== "pencil" && to !== "text" && to !== "comment") {
      this.point(to === "inspect");
      this.tell({ pencil: undefined, text: undefined, comment: undefined });
    } else if (this.tool !== to) {
      // The pencil and text take pointing's place, and each other's, in one telling.
      const was = this.pointing;
      if (was) this.pointed = [];
      this.tell({ pointing: undefined, pencil: to === "pencil" ? true : undefined, text: to === "text" ? true : undefined, comment: to === "comment" ? true : undefined });
      if (was) this.on.heard({ type: "point", on: false });
    }
    return this.tool;
  }

  /** Starts answering on this machine only, and gives the port. 0 is any free port. Fails when the port is taken. */
  async open(port: number = PORT): Promise<number> {
    if (!this.server) {
      const made = createServer((request, response) => void this.answer(request, response));
      await new Promise<void>((done, fail) => {
        made.once("error", fail);
        made.listen(port, "127.0.0.1", done);
      });
      this.server = made;
      this.unwatch = this.sites?.watch((tweaks) => this.sendTweaks(tweaks));
    }
    const at = this.server.address();
    return typeof at === "object" && at ? at.port : port;
  }

  /**
   * Opens for a pi that may be one of several. `door` is the port the tag names: it is taken when it is free,
   * and when another pi has it this channel opens on a port of its own and keeps trying for the door, so that
   * someone answers there for as long as any pi is in the mode. A record of this pi is kept for the others.
   * Gives this channel's own port.
   */
  async join(door: number = PORT): Promise<number> {
    let port: number;
    try {
      port = await this.open(door);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
      port = await this.open(0);
      this.knocking = setInterval(() => this.knock(door), KNOCK);
      this.knocking.unref();
    }
    if (this.running) write(this.running.dir, { pid: process.pid, cwd: this.running.cwd, port, started: Date.now(), ...(this.sites ? { site: true as const } : {}) });
    return port;
  }

  /** Tries for the tag's port, and answers there as well when it is to be had. */
  private knock(door: number): void {
    if (!this.server || this.door) return;
    const made = createServer((request, response) => void this.answer(request, response));
    made.once("error", () => {});
    made.listen(door, "127.0.0.1", () => {
      if (!this.server || this.door) return void made.close();
      this.door = made;
      clearInterval(this.knocking);
    });
  }

  /** The port of the pi for websites: of those in the records, the one started last. Alone, this one, when it is for websites. */
  private forSites(): number | null {
    const own = this.server?.address();
    if (!this.running) return this.sites && typeof own === "object" && own ? own.port : null;
    return forSites(all(this.running.dir))?.port ?? null;
  }

  /** Sends a site's tweaks to every page listening. What is wrong with its changes is said once, until it is put right. */
  private sendTweaks(tweaks: Tweaks): void {
    if (tweaks.bad && this.bad.get(tweaks.host) !== tweaks.bad) this.log("trouble", `${tweaks.host}/changes.json cannot be read: ${tweaks.bad}`);
    if (tweaks.bad) this.bad.set(tweaks.host, tweaks.bad);
    else this.bad.delete(tweaks.host);
    const dials = `${tweaks.host}/dials.json`;
    if (tweaks.dialsBad && this.bad.get(dials) !== tweaks.dialsBad) this.log("trouble", `${dials} cannot be read: ${tweaks.dialsBad}`);
    if (tweaks.dialsBad) this.bad.set(dials, tweaks.dialsBad);
    else this.bad.delete(dials);
    for (const page of this.listening) page.write(`event: tweaks\ndata: ${JSON.stringify(tweaks)}\n\n`);
  }

  /** The port of the pi whose app a page at `origin` is of, or null when there is none. Alone, this is the pi. */
  private async mine(origin: string): Promise<number | null> {
    const own = this.server?.address();
    if (!this.running) return typeof own === "object" && own ? own.port : null;
    const port = portOf(origin);
    if (port === null) return null;
    let found = this.folders.get(port);
    if (!found || Date.now() - found.at > FOLDER_FOR) {
      found = { folder: await folderOf(port), at: Date.now() };
      this.folders.set(port, found);
    }
    return found.folder ? (nearest(found.folder, all(this.running.dir))?.port ?? null) : null;
  }

  /** Talkman is put away by a page: the pages are still answered and told, with no tool on and nothing pointed at. */
  rest(): void {
    this.pointed = [];
    this.left = null;
    this.inked = false;
    for (const give of [...this.asked.values()]) give(null);
    this.tell({ pointing: undefined, pencil: undefined, text: undefined, comment: undefined, recording: undefined, dials: undefined, dialsWhy: undefined, dialSet: undefined, versions: undefined, version: undefined, working: false, file: null, at: null, resting: true });
  }

  /** Talkman is started again. */
  wake(): void {
    this.tell({ resting: undefined });
  }

  close(): void {
    const had = this.listening.size;
    this.listening.clear();
    clearInterval(this.knocking);
    this.unwatch?.();
    this.unwatch = undefined;
    for (const server of [this.server, this.door]) {
      server?.closeAllConnections();
      server?.close();
    }
    if (this.server && this.running) remove(this.running.dir, process.pid);
    this.server = null;
    this.door = null;
    this.pointed = [];
    this.left = null;
    this.inked = false;
    for (const give of [...this.asked.values()]) give(null);
    this.state = { ...this.state, pointing: undefined, pencil: undefined, text: undefined, comment: undefined, recording: undefined, resting: undefined, dials: undefined, dialsWhy: undefined, dialSet: undefined, versions: undefined, version: undefined };
    if (had) this.on.pages(0);
  }

  /** Changes how things stand, and tells every page listening, if anything is different. */
  tell(part: Partial<State>): void {
    const next = { ...this.state, ...part };
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    for (const page of this.listening) this.send(page);
  }

  private send(page: ServerResponse): void {
    page.write(`data: ${JSON.stringify(this.state)}\n\n`);
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const origin = request.headers.origin;
    // In site mode the extension speaks for the pages of any site, and is let in as this machine's pages are.
    const extension = origin !== undefined && EXTENSION.test(origin);
    const allowed = local(origin) || (extension && this.sites !== undefined);
    const end = (code: number, body = "", type = "text/plain; charset=utf-8") => {
      response.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", ...(origin && (allowed || extension) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) });
      response.end(body);
    };
    // Only this machine is answered, by its own name: a page from elsewhere cannot reach in under another name.
    if (!HERE.test(request.headers.host ?? "")) return end(403, "Not allowed.");
    // The scripts say nothing of the project, and a tag fetches them without saying whose page it is.
    if (request.method === "GET" && Object.hasOwn(SCRIPTS, url.pathname)) return end(200, readFileSync(SCRIPTS[url.pathname], "utf8"), "text/javascript; charset=utf-8");
    // Any channel may hold the front door, so any says which pi is for websites.
    if (request.method === "GET" && url.pathname === "/mine" && url.searchParams.get("site") === "1" && (allowed || extension)) return end(200, JSON.stringify({ port: this.forSites() }), "application/json; charset=utf-8");
    if (!allowed) return end(403, "Not allowed.");
    // Which pi is this page's own. Only a browser's page says whose it is, so no one else is told of any.
    if (request.method === "GET" && url.pathname === "/mine") return end(200, JSON.stringify({ port: origin ? await this.mine(origin) : null }), "application/json; charset=utf-8");
    if (request.method === "GET" && url.pathname === "/events") {
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) });
      this.listening.add(response);
      this.send(response);
      for (const line of this.lines) this.sendLine(response, line);
      this.on.pages(this.listening.size);
      response.on("close", () => {
        if (this.listening.delete(response)) this.on.pages(this.listening.size);
        // Ink is a page's own: with no page left there is none to ask for.
        if (!this.listening.size) this.inked = false;
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/pointed") return end(200, JSON.stringify({ pointing: this.pointing, pointed: this.pointed, line: this.told() }), "application/json; charset=utf-8");
    // The handoff for the version selected, for DialKit's Copy: plain text, or nothing when pi has none to give.
    if (request.method === "GET" && url.pathname === "/handoff") {
      const text = this.on.handoff?.() ?? null;
      return text === null ? end(404, "No handoff.") : end(200, text);
    }
    if (request.method === "GET" && url.pathname === "/keys") return end(200, JSON.stringify({ keys: this.keys }), "application/json; charset=utf-8");
    if (request.method === "POST" && ["/point", "/tool", "/record", "/keys"].includes(url.pathname)) {
      let raw = "";
      for await (const part of request) {
        raw += part;
        if (raw.length > MAX_BYTES) return end(400, "Too long.");
      }
      let sent: { on?: unknown; keys?: unknown; tool?: unknown } = {};
      try {
        if (raw.trim()) sent = JSON.parse(raw) ?? {};
      } catch {
        return end(400, "Not understood.");
      }
      const json = "application/json; charset=utf-8";
      if (url.pathname === "/point" || url.pathname === "/tool") {
        const tool = TOOLS.find((one) => one === sent.tool);
        if (url.pathname === "/tool" && !tool) return end(400, "No such tool.");
        const on = tool ? tool === "inspect" : typeof sent.on === "boolean" ? sent.on : undefined;
        // A page that switches it off was pointing, with a key now let go or with the tool it now leaves.
        const line = origin && on === false && this.pointing ? describeAll(this.pointed) : null;
        const now = tool ? this.setTool(tool) === "inspect" : this.point(on);
        if (line && !now) this.left = { line, at: Date.now() };
        return end(200, JSON.stringify(tool ? { tool: this.tool } : { pointing: now }), json);
      }
      if (url.pathname === "/record") return end(200, JSON.stringify({ recording: this.record(sent.on === true) }), json);
      return this.setKeys(sent.keys) ? end(200, JSON.stringify({ keys: this.keys }), json) : end(400, "No keys.");
    }
    // Comments left on the page, sent one or all together: each with its notes and what it was left on.
    if (request.method === "POST" && url.pathname === "/comment") {
      let raw = "";
      for await (const part of request) {
        raw += part;
        if (raw.length > MAX_DRAWN) return end(400, "Too long.");
      }
      let sent: { comments?: unknown } | null = null;
      try {
        sent = JSON.parse(raw);
      } catch {}
      const comments = sent && typeof sent === "object" ? takenComments(sent.comments) : [];
      if (!comments.length) return end(400, "Not understood.");
      this.on.heard({ type: "comments", comments });
      return end(200, JSON.stringify({ taken: true }), "application/json; charset=utf-8");
    }
    // Where a page's dials are, said a little after they were last moved.
    if (request.method === "POST" && url.pathname === "/dials") {
      let raw = "";
      for await (const part of request) {
        raw += part;
        if (raw.length > MAX_BYTES) return end(400, "Too long.");
      }
      let sent: { values?: unknown } | null = null;
      try {
        sent = JSON.parse(raw);
      } catch {}
      if (!sent || typeof sent !== "object" || !isValues(sent.values)) return end(400, "Not understood.");
      this.on.heard({ type: "dialValues", values: sent.values });
      return end(200, JSON.stringify({ taken: true }), "application/json; charset=utf-8");
    }
    if (request.method === "POST" && url.pathname === "/draw") {
      // What is too long is heard out and dropped: a browser cut off while sending is told nothing at all.
      let raw = "";
      let long = false;
      for await (const part of request) {
        if (!long) raw += part;
        if (raw.length > MAX_DRAWN) {
          long = true;
          raw = "";
        }
      }
      if (long) return end(400, "Too long.");
      let sent: { picture?: unknown; clean?: unknown; ink?: unknown; shapes?: unknown; marks?: unknown; asked?: unknown } | null = null;
      try {
        sent = JSON.parse(raw);
      } catch {}
      if (!sent || typeof sent !== "object") return end(400, "Not understood.");
      // What is no picture is left out, and the rest still goes: what was drawn over says the most. A page
      // from before there were three pictures sends only the first, and no shapes.
      const pictureOf = (given: unknown): Picture | null => {
        const found = typeof given === "string" ? PICTURE.exec(given) : null;
        return found ? { data: found[2], mimeType: found[1] } : null;
      };
      const drawing: Drawing = { picture: pictureOf(sent.picture), clean: pictureOf(sent.clean), ink: pictureOf(sent.ink), shapes: takenShapes(sent.shapes), marks: takenMarks(sent.marks) };
      // A drawing that was asked for goes to whoever asked, with what was said. One nobody waits for any
      // longer is not taken, and the page keeps its ink.
      if (sent.asked !== undefined) {
        const give = typeof sent.asked === "number" ? this.asked.get(sent.asked) : undefined;
        if (!give) return end(409, "Not waited for.");
        give(drawing);
        return end(200, JSON.stringify({ taken: true }), "application/json; charset=utf-8");
      }
      this.on.heard({ type: "drawing", ...drawing });
      return end(200, JSON.stringify({ taken: true }), "application/json; charset=utf-8");
    }
    // A page of a site says which it is, and, now and then, how it is drawn.
    if (request.method === "POST" && url.pathname === "/site" && this.sites) {
      let raw = "";
      let long = false;
      for await (const part of request) {
        if (!long) raw += part;
        if (raw.length > MAX_SITE) {
          long = true;
          raw = "";
        }
      }
      if (long) return end(400, "Too long.");
      let sent: { url?: unknown; html?: unknown } | null = null;
      try {
        sent = JSON.parse(raw);
      } catch {}
      const host = sent && typeof sent === "object" && typeof sent.url === "string" ? folderFor(sent.url) : null;
      if (!sent || !host) return end(400, "Not understood.");
      this.sites.ensure(host);
      this.sitePage = { url: sent.url as string, host, folder: host };
      if (typeof sent.html === "string") this.sites.picture(host, sent.html);
      this.sendTweaks(this.sites.tweaks(host));
      return end(200, JSON.stringify({ host }), "application/json; charset=utf-8");
    }
    if (request.method === "POST" && url.pathname === "/say") {
      let raw = "";
      for await (const part of request) {
        raw += part;
        if (raw.length > MAX_BYTES) return end(400, "Too long.");
      }
      let said: unknown;
      try {
        said = JSON.parse(raw);
      } catch {
        return end(400, "Not understood.");
      }
      if (!said || typeof said !== "object" || typeof (said as Said).type !== "string") return end(400, "Not understood.");
      // What a page points at is kept here, for whoever asks. With pointing off, a page points at nothing.
      // And what it says it keeps locked after: that, and nothing the pointer is only over.
      if ((said as Said).type === "pointed") this.pointed = this.pointing ? takenAll(said as Said) : (said as Said).kept === true ? takenAll(said as Said).filter((one) => !one.hover) : [];
      if ((said as Said).type === "ink") this.inked = (said as Said).on === true;
      // A page just loaded has no ink: the page it took the place of may not have been seen to go yet.
      if ((said as Said).type === "hello") this.inked = false;
      this.on.heard(said as Said);
      return end(200, "ok");
    }
    return end(404, "Not here.");
  }
}
