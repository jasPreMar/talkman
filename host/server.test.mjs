// The host as the web app uses it: started for real, on a spare port, with a
// home folder of its own and a made-up workspace project.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { git } from "./git.mjs";
import { freePort } from "./runner.mjs";

const folder = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `pablo-${name}-`)));
const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

/** A tiny dev server that says which app it is and which address was asked for. */
const server = (name) => `require("node:http")
  .createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<html><head></head><body>${name} " + req.url + "</body></html>");
  })
  .listen(process.env.PORT);
`;

const FILES = {
  // The top script would start everything. It must never be what runs.
  "package.json": JSON.stringify({ name: "site", scripts: { dev: "turbo dev" } }),
  "turbo.json": "{}",
  ".gitignore": "node_modules\n",
  "apps/dashboard/package.json": JSON.stringify({
    name: "dashboard",
    scripts: { dev: "node server.js" },
    dependencies: { next: "16.0.0", "@site/ui": "*" },
  }),
  "apps/dashboard/server.js": server("dashboard"),
  "apps/dashboard/app/page.tsx": "export default function Page() {\n  return <main />;\n}\n",
  "apps/dashboard/app/settings/page.tsx": "export default function Settings() {\n  return <main />;\n}\n",
  "apps/dashboard/app/projects/[projectId]/(tabs)/logs/page.tsx": "export default function Logs() {\n  return <main />;\n}\n",
  "apps/dashboard/app/projects/[projectId]/(tabs)/logs/LogsTable.tsx": "export function LogsTable() {\n  return <table />;\n}\n",
  "apps/emails/package.json": JSON.stringify({ name: "emails", scripts: { dev: "node server.js" } }),
  "apps/emails/server.js": server("emails"),
  "apps/emails/welcome.tsx": "export function Welcome() {\n  return <p />;\n}\n",
  "packages/ui/package.json": JSON.stringify({ name: "@site/ui" }),
  "packages/ui/src/Button.tsx": "export function Button() {\n  return <button />;\n}\n",
};

async function workspaceProject() {
  const repo = folder("site");
  for (const [file, content] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  }
  await git(repo, "init", "-q", "-b", "main");
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "first");
  // A second branch with a component main does not have.
  await git(repo, "checkout", "-q", "-b", "hero");
  fs.writeFileSync(path.join(repo, "apps/dashboard/app/Hero.tsx"), "export function Hero() {\n  return <h1 />;\n}\n");
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "hero");
  await git(repo, "checkout", "-q", "main");
  return repo;
}

/** Start the host. Resolves with a function that calls it, and one that stops it. */
async function startHost() {
  const home = folder("home");
  const port = await freePort();
  const env = { ...process.env, PABLO_HOME: home, PABLO_HOST_PORT: String(port) };
  // The defaults are what is being tested, so nothing from outside may set them.
  delete env.PABLO_ORIGINS;
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "server.mjs")], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  const token = fs.readFileSync(path.join(home, "token"), "utf8").trim();
  const call = async (method, route, body, headers = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: { "x-pablo-token": token, "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const stop = () => new Promise((resolve) => (child.once("exit", resolve), child.kill("SIGTERM")));
  return { call, stop };
}

/** Ask for the session until its app has started, or failed. */
async function untilRunning(call, id) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const session = (await call("GET", "/state")).body.sessions.find((entry) => entry.id === id);
    if (session.preview.status === "ready" || session.preview.status === "failed") return session.preview;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The app never started.");
}

