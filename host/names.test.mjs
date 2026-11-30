import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CITIES, pickName, slug } from "./names.mjs";
import { devCommand, findApp, packageManager, portArgs } from "./runner.mjs";

test("a new session gets a city nobody else has", () => {
  const taken = CITIES.slice(1);
  assert.equal(pickName(taken), CITIES[0]);
  assert.equal(pickName(taken.map((c) => c.toUpperCase())), CITIES[0]);
});

test("when every city is taken the name is numbered", () => {
  const name = pickName(CITIES, () => 0);
  assert.equal(name, `${CITIES[0]} 2`);
});

test("slugs are safe for branches and folders", () => {
  assert.equal(slug("São Paulo"), "sao-paulo");
  assert.equal(slug("  Dublin 2 "), "dublin-2");
  assert.equal(slug("!!!"), "session");
});

test("each kind of dev server is asked for its port its own way", () => {
  assert.deepEqual(portArgs("node scripts/build.mjs && next dev", 4000), ["-p", "4000"]);
  assert.deepEqual(portArgs("vite", 4000), ["--port", "4000"]);
  assert.deepEqual(portArgs("nuxt dev", 4000), ["--port", "4000"]);
  assert.deepEqual(portArgs("node server.js", 4000), []);
  assert.deepEqual(devCommand("npm", "vite", 4000), { command: "npm", args: ["run", "dev", "--", "--port", "4000"] });
  assert.deepEqual(devCommand("pnpm", "next dev", 4000), { command: "pnpm", args: ["run", "dev", "-p", "4000"] });
  assert.deepEqual(devCommand("npm", "node server.js", 4000), { command: "npm", args: ["run", "dev"] });
});

const project = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pablo-test-"));
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return fs.realpathSync(root);
};
const pkg = (dev) => JSON.stringify({ scripts: dev ? { dev } : {} });

test("the app is found at the top, in a subfolder, or as plain HTML", () => {
  const top = project({ "package.json": pkg("vite") });
  assert.deepEqual(findApp(top), { kind: "dev", dir: top, script: "vite" });

  const nested = project({ "package.json": pkg(), "apps/web/package.json": pkg("next dev"), "pnpm-lock.yaml": "" });
  assert.deepEqual(findApp(nested), { kind: "dev", dir: path.join(nested, "apps/web"), script: "next dev" });
  assert.deepEqual(packageManager(path.join(nested, "apps/web"), nested), { name: "pnpm", dir: nested });

  const plain = project({ "index.html": "<h1>hi</h1>", "style.css": "" });
  assert.deepEqual(findApp(plain), { kind: "static", dir: plain });

  assert.equal(findApp(project({ "readme.md": "" })), null);
});

test("the folder the designer opened wins over others", () => {
  const root = project({ "a/package.json": pkg("vite"), "b/package.json": pkg("next dev") });
  assert.equal(findApp(root, "b").dir, path.join(root, "b"));
});

test("dependency folders are never mistaken for the app", () => {
  const root = project({ "node_modules/x/package.json": pkg("vite"), "web/package.json": pkg("next dev") });
  assert.equal(findApp(root).dir, path.join(root, "web"));
});
