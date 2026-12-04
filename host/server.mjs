// Pablo's local host.
//
// The web app cannot touch files, git or processes, so this small server does
// it for it, on this machine only. It keeps the list of workspaces (project
// folders) and their sessions. Each session is a branch in its own git
// worktree, with the project's own dev server running in it, so sessions never
// disturb each other or the designer's own checkout.
//
//   node host/server.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { appFor, appsIn, startingApp } from "./apps.mjs";
import {
  addWorktree,
  branchExists,
  branches,
  commitAll,
  git,
  mergeInto,
  repoRoot,
  run,
  startingPoint,
  status,
  trackedFiles,
  untrackedEnvFiles,
} from "./git.mjs";
import { componentFileFor } from "./components.mjs";
import { pickName, slug } from "./names.mjs";
import { PREVIEW_DIR, describePreview, untilServed, writePreview } from "./preview.mjs";
import { findDefinitions } from "./defines.mjs";
import { syntaxProblem } from "./syntax.mjs";
import { createProxy } from "./proxy.mjs";
import { folderListeningOn } from "./listener.mjs";
import { fileForAddress, routeFor } from "./routes.mjs";
import { answering, freePort, logTail, startDevServer, staticServer, stopTree } from "./runner.mjs";

const HOME = process.env.PABLO_HOME ?? path.join(os.homedir(), ".pablo");
const PORT = Number(process.env.PABLO_HOST_PORT ?? 3210);
// Only Pablo's own pages may call this server.
const ORIGINS = (process.env.PABLO_ORIGINS ?? "http://localhost:3211,http://127.0.0.1:3211").split(",");
const STATE = path.join(HOME, "state.json");
const TOKEN_FILE = path.join(HOME, "token");

// The layer every previewed page gets: pointing, selecting, measuring, Pablo's keys, and
// reports of errors. It is built with the web app (`pnpm frame`) from web/frame/layer.ts.
const LAYER_FILE = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "web", "public", "frame", "layer.js");
const layer = () => {
  try {
    return fs.readFileSync(LAYER_FILE, "utf8");
  } catch {
    return "console.warn('Pablo: the layer has not been built. Run pnpm frame in web/.')";
  }
};

fs.mkdirSync(HOME, { recursive: true });

/** A secret the web app reads from disk and sends with every request, so no other page can drive this server. */
function loadToken() {
  if (fs.existsSync(TOKEN_FILE)) return fs.readFileSync(TOKEN_FILE, "utf8").trim();
  const token = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(TOKEN_FILE, token, { mode: 0o600 });
  return token;
}
const TOKEN = loadToken();

// -- what is remembered --------------------------------------------------------------

/** @type {{ workspaces: any[], sessions: any[], folders: Record<string, string> }} */
let state = { workspaces: [], sessions: [], folders: {} };
try {
  state = JSON.parse(fs.readFileSync(STATE, "utf8"));
} catch {
  // First run.
}
// The folder each app's address was last found in, for when it cannot be found again.
state.folders ??= {};
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
const newId = () => crypto.randomBytes(4).toString("hex");

const workspaceOf = (session) => state.workspaces.find((w) => w.id === session.workspaceId);

class Problem extends Error {
  /** `extra` is more for the web app to act on, sent beside the message. */
  constructor(message, code = 400, extra = {}) {
    super(message);
    this.code = code;
    this.extra = extra;
  }
}

const find = (list, id, what) => {
  const item = list.find((entry) => entry.id === id);
  if (!item) throw new Problem(`No such ${what}.`, 404);
  return item;
};

// -- workspaces: a project folder ---------------------------------------------------------

async function addWorkspace(folder) {
  if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) {
    throw new Problem("That is not a folder.");
  }
  const real = fs.realpathSync(folder);
  const existing = state.workspaces.find((w) => w.path === real);
  if (existing) return existing;
  const repo = await repoRoot(real);
  const workspace = {
    id: newId(),
    name: path.basename(real),
    path: real,
    // Null when the folder is not in a git repository. Sessions then work in the folder itself.
    repo,
    // The folder may be part of a larger repository: remember where in it.
    subdir: repo ? path.relative(repo, real) : "",
  };
  state.workspaces.push(workspace);
  save();
  return workspace;
}

