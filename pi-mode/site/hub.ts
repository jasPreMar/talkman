// Talkman's hub for websites: one Talkman for each tab of the browser.
//
// Every tab is a session of its own: its own pi, its own folder with its own copy of each site's tweaks, and
// its own undo. So what is asked in one tab changes that tab's page and nothing in any other, even another
// tab on the same site. Talkman's extension gives each tab a name of its own (see browser/background.js), and
// the page script asks here, by that name, which pi is its tab's (GET /mine). A tab that is in view and has
// none is given one, started for it then; a tab out of view never starts one.
//
// A tab's pi is pi in its RPC mode, with no terminal: the page's toolbar, its status panel and the line typed
// into it, and the voice, are the way in. It runs in `<sites>/tabs/<tab>/`, as a pi in site mode runs in the
// sites' folder (see site.ts), so everything of site mode is as it is for one pi. When it is started again
// for the same tab it carries its session on, undo and all.
//
// A tab's pi is stopped when its tab is closed (POST /gone), when no page of its tab has said it is there
// (POST /here) for a while, when more are running than are let run at once, and when the hub ends.
//
//   node pi-mode/site/hub.ts [pi args, such as --model ID]
//
// It answers on this machine at port 3419 (TALKMAN_HUB_PORT names another), to this machine's pages and to
// the extension only, as a pi's channel in site mode does.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { talkmanHome } from "../home.ts";
import { all } from "../running.ts";
import { copyNotes, removeOwnNotes, sitesDir } from "../site.ts";

const HERE_DIR = dirname(fileURLToPath(import.meta.url));
/** The mode's package: what each pi is given with -e. */
const PACKAGE = dirname(HERE_DIR);
/** The hub's port, unless TALKMAN_HUB_PORT names another. */
export const HUB_PORT = 3419;
/** How long a tab's pi is kept with no page of its tab heard from, in ms (TALKMAN_HUB_IDLE). */
const IDLE = 10 * 60_000;
/** The most tabs' pis running at once (TALKMAN_HUB_MOST). */
const MOST = 8;
/** How long a pi may take to open its channel, in ms, before it is given up on. */
const WAIT = 15_000;
/** How long a pi asked to stop is given before it is made to, in ms. */
const GRACE = 2000;
/** A tab's name, as the extension makes them. Never a path. */
const TAB = /^[a-z0-9]{6,32}$/;
/** What a browser gives as the origin of what its extension asks. */
const EXTENSION = /^chrome-extension:\/\/[a-z0-9]+$/;
/** A page on this machine, by its own address or the one it asks for. */
const HERE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;
/** What pi asks of whoever drives it and waits for an answer to. No one is there to answer: each is let go. */
const DIALOGS = new Set(["select", "confirm", "input", "editor"]);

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

export type HubOptions = {
  /** The port to answer on: 0 is any free one. */
  port?: number;
  /** The sites' folder: each tab's folder is in `tabs/` in it. */
  sites?: string;
  /** What more each pi is started with, such as `--model ID`. */
  args?: string[];
  /** What is added to what each pi is started with; a name given as undefined is taken away. */
  env?: Record<string, string | undefined>;
  /** The pi to run. */
  bin?: string;
  idle?: number;
  most?: number;
  wait?: number;
  /** Where each line the hub says goes. */
  log?: (line: string) => void;
};

/** A tab's pi, as the hub keeps it. */
type Tab = {
  tab: string;
  folder: string;
  child: ChildProcess;
  pid: number;
  /** Its channel's port, once it is open. */
  port: number | null;
  /** When a page of the tab was last heard from. */
  heard: number;
  /** The port once its channel is open, or null when it never opened. */
  ready: Promise<number | null>;
  exited: Promise<void>;
  stopping: boolean;
  /** What it last said to the person, the latest last. */
  notices: string[];
};

/** What the hub says of each tab's pi. */
export type Listed = { tab: string; pid: number; port: number | null; folder: string; notices: string[] };

const number = (value: string | undefined, or: number) => (value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : or);

