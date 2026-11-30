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
import {
  addWorktree,
  branchExists,
  commitAll,
  currentBranch,
  git,
  mergeInto,
  repoRoot,
  run,
  status,
  untrackedEnvFiles,
} from "./git.mjs";
import { componentFileFor } from "./components.mjs";
import { pickName, slug } from "./names.mjs";
import { PREVIEW_DIR, describePreview, untilServed, writePreview } from "./preview.mjs";
import { createProxy } from "./proxy.mjs";
import { findApp, freePort, logTail, startDevServer, staticServer, stopTree } from "./runner.mjs";

const HOME = process.env.PABLO_HOME ?? path.join(os.homedir(), ".pablo");
const PORT = Number(process.env.PABLO_HOST_PORT ?? 3210);
// Only Pablo's own pages may call this server.
const ORIGINS = (process.env.PABLO_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000").split(",");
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

/** @type {{ workspaces: any[], sessions: any[] }} */
let state = { workspaces: [], sessions: [] };
try {
  state = JSON.parse(fs.readFileSync(STATE, "utf8"));
} catch {
  // First run.
}
const save = () => fs.writeFileSync(STATE, JSON.stringify(state, null, 2));
const newId = () => crypto.randomBytes(4).toString("hex");

const workspaceOf = (session) => state.workspaces.find((w) => w.id === session.workspaceId);

class Problem extends Error {
  constructor(message, code = 400) {
    super(message);
    this.code = code;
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

async function createSession(workspace) {
  const names = state.sessions.filter((s) => s.workspaceId === workspace.id).map((s) => s.name);
  const name = pickName(names);
  const session = {
    id: newId(),
    workspaceId: workspace.id,
    name,
    createdAt: new Date().toISOString(),
    archived: false,
    branch: null,
    target: null,
    worktree: workspace.path,
    skipped: 0,
  };
  if (workspace.repo) {
    session.target = await currentBranch(workspace.repo);
    let branch = `pablo/${slug(name)}`;
    for (let n = 2; await branchExists(workspace.repo, branch); n++) branch = `pablo/${slug(name)}-${n}`;
    session.branch = branch;
    session.worktree = path.join(HOME, "worktrees", `${slug(workspace.name)}-${workspace.id}`, slug(branch.slice(6)));
    fs.mkdirSync(path.dirname(session.worktree), { recursive: true });
    await addWorktree(workspace.repo, session.worktree, branch, "HEAD");
    // A worktree starts from the last commit. Work not yet committed stays behind: say how much.
    const dirty = await git(workspace.repo, "status", "--porcelain");
    session.skipped = dirty ? dirty.split("\n").length : 0;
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

/** The files in a session that hold interface: components and pages, whatever the framework. */
function listFiles(session) {
  const files = [];
  const walk = (folder, depth) => {
    if (depth > 8 || files.length >= 3000) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, depth + 1);
      } else if (SOURCE.test(entry.name) && !NOT_SOURCE.test(entry.name)) {
        files.push(path.relative(session.worktree, full));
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

/** The folder of the app a session runs, or null when it has none with a dev server. */
function appDirOf(session) {
  const workspace = workspaceOf(session);
  const app = findApp(session.worktree, workspace?.repo ? workspace.subdir : "");
  return app?.kind === "dev" ? app.dir : null;
}

// -- previews: the project's own dev server, behind the proxy ---------------------------------

/** @type {Map<string, any>} */
const previews = new Map();

function stopPreview(id) {
  const preview = previews.get(id);
  if (!preview) return;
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

async function startPreview(session) {
  const running = previews.get(session.id);
  if (running && running.status !== "failed") return;
  const tail = logTail();
  const preview = { status: "starting", step: "Looking for how to run it", url: null, error: null, tail };
  previews.set(session.id, preview);
  try {
    const workspace = workspaceOf(session);
    const app = findApp(session.worktree, workspace.repo ? workspace.subdir : "");
    if (!app) throw new Problem("Found no dev script and no HTML file to show.");
    let upstream;
    if (app.kind === "static") {
      preview.step = "Serving the files";
      preview.files = staticServer(app.dir);
      const port = await freePort();
      await listen(preview.files, port);
      upstream = { host: "127.0.0.1", port };
    } else {
      preview.step = "Starting the dev server";
      const started = await startDevServer({
        app,
        root: session.worktree,
        port: await freePort(),
        log: tail.log,
        onExit: () => {
          // It stopped by itself after being ready: the preview is gone.
          if (previews.get(session.id) === preview && preview.status === "ready") {
            preview.status = "failed";
            preview.error = "The dev server stopped.";
          }
        },
      });
      preview.child = started.child;
      upstream = { host: started.host, port: started.port };
    }
    preview.proxy = createProxy(upstream, layer);
    const port = await freePort();
    await listen(preview.proxy, port);
    preview.url = `http://127.0.0.1:${port}/`;
    preview.status = "ready";
    preview.step = "";
  } catch (error) {
    preview.status = "failed";
    preview.error = error.message;
    stopTree(preview.child);
  }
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
        }
      : { status: "stopped", step: "", url: null, error: null, log: [] },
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
  [
    "POST",
    /^\/workspaces\/(\w+)\/sessions$/,
    async ([, id]) => describe(await createSession(find(state.workspaces, id, "workspace"))),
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
      save();
      return describe(session);
    },
  ],
  [
    "POST",
    /^\/sessions\/(\w+)\/start$/,
    async ([, id]) => {
      const session = find(state.sessions, id, "session");
      // Starting can take a while. The web app watches /state for progress.
      void startPreview(session);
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
  ["GET", /^\/sessions\/(\w+)\/files$/, ([, id]) => ({ files: listFiles(find(state.sessions, id, "session")) })],
  [
    "GET",
    /^\/sessions\/(\w+)\/file$/,
    ([, id], _body, url) => {
      const full = insideSession(find(state.sessions, id, "session"), url.searchParams.get("path"));
      if (!fs.existsSync(full)) throw new Problem("No such file.", 404);
      return { content: fs.readFileSync(full, "utf8") };
    },
  ],
  [
    "PUT",
    /^\/sessions\/(\w+)\/file$/,
    ([, id], body) => {
      const full = insideSession(find(state.sessions, id, "session"), body.path);
      if (typeof body.content !== "string") throw new Problem("Nothing to write.");
      fs.writeFileSync(full, body.content);
      return { ok: true };
    },
  ],
  // A new component: a blank file, named by the designer, where the project keeps its components.
  [
    "POST",
    /^\/sessions\/(\w+)\/components$/,
    ([, id], body) => {
      const session = find(state.sessions, id, "session");
      const app = appDirOf(session);
      let file;
      try {
        file = componentFileFor(listFiles(session), body.name, app ? path.relative(session.worktree, app) : "");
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
    ([, id], _body, url) => {
      const session = find(state.sessions, id, "session");
      const file = url.searchParams.get("path");
      insideSession(session, file);
      const names = (url.searchParams.get("names") ?? "").split(",").filter(Boolean);
      return describePreview({ root: session.worktree, appDir: appDirOf(session), file, names, files: listFiles(session) });
    },
  ],
  [
    "PUT",
    /^\/sessions\/(\w+)\/preview$/,
    async ([, id], body) => {
      const session = find(state.sessions, id, "session");
      insideSession(session, body.path);
      if (typeof body.code !== "string" || !body.code.trim()) throw new Problem("Nothing to write.");
      let written;
      try {
        written = await writePreview({ root: session.worktree, appDir: appDirOf(session), file: body.path, code: body.code });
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
      return reply(error instanceof Problem ? error.code : 500, { error: error.message });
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