/** The system's own folder dialog. */
async function pickFolder() {
  if (process.platform !== "darwin") throw new Problem("Type the folder's path instead: there is no folder dialog here.", 501);
  try {
    const chosen = await run("osascript", [
      "-e",
      "tell me to activate",
      "-e",
      'POSIX path of (choose folder with prompt "Open a project folder in Pablo")',
    ]);
    return chosen.replace(/\/$/, "");
  } catch {
    return null; // cancelled
  }
}

// -- sessions: a branch in its own worktree ------------------------------------------------

/**
 * A new session. In a git repository it starts from `base`, a branch the
 * designer chose, or from whatever is checked out when none was chosen.
 */
async function createSession(workspace, base = null) {
  const names = state.sessions.filter((s) => s.workspaceId === workspace.id).map((s) => s.name);
  const name = pickName(names);
  const session = {
    id: newId(),
    workspaceId: workspace.id,
    name,
    createdAt: new Date().toISOString(),
    archived: false,
    branch: null,
    // The branch it started from, and the branch its work merges back into. They begin the same.
    base: null,
    target: null,
    worktree: workspace.path,
    skipped: 0,
  };
  if (workspace.repo) {
    let start;
    try {
      start = await startingPoint(workspace.repo, base);
    } catch (error) {
      throw new Problem(error.message);
    }
    session.target = start.target;
    session.base = start.target;
    let branch = `pablo/${slug(name)}`;
    for (let n = 2; await branchExists(workspace.repo, branch); n++) branch = `pablo/${slug(name)}-${n}`;
    session.branch = branch;
    session.worktree = path.join(HOME, "worktrees", `${slug(workspace.name)}-${workspace.id}`, slug(branch.slice(6)));
    fs.mkdirSync(path.dirname(session.worktree), { recursive: true });
    await addWorktree(workspace.repo, session.worktree, branch, start.from);
    // A worktree starts from the last commit. Work not yet committed in the checkout stays
    // behind: say how much, when the session starts from the branch that work is on.
    if (start.from === "HEAD" || start.target === (await branches(workspace.repo)).current) {
      const dirty = await git(workspace.repo, "status", "--porcelain");
      session.skipped = dirty ? dirty.split("\n").length : 0;
    }
    // Files git ignores but the project needs in order to run.
    for (const file of await untrackedEnvFiles(workspace.repo)) {
      const to = path.join(session.worktree, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(workspace.repo, file), to);
    }
  }
  state.sessions.push(session);
  save();
  return session;
}

// -- files: what a session is working on ----------------------------------------------------

const SOURCE = /\.(tsx|jsx|vue|svelte|astro|html)$/;
const NOT_SOURCE = /\.(test|spec|stories|d)\.[a-z]+$/;
// Pablo's own previews of single components are not the project's files.
const SKIP_DIRS = new Set(["node_modules", "dist", "build", "out", "coverage", "public", PREVIEW_DIR]);

/** How many files are listed at most. */
const MAX_FILES = 20_000;

/**
 * The files in a session that hold interface: components and pages, whatever
 * the framework, however deep. In a git repository these are the files git
 * tracks or would track, so nothing a project ignores is listed.
 */
async function listFiles(session) {
  const wanted = (file) => {
    const parts = file.split("/");
    const name = parts.pop();
    return SOURCE.test(name) && !NOT_SOURCE.test(name) && !parts.some((part) => part.startsWith(".") || SKIP_DIRS.has(part));
  };
  const tracked = await trackedFiles(session.worktree);
  if (tracked) return tracked.filter(wanted).sort().slice(0, MAX_FILES);
  const files = [];
  const walk = (folder, depth) => {
    if (depth > 12 || files.length >= MAX_FILES) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
      } else {
        const file = path.relative(session.worktree, full).split(path.sep).join("/");
        if (wanted(file)) files.push(file);
      }
    }
  };
  walk(session.worktree, 0);
  return files.sort();
}

/** A file's full path, refusing anything outside the session's own folder. */
function insideSession(session, file) {
  const full = path.resolve(session.worktree, String(file ?? ""));
  if (!file || (full !== session.worktree && !full.startsWith(session.worktree + path.sep))) {
    throw new Problem("That file is not in this session.");
  }
  return full;
}

// -- which app: a project may hold several ----------------------------------------------------

/** The folder the designer opened, as a path inside the session's copy of the repository. */
const openedIn = (session) => {
  const workspace = workspaceOf(session);
  return workspace?.repo ? workspace.subdir : "";
};

