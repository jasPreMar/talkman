// install.sh, tried in a made-up checkout with a made-up home, so nothing of this machine is touched:
// node, npm and pi are small stand-ins on a PATH of their own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "install.sh");

function program(path, body) {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

/** A checkout, a home and a PATH. `has` says which of pi, the sign-in and the hearing are already there. */
function world({ node = "24", has = [] } = {}) {
  const root = mkdtempSync(join(tmpdir(), "talkman-install-"));
  const checkout = join(root, "talkman"), home = join(root, "home"), bin = join(root, "bin");
  for (const dir of [join(checkout, "voice"), home, bin]) mkdirSync(dir, { recursive: true });
  cpSync(SCRIPT, join(checkout, "install.sh"));
  program(join(checkout, "talkman"), "exit 0");
  // The stand-in for voice/setup.sh leaves what the real one leaves, and says it ran.
  program(join(checkout, "voice", "setup.sh"),
    `echo ran >> "${root}/setup.log"; mkdir -p "$(dirname "$0")/node_modules" "$HOME/.talkman/models/nemotron-560"; touch "$HOME/.talkman/models/nemotron-560/tokens.txt"`);
  program(join(bin, "node"), `echo ${node}`);
  // npm's stand-in writes down what it was asked, and "installs" pi.
  program(join(bin, "npm"), `echo "$@" >> "${root}/npm.log"; printf '#!/bin/sh\\nexit 0\\n' > "${bin}/pi"; chmod +x "${bin}/pi"`);
  if (has.includes("pi")) program(join(bin, "pi"), "exit 0");
  if (has.includes("login")) {
    mkdirSync(join(home, ".pi", "agent"), { recursive: true });
    writeFileSync(join(home, ".pi", "agent", "auth.json"), "{}");
  }
  const rc = join(home, ".zshrc");
  const run = (...args) => spawnSync("sh", [join(checkout, "install.sh"), ...args], {
    encoding: "utf8",
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, SHELL: "/bin/zsh" },
  });
  const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return { root, checkout, home, bin, rc, run, read };
}

test("check says what is missing and changes nothing", () => {
  const w = world();
  const out = w.run("check");
  assert.match(out.stdout, /pi is not installed/);
  assert.match(out.stdout, /cannot hear yet/);
  assert.match(out.stdout, /no `talkman` command/);
  assert.notEqual(out.status, 0, "something is missing, so it does not end as ready");
  assert.equal(w.read(join(w.root, "npm.log")), "");
  assert.equal(w.read(join(w.root, "setup.log")), "");
  assert.equal(existsSync(w.rc), false);
});

test("setting up installs pi, sets up hearing and makes the command", () => {
  const w = world();
  const out = w.run();
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(w.read(join(w.root, "npm.log")), /install -g --ignore-scripts @earendil-works\/pi-coding-agent/);
  assert.equal(w.read(join(w.root, "setup.log")), "ran\n");
  assert.ok(w.read(w.rc).includes(`alias talkman='${w.checkout}/talkman'`));
  // Signing in is the designer's own to do, and the page's tag is told last.
  assert.match(out.stdout, /\/login/);
  assert.match(out.stdout, /talkman\.js/);
});

test("run again, nothing is done twice", () => {
  const w = world();
  w.run();
  const again = w.run();
  assert.equal(again.status, 0);
  assert.equal(w.read(join(w.root, "npm.log")).trim().split("\n").length, 1);
  assert.equal(w.read(join(w.root, "setup.log")), "ran\n");
  assert.equal(w.read(w.rc).split("alias talkman=").length - 1, 1);
});

test("with everything there, check ends as ready", () => {
  const w = world({ has: ["pi", "login"] });
  w.run();
  const out = w.run("check");
  assert.equal(out.status, 0, out.stdout);
  assert.doesNotMatch(out.stdout, /\/login/);
});

test("a talkman command that points somewhere else is left as it is, and said", () => {
  const w = world({ has: ["pi"] });
  writeFileSync(w.rc, "alias talkman=/somewhere/else/talkman\n");
  const out = w.run();
  assert.equal(w.read(w.rc), "alias talkman=/somewhere/else/talkman\n");
  assert.match(out.stdout, /already.*\/somewhere\/else\/talkman/s);
});

test("an older Node stops it before anything is installed", () => {
  const w = world({ node: "20" });
  const out = w.run();
  assert.notEqual(out.status, 0);
  assert.match(out.stdout, /Node 24/);
  assert.equal(w.read(join(w.root, "npm.log")), "");
});

test("an unknown word is refused", () => {
  const w = world();
  const out = w.run("sideways");
  assert.notEqual(out.status, 0);
  assert.equal(w.read(join(w.root, "npm.log")), "");
});

test("hearing set up under the old name, in ~/.pablo, is found and not fetched again", () => {
  const w = world({ has: ["pi"] });
  mkdirSync(join(w.checkout, "voice", "node_modules"));
  mkdirSync(join(w.home, ".pablo", "models", "nemotron-560"), { recursive: true });
  writeFileSync(join(w.home, ".pablo", "models", "nemotron-560", "tokens.txt"), "");
  const out = w.run();
  assert.match(out.stdout, /✓ hearing/);
  assert.equal(w.read(join(w.root, "setup.log")), "");
});

test("the command of the old name is said to start nothing now, and is left for its owner to take out", () => {
  const w = world({ has: ["pi"] });
  writeFileSync(w.rc, "alias pablo='/old/pablo'\n");
  const out = w.run();
  assert.match(out.stdout, /old `pablo` command.*alias pablo='\/old\/pablo'/s);
  assert.match(w.read(w.rc), /^alias pablo='\/old\/pablo'$/m);
  assert.match(w.read(w.rc), /^alias talkman=/m);
});

test("a setting still named the old way reaches pi under the new name, unless the new one is set", () => {
  const w = world();
  program(join(w.bin, "pi"), 'echo "stream=$TALKMAN_STREAM fast=$TALKMAN_FAST"');
  const launcher = join(dirname(SCRIPT), "talkman");
  const out = spawnSync("bash", [launcher], {
    encoding: "utf8",
    env: { HOME: w.home, PATH: `${w.bin}:/usr/bin:/bin`, PABLO_STREAM: "0", PABLO_FAST: "1", TALKMAN_FAST: "0" },
  });
  assert.equal(out.stdout.trim(), "stream=0 fast=0");
});
