// Reading an app and setting it up for DialKit: what it has, what is missing, and the install.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, symlinkSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { command, current, importLine, importOf, install, look, MOUNT, MOUNT_STORE_ONLY, mountOf, mountPath, mountText, sources } from "../dials/setup.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  delete process.env.TALKMAN_DIALS_INSTALL;
});
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-setup-")));
  made.push(dir);
  return dir;
}
function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const pkg = (dir: string, deps: Record<string, string>) =>
  put(join(dir, "package.json"), JSON.stringify({ name: "x", dependencies: deps }));
const reactApp = () => {
  const dir = folder();
  pkg(dir, { react: "19.0.0" });
  return dir;
};
const dialkitAt = (dir: string, version: string) =>
  put(join(dir, "node_modules", "dialkit", "package.json"), JSON.stringify({ name: "dialkit", version }));
const ok = (app: ReturnType<typeof look>) => {
  assert.equal(app.ok, true, JSON.stringify(app));
  return app as Extract<typeof app, { ok: true }>;
};

test("a React app with a pnpm lock and no DialKit needs DialKit and a mount", () => {
  const dir = reactApp();
  put(join(dir, "pnpm-lock.yaml"), "");
  assert.deepEqual(look(dir), { ok: true, dir, manager: "pnpm", missing: ["dialkit"], mount: null, rooted: false });
});