/** The app a session is running or starting, if any. */
const runningApp = (session) => {
  const preview = previews.get(session.id);
  return preview && preview.status !== "failed" ? preview.app : null;
};

/**
 * The app to run for a file: the one that owns it (see apps.mjs). With no file
 * it is the app already running, or the project's only app. Null when the
 * project has several and nothing yet says which.
 */
function chooseApp(session, file) {
  const running = runningApp(session);
  if (file) return appFor(session.worktree, { file, hint: openedIn(session), running: running?.dir });
  return running ?? startingApp(session.worktree, openedIn(session));
}

/** The folder of the app that owns a file, or null when it has none with a dev server. */
function appDirOf(session, file = null) {
  const app = chooseApp(session, file);
  return app?.kind === "dev" ? app.dir : null;
}

/** A session's files, those of one app first: where a component is used is looked for in its own app first. */
async function filesFrom(session, appDir) {
  const files = await listFiles(session);
  if (!appDir || appDir === session.worktree) return files;
  const prefix = path.relative(session.worktree, appDir).split(path.sep).join("/") + "/";
  return [...files.filter((file) => file.startsWith(prefix)), ...files.filter((file) => !file.startsWith(prefix))];
}

// -- previews: the project's own dev server, behind the proxy ---------------------------------

/** @type {Map<string, any>} */
const previews = new Map();

function stopPreview(id) {
  const preview = previews.get(id);
  if (!preview) return;
  // One still starting sees this and stops itself.
  preview.stopped = true;
  stopTree(preview.child);
  preview.proxy?.close();
  preview.files?.close();
  previews.delete(id);
}

const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

/** Point a running app at the file being worked on: the page it belongs to, when its path says. */
function aim(preview, session, file) {
  const route = file ? routeFor(preview.app, path.join(session.worktree, file)) : null;
  preview.file = file;
  preview.route = route?.path ?? null;
  preview.pattern = route?.pattern ?? null;
  // The file is a page itself, not a part of one: it is shown as the app shows it.
  preview.whole = !!route?.whole;
}

/**
 * Run the app that owns `file`, the file the designer picked, or keep what is
 * running when that is already it. Choosing is done at once. Starting takes a
 * while, and the web app watches /state for its progress.
 */
function startPreview(session, file = null) {
  const running = previews.get(session.id);
  const live = running && running.status !== "failed" ? running : null;
  // In the designer's own folder Pablo never starts a server: it works in front of the one they run,
  // and stays at the address they opened. A file picked there is worked on there.
  if (session.inPlace) {
    if (live) {
      live.file = file;
      live.whole = !!file && file === live.page;
    }
    return;
  }
  const app = chooseApp(session, file);
  if (live && (!app || app.dir === live.app.dir)) return aim(live, session, file);
  if (!app) {
    // A picked file with nothing to run it is a failure to show. With no file, there is simply nothing to run yet.
    if (file) {
      previews.set(session.id, {
        status: "failed",
        step: "",
        url: null,
        error: "Found no dev script and no HTML file to show.",
        tail: logTail(),
        app: null,
      });
    }
    return;
  }
  stopPreview(session.id);
  const tail = logTail();
  const preview = { status: "starting", step: "Looking for how to run it", url: null, error: null, tail, app, stopped: false };
  aim(preview, session, file);
  previews.set(session.id, preview);
  void launch(session, preview);
}

async function launch(session, preview) {
  const { app, tail } = preview;
  try {
    let upstream;
    if (app.kind === "static") {
      preview.step = "Serving the files";
      preview.files = staticServer(app.dir);
      const port = await freePort();
      await listen(preview.files, port);
      upstream = { host: "127.0.0.1", port };
    } else {
      const name = path.relative(session.worktree, app.dir);
      preview.step = name ? `Starting ${name}` : "Starting the dev server";
      const started = await startDevServer({
        app,
        root: session.worktree,
        port: await freePort(),
        log: tail.log,
        stopped: () => preview.stopped,
        onStart: (child) => (preview.child = child),
        onExit: () => {
          // It stopped by itself after being ready: the preview is gone.
          if (previews.get(session.id) === preview && preview.status === "ready") {
            preview.status = "failed";
            preview.error = "The dev server stopped.";
          }
        },
      });
      upstream = { host: started.host, port: started.port };
    }
    if (preview.stopped) return;
    preview.proxy = createProxy(upstream, layer);
    const port = await freePort();
    await listen(preview.proxy, port);
    if (preview.stopped) return void preview.proxy.close();
    preview.url = `http://127.0.0.1:${port}/`;
    preview.status = "ready";
    preview.step = "";
  } catch (error) {
    if (preview.stopped) return;
    preview.status = "failed";
    preview.error = error.message;
    stopTree(preview.child);
  }
}