/** Starts the hub. Gives the port it answers on, the sites' folder, what it has, and a close that stops every tab's pi. */
export async function startHub(options: HubOptions = {}): Promise<{ port: number; sites: string; tabs: () => Listed[]; close: () => Promise<void> }> {
  const sites = options.sites ?? sitesDir();
  const idle = options.idle ?? number(process.env.TALKMAN_HUB_IDLE, IDLE);
  const most = options.most ?? number(process.env.TALKMAN_HUB_MOST, MOST);
  const wait = options.wait ?? WAIT;
  const bin = options.bin ?? (process.env.PI_BIN || "pi");
  const log = options.log ?? ((line: string) => console.log(line));
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...process.env, ...options.env })) if (value !== undefined) env[name] = value;
  // Where each pi keeps its record once its channel is open: how the hub learns its port.
  const running = env.TALKMAN_RUNNING || join(talkmanHome(), "running");
  // Each tab's pi runs below the sites' folder, and pi gives the model the notes of every folder above it with
  // their paths. Talkman's notes left there by a single pi from before tabs, beside that pi's site folders, are
  // taken away, so that a tab's model is told of its own folder only. Anything else there is left as it is.
  if (removeOwnNotes(sites)) log(`Took away Talkman's old notes in ${sites}: each tab has its own.`);

  const live = new Map<string, Tab>();
  /** Tabs' pis asked to stop that are not gone yet: one started again for the same tab waits for it, as they share a session. */
  const leaving = new Map<string, Promise<void>>();
  /** Tabs whose pi is being started, so that two asks at once share one start. */
  const starting = new Map<string, Promise<Tab | null>>();
  let closed = false;

  function stop(one: Tab, why: string): Promise<void> {
    if (live.get(one.tab) === one) live.delete(one.tab);
    if (one.stopping) return one.exited;
    one.stopping = true;
    log(`Talkman for tab ${one.tab} ended: ${why}.`);
    leaving.set(one.tab, one.exited);
    void one.exited.then(() => {
      if (leaving.get(one.tab) === one.exited) leaving.delete(one.tab);
    });
    one.child.stdin?.end();
    one.child.kill("SIGTERM");
    const hard = setTimeout(() => one.child.kill("SIGKILL"), GRACE);
    hard.unref();
    void one.exited.then(() => clearTimeout(hard));
    return one.exited;
  }

  async function begin(tab: string): Promise<Tab | null> {
    await leaving.get(tab);
    if (closed) return null;
    // Past the most at once, the one heard from longest ago makes room.
    while (live.size >= most) {
      const oldest = [...live.values()].reduce((a, b) => (b.heard < a.heard ? b : a));
      void stop(oldest, `more than ${most} tabs have a Talkman`);
    }
    const folder = join(sites, "tabs", tab);
    mkdirSync(folder, { recursive: true });
    copyNotes(folder);
    const own = { ...env, TALKMAN_SITE: "1", TALKMAN_SITES: folder, TALKMAN_STREAM: "0", TALKMAN_PAGE_PORT: "0", TALKMAN_VOICE_HEAR: env.TALKMAN_VOICE_HEAR ?? "1" };
    // Carried on from the session this tab had before, when there is one: pi begins one when there is not.
    const child = spawn(bin, ["-e", PACKAGE, "--talkman", "--mode", "rpc", "--continue", ...(options.args ?? [])], { cwd: folder, env: own, stdio: ["pipe", "pipe", "pipe"] });
    const exited = new Promise<void>((done) => {
      child.once("exit", () => done());
      child.once("error", () => done());
    });
    let errors = "";
    child.stderr!.on("data", (data) => (errors = (errors + data).slice(-2000)));
    child.stdin!.on("error", () => {});
    const one: Tab = { tab, folder, child, pid: child.pid ?? 0, port: null, heard: Date.now(), ready: Promise.resolve(null), exited, stopping: false, notices: [] };
    let buffer = "";
    child.stdout!.on("data", (data) => {
      buffer += data;
      let end;
      while ((end = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        let record: { type?: string; id?: string; method?: string; message?: string };
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        if (record.type !== "extension_ui_request") continue;
        if (record.method === "notify" && typeof record.message === "string") one.notices = [...one.notices.slice(-19), record.message];
        if (DIALOGS.has(record.method ?? "")) child.stdin!.write(`${JSON.stringify({ type: "extension_ui_response", id: record.id, cancelled: true })}\n`);
      }
    });
    one.ready = new Promise<number | null>((done) => {
      const until = Date.now() + wait;
      let gone = false;
      void exited.then(() => (gone = true));
      const look = () => {
        if (gone || one.stopping) return done(null);
        const record = all(running).find((pi) => pi.pid === one.pid);
        if (record) return done(record.port);
        if (Date.now() > until) {
          log(`Talkman for tab ${tab} could not start: its channel did not open in ${Math.round(wait / 1000)} s.${errors.trim() ? ` ${errors.trim().split("\n").slice(-3).join(" ")}` : ""}`);
          void stop(one, "it did not start");
          return done(null);
        }
        setTimeout(look, 100);
      };
      look();
    });
    live.set(tab, one);
    void exited.then(() => {
      if (live.get(tab) === one) live.delete(tab);
      if (!one.stopping) log(one.port ? `Talkman for tab ${tab} ended by itself.` : `Talkman for tab ${tab} could not start.${errors.trim() ? ` ${errors.trim().split("\n").slice(-3).join(" ")}` : ""}`);
    });
    one.port = await one.ready;
    if (one.port === null) return null;
    log(`Talkman for tab ${tab} started (pid ${one.pid}, port ${one.port}), in ${folder}.`);
    return one;
  }

  /** The port of a tab's pi, starting one when there is none and the tab is in view. */
  async function portFor(tab: string, visible: boolean): Promise<number | null> {
    const has = live.get(tab);
    if (has && !has.stopping) {
      has.heard = Date.now();
      return has.port ?? (await has.ready);
    }
    if (!visible || closed) return null;
    let started = starting.get(tab);
    if (!started) {
      started = begin(tab).finally(() => starting.delete(tab));
      starting.set(tab, started);
    }
    return (await started)?.port ?? null;
  }

  const reaping = setInterval(
    () => {
      const now = Date.now();
      for (const one of [...live.values()]) if (one.port !== null && now - one.heard > idle) void stop(one, `no page of its tab for ${Math.round(idle / 60_000) || "under 1"} min`);
    },
    Math.max(50, Math.min(idle / 4, 30_000)),
  );
  reaping.unref();

  const list = (): Listed[] => [...live.values()].map((one) => ({ tab: one.tab, pid: one.pid, port: one.port, folder: one.folder, notices: one.notices }));

  async function read(request: IncomingMessage): Promise<Record<string, unknown> | null> {
    let raw = "";
    for await (const part of request) {
      raw += part;
      if (raw.length > 10_000) return null;
    }
    try {
      const sent = JSON.parse(raw);
      return sent && typeof sent === "object" ? sent : null;
    } catch {
      return null;
    }
  }

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const origin = request.headers.origin;
    const allowed = local(origin) || (origin !== undefined && EXTENSION.test(origin));
    const end = (code: number, body: unknown = "") => {
      response.writeHead(code, { "Content-Type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8", "Cache-Control": "no-store", ...(origin && allowed ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {}) });
      response.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    // Only this machine is answered, by its own name, and only its own pages and the extension.
    if (!HERE.test(request.headers.host ?? "") || !allowed) return end(403, "Not allowed.");
    // Which tab has which pi is for this machine's own programs: a browser's page says whose it is.
    if (request.method === "GET" && url.pathname === "/tabs") return origin === undefined ? end(200, { tabs: list().map(({ notices: _, ...one }) => one) }) : end(403, "Not allowed.");
    if (request.method === "GET" && url.pathname === "/mine") {
      const tab = url.searchParams.get("tab");
      if (tab === null) return end(200, { port: null });
      if (!TAB.test(tab)) return end(400, "No such tab.");
      return end(200, { port: await portFor(tab, url.searchParams.get("visible") === "1") });
    }
    if (request.method === "POST" && (url.pathname === "/here" || url.pathname === "/gone")) {
      const sent = await read(request);
      const tab = sent?.tab;
      if (typeof tab !== "string" || !TAB.test(tab)) return end(400, "No such tab.");
      const one = live.get(tab);
      if (url.pathname === "/here") {
        if (one) one.heard = Date.now();
        return end(200, { live: Boolean(one) });
      }
      if (one) await stop(one, "its tab was closed");
      return end(200, { gone: Boolean(one) });
    }
    end(404, "Nothing here.");
  }

  const server = createServer((request, response) => void answer(request, response).catch(() => response.destroy()));
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(options.port ?? number(process.env.TALKMAN_HUB_PORT, HUB_PORT), "127.0.0.1", done);
  });
  const at = server.address();
  const port = typeof at === "object" && at ? at.port : 0;

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    clearInterval(reaping);
    server.close();
    server.closeAllConnections();
    await Promise.all([...[...live.values()].map((one) => stop(one, "Talkman for websites was ended")), ...leaving.values()]);
  }

  return { port, sites, tabs: list, close };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let hub: Awaited<ReturnType<typeof startHub>>;
  try {
    hub = await startHub({ args: process.argv.slice(2) });
  } catch (error) {
    const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
    console.error(busy ? `Something is already using port ${number(process.env.TALKMAN_HUB_PORT, HUB_PORT)}: Talkman for websites may be running already.` : `Talkman for websites could not start: ${error}`);
    process.exit(1);
  }
  console.log(`Talkman for websites is at http://127.0.0.1:${hub.port}. Each tab's files are in ${join(hub.sites, "tabs")}.`);
  let ending = false;
  const end = () => {
    if (ending) return;
    ending = true;
    void hub.close().then(() => process.exit(0));
  };
  process.on("SIGINT", end);
  process.on("SIGTERM", end);
  process.on("SIGHUP", end);
}
