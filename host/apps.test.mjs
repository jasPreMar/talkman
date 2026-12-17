import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { appFor, appsIn, startingApp } from "./apps.mjs";
import { commandFor } from "./runner.mjs";

/** A throwaway project folder holding these files. */
const project = (files) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "talkman-apps-")));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), typeof content === "string" ? content : JSON.stringify(content));
  }
  return root;
};
const pkg = (name, dev, needs = {}) => ({ name, scripts: dev ? { dev } : {}, dependencies: needs });
/** The folder of the app chosen, as a path inside the project. "" is the project's own folder. */
const chosen = (root, options) => {
  const app = appFor(root, options);
  return app && { kind: app.kind, dir: path.relative(root, app.dir) };
};

// A workspace whose top `dev` script starts every app at once, the way Turborepo's does.
const MONOREPO = {
  "package.json": { name: "site", scripts: { dev: "turbo dev" }, devDependencies: { turbo: "2.0.0" } },
  "pnpm-workspace.yaml": "packages:\n  - 'apps/*'\n  - 'packages/*'\n",
  "pnpm-lock.yaml": "",
  "turbo.json": "{}",
  "apps/dashboard/package.json": pkg("dashboard", "next dev -p 5500", { next: "16.0.0", "@repo/ui": "workspace:*" }),
  "apps/dashboard/app/page.tsx": "",
  "apps/dashboard/app/settings/Form.tsx": "",
  "apps/marketing/package.json": pkg("marketing", "next dev", { next: "16.0.0", "@repo/ui": "workspace:*" }),
  "apps/marketing/app/page.tsx": "",
  "packages/email/package.json": pkg("@repo/email", "email dev -p 3003"),
  "packages/email/emails/welcome.tsx": "",
  "packages/ui/package.json": pkg("@repo/ui", null, { "@repo/icons": "workspace:*" }),
  "packages/ui/src/Button.tsx": "",
  "packages/icons/package.json": pkg("@repo/icons", "tsc --watch"),
  "packages/icons/src/Arrow.tsx": "",
  "packages/lonely/package.json": pkg("@repo/lonely"),
  "packages/lonely/src/Thing.tsx": "",
};

test("a project that is one app runs that app for any of its files", () => {
  const root = project({ "package.json": pkg("shop", "vite"), "src/components/Cart.tsx": "" });
  assert.deepEqual(chosen(root, { file: "src/components/Cart.tsx" }), { kind: "dev", dir: "" });
  assert.deepEqual(chosen(root), { kind: "dev", dir: "" });
});

test("in a workspace a file's app is the nearest one above it, not the script that starts them all", () => {
  const root = project(MONOREPO);
  assert.deepEqual(chosen(root, { file: "apps/dashboard/app/settings/Form.tsx" }), { kind: "dev", dir: "apps/dashboard" });
  assert.deepEqual(chosen(root, { file: "apps/marketing/app/page.tsx" }), { kind: "dev", dir: "apps/marketing" });
  // A package with a dev server of its own is the app for its own files.
  assert.deepEqual(chosen(root, { file: "packages/email/emails/welcome.tsx" }), { kind: "dev", dir: "packages/email" });
});

test("the apps of a workspace leave out the script that starts them all and packages that only build", () => {
  const root = project(MONOREPO);
  assert.deepEqual(
    appsIn(root).map((app) => path.relative(root, app.dir)),
    ["apps/dashboard", "apps/marketing", "packages/email"],
  );
});

test("a shared package's file is shown in an app that uses the package", () => {
  const root = project(MONOREPO);
  // Two apps use it: the first, unless something says which.
  assert.deepEqual(chosen(root, { file: "packages/ui/src/Button.tsx" }), { kind: "dev", dir: "apps/dashboard" });
  // The one already running is kept, so picking a shared component does not restart anything.
  assert.deepEqual(
    chosen(root, { file: "packages/ui/src/Button.tsx", running: path.join(root, "apps/marketing") }),
    { kind: "dev", dir: "apps/marketing" },
  );
  // The folder the designer opened says which most of all.
  assert.deepEqual(
    chosen(root, { file: "packages/ui/src/Button.tsx", hint: "apps/marketing", running: path.join(root, "apps/dashboard") }),
    { kind: "dev", dir: "apps/marketing" },
  );
});

test("a package used through another package still finds its app, and one that only builds is not an app", () => {
  const root = project(MONOREPO);
  // icons has a dev script, but it only compiles. Its app is the one that uses ui, which uses icons.
  assert.deepEqual(chosen(root, { file: "packages/icons/src/Arrow.tsx" }), { kind: "dev", dir: "apps/dashboard" });
});

test("a file no app can be found for is shown in whatever is running, or the first app", () => {
  const root = project(MONOREPO);
  assert.deepEqual(
    chosen(root, { file: "packages/lonely/src/Thing.tsx", running: path.join(root, "apps/marketing") }),
    { kind: "dev", dir: "apps/marketing" },
  );
  assert.deepEqual(chosen(root, { file: "packages/lonely/src/Thing.tsx" }), { kind: "dev", dir: "apps/dashboard" });
});

test("before a file is picked, a project with several apps runs none, unless one was opened", () => {
  const root = project(MONOREPO);
  assert.equal(startingApp(root), null);
  assert.equal(path.relative(root, startingApp(root, "apps/marketing").dir), "apps/marketing");
  // One app under a script that starts everything: that app, not the script.
  const one = project({
    "package.json": { scripts: { dev: "turbo dev" } },
    "turbo.json": "{}",
    "apps/web/package.json": pkg("web", "next dev"),
  });
  assert.equal(path.relative(one, startingApp(one).dir), "apps/web");
});