// -- attach: the designer's own running app, in their own folder --------------------------------

const PREVIEWS_OFF = "Component previews are off when Pablo works in your own folder.";

/** The workspace's one session that works in the folder itself, made the first time. */
function inPlaceSession(workspace) {
  let session = state.sessions.find((s) => s.workspaceId === workspace.id && s.inPlace);
  if (session) {
    session.archived = false;
    return session;
  }
  session = {
    id: newId(),
    workspaceId: workspace.id,
    name: pickName(state.sessions.filter((s) => s.workspaceId === workspace.id).map((s) => s.name)),
    createdAt: new Date().toISOString(),
    archived: false,
    inPlace: true,
    branch: null,
    base: null,
    target: null,
    // The whole checkout, so a page can reach the packages it uses.
    worktree: workspace.repo ?? workspace.path,
    skipped: 0,
  };
  state.sessions.push(session);
  return session;
}

/**
 * Open an app the designer is already running, at `address`, in the folder its
 * dev server runs from. Pablo's layer goes in front of that server; nothing is
 * started, copied or branched.
 */
async function attach(address) {
  let url;
  try {
    url = new URL(String(address ?? ""));
  } catch {
    url = null;
  }
  if (!url || url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname) || !url.port) {
    throw new Problem("Pablo opens apps on localhost only for now.");
  }
  const port = Number(url.port);
  const host = await answering(port);
  if (!host) throw new Problem(`Nothing is answering at ${url.origin}/.`);

  let folder = await folderListeningOn(port);
  if (!folder) folder = state.folders[url.origin] ?? null;
  if (!folder || !fs.existsSync(folder)) folder = await pickFolder();
  if (!folder) throw new Problem(`No folder chosen for ${url.origin}.`);
  const workspace = await addWorkspace(folder);
  state.folders[url.origin] = workspace.path;
  const session = inPlaceSession(workspace);
  save();

  const app = appsIn(session.worktree).find((entry) => entry.dir === workspace.path) ?? { kind: "dev", dir: workspace.path };
  const files = (await listFiles(session)).map((file) => path.join(session.worktree, file));
  const page = fileForAddress(app, files, url.pathname);
  const file = page ? path.relative(session.worktree, page).split(path.sep).join("/") : null;

  let preview = previews.get(session.id);
  if (!preview || preview.attachedTo !== port) {
    stopPreview(session.id);
    preview = { status: "starting", step: "", url: null, error: null, tail: logTail(), app, attachedTo: port, stopped: false };
    previews.set(session.id, preview);
    preview.proxy = createProxy({ host, port }, layer);
    const proxyPort = await freePort();
    await listen(preview.proxy, proxyPort);
    preview.url = `http://127.0.0.1:${proxyPort}/`;
    preview.status = "ready";
  }
  // Exactly where the designer was, not a guess from the file.
  preview.app = app;
  // The address's own page file, when it has one: shown whole, as the app shows it.
  preview.page = file;
  preview.file = file;
  preview.route = url.pathname + url.search;
  preview.pattern = null;
  preview.whole = !!file;
  return { sessionId: session.id, file };
}

// -- what the web app sees ----------------------------------------------------------------------

async function describe(session) {
  const preview = previews.get(session.id);
  let gitStatus = null;
  if (session.branch && !session.archived) {
    gitStatus = await status(session.worktree, session.target).catch(() => null);
  }
  return {
    ...session,
    git: gitStatus,
    preview: preview
      ? {
          status: preview.status,
          step: preview.step,
          url: preview.url,
          error: preview.error,
          log: preview.status === "failed" ? preview.tail.lines.slice(-12) : [],
          // Which app of the project is running, as a folder inside it. Empty for the project's own folder.
          app: preview.app ? path.relative(session.worktree, preview.app.dir).split(path.sep).join("/") : null,
          // The file it was started for, and its page's address: one to open, or a pattern that cannot be.
          file: preview.file ?? null,
          route: preview.route ?? null,
          pattern: preview.pattern ?? null,
          whole: !!preview.whole,
        }
      : { status: "stopped", step: "", url: null, error: null, log: [], app: null, file: null, route: null, pattern: null, whole: false },
  };
}

