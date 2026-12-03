// Running a project the way the project runs itself.
//
// Pablo runs the dev command of the app it chose (see apps.mjs) on a free port,
// and waits for it to answer. A folder with no dev command but an HTML file is
// served as it is, with a reload when a file changes. Nothing here knows about
// any one framework beyond how to ask its dev server for a particular port.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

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

/** How each package manager runs a command the project has installed. */
const RUN_INSTALLED = { npm: ["npx"], pnpm: ["pnpm", "exec"], yarn: ["yarn"], bun: ["bunx"] };

/**
 * The command line that starts an app (see apps.mjs) on a port, and the folder
 * to run it in. A package's own `dev` script runs in the package's folder. In
 * a workspace with a task runner the app is started through the runner, which
 * first runs whatever the app's dev task depends on in other packages.
 */
export function commandFor(app, manager, port) {
  const [command, ...first] = RUN_INSTALLED[manager.name] ?? RUN_INSTALLED.npm;
  if (app.storybook) {
    // The installed Storybook itself, not a script of the project's: a script may fix the
    // port, open a browser, or go by any name. This starts it on our port and nothing else.
    const args = ["dev", "-p", String(port), "--no-open", "--ci"];
    const installed = path.join(app.dir, "node_modules", ".bin", "storybook");
    if (fs.existsSync(installed)) return { command: installed, args, cwd: app.dir };
    return { command, args: [...first, "storybook", ...args], cwd: app.dir };
  }
  if (app.nx) {
    return { command, args: [...first, "nx", "run", `${app.nx.project}:${app.nx.target}`, `--port=${port}`], cwd: app.nx.root };
  }
  if (app.turbo) {
    const filter = `--filter=./${path.relative(app.turbo, app.dir).split(path.sep).join("/")}`;
    // Turborepo hands a task only the environment it lists. Loose mode hands it all of it, PORT included.
    const extra = portArgs(app.script, port);
    return {
      command,
      args: [...first, "turbo", "run", "dev", filter, "--env-mode=loose", ...(extra.length ? ["--", ...extra] : [])],
      cwd: app.turbo,
    };
  }
  return { ...devCommand(manager.name, app.script, port), cwd: app.dir };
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
export async function startDevServer({ app, root, port, log, onExit, onStart, stopped = () => false, waitMs = 180_000 }) {
  const manager = packageManager(app.dir, root);
  if (!fs.existsSync(path.join(manager.dir, "node_modules"))) {
    log(`Installing dependencies with ${manager.name}\n`);
    await runToEnd(manager.name, ["install"], { cwd: manager.dir, env: process.env }, log);
  }
  // Another app may have been asked for while this one was installing.
  if (stopped()) throw new Error("Stopped before it started.");
  const { command, args, cwd } = commandFor(app, manager, port);
  log(`Running ${command} ${args.join(" ")} in ${path.relative(root, cwd) || "the project's folder"}\n`);
  // Its own process group, so the whole tree can be stopped together.
  const child = spawn(command, args, {
    cwd,
    env: { ...process.env, PORT: String(port), BROWSER: "none", FORCE_COLOR: "0" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  onStart?.(child);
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

  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (exited) throw new Error("The dev server stopped before it was ready.");
    if (stopped()) {
      stopTree(child);
      throw new Error("Stopped before it was ready.");
    }
    for (const candidate of new Set([port, announced].filter(Boolean))) {
      const host = await answering(candidate);
      if (host) return { child, host, port: candidate };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  stopTree(child);
  const waited = waitMs >= 60_000 ? `${Math.round(waitMs / 60_000)} minutes` : `${Math.round(waitMs / 1000)} seconds`;
  throw new Error(`${app.storybook ? "Storybook" : "The dev server"} did not answer within ${waited}.`);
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
