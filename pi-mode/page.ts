// The channel between pi and the designer's own page.
//
// pi is in a terminal and the app is in a browser beside it. Anything the mode is to show on the page, and
// anything the page is to say back, goes through here: a small server on this machine that serves one script
// (overlay.js), tells every page that listens how things stand, and takes what a page says. The app's page
// brings the script in with one tag, and the script finds its way back from its own address.
//
// It is plain HTTP: a page listens with EventSource and speaks with a POST, so nothing is installed.
// This file knows nothing of pi. extension.ts opens it with the mode and tells it what pi is doing.
//
// It also keeps the one switch for pointing, and what is pointed at. Anything on this machine may flip the
// switch (POST /point) and ask what is pointed at (GET /pointed): a page, pi, or another tool altogether.
// And it keeps the keys that are held to point (GET /keys, POST /keys), in a settings file when given one.
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checked, DEFAULT_KEYS, type Keys, load, save } from "./keys.ts";
import { describe, taken, type Pointed } from "./pointed.ts";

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
  /** The recorder of the keys held to point is open on the page. Not there when closed. */
  recording?: true;
  /** How many times the keys held to point have been saved since the channel was made: a page that sees it change asks for them anew. Not there until they are. */
  keysSaved?: number;
};

/**
 * Where an edit is: the file by its whole path, since a page may know its code by that and not from the
 * project's folder, and ranges of lines, counted from 1, both ends in. Before the edit is `written` the lines
 * are of the file as it still is; after, of the file as it now is, which the page may take a moment to draw.
 * With `early` the edit is not written yet, but as much of it as is typed has been put in the file for the
 * page to draw: the lines are of that.
 */
export type At = { path: string; lines: [from: number, to: number][]; written: boolean; early?: boolean };

/** What a page says: a kind, and whatever goes with it. */
export type Said = { type: string; [more: string]: unknown };

/** One port every time, so the tag in the app's page never changes. */
export const PORT = 3418;
const HERE_DIR = dirname(fileURLToPath(import.meta.url));
/** The scripts a page may fetch: the mode's own, and the one it uses to find where an element was written. */
const SCRIPTS: Record<string, string> = { "/pablo.js": join(HERE_DIR, "overlay.js"), "/source.js": join(HERE_DIR, "vendor", "bippy.js") };
/** The most a page may say at once. */
const MAX_BYTES = 100_000;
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
  private listening = new Set<ServerResponse>();
  private state: State = { working: false, file: null, line: null, at: null };
  private on: { heard: (said: Said) => void; pages: (count: number) => void };

  /** `heard` is given what a page says. `pages` is given how many pages are listening, each time that changes. */
  /** The settings file the keys held to point are kept in, or none: they are then kept only while this lives. */
  private keysFile: string | undefined;
  /** The keys held to point: each one key, or several held together. */
  keys: Keys[];

  constructor(on: { heard: (said: Said) => void; pages: (count: number) => void }, options: { keysFile?: string } = {}) {
    this.on = on;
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

  /** What a page last said it points at, while pointing is on. */
  pointed: Pointed | null = null;

  /** Switches pointing on or off, or over when not told which. Off, nothing is pointed at any more. Gives how it now is. */
  point(to?: boolean): boolean {
    const next = to ?? !this.pointing;
    if (next === this.pointing) return next;
    if (!next) this.pointed = null;
    this.tell({ pointing: next ? true : undefined });
    this.on.heard({ type: "point", on: next });
    return next;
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
    }
    const at = this.server.address();
    return typeof at === "object" && at ? at.port : port;
  }

  close(): void {
    const had = this.listening.size;
    this.listening.clear();
    this.server?.closeAllConnections();
    this.server?.close();
    this.server = null;
    this.pointed = null;
    this.state = { ...this.state, pointing: undefined, recording: undefined };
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
    const end = (code: number, body = "", type = "text/plain; charset=utf-8") => {
      response.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", ...(origin && local(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) });
      response.end(body);
    };
    // Only this machine is answered, by its own name: a page from elsewhere cannot reach in under another name.
    if (!HERE.test(request.headers.host ?? "")) return end(403, "Not allowed.");
    // The scripts say nothing of the project, and a tag fetches them without saying whose page it is.
    if (request.method === "GET" && Object.hasOwn(SCRIPTS, url.pathname)) return end(200, readFileSync(SCRIPTS[url.pathname], "utf8"), "text/javascript; charset=utf-8");
    if (!local(origin)) return end(403, "Not allowed.");
    if (request.method === "GET" && url.pathname === "/events") {
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive", ...(origin ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) });
      this.listening.add(response);
      this.send(response);
      this.on.pages(this.listening.size);
      response.on("close", () => {
        if (this.listening.delete(response)) this.on.pages(this.listening.size);
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/pointed") return end(200, JSON.stringify({ pointing: this.pointing, pointed: this.pointed, line: describe(this.pointed) }), "application/json; charset=utf-8");
    if (request.method === "GET" && url.pathname === "/keys") return end(200, JSON.stringify({ keys: this.keys }), "application/json; charset=utf-8");
    if (request.method === "POST" && ["/point", "/record", "/keys"].includes(url.pathname)) {
      let raw = "";
      for await (const part of request) {
        raw += part;
        if (raw.length > MAX_BYTES) return end(400, "Too long.");
      }
      let sent: { on?: unknown; keys?: unknown } = {};
      try {
        if (raw.trim()) sent = JSON.parse(raw) ?? {};
      } catch {
        return end(400, "Not understood.");
      }
      const json = "application/json; charset=utf-8";
      if (url.pathname === "/point") return end(200, JSON.stringify({ pointing: this.point(typeof sent.on === "boolean" ? sent.on : undefined) }), json);
      if (url.pathname === "/record") return end(200, JSON.stringify({ recording: this.record(sent.on === true) }), json);
      return this.setKeys(sent.keys) ? end(200, JSON.stringify({ keys: this.keys }), json) : end(400, "No keys.");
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
      if ((said as Said).type === "pointed") this.pointed = this.pointing ? taken(said as Said) : null;
      this.on.heard(said as Said);
      return end(200, "ok");
    }
    return end(404, "Not here.");
  }
}