const snapshot = async () => ({
  workspaces: state.workspaces,
  sessions: await Promise.all(state.sessions.map(describe)),
});

// -- requests ------------------------------------------------------------------------------------

const routes = [
  ["GET", /^\/state$/, () => snapshot()],
  [
    "POST",
    /^\/workspaces\/pick$/,
    async () => {
      const folder = await pickFolder();
      return folder ? addWorkspace(folder) : null;
    },
  ],
  ["POST", /^\/workspaces$/, (_match, body) => addWorkspace(body.path)],
  ["POST", /^\/attach$/, (_match, body) => attach(body.address)],
  [
    "POST",
    /^\/workspaces\/(\w+)\/sessions$/,
    async ([, id], body) =>
      describe(await createSession(find(state.workspaces, id, "workspace"), typeof body.base === "string" ? body.base : null)),
  ],
  // The branches a session in this workspace can start from, or merge into.
  [
    "GET",
    /^\/workspaces\/(\w+)\/branches$/,
    async ([, id]) => {
      const workspace = find(state.workspaces, id, "workspace");
      return workspace.repo ? branches(workspace.repo) : { current: null, branches: [] };
    },
  ],
  [
    "PATCH",
    /^\/sessions\/(\w+)$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      if (typeof body.name === "string" && body.name.trim()) session.name = body.name.trim().slice(0, 60);
      if (typeof body.archived === "boolean") {
        session.archived = body.archived;
        // An archived session keeps its branch and files, but stops running.
        if (body.archived) stopPreview(id);
      }
      // Where the session's work goes when it is merged. Its own branch stays as it is.
      if (typeof body.target === "string" && session.branch) {
        try {
          session.target = (await startingPoint(workspaceOf(session).repo, body.target)).target;
        } catch (error) {
          throw new Problem(error.message);
        }
      }
      save();
      return describe(session);
    },
  ],
  [
    "POST",
    /^\/sessions\/(\w+)\/start$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      // `file` is the one the designer picked, which decides the app and the page.
      const file = typeof body.file === "string" && body.file ? body.file : null;
      if (file) insideSession(session, file);
      startPreview(session, file);
      return describe(session);
    },
  ],
  [
    "POST",
    /^\/sessions\/(\w+)\/stop$/,
    async ([, id]) => {
      stopPreview(id);
      return describe(find(state.sessions, id, "session"));
    },
  ],
  ["GET", /^\/sessions\/(\w+)\/files$/, async ([, id]) => ({ files: await listFiles(find(state.sessions, id, "session")) })],
  // Which files define these components, for opening one that a change belongs to.
  [
    "GET",
    /^\/sessions\/(\w+)\/defines$/,
    async ([, id], _body, url) => {
      const session = find(state.sessions, id, "session");
      const names = (url.searchParams.get("names") ?? "").split(",").filter(Boolean);
      return { defines: findDefinitions(session.worktree, await listFiles(session), names) };
    },
  ],
  [
    "GET",
    /^\/sessions\/(\w+)\/file$/,
    ([, id], _body, url) => {
      const full = insideSession(find(state.sessions, id, "session"), url.searchParams.get("path"));
      if (!fs.existsSync(full)) throw new Problem("No such file.", 404);
      return { content: fs.readFileSync(full, "utf8") };
    },
  ],
  // Whether a change would leave a file unreadable as code, asked before it is written.
  [
    "POST",
    /^\/sessions\/(\w+)\/check$/,
    ([, id], body) => {
      const full = insideSession(find(state.sessions, id, "session"), body.path);
      if (typeof body.content !== "string") throw new Problem("Nothing to check.");
      const before = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
      return { problem: syntaxProblem(body.path, before, body.content) };
    },
  ],
  [
    "PUT",
    /^\/sessions\/(\w+)\/file$/,
    ([, id], body) => {
      const full = insideSession(find(state.sessions, id, "session"), body.path);
      if (typeof body.content !== "string") throw new Problem("Nothing to write.");
      // The web app says what it last saw. Someone else may have changed the file since: never write over that.
      if (typeof body.expected === "string") {
        const disk = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
        if (disk !== body.expected) throw new Problem("The file changed outside Pablo.", 409, { content: disk });
      }
      fs.writeFileSync(full, body.content);
      return { ok: true };
    },
  ],
  // A new component: a blank file, named by the designer, where the project keeps its components.
  [
    "POST",
    /^\/sessions\/(\w+)\/components$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      const app = appDirOf(session);
      let file;
      try {
        file = componentFileFor(await listFiles(session), body.name, app ? path.relative(session.worktree, app) : "");
      } catch (error) {
        throw new Problem(error.message);
      }
      const full = insideSession(session, file);
      if (fs.existsSync(full)) throw new Problem("There is already a file with that name there.");
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, "");
      return { path: file };
    },
  ],
  // A page of its own for one component, for when the running app is not drawing it.
  [
    "GET",
    /^\/sessions\/(\w+)\/preview$/,
    async ([, id], _body, url) => {
      const session = find(state.sessions, id, "session");
      if (session.inPlace) return { supported: false, reason: PREVIEWS_OFF };
      const file = url.searchParams.get("path");
      insideSession(session, file);
      const names = (url.searchParams.get("names") ?? "").split(",").filter(Boolean);
      // The page goes into the app that owns the file: that app's dev server is the one that serves it.
      const appDir = appDirOf(session, file);
      return describePreview({ root: session.worktree, appDir, file, names, files: await filesFrom(session, appDir) });
    },
  ],
  [
    "PUT",
    /^\/sessions\/(\w+)\/preview$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      if (session.inPlace) throw new Problem(PREVIEWS_OFF);
      insideSession(session, body.path);
      if (typeof body.code !== "string" || !body.code.trim()) throw new Problem("Nothing to write.");
      let written;
      try {
        written = await writePreview({ root: session.worktree, appDir: appDirOf(session, body.path), file: body.path, code: body.code });
      } catch (error) {
        throw new Problem(error.message);
      }
      // Answer only once the project serves the page, so the web app never shows it too soon.
      const running = previews.get(id);
      if (running?.url) await untilServed(new URL(written.url, running.url).href);
      return written;
    },
  ],
  [
    "POST",
    /^\/sessions\/(\w+)\/commit$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      if (!session.branch) throw new Problem("This folder is not a git repository, so there is nothing to commit to.");
      const message = (typeof body.message === "string" && body.message.trim()) || `Changes from ${session.name}`;
      await commitAll(session.worktree, message);
      return describe(session);
    },
  ],
  [
    "POST",
    /^\/sessions\/(\w+)\/merge$/,
    async ([, id]) => {
      const session = find(state.sessions, id, "session");
      if (!session.branch) throw new Problem("This folder is not a git repository, so there is nothing to merge.");
      await mergeInto(workspaceOf(session).repo, session.branch, session.target);
      return describe(session);
    },
  ],
];

