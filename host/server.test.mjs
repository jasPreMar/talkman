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
  const child = spawn(process.execPath, [path.join(import.meta.dirname, "server.mjs")], {
    env: { ...process.env, PABLO_HOME: home, PABLO_HOST_PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve) => child.stdout.once("data", resolve));
  const token = fs.readFileSync(path.join(home, "token"), "utf8").trim();
  const call = async (method, route, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method,
      headers: { "x-pablo-token": token, "content-type": "application/json" },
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

// -- stories: a project's Storybook in place of its app ------------------------------------------

/** A stand-in for the `storybook` command: it serves a list of stories and a page for each. */
const STORYBOOK = `#!/usr/bin/env node
const port = Number(process.argv[process.argv.indexOf("-p") + 1]);
if (process.env.STUB_NEVER) setInterval(() => {}, 1000);
else require("node:http").createServer((req, res) => {
  if (req.url === "/index.json") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify({ v: 5, entries: {
      "card--docs": { type: "docs", id: "card--docs", title: "Card", name: "Docs", importPath: "./stories/Card.mdx" },
      "card--empty": { type: "story", id: "card--empty", title: "Card", name: "Empty", importPath: "./stories/Card.stories.tsx", componentPath: "./src/Card.tsx" },
      "badge--plain": { type: "story", id: "badge--plain", title: "Badge", name: "Plain", importPath: "./stories/Badge.stories.tsx" },
      "page--whole": { type: "story", id: "page--whole", title: "Page", name: "Whole", importPath: "./stories/Page.stories.tsx" },
    } }));
  }
  res.writeHead(200, { "content-type": "text/html" });
  res.end("<html><head></head><body>story " + req.url + " args " + process.argv.slice(2).join(" ") + "</body></html>");
}).listen(port);
`;

/** A repository with a Storybook in each of `dirs`. */
async function storybookProject(dirs) {
  const repo = folder("stories");
  fs.writeFileSync(path.join(repo, ".gitignore"), "node_modules\n");
  for (const dir of dirs) {
    for (const [file, text] of Object.entries({
      "package.json": JSON.stringify({ name: dir || "root" }),
      ".storybook/main.js": "export default {};\n",
      "src/Card.tsx": "export function Card() {\n  return <div />;\n}\n",
      "stories/Card.stories.tsx": "export default { title: 'Card' };\n",
      // A Storybook that does not say which component a story is about: it is read from the story.
      "src/Badge.tsx": "export function Badge() {\n  return <b />;\n}\n",
      "stories/Badge.stories.tsx": "import { Badge } from '../src/Badge';\nexport default { component: Badge };\n",
      // And a story about no one component.
      "stories/Page.stories.tsx": "export default { title: 'Page' };\n",
    })) {
      fs.mkdirSync(path.dirname(path.join(repo, dir, file)), { recursive: true });
      fs.writeFileSync(path.join(repo, dir, file), text);
    }
  }
  if (!dirs.length) fs.writeFileSync(path.join(repo, "package.json"), JSON.stringify({ name: "plain" }));
  await git(repo, "init", "-q", "-b", "main");
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "first");
  return repo;
}

/** Put the stand-in where an installed Storybook would be, in a session's own copy. */
function installStub(session, dir) {
  const bin = path.join(session.worktree, dir, "node_modules", ".bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "storybook"), STORYBOOK, { mode: 0o755 });
}

async function storySession(t, dirs, env = {}) {
  const repo = await storybookProject(dirs);
  Object.assign(process.env, env);
  const host = await startHost();
  for (const name of Object.keys(env)) delete process.env[name];
  t.after(host.stop);
  const workspace = (await host.call("POST", "/workspaces", { path: repo })).body;
  const session = (await host.call("POST", `/workspaces/${workspace.id}/sessions`)).body;
  for (const dir of dirs) installStub(session, dir);
  return { host, session, open: (body = {}) => host.call("POST", `/sessions/${session.id}/storybook`, body) };
}

test("a project's Storybook is started, its stories are listed, and one is opened on its own page", async (t) => {
  const { host, session, open } = await storySession(t, [""]);
  assert.equal((await open()).body.preview.kind, "storybook");
  let preview = await untilRunning(host.call, session.id);
  assert.equal(preview.status, "ready", preview.error);

  const listed = (await host.call("GET", `/sessions/${session.id}/stories`)).body;
  assert.deepEqual(listed.stories, [
    { id: "card--empty", title: "Card", name: "Empty", file: "stories/Card.stories.tsx", component: "src/Card.tsx" },
    { id: "badge--plain", title: "Badge", name: "Plain", file: "stories/Badge.stories.tsx", component: "src/Badge.tsx" },
    { id: "page--whole", title: "Page", name: "Whole", file: "stories/Page.stories.tsx", component: null },
  ]);

  preview = (await open({ story: "card--empty" })).body.preview;
  assert.equal(preview.story, "card--empty");
  assert.equal(preview.path, "/iframe.html?id=card--empty&viewMode=story");
  assert.deepEqual(preview.files, { story: "stories/Card.stories.tsx", component: "src/Card.tsx", name: "Empty" });
  // The page is the story's own, through the proxy, started on a port of ours and without a browser.
  const page = await (await fetch(new URL(preview.path, preview.url))).text();
  assert.match(page, /story \/iframe\.html\?id=card--empty&viewMode=story args dev -p \d+ --no-open --ci/);
  assert.match(page, /__pablo\/layer\.js/);
});

test("a Storybook in an app of the project gives its files by their path in the project", async (t) => {
  const { host, session, open } = await storySession(t, ["apps/site"]);
  await open();
  assert.equal((await untilRunning(host.call, session.id)).status, "ready");
  const { stories } = (await host.call("GET", `/sessions/${session.id}/stories`)).body;
  assert.deepEqual([stories[0].file, stories[0].component], ["apps/site/stories/Card.stories.tsx", "apps/site/src/Card.tsx"]);
});

test("with several Storybooks equally near, none is started until one is chosen", async (t) => {
  const { host, session, open } = await storySession(t, ["apps/site", "apps/docs"]);
  let preview = (await open()).body.preview;
  assert.equal(preview.status, "choose");
  assert.deepEqual(preview.storybooks, ["apps/docs", "apps/site"]);
  await open({ storybook: "apps/site" });
  preview = await untilRunning(host.call, session.id);
  assert.equal(preview.status, "ready", preview.error);
  assert.equal(preview.app, "apps/site");
});

test("a project with no Storybook is told so", async (t) => {
  const { open } = await storySession(t, []);
  const preview = (await open()).body.preview;
  assert.equal(preview.status, "unsupported");
  assert.equal(preview.error, "This project has no Storybook.");
});

test("a session says whether its project has a Storybook, so one without is shown as its app", async (t) => {
  const without = await storySession(t, []);
  assert.equal(without.session.storybook, false);
  const withOne = await storySession(t, ["apps/site"]);
  assert.equal(withOne.session.storybook, true);
  const state = (await withOne.host.call("GET", "/state")).body;
  assert.equal(state.sessions.find((s) => s.id === withOne.session.id).storybook, true);
});

test("a Storybook that never answers is given up on, with the reason", async (t) => {
  const { host, session, open } = await storySession(t, [""], { PABLO_START_WAIT_MS: "1500", STUB_NEVER: "1" });
  await open();
  const preview = await untilRunning(host.call, session.id);
  assert.equal(preview.status, "failed");
  assert.match(preview.error, /did not answer within/);
});

test("where a text is written is looked for in the open story, what it brings in, and its component", async (t) => {
  const { host, session, open } = await storySession(t, [""]);
  await open();
  await untilRunning(host.call, session.id);
  fs.writeFileSync(path.join(session.worktree, "stories/rows.ts"), "export const rows = ['Ada Lovelace'];\n");
  fs.writeFileSync(path.join(session.worktree, "stories/Card.stories.tsx"), "import { rows } from './rows';\nexport default { title: 'Card', args: { heading: 'No projects yet', rows } };\n");
  fs.writeFileSync(path.join(session.worktree, "src/Card.tsx"), "export function Card() {\n  return <button>Create project</button>;\n}\n");
  const find = async (text) => (await host.call("GET", `/sessions/${session.id}/find?text=${encodeURIComponent(text)}`)).body.found;
  // Before a story is open there is nowhere to look.
  assert.deepEqual(await find("No projects yet"), []);
  await host.call("GET", `/sessions/${session.id}/stories`);
  await open({ story: "card--empty" });
  assert.deepEqual(await find("No projects yet"), [{ path: "stories/Card.stories.tsx", line: 2 }]);
  assert.deepEqual(await find("Ada Lovelace"), [{ path: "stories/rows.ts", line: 1 }]);
  assert.deepEqual(await find("Create project"), [{ path: "src/Card.tsx", line: 2 }]);
  assert.deepEqual(await find("Nowhere at all"), []);
});

test("a commit leaves out changes to the data stories are shown with, and takes the one that went with the design", async (t) => {
  const repo = await workspaceProject();
  const story = (title, extra = "") => `export default { title: 'Button' };\n\nexport const Plain = {\n  args: {\n    label: '${title}',\n${extra}  },\n};\n`;
  fs.writeFileSync(path.join(repo, "packages/ui/src/Button.stories.tsx"), story("Save"));
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "story");
  const host = await startHost();
  t.after(host.stop);
  const workspace = (await host.call("POST", "/workspaces", { path: repo })).body;
  const session = (await host.call("POST", `/workspaces/${workspace.id}/sessions`, {})).body;
  await git(session.worktree, "config", "user.name", "Test");
  await git(session.worktree, "config", "user.email", "test@example.com");
  const put = (file, content) => host.call("PUT", `/sessions/${session.id}/file`, { path: file, content });
  const seen = async () => (await host.call("GET", "/state")).body.sessions.find((entry) => entry.id === session.id);
  const STORY = "packages/ui/src/Button.stories.tsx";
  const BUTTON = "packages/ui/src/Button.tsx";

  // A label changed in the story: data, and nothing to commit.
  await put(STORY, story("Send"));
  assert.deepEqual([(await seen()).git.changed, (await seen()).git.files], [0, []]);
  assert.equal((await host.call("POST", `/sessions/${session.id}/commit`, { message: "nothing" })).status, 400);

  // Then the component takes an icon, and the story passes one, in one message.
  await put(BUTTON, "export function Button({ icon }) {\n  return <button>{icon}</button>;\n}\n");
  await put(STORY, story("Send", "    icon: 'plane',\n"));
  const steps = [{ before: story("Send"), code: story("Send", "    icon: 'plane',\n"), at: 1 }];
  const told = await host.call("PUT", `/sessions/${session.id}/coupled`, { key: "a", files: { [STORY]: steps } });
  assert.deepEqual([told.body.git.changed, told.body.git.files.sort(), told.body.git.unprepared], [2, [STORY, BUTTON], []]);
  // None of this is told back to the page as part of the session.
  assert.equal("coupled" in told.body, false);

  const committed = await host.call("POST", `/sessions/${session.id}/commit`, { message: "icon" });
  assert.equal(committed.status, 200);
  assert.equal(await git(session.worktree, "show", "HEAD:" + STORY), story("Save", "    icon: 'plane',\n").trim());
  assert.equal(fs.readFileSync(path.join(session.worktree, STORY), "utf8"), story("Send", "    icon: 'plane',\n"));
  // What is left on disk is data, and is not offered for committing again.
  assert.deepEqual([committed.body.git.changed, committed.body.git.files], [0, []]);
});

test("a story's change that cannot be merged is named with what is needed to prepare it, and a prepared version is committed", async (t) => {
  const repo = await workspaceProject();
  fs.writeFileSync(path.join(repo, "packages/ui/src/Button.stories.tsx"), "export const Plain = { args: { label: 'Save' } };\n");
  await git(repo, "add", "-A");
  await git(repo, ...identity, "commit", "-q", "-m", "story");
  const host = await startHost();
  t.after(host.stop);
  const workspace = (await host.call("POST", "/workspaces", { path: repo })).body;
  const session = (await host.call("POST", `/workspaces/${workspace.id}/sessions`, {})).body;
  await git(session.worktree, "config", "user.name", "Test");
  await git(session.worktree, "config", "user.email", "test@example.com");
  const STORY = "packages/ui/src/Button.stories.tsx";
  // The same word was changed as data, and then again with the design.
  const steps = [{ before: "export const Plain = { args: { label: 'Send' } };\n", code: "export const Plain = { args: { label: 'SendNow' } };\n", at: 1 }];
  await host.call("PUT", `/sessions/${session.id}/file`, { path: STORY, content: steps[0].code });
  const told = (await host.call("PUT", `/sessions/${session.id}/coupled`, { key: "a", files: { [STORY]: steps } })).body;
  assert.deepEqual([told.git.changed, told.git.unprepared], [0, [STORY]]);

  const needed = (await host.call("GET", `/sessions/${session.id}/unprepared?path=${encodeURIComponent(STORY)}`)).body;
  assert.equal(needed.original, "export const Plain = { args: { label: 'Save' } };\n");
  assert.deepEqual(needed.steps, [{ before: steps[0].before, code: steps[0].code }]);

  const text = "export const Plain = { args: { label: 'SaveNow' } };\n";
  const ready = (await host.call("POST", `/sessions/${session.id}/prepared`, { path: STORY, text, standing: needed.standing })).body;
  assert.deepEqual([ready.git.changed, ready.git.files, ready.git.unprepared], [1, [STORY], []]);
  await host.call("POST", `/sessions/${session.id}/commit`, { message: "now" });
  assert.equal(await git(session.worktree, "show", "HEAD:" + STORY), text.trim());
  assert.equal(fs.readFileSync(path.join(session.worktree, STORY), "utf8"), steps[0].code);
});