test("npm and yarn workspaces are read the same way", () => {
  const root = project({
    "package.json": { name: "all", workspaces: ["apps/*", "libs/*"], scripts: { dev: "npm run dev --workspaces --if-present" } },
    "package-lock.json": "{}",
    "apps/store/package.json": pkg("store", "vite", { "@all/kit": "*" }),
    "apps/store/src/App.jsx": "",
    "apps/admin/package.json": pkg("admin", "astro dev"),
    "libs/kit/package.json": pkg("@all/kit"),
    "libs/kit/Badge.jsx": "",
  });
  assert.deepEqual(chosen(root, { file: "apps/admin/src/pages/index.astro" }), { kind: "dev", dir: "apps/admin" });
  assert.deepEqual(chosen(root, { file: "libs/kit/Badge.jsx" }), { kind: "dev", dir: "apps/store" });
  assert.equal(startingApp(root), null);
});

test("a top-level app with a second app inside it is still the app for its own files", () => {
  const root = project({
    "package.json": pkg("site", "next dev"),
    "src/Header.tsx": "",
    "docs/package.json": pkg("docs", "vitepress dev"),
    "docs/index.md": "",
  });
  assert.deepEqual(chosen(root, { file: "src/Header.tsx" }), { kind: "dev", dir: "" });
  assert.deepEqual(chosen(root, { file: "docs/Hero.vue" }), { kind: "dev", dir: "docs" });
});

test("an Nx project with no package.json of its own is run through Nx", () => {
  const root = project({
    "package.json": { name: "org", scripts: { dev: "nx run-many -t serve" }, devDependencies: { nx: "20.0.0" } },
    "nx.json": "{}",
    "package-lock.json": "{}",
    "apps/portal/project.json": { name: "portal", targets: { serve: { executor: "@nx/vite:dev-server" } } },
    "apps/portal/src/App.tsx": "",
    "apps/api/project.json": { name: "api", targets: { build: {} } },
    "libs/shared/project.json": { name: "shared", targets: { lint: {} } },
    "libs/shared/src/Card.tsx": "",
  });
  const app = appFor(root, { file: "apps/portal/src/App.tsx" });
  assert.equal(path.relative(root, app.dir), "apps/portal");
  assert.deepEqual(commandFor(app, { name: "npm", dir: root }, 4000), {
    command: "npx",
    args: ["nx", "run", "portal:serve", "--port=4000"],
    cwd: root,
  });
  // The only app there is also shows what the shared folders hold.
  assert.equal(path.relative(root, appFor(root, { file: "libs/shared/src/Card.tsx" }).dir), "apps/portal");
});

test("a package's own dev script is run from its own folder", () => {
  const root = project({
    "package.json": { name: "all", workspaces: ["apps/*"], scripts: { dev: "npm run dev --workspaces" } },
    "package-lock.json": "{}",
    "apps/store/package.json": pkg("store", "next dev -p 5500"),
    "apps/admin/package.json": pkg("admin", "vite"),
  });
  const app = appFor(root, { file: "apps/store/app/page.tsx" });
  // The port is asked for last, so it wins over one written into the script.
  assert.deepEqual(commandFor(app, { name: "npm", dir: root }, 4000), {
    command: "npm",
    args: ["run", "dev", "--", "-p", "4000"],
    cwd: path.join(root, "apps/store"),
  });
});

test("under Turborepo one app is run through it, so what the app's dev task depends on runs first", () => {
  const root = project(MONOREPO);
  const app = appFor(root, { file: "apps/dashboard/app/page.tsx" });
  assert.deepEqual(commandFor(app, { name: "pnpm", dir: root }, 4000), {
    command: "pnpm",
    // Only this app, with the whole environment passed on so the port reaches it, and the port asked for as well.
    args: ["exec", "turbo", "run", "dev", "--filter=./apps/dashboard", "--env-mode=loose", "--", "-p", "4000"],
    cwd: root,
  });
  // A project that is one package with a turbo.json of its own just runs its script.
  const single = project({ "package.json": { ...pkg("solo", "vite"), devDependencies: { turbo: "2.0.0" } }, "turbo.json": "{}" });
  assert.deepEqual(commandFor(appFor(single), { name: "npm", dir: single }, 4000), {
    command: "npm",
    args: ["run", "dev", "--", "--port", "4000"],
    cwd: single,
  });
  // Without turbo among the project's packages there is nothing to run it with.
  const absent = project({ "package.json": {}, "turbo.json": "{}", "apps/web/package.json": pkg("web", "vite") });
  assert.equal(commandFor(appFor(absent), { name: "npm", dir: absent }, 4000).cwd, path.join(absent, "apps/web"));
});

test("plain HTML is served from a folder that holds the picked file", () => {
  const root = project({ "index.html": "", "pages/about.html": "", "site/index.html": "" });
  assert.deepEqual(chosen(root, { file: "pages/about.html" }), { kind: "static", dir: "" });
  assert.deepEqual(chosen(root), { kind: "static", dir: "" });
  assert.equal(appFor(project({ "readme.md": "" })), null);
});

test("dependency folders are never searched", () => {
  const root = project({
    "node_modules/x/package.json": pkg("x", "vite"),
    "web/package.json": pkg("web", "next dev"),
    "web/app/page.tsx": "",
  });
  assert.deepEqual(chosen(root), { kind: "dev", dir: "web" });
});