const readBody = (req) =>
  new Promise((resolve) => {
    let text = "";
    req.on("data", (chunk) => (text += chunk));
    req.on("end", () => {
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve({});
      }
    });
  });

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const headers = {
    "content-type": "application/json",
    "cache-control": "no-store",
    vary: "origin",
    ...(origin && ORIGINS.includes(origin)
      ? {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "content-type, x-pablo-token",
          "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
        }
      : {}),
  };
  const reply = (code, body) => {
    res.writeHead(code, headers);
    res.end(JSON.stringify(body ?? null));
  };
  if (req.method === "OPTIONS") return reply(204);
  if ((origin && !ORIGINS.includes(origin)) || req.headers["x-pablo-token"] !== TOKEN) {
    return reply(401, { error: "Not allowed." });
  }
  const url = new URL(req.url, "http://localhost");
  for (const [method, pattern, handler] of routes) {
    const match = req.method === method && pattern.exec(url.pathname);
    if (!match) continue;
    try {
      return reply(200, await handler(match, await readBody(req), url));
    } catch (error) {
      return reply(error instanceof Problem ? error.code : 500, { error: error.message, ...error.extra });
    }
  }
  reply(404, { error: "Not found." });
});

server.listen(PORT, "127.0.0.1", () => console.log(`pablo host on http://127.0.0.1:${PORT}, home ${HOME}`));

// Stopping the host stops every dev server it started.
const shutdown = () => {
  for (const id of [...previews.keys()]) stopPreview(id);
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