test("a session starts from the branch that was chosen, and what it merges into can be changed", async (t) => {
  const repo = await workspaceProject();
  const host = await startHost();
  t.after(host.stop);
  const workspace = (await host.call("POST", "/workspaces", { path: repo })).body;

  const listed = (await host.call("GET", `/workspaces/${workspace.id}/branches`)).body;
  assert.equal(listed.current, "main");
  assert.deepEqual(listed.branches.map((branch) => branch.name).sort(), ["hero", "main"]);

  const session = (await host.call("POST", `/workspaces/${workspace.id}/sessions`, { base: "hero" })).body;
  assert.equal(session.base, "hero");
  assert.equal(session.target, "hero");
  assert.match(session.branch, /^pablo\//);
  // The session's copy holds what the chosen branch holds, though main is what is checked out.
  assert.ok(fs.existsSync(path.join(session.worktree, "apps/dashboard/app/Hero.tsx")));
  assert.equal(await git(repo, "branch", "--show-current"), "main");

  const files = (await host.call("GET", `/sessions/${session.id}/files`)).body.files;
  assert.ok(files.includes("apps/dashboard/app/Hero.tsx"));
  // However deep a file is, it is listed.
  assert.ok(files.includes("apps/dashboard/app/projects/[projectId]/(tabs)/logs/LogsTable.tsx"));

  const moved = await host.call("PATCH", `/sessions/${session.id}`, { target: "main" });
  assert.equal(moved.body.target, "main");
  // Still the branch it started from: only where its work goes has changed.
  assert.equal(moved.body.base, "hero");
  const refused = await host.call("PATCH", `/sessions/${session.id}`, { target: "nowhere" });
  assert.equal(refused.status, 400);

  // With no branch chosen, it starts from what is checked out, as before.
  const plain = (await host.call("POST", `/workspaces/${workspace.id}/sessions`)).body;
  assert.equal(plain.target, "main");
  assert.ok(!fs.existsSync(path.join(plain.worktree, "apps/dashboard/app/Hero.tsx")));
});

test("in a workspace the app that owns the picked file is the one that runs", async (t) => {
  const repo = await workspaceProject();
  const host = await startHost();
  t.after(host.stop);
  const workspace = (await host.call("POST", "/workspaces", { path: repo })).body;
  const session = (await host.call("POST", `/workspaces/${workspace.id}/sessions`)).body;
  // Installed already, as far as the host can tell: nothing here needs a package.
  for (const app of ["apps/dashboard", "apps/emails"]) fs.mkdirSync(path.join(session.worktree, app, "node_modules"));
  const start = (file) => host.call("POST", `/sessions/${session.id}/start`, file ? { file } : {});
  const shown = async (preview) => (await fetch(new URL(preview.route ?? "/", preview.url))).text();

  // Before a file is picked nothing says which of the two apps is meant, so neither runs.
  assert.equal((await start()).body.preview.status, "stopped");

  // A page whose address can be read from its path is opened at that address.
  await start("apps/dashboard/app/settings/page.tsx");
  let preview = await untilRunning(host.call, session.id);
  assert.equal(preview.status, "ready", preview.error);
  assert.equal(preview.app, "apps/dashboard");
  assert.equal(preview.route, "/settings");
  // A page is shown whole, as the app shows it. A component beside one is a part of it.
  assert.equal(preview.whole, true);
  assert.match(await shown(preview), /dashboard \/settings/);

  // Another file of the same app keeps it running. Its address has a part that changes, so it is not opened.
  await start("apps/dashboard/app/projects/[projectId]/(tabs)/logs/LogsTable.tsx");
  const same = await untilRunning(host.call, session.id);
  assert.equal(same.url, preview.url);
  assert.equal(same.route, null);
  assert.equal(same.pattern, "/projects/[projectId]/logs");
  assert.equal(same.whole, false);

  // A shared package's component is shown in the app that uses the package.
  await start("packages/ui/src/Button.tsx");
  assert.equal((await untilRunning(host.call, session.id)).app, "apps/dashboard");

  // The previews of a file go into the app that owns it, which is what knows how to serve them.
  const info = (await host.call("GET", `/sessions/${session.id}/preview?path=${encodeURIComponent("packages/ui/src/Button.tsx")}&names=Button`)).body;
  assert.equal(info.supported, true);
  assert.match(info.file, /^apps\/dashboard\/app\/pablo-preview\//);

  // A file of the other app stops this one and starts that one.
  await start("apps/emails/welcome.tsx");
  preview = await untilRunning(host.call, session.id);
  assert.equal(preview.status, "ready", preview.error);
  assert.equal(preview.app, "apps/emails");
  assert.match(await shown(preview), /emails \//);

  // Leaving the file keeps what is running.
  await start();
  assert.equal((await untilRunning(host.call, session.id)).app, "apps/emails");
});

test("default origins are the page on 3211", async (t) => {
  const host = await startHost();
  t.after(host.stop);
  assert.equal((await host.call("GET", "/state", undefined, { origin: "http://localhost:3211" })).status, 200);
  assert.equal((await host.call("GET", "/state", undefined, { origin: "http://127.0.0.1:3211" })).status, 200);
  assert.equal((await host.call("GET", "/state", undefined, { origin: "http://localhost:3000" })).status, 401);
});
