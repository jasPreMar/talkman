// Running a project the way the project runs itself.
//
// Pablo finds the project's own dev command, runs it on a free port, and waits
// for it to answer. A folder with no dev command but an HTML file is served as
// it is, with a reload when a file changes. Nothing here knows about any one
// framework beyond how to ask its dev server for a particular port.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".turbo", ".cache", "coverage"]);
const LOG_LINES = 200;

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

/** A port nothing is listening on. */
export const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

/** Which address a port answers on. Dev servers differ on whether "localhost" means IPv4 or IPv6. */
export const answering = (port) =>
  new Promise((resolve) => {
    const hosts = ["127.0.0.1", "::1"];
    let pending = hosts.length;
    let done = false;
    for (const host of hosts) {
      const socket = net.connect(port, host);
      const finish = (result) => {
        socket.destroy();
        if (result && !done) {
          done = true;
          resolve(result);
        } else if (--pending === 0 && !done) resolve(null);
      };
      socket.once("connect", () => finish(host));
      socket.once("error", () => finish(null));
    }
  });

/**
 * Where the project's app lives and how to run it.
 * Looks in the folder itself, then one and two levels down, for a `package.json`
 * with a `dev` script. Failing that, for an HTML file to serve as it is.
 */
export function findApp(root, hint = "") {
  const folders = [];
  const walk = (folder, depth) => {
    folders.push(folder);
    if (depth === 2) return;
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP.has(entry.name) && !entry.name.startsWith(".")) {
        walk(path.join(folder, entry.name), depth + 1);
      }
    }
  };
  walk(root, 0);

  // The folder the designer opened comes first, then the shallowest.
  const hinted = hint ? path.join(root, hint) : root;
  const rank = (folder) => (folder === hinted ? -1 : folder.split(path.sep).length);
  folders.sort((a, b) => rank(a) - rank(b));

  for (const folder of folders) {
    const script = readJson(path.join(folder, "package.json"))?.scripts?.dev;
    if (script) return { kind: "dev", dir: folder, script };
  }
  for (const folder of [hinted, root, path.join(root, "public")]) {
    if (fs.existsSync(path.join(folder, "index.html"))) return { kind: "static", dir: folder };
  }
  const html = folders.find((folder) => fs.readdirSync(folder).some((name) => name.endsWith(".html")));
  return html ? { kind: "static", dir: html } : null;
}

/** The package manager a project uses, from the nearest lockfile at or above `dir`. */
export function packageManager(dir, root) {
  const locks = [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["package-lock.json", "npm"],
  ];
  for (let folder = dir; ; folder = path.dirname(folder)) {
    for (const [file, name] of locks) {
      if (fs.existsSync(path.join(folder, file))) return { name, dir: folder };
    }
    if (folder === root || folder === path.dirname(folder)) break;
  }
  return { name: "npm", dir };
}

/**
 * The extra words that ask a dev server for a port. Every one is also given
 * `PORT` in its environment, which is all some of them need.
 */
export function portArgs(script, port) {
  if (/\bnext\b/.test(script)) return ["-p", String(port)];
  if (/\b(vite|astro|nuxt|nuxi|svelte-kit|remix|parcel|webpack(-dev-server)? serve|ng serve)\b/.test(script)) {
    return ["--port", String(port)];
  }
  return [];
}

/** The command line for a project's `dev` script, with its port. */
export function devCommand(manager, script, port) {
  const extra = portArgs(script, port);
  // npm needs `--` before words meant for the script. The others pass them on.
  const args = manager === "npm" && extra.length ? ["run", "dev", "--", ...extra] : ["run", "dev", ...extra];
  return { command: manager, args };
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** Serves a folder of plain files, and reloads the page when one of them changes. */
export function staticServer(dir) {
  const listeners = new Set();
  const reload = "<script>new EventSource('/__pablo/reload').onmessage = () => location.reload()</script>";
  let watcher = null;
  try {
    let timer = null;
    watcher = fs.watch(dir, { recursive: true }, (_event, name) => {
      if (name && (name.includes("node_modules") || name.startsWith(".git"))) return;
      clearTimeout(timer);
      timer = setTimeout(() => listeners.forEach((res) => res.write("data: changed\n\n")), 60);
    });
  } catch {
    // No file watching here. The page still works, it just does not reload itself.
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/__pablo/reload") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
      listeners.add(res);
      return req.on("close", () => listeners.delete(res));
    }
    let file = path.join(dir, decodeURIComponent(url.pathname));
    // Never serve anything outside the folder.
    if (!file.startsWith(dir)) {
      res.writeHead(403);
      return res.end();
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("Not found");
    }
    const type = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    if (type.startsWith("text/html")) res.end(fs.readFileSync(file, "utf8") + reload);
    else fs.createReadStream(file).pipe(res);
  });
  server.on("close", () => watcher?.close());
  return server;
}

/** Run a command to the end, keeping what it prints. */
export function runToEnd(command, args, options, log) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", log);
    child.stderr.on("data", log);
    child.once("error", reject);
    child.once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} failed`))));
  });
}

/** Keeps the last lines a process printed, for showing when it fails. */
export function logTail() {
  const lines = [];
  const log = (chunk) => {
    // eslint-disable-next-line no-control-regex
    for (const line of String(chunk).replace(/\x1b\[[0-9;]*m/g, "").split("\n")) {
      if (line.trim()) lines.push(line.trimEnd());
    }
    lines.splice(0, Math.max(0, lines.length - LOG_LINES));
  };
  return { log, lines };
}

/** Start a project's dev server and resolve with where it answers. */
export async function startDevServer({ app, root, port, log, onExit }) {
  const manager = packageManager(app.dir, root);
  if (!fs.existsSync(path.join(manager.dir, "node_modules"))) {
    log(`Installing dependencies with ${manager.name}\n`);
    await runToEnd(manager.name, ["install"], { cwd: manager.dir, env: process.env }, log);
  }
  const { command, args } = devCommand(manager.name, app.script, port);
  log(`Running ${command} ${args.join(" ")}\n`);
  // Its own process group, so the whole tree can be stopped together.
  const child = spawn(command, args, {
    cwd: app.dir,
    env: { ...process.env, PORT: String(port), BROWSER: "none", FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let announced = null;
  const watch = (chunk) => {
    log(chunk);
    // A dev server that ignored the port says which one it took.
    const said = /https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)/.exec(String(chunk));
    if (said) announced = Number(said[1]);
  };
  child.stdout.on("data", watch);
  child.stderr.on("data", watch);
  let exited = false;
  child.once("exit", (code) => {
    exited = true;
    onExit?.(code);
  });

  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (exited) throw new Error("The dev server stopped before it was ready.");
    for (const candidate of new Set([port, announced].filter(Boolean))) {
      const host = await answering(candidate);
      if (host) return { child, host, port: candidate };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stopTree(child);
  throw new Error("The dev server did not answer within three minutes.");
}

/** Stop a process and everything it started. */
export function stopTree(child) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}