test("the package manager is known from the lock file", () => {
  for (const [lock, manager] of [
    ["yarn.lock", "yarn"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["package-lock.json", "npm"],
    [null, "npm"],
  ] as const) {
    const dir = reactApp();
    if (lock) put(join(dir, lock), "");
    assert.equal(ok(look(dir)).manager, manager, String(lock));
  }
});

test("Solid, Svelte and Vue apps are told DialKit there is not built yet", () => {
  for (const name of ["vue", "svelte", "solid-js"]) {
    const dir = folder();
    pkg(dir, { [name]: "1.0.0" });
    assert.deepEqual(look(dir), { ok: false, why: "DialKit in Solid, Svelte and Vue apps is not built yet." });
  }
});

test("an app with none of the four, or no package.json, is told what DialKit needs", () => {
  const dir = folder();
  pkg(dir, { lodash: "4.0.0" });
  assert.deepEqual(look(dir), { ok: false, why: "DialKit needs React, Solid, Svelte or Vue." });
  assert.deepEqual(look(folder()), { ok: false, why: "DialKit needs React, Solid, Svelte or Vue." });
});

test("a DialKit older than 3.0.0 is not upgraded, and says so", () => {
  for (const version of ["1.4.3", "2.9.0"]) {
    const dir = reactApp();
    dialkitAt(dir, version);
    assert.deepEqual(look(dir), { ok: false, why: "This app's DialKit is older than 3.0.0." });
  }
});

test("DialKit 3.0.0 or later is not missing, even when installed in a folder above", () => {
  const dir = reactApp();
  dialkitAt(dir, "3.0.0");
  assert.deepEqual(ok(look(dir)).missing, []);
  const above = folder();
  dialkitAt(above, "3.10.2");
  const app = join(above, "app");
  pkg(app, { react: "19.0.0" });
  assert.deepEqual(ok(look(app)).missing, []);
});

test("the app is the nearest folder at or above with react", () => {
  const dir = reactApp();
  const middle = join(dir, "packages");
  pkg(middle, { lodash: "4.0.0" });
  const cwd = join(middle, "inner");
  mkdirSync(cwd, { recursive: true });
  assert.equal(ok(look(cwd)).dir, dir);
});

test("the mount goes in src with tsx when the app has them, else in the app with jsx", () => {
  const plain = reactApp();
  assert.equal(mountPath(ok(look(plain))), join(plain, "talkman-dials.jsx"));
  const typed = reactApp();
  put(join(typed, "tsconfig.json"), "{}");
  mkdirSync(join(typed, "src"));
  assert.equal(mountPath(ok(look(typed))), join(typed, "src", "talkman-dials.tsx"));
});

test("a mount that is there is found, and is rooted once a file of the app imports it", () => {
  const dir = reactApp();
  const path = mountPath(ok(look(dir)));
  put(path, MOUNT);
  assert.deepEqual(ok(look(dir)), { ok: true, dir, manager: "npm", missing: ["dialkit"], mount: path, rooted: false });
  put(join(dir, "node_modules", "x", "index.js"), `import P from "../../talkman-dials";`);
  put(join(dir, ".next", "page.js"), `import P from "../talkman-dials";`);
  assert.equal(ok(look(dir)).rooted, false);
  put(join(dir, "app", "layout.jsx"), `import TalkmanDials from "../talkman-dials";\nexport default 1;`);
  assert.equal(ok(look(dir)).rooted, true);
});

test("the mount hands the store over and renders DialRoot; an app with its own DialRoot gets the store only", () => {
  for (const text of [MOUNT, MOUNT_STORE_ONLY]) {
    assert.match(text, /^"use client";/);
    assert.match(text, /export default function TalkmanDials/);
    assert.match(text, /import \{ DialStore, resolveDialValues \} from "dialkit\/store";/);
    assert.match(text, /__talkmanDials/);
    assert.match(text, /useEffect/);
  }
  assert.match(MOUNT, /<DialRoot \/>/);
  assert.match(MOUNT, /import "dialkit\/styles.css";/);
  assert.doesNotMatch(MOUNT_STORE_ONLY, /DialRoot/);

  const dir = reactApp();
  put(join(dir, "tsconfig.json"), "{}");
  assert.equal(mountText(ok(look(dir))), MOUNT);
  put(mountPath(ok(look(dir))), MOUNT);
  assert.equal(mountText(ok(look(dir))), MOUNT, "the mount's own DialRoot is not the app's");
  put(join(dir, "app", "providers.jsx"), `import { useDialKit, DialRoot } from "dialkit";\nexport default 1;`);
  assert.equal(mountText(ok(look(dir))), MOUNT_STORE_ONLY);
});

function pretend(dir: string, body: string): string {
  const path = join(dir, "pretend.sh");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

test("install runs the program in the app's folder with dialkit@3", async () => {
  const dir = reactApp();
  const log = join(folder(), "log");
  process.env.TALKMAN_DIALS_INSTALL = pretend(folder(), `pwd > "${log}"; echo "$@" >> "${log}"`);
  await install(ok(look(dir)));
  assert.equal(readFileSync(log, "utf8"), `${dir}\ndialkit@3\n`);
});

test("an install that fails rejects with the first line it printed", async () => {
  const dir = reactApp();
  process.env.TALKMAN_DIALS_INSTALL = pretend(folder(), `echo; echo "no network"; sleep 0.2; echo "more" >&2; exit 1`);
  await assert.rejects(install(ok(look(dir))), { message: "no network" });
});

test("aborting the signal kills the install and rejects", async () => {
  const dir = reactApp();
  const pidFile = join(folder(), "pid");
  process.env.TALKMAN_DIALS_INSTALL = pretend(folder(), `echo $$ > "${pidFile}"; sleep 30`);
  const stop = new AbortController();
  const running = install(ok(look(dir)), stop.signal);
  const started = Date.now();
  while (Date.now() - started < 5000) {
    try {
      if (readFileSync(pidFile, "utf8").trim()) break;
    } catch {}
    await new Promise((done) => setTimeout(done, 20));
  }
  const pid = Number(readFileSync(pidFile, "utf8"));
  stop.abort();
  await assert.rejects(running);
  assert.ok(Date.now() - started < 5000, "it did not wait for the program to finish");
  assert.throws(() => process.kill(pid, 0), "the program is gone");
});

test("an install whose signal is already aborted runs nothing", async () => {
  const dir = reactApp();
  const log = join(folder(), "log");
  process.env.TALKMAN_DIALS_INSTALL = pretend(folder(), `echo ran > "${log}"`);
  const stop = new AbortController();
  stop.abort();
  await assert.rejects(install(ok(look(dir)), stop.signal));
  assert.throws(() => readFileSync(log));
});

test("the walk over the app's files does not follow a link back up, and does not read built output", () => {
  const dir = reactApp();
  const path = mountPath(ok(look(dir)));
  put(path, MOUNT);
  mkdirSync(join(dir, "app"));
  symlinkSync(dir, join(dir, "app", "loop"));
  for (const built of ["dist", "build", "out", "coverage", "storybook-static"]) {
    put(join(dir, built, "index.js"), `import { DialRoot } from "dialkit";\nimport P from "../talkman-dials";`);
  }
  assert.equal(ok(look(dir)).rooted, false);
  assert.equal(mountText(ok(look(dir))), mountOf(true, false));
});

test("the walk stops twelve folders down", () => {
  const dir = reactApp();
  put(mountPath(ok(look(dir))), MOUNT);
  const deep = (n: number) => join(dir, ...Array.from({ length: n }, (_, i) => `d${i}`), "x.js");
  put(deep(12), `import P from "talkman-dials";`);
  assert.equal(ok(look(dir)).rooted, true);
  rmSync(join(dir, "d0"), { recursive: true });
  put(deep(13), `import P from "talkman-dials";`);
  assert.equal(ok(look(dir)).rooted, false);
});

test("the searches upward stop at the top of the repository", () => {
  const top = folder();
  dialkitAt(top, "2.0.0");
  put(join(top, "yarn.lock"), "");
  const repo = join(top, "repo");
  mkdirSync(join(repo, ".git"), { recursive: true });
  const app = join(repo, "app");
  pkg(app, { react: "19.0.0" });
  const seen = ok(look(app));
  assert.deepEqual(seen.missing, ["dialkit"]);
  assert.equal(seen.manager, "npm");
  dialkitAt(repo, "3.0.0");
  assert.deepEqual(ok(look(app)).missing, [], "the folder holding .git is still searched");
});

test("a pre-release of 3.0.0 is older than 3.0.0; one of a later version is not", () => {
  for (const version of ["3.0.0-beta.1", "3.0.0-rc.2"]) {
    const dir = reactApp();
    dialkitAt(dir, version);
    assert.deepEqual(look(dir), { ok: false, why: "This app's DialKit is older than 3.0.0." }, version);
  }
  for (const version of ["3.0.1-beta.1", "3.1.0"]) {
    const dir = reactApp();
    dialkitAt(dir, version);
    assert.deepEqual(ok(look(dir)).missing, [], version);
  }
});

test("each manager's add command", () => {
  for (const [lock, want] of [
    ["pnpm-lock.yaml", ["pnpm", "add", "dialkit@3"]],
    ["yarn.lock", ["yarn", "add", "dialkit@3"]],
    ["bun.lockb", ["bun", "add", "dialkit@3"]],
    ["package-lock.json", ["npm", "install", "dialkit@3"]],
  ] as const) {
    const dir = reactApp();
    put(join(dir, lock), "");
    assert.deepEqual(command(ok(look(dir))), want);
  }
});

test("sources gives the app's own source files, and not what was installed or built, nor dot folders or other files", () => {
  const dir = reactApp();
  put(join(dir, "src", "page.jsx"), "");
  put(join(dir, "app", "layout.tsx"), "");
  put(join(dir, "node_modules", "x", "index.js"), "");
  put(join(dir, "dist", "out.js"), "");
  put(join(dir, ".next", "server.js"), "");
  put(join(dir, "src", "style.css"), "");
  assert.deepEqual([...sources(dir)].sort(), [join(dir, "app", "layout.tsx"), join(dir, "src", "page.jsx")]);
});

test("the import of Talkman's useDialKit is a relative path from each file to the mount, without its ending", () => {
  assert.equal(importOf("/app/app/page.tsx", "/app/talkman-dials.tsx"), "../talkman-dials");
  assert.equal(importOf("/app/src/a/b/card.jsx", "/app/src/talkman-dials.jsx"), "../../talkman-dials");
  assert.equal(importOf("/app/src/card.tsx", "/app/src/talkman-dials.tsx"), "./talkman-dials");
  assert.equal(importOf("/other/x.tsx", "/app/talkman-dials.tsx"), "../app/talkman-dials");
  assert.equal(importLine("./talkman-dials"), `import { useDialKit } from "./talkman-dials";`);
});

test("the mount gives Talkman's useDialKit and the one Talkman panel; typed in a TypeScript app, plain JavaScript otherwise", () => {
  for (const text of [MOUNT, MOUNT_STORE_ONLY, mountOf(true, false), mountOf(false, false)]) {
    assert.match(text, /export function useDialKit/);
    assert.match(text, /import \{ DialStore, resolveDialValues \} from "dialkit\/store";/);
    assert.match(text, /const NAME = "Talkman";/);
    assert.match(text, /__talkmanPanel/);
    assert.match(text, /\.dialkit-lock-row:has\(\[role="slider"\]\[aria-label="Talkman Changes"\]\) \{ display: none; \}/);
  }
  assert.match(MOUNT, /export function useDialKit<T extends DialConfig>\(title: string, config: T, options: \{ id: string \}\): ResolvedValues<T>/);
  assert.doesNotMatch(mountOf(true, false), /: string|<T|import type/);
  const dir = reactApp();
  assert.equal(mountText(ok(look(dir))), mountOf(true, false), "a JavaScript app gets the plain mount");
  put(join(dir, "tsconfig.json"), "{}");
  assert.equal(mountText(ok(look(dir))), MOUNT);
});

test("a mount of an older Talkman is not current; either kind of this one is", () => {
  const old = '"use client";\nimport { DialRoot } from "dialkit";\nexport default function TalkmanDials() {\n  return <DialRoot />;\n}\n';
  assert.equal(current("/app/talkman-dials.tsx", old), false);
  assert.equal(current("/app/talkman-dials.tsx", null), false);
  assert.equal(current("/app/talkman-dials.tsx", MOUNT), true);
  assert.equal(current("/app/talkman-dials.tsx", MOUNT_STORE_ONLY), true);
  assert.equal(current("/app/talkman-dials.jsx", mountOf(true, false)), true);
  assert.equal(current("/app/talkman-dials.jsx", MOUNT), false);
});

test("a file that only takes Talkman's useDialKit from the mount does not make it rooted", () => {
  const dir = reactApp();
  put(mountPath(ok(look(dir))), mountOf(true, false));
  put(join(dir, "app", "card.jsx"), `import { useDialKit } from "../talkman-dials";\nexport default 1;`);
  assert.equal(ok(look(dir)).rooted, false);
  put(join(dir, "app", "layout.jsx"), `import TalkmanDials, { useDialKit } from "../talkman-dials";\nexport default 1;`);
  assert.equal(ok(look(dir)).rooted, true);
});
