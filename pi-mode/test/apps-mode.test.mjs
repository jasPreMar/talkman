// Two apps, each with a development server, a page and a pi in Talkman mode of its own, run through pi itself with
// the scripted stand-in. Every page has the same tag, so every page first asks at the same address. Each must
// then hear, and speak to, the pi that was started in its own app's folder, and no other.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { start } from "./rpc.mjs";

const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1></main>;\n}\n";
const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });
const GREET = [{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }];

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/** Waits until something is so. */
async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

/** A folder that every pi of one test keeps its record in, in place of the person's own. */
function shared() {
  const dir = mkdtempSync(join(tmpdir(), "talkman-running-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * An app: a folder, and a development server started in it, which here is anything that listens on a port.
 * `sub` starts the server in a folder inside the app's, as a workspace's own tools do.
 */
async function app({ sub = "" } = {}) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "talkman-app-")));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  if (sub) mkdirSync(join(cwd, sub), { recursive: true });
  const port = await freePort();
  const server = spawn(process.execPath, ["-e", `require("node:http").createServer((q, s) => s.end("app")).listen(${port}, "127.0.0.1", () => console.log("up"))`], { cwd: join(cwd, sub), stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((done) => server.stdout.once("data", done));
  open.push(async () => {
    server.kill();
    rmSync(cwd, { recursive: true, force: true });
  });
  return { cwd, origin: `http://localhost:${port}`, read: () => readFileSync(join(cwd, "src/page.jsx"), "utf8") };
}

/** A pi in Talkman mode, started in a folder. `door` is the port the tag names, and `running` the shared folder. */
async function talkman(cwd, door, running, script = GREET) {
  const pi = await start({ cwd, script, args: ["--talkman"], env: { TALKMAN_PAGE_PORT: String(door), TALKMAN_RUNNING: running, TALKMAN_STREAM: "0" } });
  open.push(() => pi.stop());
  return pi;
}

/**
 * What the tag's script does first: asks, at the address the tag names, where the pi for this page's app is.
 * Gives that pi's address, or null when no Talkman is running for the app.
 */
async function mine(door, origin) {
  const response = await fetch(`http://127.0.0.1:${door}/mine`, { headers: { Origin: origin } }).catch(() => null);
  if (!response || response.status !== 200) return null;
  const { port } = await response.json();
  return port ? `http://127.0.0.1:${port}` : null;
}
const say = (at, origin, type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: origin }, body: JSON.stringify({ type }) });

/** Two apps and a Talkman in each, the first of them holding the port the tag names. */
async function two() {
  const door = await freePort();
  const running = shared();
  const [one, other] = [await app(), await app()];
  const first = await talkman(one.cwd, door, running);
  assert.ok(await eventually(() => mine(door, one.origin)), "the first app's page finds no Talkman");
  const second = await talkman(other.cwd, door, running);
  return { door, running, one, other, first, second };
}

test("a second Talkman, in another app, is found by that app's page: each page is given its own pi", async () => {
  const { door, one, other } = await two();
  const [atOne, atOther] = [await mine(door, one.origin), await eventually(() => mine(door, other.origin))];
  assert.ok(atOne && atOther, `one: ${atOne}, other: ${atOther}`);
  assert.notEqual(atOne, atOther);
});

test("a page is told what its own pi does, and nothing of what the other does", async () => {
  const { door, one, other, second } = await two();
  const atOther = await eventually(() => mine(door, other.origin));
  assert.ok(atOther, "the second app's page finds no Talkman");
  const [pageOne, pageOther] = [await listen(`${await mine(door, one.origin)}/events`, one.origin), await listen(`${atOther}/events`, other.origin)];
  await pageOne.next();
  await pageOther.next();
  await second.prompt("greet");
  assert.equal(other.read().includes("Hello"), true);
  assert.equal(one.read().includes("Hello"), false);
  let told;
  do told = await pageOther.next();
  while (told.working);
  assert.equal(told.line, "Changed src/page.jsx.");
  // The first app's page may be told that its pi no longer hears, since the second was started later. Of the work, nothing.
  for (;;) {
    const more = await pageOne.next(300).catch(() => null);
    if (!more) break;
    assert.deepEqual([more.working, more.file, more.line], [false, null, null], JSON.stringify(more));
  }
  pageOne.close();
  pageOther.close();
});

test("a page's toolbar takes back and puts away only its own pi", async () => {
  const { door, one, other, first, second } = await two();
  const atOther = await eventually(() => mine(door, other.origin));
  assert.ok(atOther, "the second app's page finds no Talkman");
  await first.prompt("greet");
  await second.prompt("greet");
  await say(atOther, other.origin, "undo");
  assert.ok(await eventually(() => other.read().includes("Welcome")), "the page's own app was not put back");
  assert.equal(one.read().includes("Hello"), true);
  // End on the second app's page: its Talkman is put away, which leaves it there for the page to start again,
  // and it is that one alone that rests. The first app's page still has its own, at work.
  await say(atOther, other.origin, "end");
  const told = async (at, origin) => {
    const stop = new AbortController();
    const reply = await fetch(`${at}/events`, { headers: { Origin: origin }, signal: stop.signal });
    const { value } = await reply.body.getReader().read();
    stop.abort();
    return JSON.parse(new TextDecoder().decode(value).split("data: ")[1].split("\n")[0]);
  };
  assert.ok(await eventually(async () => (await told(atOther, other.origin)).resting === true), "the second app's Talkman does not rest");
  assert.equal(await mine(door, other.origin), atOther);
  const atOne = await mine(door, one.origin);
  assert.equal((await told(atOne, one.origin)).resting, undefined);
  assert.ok(atOne);
  assert.equal((await fetch(`${atOne}/talkman.js`)).status, 200);
});

test("a page whose app has no Talkman finds none, while one runs for another app", async () => {
  const door = await freePort();
  const running = shared();
  const [one, other] = [await app(), await app()];
  await talkman(one.cwd, door, running);
  assert.ok(await eventually(() => mine(door, one.origin)));
  assert.equal(await mine(door, other.origin), null);
  // The script is still served to it: every page's tag names the one address.
  assert.equal((await fetch(`http://127.0.0.1:${door}/talkman.js`)).status, 200);
});

test("when the Talkman that held the tag's address is gone, another takes it: its page still finds it there", async () => {
  const { door, other, first } = await two();
  assert.ok(await eventually(() => mine(door, other.origin)));
  await first.stop();
  assert.ok(await eventually(() => mine(door, other.origin), 8000), "no one answers at the tag's address any more");
});

test("a development server started in a folder inside the app's is still that app's", async () => {
  const door = await freePort();
  const running = shared();
  const [one, other] = [await app({ sub: "packages/site" }), await app()];
  await talkman(one.cwd, door, running);
  await talkman(other.cwd, door, running);
  const [atOne, atOther] = [await eventually(() => mine(door, one.origin)), await eventually(() => mine(door, other.origin))];
  assert.ok(atOne && atOther, `one: ${atOne}, other: ${atOther}`);
  assert.notEqual(atOne, atOther);
});
