// The dials tool in the mode, run through pi itself with the scripted stand-in: switching it, setting an
// app up, the side agent after a run, baking, undo and redo, and a pi that is killed with a panel up.
// Both pis, the mode's and the side agent's, talk to the stand-in. Never a real model.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";
import { mountOf } from "../dials/setup.ts";

const ORIGIN = "http://localhost:3400";
const NOT_KEPT_LINE = "The dialled values were not kept.";
const PAGE = 'export default function Page() {\n  return <main className="page"><h1>Welcome</h1></main>;\n}\n';
const LAYOUT = 'import TalkmanDials from "./talkman-dials";\n\nexport default function Layout({ children }) {\n  return <body>{children}<TalkmanDials /></body>;\n}\n';
const BARE_LAYOUT = "export default function Layout({ children }) {\n  return <body>{children}</body>;\n}\n";
/** Talkman's mount as this Talkman writes it for a JavaScript app; and one an older Talkman wrote. */
const MOUNTED = mountOf(true, false);
const OLD_MOUNT = '"use client";\nexport default function TalkmanDials() {\n  return null;\n}\n';
const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
  delete process.env.TALKMAN_PAGE_PORT;
  delete process.env.TALKMAN_SETTINGS;
});

/**
 * A React app with DialKit 3 and Talkman's mount rendered from its root, unless `bare` (no mount, no
 * DialKit) or `react: false`. pi is started in it in the mode, with the page's channel on a port of the
 * test's own. Drawing a change while it is typed is off, so the files hold only what was made.
 */
async function project(script, { bare = false, react = true, cwd: given, fresh = false, ...options } = {}) {
  const port = options.port ?? (await freePort());
  process.env.TALKMAN_PAGE_PORT = String(port);
  const cwd = given ?? mkdtempSync(join(tmpdir(), "talkman-dials-app-"));
  // `fresh`: a folder the test made, empty, to be made an app here.
  if (!given || fresh) {
    process.env.TALKMAN_SETTINGS = join(cwd, "talkman-settings.json");
    mkdirSync(join(cwd, "src"));
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "app", dependencies: react ? { react: "19.0.0" } : { lodash: "4.0.0" } }));
    writeFileSync(join(cwd, "src/page.jsx"), PAGE);
    if (react && !bare) {
      mkdirSync(join(cwd, "node_modules/dialkit"), { recursive: true });
      writeFileSync(join(cwd, "node_modules/dialkit/package.json"), JSON.stringify({ name: "dialkit", version: "3.0.0" }));
      writeFileSync(join(cwd, "src/talkman-dials.jsx"), MOUNTED);
      writeFileSync(join(cwd, "src/layout.jsx"), LAYOUT);
    } else writeFileSync(join(cwd, "src/layout.jsx"), BARE_LAYOUT);
  }
  const pi = await start({ cwd, script, args: ["--talkman"], ...options, env: { TALKMAN_STREAM: "0", ...options.env } });
  open.push(async () => {
    await pi.stop();
    if (!given || fresh) rmSync(cwd, { recursive: true, force: true });
  });
  const at = `http://127.0.0.1:${port}`;
  const read = (path) => readFileSync(join(cwd, path), "utf8");
  const say = (said) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify(said) });
  const dials = (values) => fetch(`${at}/dials`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ values }) });
  /** The custom entries of the sessions pi keeps in its settings folder, when it keeps one. */
  const entries = () => {
    const found = [];
    const walk = (dir) => {
      for (const name of existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []) {
        const path = join(dir, name.name);
        if (name.isDirectory()) walk(path);
        else if (name.name.endsWith(".jsonl") && name.name !== "requests.jsonl") {
          for (const line of readFileSync(path, "utf8").split("\n")) {
            try {
              const entry = JSON.parse(line);
              if (entry.type === "custom") found.push(entry);
            } catch {
              // Not a whole line yet.
            }
          }
        }
      }
    };
    walk(pi.home);
    return found;
  };
  return { pi, at, cwd, read, say, dials, port, entries };
}

/** A page listening, with every state it was told kept in order. `until` waits for one that passes. */
async function page(at) {
  let listener;
  for (let tries = 0; ; tries++) {
    try {
      listener = await listen(`${at}/events`, ORIGIN);
      break;
    } catch (error) {
      if (tries > 200) throw error;
      await new Promise((done) => setTimeout(done, 25));
    }
  }
  open.push(async () => listener.close());
  const told = [];
  let read = 0;
  async function until(test, ms = 20_000) {
    const end = Date.now() + ms;
    for (;;) {
      while (read < told.length) if (test(told[read++])) return told[read - 1];
      const left = end - Date.now();
      if (left <= 0) throw new Error(`Not told in ${ms} ms. Told: ${JSON.stringify(told)}`);
      try {
        told.push(await listener.next(left));
      } catch {
        // Time is up: the loop says so with what was told.
      }
    }
  }
  /** Waits for a line of the status panel with these words. */
  async function line(text, ms = 20_000) {
    const end = Date.now() + ms;
    while (!listener.lines.some((one) => one.text === text)) {
      if (Date.now() > end) throw new Error(`No line "${text}". Lines: ${JSON.stringify(listener.lines.map((one) => one.text))}`);
      await new Promise((done) => setTimeout(done, 25));
    }
  }
  return { told, until, line, lines: () => listener.lines.map((one) => one.text) };
}

/** Waits until something is so. */
async function eventually(test, ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

test("/dials switches the tool on and off, and the page is told and shown each", async () => {
  const { pi, at } = await project([]);
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  await seen.line("Dials are on.");
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state));
  await seen.line("Dials are off.");
});

test("a page that says dials switches the tool as /dials does", async () => {
  const { at, say } = await project([]);
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await say({ type: "dials" });
  await seen.until((state) => state.dials === "on");
  await say({ type: "dials" });
  await seen.until((state) => !("dials" in state));
  await seen.line("Dials are off.");
});

test("in an app without React the tool is none, says why, and stays off", async () => {
  const { pi, at } = await project([], { react: false });
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  const none = await seen.until((state) => state.dials === "none");
  assert.equal(none.dialsWhy, "DialKit needs React, Solid, Svelte or Vue.");
  // Off: a second /dials says none again, and never on.
  await pi.prompt("/dials");
  await seen.line("DialKit needs React, Solid, Svelte or Vue.");
  assert.ok(!seen.told.some((state) => state.dials === "on"));
});

test("on or off is kept with the session", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const first = await project([{ says: "hello", then: [{ text: "hi" }] }], { home, session: true });
  await first.pi.prompt("/dials");
  // pi keeps a session only once something was said in it.
  await first.pi.prompt("hello");
  const seen = await page(first.at);
  await seen.until((state) => state.dials === "on");
  await first.pi.stop();
  const again = await project([], { home, session: true, cwd: first.cwd, args: ["--continue"] });
  const later = await page(again.at);
  await later.until((state) => state.dials === "on");
});

/** A pretend install program, run in the app's folder: it does what `body` says. */
function installer(body) {
  const dir = mkdtempSync(join(tmpdir(), "talkman-dials-install-"));
  open.push(async () => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "install.sh");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}
const INSTALLS = `mkdir -p node_modules/dialkit && echo '{"name":"dialkit","version":"3.0.0"}' > node_modules/dialkit/package.json`;
/** The side agent's reply when it is asked to render Talkman's file from the app's root. */
const ROOTS = {
  says: "Render it from the app's root",
  then: [
    {
      calls: [
        {
          name: "edit",
          arguments: {
            path: "src/layout.jsx",
            edits: [
              { oldText: "export default function Layout", newText: 'import TalkmanDials from "./talkman-dials";\n\nexport default function Layout' },
              { oldText: "{children}</body>", newText: "{children}<TalkmanDials /></body>" },
            ],
          },
        },
      ],
    },
  ],
};

test("setting an app up: dialkit installed, Talkman's file written and rendered from the root as one step, which undo takes back with the tool", async () => {
  const { pi, at, read, cwd } = await project([ROOTS], { bare: true, env: { TALKMAN_DIALS_INSTALL: installer(INSTALLS) } });
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  await seen.line("Installed dialkit.");
  assert.ok(existsSync(join(cwd, "node_modules/dialkit/package.json")));
  assert.match(read("src/talkman-dials.jsx"), /DialRoot/);
  assert.match(read("src/layout.jsx"), /import TalkmanDials from "\.\/talkman-dials";/);
  await pi.prompt("/undo");
  await seen.until((state) => !("dials" in state));
  await seen.line("Dials are off.");
  assert.equal(existsSync(join(cwd, "src/talkman-dials.jsx")), false);
  assert.equal(read("src/layout.jsx"), BARE_LAYOUT);
});

test("an install that fails leaves the tool off and says why, and does not hold up what is asked next", async () => {
  const { pi, at } = await project([{ says: "hello", then: [{ text: "hi" }] }], { bare: true, env: { TALKMAN_DIALS_INSTALL: installer("sleep 1\necho no network\nexit 1") } });
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  const asked = performance.now();
  await pi.prompt("hello");
  assert.ok(performance.now() - asked < 900, "the prompt ran while the install was still going");
  await seen.line("dialkit could not be installed: no network");
  assert.ok(!seen.told.some((state) => state.dials === "on"));
});

test("a side agent that adds no line to the root: Talkman's file is taken away again and the tool is off", async () => {
  const { pi, at, cwd, read } = await project([{ says: "Render it from the app's root", then: [{ text: "" }] }], { bare: true, env: { TALKMAN_DIALS_INSTALL: installer(INSTALLS) } });
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  await seen.line("No panel: the app's root was not found.");
  assert.equal(existsSync(join(cwd, "src/talkman-dials.jsx")), false);
  assert.equal(read("src/layout.jsx"), BARE_LAYOUT);
  assert.ok(!seen.told.some((state) => state.dials === "on"));
});

// A run that changes the page, and what the side agent may make of it.
const GREETED = PAGE.replace("Welcome", "Hello");
const LINE = '  return <main className="page"><h1>Hello</h1></main>;';
const DIALLED = `import { useDialKit } from "./talkman-dials";\nexport default function Page() {\n  const d = useDialKit("Page", { size: [32, 8, 96] }, { id: "talkman:page" });\n  return <main className="page"><h1 style={{ fontSize: d.size }}>Hello</h1></main>;\n}\n`;
const BAKED_40 = GREETED.replace("<h1>", "<h1 style={{ fontSize: 40 }}>");
/** The step's text with the dials taken out as their config starts them, where the file was not exactly Talkman's. */
const OUT_32 = GREETED.replace("<h1>", "<h1 style={{ fontSize: 32 }}>");
/** The main model's reply to `words`: the page's heading changed from `from` to `to`. */
const run = (words, from = "Welcome", to = "Hello") => ({ says: words, then: [{ calls: [edit("src/page.jsx", from, to)] }] });
/** The side agent's reply for what was asked with `words`: the whole file made `text`. */
const side = (words, then) => ({ says: `The designer asked: ${words}`, then });
const dialsIn = (words, was = GREETED, made = DIALLED) => side(words, [{ calls: [edit("src/page.jsx", was, made)] }]);
/** The side agent's reply for `words`, slow: it waits `wait` ms, then puts its dials in. */
const slowSide = (words, wait) => side(words, [{ wait, calls: [edit("src/page.jsx", GREETED, DIALLED)] }]);
/** How many times the side agent was asked for what was asked with `words`. */
const sideAsked = (pi, words) => pi.requests().filter((request) => JSON.stringify(request.messages).includes(`The designer asked: ${words}`)).length;
/** The main model's reply to "anything": words after `wait` ms, and no change. */
/** The model's reply to `words`: it looks at the page's file, then changes nothing. A panel is baked when a run first reaches for a file. */
const looks = (words, wait = 0) => ({ says: words, then: [{ calls: [{ name: "read", arguments: { path: "src/page.jsx" } }] }, { ...(wait ? { wait } : {}), text: "ok" }] });
const anything = (wait = 800) => looks("anything", wait);
/** The model's reply to "nice": words only, with no file looked at. */
const talk = (wait = 800) => ({ says: "nice", then: [{ wait, text: "ok" }] });
/** Waits until the run under way has reached for a file, so that the panel that was up is baked: the page's file is no longer as it was. */
async function reached(read, was = read("src/page.jsx")) {
  await eventually(() => ![was, ""].includes(read("src/page.jsx")));
}
/** Asks `words` and gives the page's file as it was while the run was under way, once the run had looked at it. */
async function during({ pi, seen, read }, words) {
  const was = read("src/page.jsx");
  const asked = pi.prompt(words);
  await seen.until((state) => state.working === true);
  await reached(read, was);
  const text = read("src/page.jsx");
  await asked;
  return text;
}
/** Said when the side agent added no dials. */
const NO_EDIT = "No panel: no dials were added for this change.";
/** The record of each side agent the session has, once there is one. */
async function outcomes(entries) {
  let found = [];
  await eventually(() => (found = entries().filter((entry) => entry.customType === "talkman-dials-made").map((entry) => entry.data)).length > 0);
  return found;
}

/** The project with the tool on and a page listening. */
async function dialling(script, options = {}) {
  const made = await project(script, options);
  const seen = await page(made.at);
  await seen.until((state) => state.working === false);
  await made.pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  return { ...made, seen };
}

test("after a run that changed a file: the outcome first, then a panel made, and undo takes the whole request back", async () => {
  const { pi, seen, read } = await dialling([dialsIn("greet"), run("greet")]);
  await pi.prompt("greet");
  const outcome = await seen.until((state) => state.line === "Changed src/page.jsx." && state.working === false);
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.ok(seen.told.indexOf(outcome) < seen.told.findIndex((state) => state.dials === "making"), "the outcome is told before the panel is being made");
  assert.equal(read("src/page.jsx"), DIALLED);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

test("the side agent is given, for each file, the line that imports Talkman's useDialKit; dials taken from DialKit itself are refused", async () => {
  const { pi, seen, read } = await dialling([dialsIn("greet"), run("greet")]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  const asked = pi.requests().find((request) => JSON.stringify(request.messages).includes("The designer asked: greet"));
  assert.match(JSON.stringify(asked.messages), /File: src\/page\.jsx\\n\\nImport line for this file: import \{ useDialKit \} from \\"\.\/talkman-dials\\";/);
  assert.equal(read("src/page.jsx"), DIALLED);

  const other = await dialling([dialsIn("greet", GREETED, DIALLED.replace("./talkman-dials", "dialkit")), run("greet")]);
  await other.pi.prompt("greet");
  await other.seen.until((state) => state.dials === "making");
  await other.seen.line('No panel: useDialKit is imported from "dialkit", not from "./talkman-dials".');
  assert.equal(other.read("src/page.jsx"), GREETED);
});

test("an app whose mount an older Talkman wrote has it written again as a step when the dials go on, and undo of that step puts it back and the tool off", async () => {
  const { pi, at, read, cwd } = await project([]);
  writeFileSync(join(cwd, "src/talkman-dials.jsx"), OLD_MOUNT);
  const seen = await page(at);
  await seen.until((state) => state.working === false);
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/talkman-dials.jsx"), MOUNTED);
  assert.equal(read("src/layout.jsx"), LAYOUT, "the root already renders it");
  await pi.prompt("/undo");
  await seen.until((state) => !("dials" in state));
  assert.equal(read("src/talkman-dials.jsx"), OLD_MOUNT);
});

test("with the tool off, no side agent is asked anything after a run", async () => {
  const { pi, read } = await project([dialsIn("greet"), run("greet")]);
  await pi.prompt("greet");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(pi.requests().length, 1);
  assert.equal(read("src/page.jsx"), GREETED);
});

test("a side agent that writes out of the shape: the file is as the step left it, and the shape's own reason is said and recorded", async () => {
  const { pi, seen, read, entries } = await dialling([dialsIn("greet", GREETED, DIALLED.replace("const d = useDialKit", "const { size } = useDialKit")), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.line("No panel: the values of useDialKit are destructured.");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), GREETED);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "refused");
  assert.equal(made.why, "the values of useDialKit are destructured, line 3");
  assert.deepEqual(made.files, ["src/page.jsx"]);
  assert.equal(made.model, "standin/scripted");
  assert.equal(typeof made.seconds, "number");
});

/** The text of /dials why, once it is printed. */
async function why(pi) {
  const before = notices(pi.records).length;
  await pi.prompt("/dials why");
  let printed;
  await eventually(() => (printed = notices(pi.records).slice(before).find((line) => line.startsWith("Last side agent"))));
  return printed;
}

test("a side agent whose edits all fail: \"could not be written\" is said, and the record holds each call with pi's own error", async () => {
  const { pi, seen, read, entries } = await dialling([side("greet", [{ calls: [edit("src/page.jsx", "<h2>", "<h2 data-dial>")] }, { text: "" }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.line("No panel: the dials could not be written.");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), GREETED);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "edits failed");
  assert.deepEqual(made.wrote, []);
  assert.equal(made.tried.length, 1, JSON.stringify(made.tried));
  assert.equal(made.tried[0].tool, "edit");
  assert.equal(made.tried[0].path, "src/page.jsx");
  assert.equal(made.tried[0].ok, false);
  assert.match(made.tried[0].why, /Could not find/i);
  const printed = await why(pi);
  assert.match(printed, /^Last side agent: edits failed, [\d.]+ s, standin\/scripted\n/);
  assert.match(printed, /\n {2}edit src\/page\.jsx: failed: Could not find/i, printed);
});

test("a side agent that edits a file it was not given: refused by its own extension, said as not written, and the reason recorded", async () => {
  const { pi, seen, read, cwd, entries } = await dialling([side("greet", [{ calls: [edit("src/other.jsx", "other", "dialled")] }, { text: "" }]), run("greet")], { session: true });
  writeFileSync(join(cwd, "src/other.jsx"), "export const other = 1;\n");
  await pi.prompt("greet");
  await seen.line("No panel: the dials could not be written.");
  assert.equal(read("src/other.jsx"), "export const other = 1;\n");
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "edits failed");
  assert.equal(made.tried[0].path, "src/other.jsx");
  assert.equal(made.tried[0].ok, false);
  assert.match(made.tried[0].why, /^Refused: .*Only the files you were shown may be edited/);
  assert.match(await why(pi), /\n {2}edit src\/other\.jsx: failed: Refused: /);
});

test("a side agent whose edit breaks the shape: the short reason is said, and the record holds the full one with its line, and what it wrote", async () => {
  const broken = DIALLED.replace("  return <main", "  if (d) {} /x/.test(d);\n  return <main");
  const { pi, seen, read, entries } = await dialling([dialsIn("greet", GREETED, broken), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.line("No panel: the file could not be read surely at line 4.");
  assert.equal(read("src/page.jsx"), GREETED);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "refused");
  assert.equal(made.why, "the file could not be read surely at line 4: a / that may start a regular expression or divide");
  assert.deepEqual(made.wrote, [{ path: "src/page.jsx", text: broken }]);
  assert.deepEqual(made.tried, [{ tool: "edit", path: "src/page.jsx", ok: true }]);
  const printed = await why(pi);
  assert.match(printed, /\nWhy: the file could not be read surely at line 4: a \/ that may start a regular expression or divide\n/, printed);
  assert.match(printed, /\n {2}edit src\/page\.jsx: ok\n/, printed);
  assert.ok(printed.includes(`Wrote src/page.jsx:\n${broken.trimEnd().split("\n").map((line) => `  ${line}`).join("\n")}`), printed);
});

test("what a side agent wrote is kept to 20,000 characters, with a mark where it was cut, and /dials why prints its first 40 lines", async () => {
  const long = DIALLED.replace("  return <main", `${Array.from({ length: 2000 }, (_, i) => `  // ${String(i).padStart(4, "0")} a line that pads\n`).join("")}  if (d) {} /x/.test(d);\n  return <main`);
  const { pi, seen, entries } = await dialling([dialsIn("greet", GREETED, long), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.line("No panel: the file could not be read surely at line 2004.");
  const [made] = await outcomes(entries);
  const kept = made.wrote[0].text;
  assert.ok(kept.startsWith(long.slice(0, 20_000)), "the start is kept");
  assert.ok(kept.length < 20_200, String(kept.length));
  assert.match(kept.slice(20_000), /cut: \d+ more characters/);
  const printed = await why(pi);
  const shown = printed.slice(printed.indexOf("Wrote src/page.jsx:\n") + "Wrote src/page.jsx:\n".length).split("\n").filter((line) => line.startsWith("  "));
  assert.equal(shown.length, 40, printed);
});

test("/dials why before any side agent says there has been none", async () => {
  const { pi } = await dialling([]);
  const before = notices(pi.records).length;
  await pi.prompt("/dials why");
  assert.ok(await eventually(() => notices(pi.records).slice(before).includes("No side agent has made dials in this session.")), JSON.stringify(notices(pi.records)));
});

// Repairs: a side agent whose work is not accepted is told why, in the same session, and may put it right.
/** The dialled page with an attribute's value joined to a dial: JSX that cannot be read. */
const JOINED = DIALLED.replace('className="page">', 'className="page " + d.size>');
/** The side agent's reply to a complaint. */
const repair = (then) => ({ says: "Your edit of src/page.jsx", then });
/** The text of the side agent's request that holds the complaint, once there is one. */
const complaintOf = (pi) => pi.requests().map((request) => request.messages.at(-1)).filter((message) => message?.role === "user" && JSON.stringify(message.content).includes("Your edit of src/page.jsx")).map((message) => (typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join("\n")));

test("a side agent whose edit breaks the shape is told why and puts it right: the panel goes up, with one repair recorded", async () => {
  const { pi, seen, read, entries } = await dialling([dialsIn("greet", GREETED, JOINED), repair([{ wait: 1200, calls: [edit("src/page.jsx", 'className="page " + d.size>', 'className="page">')] }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  // While it is put right, the real file is as the step left it.
  assert.ok(await eventually(() => complaintOf(pi).length === 1), "the complaint was sent");
  assert.equal(read("src/page.jsx"), GREETED);
  await seen.until((state) => state.dials === "on");
  assert.ok(await eventually(() => read("src/page.jsx") === DIALLED), read("src/page.jsx"));
  const [complaint] = complaintOf(pi);
  assert.match(complaint, /^Your edit of src\/page\.jsx was not accepted: the file could not be read surely at line 4: an attribute's value must be one string or one \{expression\}\./);
  assert.ok(complaint.includes(`Line 4 as written:\n${JOINED.split("\n")[3]}`), complaint);
  assert.match(complaint, /valid code in the required shape, changing nothing else/);
  assert.match(complaint, /put the file back exactly as it was/);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "panel");
  assert.equal(made.repairs, 1);
  assert.deepEqual(made.complaints, [complaint]);
  const printed = await why(pi);
  assert.match(printed, /\nRepairs: 1\nRepair 1 asked:\n {2}Your edit of src\/page\.jsx was not accepted/, printed);
});

test("a side agent that breaks the shape three times: no panel, check's reason said, two repairs recorded", async () => {
  const again = JOINED.replace('" + d.size>', '" + d.size + "">');
  const { pi, seen, read, entries } = await dialling([dialsIn("greet", GREETED, JOINED), repair([{ calls: [edit("src/page.jsx", JOINED.split("\n")[3], again.split("\n")[3])] }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.line("No panel: the file could not be read surely at line 4.");
  assert.equal(read("src/page.jsx"), GREETED);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "refused");
  assert.equal(made.repairs, 2);
  assert.equal(made.complaints.length, 2);
  assert.equal(made.why, "the file could not be read surely at line 4: an attribute's value must be one string or one {expression}");
  assert.equal(complaintOf(pi).length, 2);
});

test("a side agent whose edit fails on text that is not in the file is told so, and its second edit makes the panel", async () => {
  const { pi, seen, read, entries } = await dialling([side("greet", [{ calls: [edit("src/page.jsx", "<h2>", "<h2 data-dial>")] }, { text: "" }]), repair([{ calls: [edit("src/page.jsx", GREETED, DIALLED)] }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  assert.ok(await eventually(() => read("src/page.jsx") === DIALLED), read("src/page.jsx"));
  const [complaint] = complaintOf(pi);
  assert.match(complaint, /^Your edit of src\/page\.jsx failed: /);
  assert.match(complaint, /Could not find/i);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "panel");
  assert.equal(made.repairs, 1);
});

test("a side agent that adds nothing and tries nothing is not asked again", async () => {
  const { pi, seen, entries } = await dialling([side("greet", [{ text: "" }]), repair([{ calls: [edit("src/page.jsx", GREETED, DIALLED)] }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.line(NO_EDIT);
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "no edit");
  assert.equal(made.repairs, 0);
  assert.equal(complaintOf(pi).length, 0);
});

test("a side agent stopped by a new request while it puts its work right leaves no child and no folder", async () => {
  const { pi, seen, read, entries } = await dialling([dialsIn("greet", GREETED, JOINED), repair([{ wait: 5000, text: "" }]), run("greet"), side("again", [{ text: "" }]), run("again", "Hello", "Hi")], { session: true });
  await pi.prompt("greet");
  assert.ok(await eventually(() => complaintOf(pi).length === 1), "the complaint was sent");
  await pi.prompt("again");
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "new change");
  assert.equal(read("src/page.jsx"), GREETED.replace("Hello", "Hi"));
  assert.ok(await eventually(() => !readdirSync(tmpdir()).some((name) => name.startsWith(`talkman-dials-${pi.pid}-`))), "the folder is removed");
  await seen.until((state) => state.dials === "on");
});

test("a side agent that makes no edit: that is said and recorded", async () => {
  const { pi, seen, read, entries } = await dialling([side("greet", [{ text: "" }]), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.line(NO_EDIT);
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), GREETED);
  assert.equal((await outcomes(entries))[0].outcome, "no edit");
});

test("a side agent that takes longer than the limit: it is ended, and that is said and recorded", async () => {
  const { pi, seen, entries } = await dialling([side("greet", [{ wait: 6000, calls: [edit("src/page.jsx", GREETED, DIALLED)] }]), run("greet")], { session: true, env: { TALKMAN_DIALS_LONGEST: "1500" } });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.line("No panel: making it took longer than 1.5 seconds.");
  await seen.until((state) => state.dials === "on");
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "too long");
  assert.ok(made.seconds >= 1.5 && made.seconds < 5, String(made.seconds));
});

test("a side agent whose pi cannot be found: that is said and recorded", async () => {
  const { pi, seen, entries } = await dialling([run("greet")], { session: true, env: { PI_BIN: "/no/such/pi" } });
  await pi.prompt("greet");
  await seen.line("No panel: pi could not be started to make it.");
  await seen.until((state) => state.dials === "on");
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "not started");
  assert.equal(made.exit, null);
});

test("a side agent whose pi ends before it answers: that is said with its exit code, and recorded", async () => {
  const ends = installer("exit 3");
  const { pi, seen, entries } = await dialling([run("greet")], { session: true, env: { PI_BIN: ends } });
  await pi.prompt("greet");
  await seen.line("No panel: the pi making it ended before it answered (exit code 3).");
  const [made] = await outcomes(entries);
  assert.equal(made.outcome, "not started");
  assert.equal(made.exit, 3);
});

test("a file changed by hand while its panel is made: the panel is dropped, the change is kept, and that is said and recorded", async () => {
  const { pi, seen, read, cwd, entries } = await dialling([slowSide("greet", 2500), run("greet")], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  const mine = GREETED.replace(">Hello<", ">Howdy<");
  writeFileSync(join(cwd, "src/page.jsx"), mine);
  await seen.line("No panel: the file changed before the panel was ready.");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), mine);
  assert.equal((await outcomes(entries))[0].outcome, "file changed");
});

test("a run that changed no file starts no side agent", async () => {
  const { pi, seen } = await dialling([dialsIn("hello"), { says: "hello", then: [{ text: "hi" }] }]);
  await pi.prompt("hello");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(pi.requests().length, 1);
  assert.ok(!seen.told.some((state) => state.dials === "making"));
});

test("a request that changes nothing while a panel is made does not stop it: the panel goes up once that request has settled", async () => {
  const { pi, seen, read } = await dialling([slowSide("greet", 1500), run("greet"), { says: "hello", then: [{ wait: 3500, text: "hi" }] }]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  const asked = pi.prompt("hello");
  await seen.until((state) => state.working === true);
  // The side agent is done while the request is still under way: the file is left as it is until it has settled.
  assert.ok(await eventually(() => sideAsked(pi, "greet") === 1));
  await asked;
  const settled = seen.told.findLastIndex((state) => state.working === false);
  const up = await seen.until((state) => state.dials === "on");
  assert.ok(seen.told.indexOf(up) > settled, "the panel went up after the request settled");
  assert.equal(read("src/page.jsx"), DIALLED);
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
});

test("the real file is the step's text, byte for byte, the whole time its panel is made", async () => {
  const { pi, seen, read } = await dialling([slowSide("greet", 1500), run("greet")]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  // Each text the file held, in order: the step's, then the panel's once it is put up, and nothing between.
  const texts = [];
  const watching = setInterval(() => {
    const now = read("src/page.jsx");
    if (texts.at(-1) !== now) texts.push(now);
  }, 10);
  try {
    await seen.until((state) => state.dials === "on");
  } finally {
    clearInterval(watching);
  }
  assert.deepEqual(texts.at(-1) === DIALLED ? texts.slice(0, -1) : texts, [GREETED]);
  assert.equal(read("src/page.jsx"), DIALLED);
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
});

const HI = GREETED.replace(">Hello<", ">Hi<");
const DIALLED_HI_ONLY = DIALLED.replace(">Hello<", ">Hi<");

test("a request that changes a file while a panel is made: no panel for the first, a panel for the second, and never dial code in the file meanwhile", async () => {
  const { pi, seen, read, entries } = await dialling([slowSide("greet", 1500), run("greet"), dialsIn("smaller", HI, DIALLED_HI_ONLY), { says: "smaller", then: [{ wait: 3500, calls: [edit("src/page.jsx", "<h1>Hello</h1>", "<h1>Hi</h1>")] }] }], { session: true });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  const texts = new Set();
  const watching = setInterval(() => texts.add(read("src/page.jsx")), 10);
  try {
    await pi.prompt("smaller");
  } finally {
    clearInterval(watching);
  }
  assert.deepEqual([...texts].filter((text) => text.includes("useDialKit")), [], "no dial code in the file while the second request ran");
  assert.equal(sideAsked(pi, "greet"), 1, "the first panel was being made");
  await seen.until((state) => state.dials === "on" && read("src/page.jsx") === DIALLED_HI_ONLY);
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
  assert.deepEqual((await outcomes(entries)).map((made) => made.outcome), ["new change", "panel"]);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), GREETED, "the second step was made from the file as the first left it");
});

/** Asks `first`, and `then` while its run is still under way, so it joins that run. */
async function joined(pi, first, then) {
  const started = pi.until((record) => record.type === "agent_start");
  const asked = pi.prompt(first);
  await started;
  await pi.prompt(then, { streamingBehavior: "followUp" });
  await asked;
}
const sideRequests = (pi) => pi.requests().filter((request) => JSON.stringify(request.messages).includes("The designer asked")).length;

test("a request that joins a run and changes nothing: the first change still gets its panel once the run has settled", async () => {
  const { pi, seen, read, entries } = await dialling([dialsIn("greet"), { says: "greet", then: [{ wait: 800, calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }, { says: "hello", then: [{ text: "hi" }] }], { session: true });
  await joined(pi, "greet", "hello");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on" && read("src/page.jsx") === DIALLED);
  assert.deepEqual((await outcomes(entries)).map((made) => made.outcome), ["panel"]);
});

test("a request that joins a run and changes a file: only the last step gets a panel", async () => {
  const last = { says: "smaller\n\nThe change", then: [{ calls: [edit("src/page.jsx", HI, DIALLED_HI_ONLY)] }] };
  const { pi, seen, read } = await dialling([last, dialsIn("greet"), { says: "greet", then: [{ wait: 800, calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }, { says: "smaller", then: [{ calls: [edit("src/page.jsx", "<h1>Hello</h1>", "<h1>Hi</h1>")] }] }]);
  await joined(pi, "greet", "smaller");
  await seen.until((state) => state.dials === "on" && read("src/page.jsx") === DIALLED_HI_ONLY);
  assert.equal(sideRequests(pi), 1, "one side agent, for the last step");
});

test("a step that changed a file beside the app's folder gets a panel in that file, and the real file is untouched while it is made", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-dials-app-"));
  const beside = `${cwd}-beside`;
  open.push(async () => rmSync(beside, { recursive: true, force: true }));
  mkdirSync(beside);
  writeFileSync(join(beside, "card.jsx"), PAGE);
  const name = `../${basename(beside)}/card.jsx`;
  // Its import of Talkman's useDialKit goes from beside the app to the app's mount.
  const dialled = DIALLED.replace("./talkman-dials", `../${basename(cwd)}/src/talkman-dials`);
  const made = await project([side("greet", [{ wait: 1000, calls: [edit(name, GREETED, dialled)] }]), { says: "greet", then: [{ calls: [edit(name, "Welcome", "Hello")] }] }], { cwd, fresh: true });
  const seen = await page(made.at);
  await seen.until((state) => state.working === false);
  await made.pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  await made.pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  const texts = [];
  const watching = setInterval(() => {
    const now = readFileSync(join(beside, "card.jsx"), "utf8");
    if (texts.at(-1) !== now) texts.push(now);
  }, 10);
  try {
    await seen.until((state) => state.dials === "on");
  } finally {
    clearInterval(watching);
  }
  assert.deepEqual(texts.at(-1) === dialled ? texts.slice(0, -1) : texts, [GREETED]);
  assert.equal(readFileSync(join(beside, "card.jsx"), "utf8"), dialled);
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
});

test("a folder for the copies that cannot be made: the page is not left at making, and why is said", async () => {
  const { pi, seen } = await dialling([run("greet")], { env: { TMPDIR: "/no/such/folder" } });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.ok(seen.lines().some((line) => line.startsWith("No panel: the folder for its copies could not be made")), JSON.stringify(seen.lines()));
});

test("undo while a panel is made stops it, and the file is as the undo left it", async () => {
  const { pi, seen, read } = await dialling([slowSide("greet", 1500), run("greet")]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
  await seen.until((state) => state.dials === "on");
  await new Promise((done) => setTimeout(done, 3000));
  assert.equal(read("src/page.jsx"), PAGE, "nothing was put up later");
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
});

/** The tool on, a run, and its panel up. */
async function panelUp(more = [], options = {}) {
  const made = await dialling([dialsIn("greet"), run("greet"), ...more], options);
  await made.pi.prompt("greet");
  await made.seen.until((state) => state.dials === "making");
  await made.seen.until((state) => state.dials === "on");
  assert.equal(made.read("src/page.jsx"), DIALLED);
  return made;
}

test("values dialled in are baked into plain code when the next request starts, and become what the step left", async () => {
  const { pi, dials, read } = await panelUp([run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi")]);
  assert.equal((await dials({ "talkman:page": { size: 32 } })).status, 200);
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40.replace(">Hello<", ">Hi<"), "the new run's edit was made on the baked file");
  // With the tool off, undo puts no panel back, so the files show what each step left.
  await pi.prompt("/dials");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), BAKED_40);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

test("values told nested, with the panel named without talkman:, bake as the same values told flat", async () => {
  const made = await panelUp([anything()]);
  await made.dials({ page: { size: 32 } });
  await made.dials({ page: { size: 40 } });
  assert.equal(await during(made, "anything"), BAKED_40);
});

// A run that gives the heading a size class, and a side agent that rewrites the class into a style read from a dial.
const CLASSED = PAGE.replace("<h1>Welcome", '<h1 className="text-2xl">Hello');
const REWRITTEN = `import { useDialKit } from "./talkman-dials";\nexport default function Page() {\n  const d = useDialKit("Page", { size: [24, 8, 96] }, { id: "talkman:page" });\n  return <main className="page"><h1 style={{ fontSize: d.size }}>Hello</h1></main>;\n}\n`;
async function classPanel() {
  const made = await dialling([
    side("classed", [{ calls: [edit("src/page.jsx", CLASSED, REWRITTEN)] }]),
    { says: "classed", then: [{ calls: [edit("src/page.jsx", "<h1>Welcome", '<h1 className="text-2xl">Hello')] }] },
    anything(),
  ]);
  await made.pi.prompt("classed");
  await made.seen.until((state) => state.dials === "making");
  await made.seen.until((state) => state.dials === "on");
  assert.equal(made.read("src/page.jsx"), REWRITTEN, "a panel made by rewriting a class is kept");
  return made;
}

test("a panel made by rewriting a class, unmoved: the next request finds the file byte for byte as the step left it", async () => {
  const made = await classPanel();
  await made.dials({ "talkman:page": { size: 24 } });
  assert.equal(await during(made, "anything"), CLASSED);
});

test("a panel made by rewriting a class, moved: the baked file has the value inline and no dial code", async () => {
  const made = await classPanel();
  await made.dials({ "talkman:page": { size: 24 } });
  await made.dials({ "talkman:page": { size: 40 } });
  assert.equal(await during(made, "anything"), REWRITTEN.split("\n").slice(1).join("\n").replace(/  const d = .*\n/, "").replace("d.size", "40"));
});

test("a panel made by rewriting a class, unmoved but reformatted by something else: the dials are taken out and the reformatting kept", async () => {
  const { pi, dials, read, cwd } = await classPanel();
  await dials({ "talkman:page": { size: 24 } });
  writeFileSync(join(cwd, "src/page.jsx"), REWRITTEN.replace("\n  return <main", "\n    return <main"));
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), 'export default function Page() {\n    return <main className="page"><h1 style={{ fontSize: 24 }}>Hello</h1></main>;\n}\n');
});

test("what is pointed at below the dials is told to the model at its line in the baked file", async () => {
  const made = await panelUp([anything()]);
  const { pi, dials, say } = made;
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  // The page shows the dialled file: the heading is on its fourth line.
  await say({ type: "pointed", kept: true, all: [{ tag: "h1", text: "Hello", file: "src/page.jsx", line: 4 }] });
  assert.equal(await during(made, "anything"), BAKED_40);
  assert.equal(BAKED_40.split("\n")[1].includes("<h1"), true);
  const asked = JSON.stringify(pi.requests().at(-1).messages);
  assert.ok(asked.includes("(src/page.jsx:2)"), asked);
});

// Something said that reaches for no file leaves the panel as it is: with a voice, most of what is said is that.

/** Asks `words`, and gives each text the page's file held from then until the run was over. */
async function throughout({ pi, read }, words) {
  const texts = new Set([read("src/page.jsx")]);
  const watching = setInterval(() => texts.add(read("src/page.jsx")), 5);
  try {
    await pi.prompt(words);
  } finally {
    clearInterval(watching);
  }
  texts.add(read("src/page.jsx"));
  texts.delete("");
  return [...texts];
}

test("a request the model answers without reaching for a file: the panel stays up throughout, nothing is baked or set, and a later change bakes the moved value", async () => {
  const made = await panelUp([talk(), run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi")], { session: true });
  const { pi, dials, read, seen, entries } = made;
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const bakes = () => entries().filter((entry) => entry.customType === "talkman-history" && entry.data.kind === "baked").length;
  const before = bakes();
  assert.deepEqual(await throughout(made, "nice"), [DIALLED], "the file holds its dials from start to end");
  assert.equal(bakes(), before, "nothing was baked");
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40_HI, "a later change bakes the moved value");
  assert.ok(!seen.lines().includes(NOT_KEPT_LINE), JSON.stringify(seen.lines()));
});

test("a dial moved while such a request is under way is a move like any other, and is baked by the next change", async () => {
  const { pi, dials, read, seen } = await panelUp([talk(1500), run("smaller", "fontSize: 48 }}>Hello", "fontSize: 48 }}>Hi")]);
  await dials({ "talkman:page": { size: 32 } });
  const asked = pi.prompt("nice");
  await seen.until((state) => state.working === true);
  await dials({ "talkman:page": { size: 48 } });
  await asked;
  await seen.line("Size 32 → 48");
  assert.equal(read("src/page.jsx"), DIALLED);
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40_HI.replaceAll("40", "48"));
});

test("what is pointed at in such a request is still told at its line in the baked file, which the model finds when it next looks", async () => {
  const made = await panelUp([talk()]);
  const { pi, dials, say } = made;
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await say({ type: "pointed", kept: true, all: [{ tag: "h1", text: "Hello", file: "src/page.jsx", line: 4 }] });
  assert.deepEqual(await throughout(made, "nice"), [DIALLED]);
  const asked = JSON.stringify(pi.requests().at(-1).messages);
  assert.ok(asked.includes("(src/page.jsx:2)"), asked);
});

test("with nothing moved, the next request finds the file as the step left it, byte for byte", async () => {
  const { pi, dials, read } = await panelUp([run("smaller", "<h1>Hello</h1>", "<h1>Hi</h1>")]);
  await dials({ "talkman:page": { size: 32 } });
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), GREETED.replace(">Hello<", ">Hi<"), "the new run's edit was made on the plain file");
  await pi.prompt("/dials");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), GREETED);
});

test("switching the tool off bakes what was dialled", async () => {
  const { pi, dials, read, seen } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state));
  assert.equal(read("src/page.jsx"), BAKED_40);
});

test("switching the mode off bakes what was dialled", async () => {
  const { pi, dials, read } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("/talkman");
  assert.equal(read("src/page.jsx"), BAKED_40);
});

test("closing pi bakes what was dialled", async () => {
  const { pi, dials, read } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.stop();
  assert.equal(read("src/page.jsx"), BAKED_40);
});

const BAKED_40_HI = BAKED_40.replace(">Hello<", ">Hi<");
const DIALLED_HI = DIALLED.replace("[32, 8, 96]", "[40, 8, 96]").replace(">Hello<", ">Hi<");

test("undo brings back the panel the step before had, with its values; a dial moved there drops the redo, and its own undo takes it back", async () => {
  const { pi, dials, read, seen } = await panelUp([dialsIn("smaller", BAKED_40_HI, DIALLED_HI), run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi")]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("smaller");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), DIALLED_HI);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), DIALLED, "the first request's dials are back");
  const set = await seen.until((state) => state.dialSet);
  assert.deepEqual(set.dialSet, { "talkman:page": { size: 40 } });
  await dials({ "talkman:page": { size: 40 } });
  await dials({ "talkman:page": { size: 50 } });
  await seen.until((state) => state.line === "Size 40 → 50" && !("redo" in state));
  await pi.prompt("/redo");
  await seen.line("Nothing to redo.");
  assert.equal(read("src/page.jsx"), DIALLED);
  assert.ok(!seen.lines().includes(NOT_KEPT_LINE));
  await pi.prompt("/undo");
  await seen.until((state) => state.line === "Took back: Size 50 → 40" && state.dialSet?.["talkman:page"]?.size === 40);
});

test("reset takes the panel off without baking, then every change back; one undo brings the request back with its panel and the values moved on it", async () => {
  const { pi, dials, read, seen } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("/reset");
  await seen.line("Put everything back as it was at the start: src/page.jsx.");
  assert.equal(read("src/page.jsx"), PAGE);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), DIALLED, "the request is back with its panel");
  const set = await seen.until((state) => state.dialSet);
  assert.deepEqual(set.dialSet, { "talkman:page": { size: 40 } });
});

test("with the tool off, undo puts no panel back", async () => {
  const { pi, read, seen } = await panelUp([run("smaller", "<h1>Hello</h1>", "<h1>Hi</h1>")]);
  await pi.prompt("smaller");
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state));
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), GREETED);
});

test("switching the tool on again puts back the panel the current step has", async () => {
  const { pi, read, seen } = await panelUp();
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state));
  assert.equal(read("src/page.jsx"), GREETED);
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), DIALLED);
});

test("a file changed by hand while its panel is up: the next request takes the dials out of it as it is, with the values dialled, and keeps the change", async () => {
  const { pi, dials, read, seen, cwd } = await panelUp([looks("anything")]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  writeFileSync(join(cwd, "src/page.jsx"), DIALLED.replace(">Hello<", ">Howdy<"));
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), BAKED_40.replace(">Hello<", ">Howdy<"));
  assert.ok(!seen.lines().includes(NOT_KEPT_LINE));
});

test("a file reformatted while its panel is up: the next request bakes the moved value into it, keeps the reformatting, and leaves no dial code", async () => {
  const { pi, dials, read, cwd } = await panelUp([looks("anything")]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const reformatted = DIALLED.replace("\n  return <main", "\n\n    return <main").replace("\n}\n", "\n}\n\nexport const kept = 1;\n");
  writeFileSync(join(cwd, "src/page.jsx"), reformatted);
  await pi.prompt("anything");
  const now = read("src/page.jsx");
  assert.ok(!now.includes("useDialKit") && !now.includes("dialkit"), now);
  assert.equal(now, BAKED_40.replace("\n  return <main", "\n\n    return <main").replace("\n}\n", "\n}\n\nexport const kept = 1;\n"));
});

test("a line added by hand while a panel is up, then undo: the dials are taken out, the line is kept", async () => {
  const { pi, read, cwd } = await panelUp();
  writeFileSync(join(cwd, "src/page.jsx"), DIALLED.replace("\n}\n", "\n}\n// mine\n"));
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), OUT_32.replace("\n}\n", "\n}\n// mine\n"));
});

test("pi killed with a panel up: the next pi in the app puts the file back as the step left it, and says the values were not kept", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, cwd, read, dials } = await panelUp([], { home });
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.kill();
  assert.equal(read("src/page.jsx"), DIALLED, "a killed pi could not bake");
  const again = await project([], { home, cwd });
  assert.ok(await eventually(() => notices(again.pi.records).includes(NOT_KEPT_LINE)), JSON.stringify(notices(again.pi.records)));
  assert.equal(read("src/page.jsx"), GREETED);
  // The page that joins later is shown the line too.
  const seen = await page(again.at);
  await again.say({ type: "hello", url: `${ORIGIN}/` });
  await seen.line(NOT_KEPT_LINE);
});

test("pi killed with a panel up and a line added by hand since: the next pi takes the dials out and keeps the line", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, cwd, read } = await panelUp([], { home });
  await pi.kill();
  writeFileSync(join(cwd, "src/page.jsx"), DIALLED.replace("\n}\n", "\n}\n// mine\n"));
  const again = await project([], { home, cwd });
  assert.ok(await eventually(() => read("src/page.jsx") === OUT_32.replace("\n}\n", "\n}\n// mine\n")), read("src/page.jsx"));
  await again.pi.prompt("/undo");
});

// A panel of two dials, and the same file with the second dial's start changed by hand in its config.
const TWO = DIALLED.replace("{ size: [32, 8, 96] }", "{ size: [32, 8, 96], weight: [400, 100, 900] }").replace("{{ fontSize: d.size }}", "{{ fontSize: d.size, fontWeight: d.weight }}");
const TWO_EDITED = TWO.replace("weight: [400,", "weight: [700,");
const TWO_BAKED = GREETED.replace("<h1>", "<h1 style={{ fontSize: 40, fontWeight: 700 }}>");
async function twoUp(more = [], options = {}) {
  const made = await dialling([dialsIn("greet", GREETED, TWO), run("greet"), ...more], options);
  await made.pi.prompt("greet");
  await made.seen.until((state) => state.dials === "on" && made.read("src/page.jsx") === TWO);
  await made.dials({ "talkman:page": { size: 32, weight: 400 } });
  await made.dials({ "talkman:page": { size: 40, weight: 400 } });
  return made;
}

test("a dial's start changed by hand in its config, nothing moved: the next request bakes what the file says now", async () => {
  const { pi, dials, read, cwd } = await panelUp([looks("anything")]);
  await dials({ "talkman:page": { size: 32 } });
  writeFileSync(join(cwd, "src/page.jsx"), DIALLED.replace("[32, 8, 96]", "[48, 8, 96]"));
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), GREETED.replace("<h1>", "<h1 style={{ fontSize: 48 }}>"));
});

test("two dials, one moved and the other's start changed by hand: the next request gives each its own value", async () => {
  const { pi, read, cwd } = await twoUp([looks("anything")]);
  writeFileSync(join(cwd, "src/page.jsx"), TWO_EDITED);
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), TWO_BAKED);
});

test("two dials, one moved and the other's start changed by hand: undo takes the move back, then the change with each dial at its own value", async () => {
  const { pi, read, cwd, seen } = await twoUp();
  writeFileSync(join(cwd, "src/page.jsx"), TWO_EDITED);
  await pi.prompt("/undo");
  await seen.line("Took back: Size 40 → 32");
  assert.equal(read("src/page.jsx"), TWO_EDITED, "a move taken back writes no file");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), TWO_BAKED.replace("fontSize: 40", "fontSize: 32"));
});

test("two dials, one moved and the other's start changed by hand, then pi killed: the next pi gives each its own value", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, cwd, read } = await twoUp([], { home });
  await new Promise((done) => setTimeout(done, 300));
  await pi.kill();
  writeFileSync(join(cwd, "src/page.jsx"), TWO_EDITED);
  const again = await project([], { home, cwd });
  assert.ok(await eventually(() => read("src/page.jsx") === TWO_BAKED), read("src/page.jsx"));
  assert.ok(!notices(again.pi.records).includes(NOT_KEPT_LINE));
});

test("Talkman's call taken out by hand while its panel is up: the next request leaves the file, and nothing is said stuck", async () => {
  const { pi, read, cwd, seen } = await panelUp([looks("anything")]);
  const mine = DIALLED.replace(/  const d = .*\n/, "").replace("d.size", "50");
  writeFileSync(join(cwd, "src/page.jsx"), mine);
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), mine);
  assert.ok(!seen.lines().some((line) => line.startsWith("Some dial code")), JSON.stringify(seen.lines()));
});

test("the side agent uses the session's model, or the one /dials model names, until /dials model alone puts it back", async () => {
  const { pi, seen } = await dialling([dialsIn("greet"), run("greet"), side("smaller", [{ text: "" }]), run("smaller", "<h1>Hello</h1>", "<h1>Hi</h1>")], { models: ["scripted", "other"] });
  const sideModels = () => pi.requests().filter((request) => JSON.stringify(request.messages).includes("The designer asked")).map((request) => request.model);
  const named = await pi.prompt("/dials model standin other");
  assert.deepEqual(notices(named.records), ["The dials are made with standin/other."]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.deepEqual(sideModels(), ["other"]);
  const back = await pi.prompt("/dials model");
  assert.deepEqual(notices(back.records), ["The dials are made with the session's model."]);
  await pi.prompt("smaller");
  await seen.line(NO_EDIT);
  assert.deepEqual(sideModels(), ["other", "scripted"]);
  assert.ok(seen.told.at(-1).dials === "on", "naming a model does not switch the tool");
});

test("pi killed while a panel is being made: the file is as the step left it, and the next pi says nothing", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, cwd, read, seen } = await dialling([slowSide("greet", 1500), run("greet")], { home });
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await pi.kill();
  assert.equal(read("src/page.jsx"), GREETED);
  const again = await project([], { home, cwd });
  await new Promise((done) => setTimeout(done, 1500));
  // Whatever the killed pi left of the side agent's folder is gone once the next pi has started.
  assert.deepEqual(readdirSync(tmpdir()).filter((name) => name.startsWith(`talkman-dials-${pi.pid}-`)), []);
  const said = notices(again.pi.records);
  assert.ok(!said.some((line) => line === NOT_KEPT_LINE || line.startsWith("Some dial code") || line.startsWith("No panel")), JSON.stringify(said));
  assert.equal(read("src/page.jsx"), GREETED);
});

test("two quick switches while a panel is being made end with the tool on, and no dial code in the file", async () => {
  const { pi, say, read, seen } = await dialling([slowSide("greet", 1500), run("greet")]);
  await pi.prompt("greet");
  await seen.until((state) => state.dials === "making");
  await Promise.all([say({ type: "dials" }), say({ type: "dials" })]);
  assert.ok(await eventually(() => seen.lines().filter((one) => one === "Dials are on.").length === 2), JSON.stringify(seen.lines()));
  await new Promise((done) => setTimeout(done, 2500));
  await seen.until(() => false, 300).catch(() => {});
  assert.equal(seen.told.at(-1).dials, "on");
  assert.equal(read("src/page.jsx"), GREETED);
  assert.equal(seen.lines().filter((one) => one === "Dials are off.").length, 1);
  assert.equal(seen.lines().filter((one) => one === "Dials are on.").length, 2);
});

// A request that changes nothing gives the panel back.

test("a panel up, a dial moved, a request that changes nothing: during it the file holds the baked value; after it the panel is back with the moved value, and a later change bakes it", async () => {
  const { pi, dials, read, seen } = await panelUp([anything(), run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi")]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const texts = [];
  const asked = pi.prompt("anything");
  await seen.until((state) => state.working === true);
  const watching = setInterval(() => {
    const now = read("src/page.jsx");
    if (texts.at(-1) !== now) texts.push(now);
  }, 10);
  try {
    await asked;
  } finally {
    clearInterval(watching);
  }
  // The panel may be back before pi says the run is over: its text can only come last.
  // The panel is up until the run looks at the file, and may be back before pi says the run is over: its text can only come first or last.
  const between = texts.filter((text) => text !== "").filter((text, n, all) => !(text === DIALLED && (n === 0 || n === all.length - 1)));
  assert.deepEqual(between, [BAKED_40], "the baked value, and no dial code, from when the request looked at the file");
  const back = await seen.until((state) => state.dialSet);
  assert.deepEqual(back.dialSet, { "talkman:page": { size: 40 } });
  assert.equal(read("src/page.jsx"), DIALLED, "the panel is back");
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40_HI, "a later change bakes the moved value");
  assert.ok(!seen.lines().includes(NOT_KEPT_LINE) && !seen.lines().some((line) => line.startsWith("No panel")), JSON.stringify(seen.lines()));
});

test("a request that changes nothing, stopped midway, gives the panel back too", async () => {
  // "smaller" is matched first: what was stopped is still in what pi asks next.
  const { pi, dials, read, seen, say } = await panelUp([run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi"), anything(5000)]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const asked = pi.prompt("anything");
  await seen.until((state) => state.working === true);
  await reached(read, DIALLED);
  assert.equal(read("src/page.jsx"), BAKED_40);
  await say({ type: "stop" });
  const { records } = await asked;
  assert.equal(records.find((entry) => entry.record.type === "agent_settled").record.aborted, true);
  const back = await seen.until((state) => state.dialSet);
  assert.deepEqual(back.dialSet, { "talkman:page": { size: 40 } });
  assert.equal(read("src/page.jsx"), DIALLED);
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40_HI);
});

test("undo during a request that changes nothing stops it, takes back nothing, and the panel is back with its moved value", async () => {
  const { pi, dials, read, seen, say } = await panelUp([anything(5000)]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const asked = pi.prompt("anything");
  await seen.until((state) => state.working === true);
  await reached(read, DIALLED);
  assert.equal(read("src/page.jsx"), BAKED_40);
  await say({ type: "undo" });
  await asked;
  await seen.line("Stopped before it changed anything.");
  const back = await seen.until((state) => state.dialSet);
  assert.deepEqual(back.dialSet, { "talkman:page": { size: 40 } });
  assert.equal(read("src/page.jsx"), DIALLED);
  await pi.prompt("/dials");
  assert.equal(read("src/page.jsx"), BAKED_40);
});

const MINE = (text) => text.replace("\n}\n", "\n}\n// mine\n");

/** A panel up, a dial moved to 40, and given back by a request that changes nothing. */
async function givenBack(more = [], options = {}) {
  const made = await panelUp([anything(), ...more], options);
  await made.dials({ "talkman:page": { size: 32 } });
  await made.dials({ "talkman:page": { size: 40 } });
  await made.pi.prompt("anything");
  await made.seen.until((state) => state.dialSet);
  assert.equal(made.read("src/page.jsx"), DIALLED);
  return made;
}

test("a panel given back, then a line added by hand: the next request bakes the dialled value, keeps the line, and says nothing lost", async () => {
  const { pi, read, cwd, seen } = await givenBack([looks("again")]);
  writeFileSync(join(cwd, "src/page.jsx"), MINE(DIALLED));
  await pi.prompt("again");
  assert.equal(read("src/page.jsx"), MINE(BAKED_40));
  assert.ok(!seen.lines().includes(NOT_KEPT_LINE), JSON.stringify(seen.lines()));
});

test("a panel undo put back on after its values were baked, then a line added by hand: the next request bakes the dialled value", async () => {
  // The side agent's reply is first: its request holds "smaller" too, and must not be given the run's edit.
  const { pi, read, cwd, dials, seen } = await panelUp([side("smaller", [{ text: "" }]), run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi"), anything()]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("smaller");
  assert.equal(read("src/page.jsx"), BAKED_40_HI);
  await seen.line(NO_EDIT);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), DIALLED, "the first panel is back");
  writeFileSync(join(cwd, "src/page.jsx"), MINE(DIALLED));
  await pi.prompt("anything");
  assert.equal(read("src/page.jsx"), MINE(BAKED_40));
});

test("pi killed with a given-back panel up and a line added by hand: the next pi bakes the dialled value and keeps the line", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, read, cwd } = await givenBack([], { home });
  // The record of the panel given back is on disk before the line is added.
  await new Promise((done) => setTimeout(done, 300));
  writeFileSync(join(cwd, "src/page.jsx"), MINE(DIALLED));
  await pi.kill();
  const again = await project([], { home, cwd });
  assert.ok(await eventually(() => read("src/page.jsx") === MINE(BAKED_40)), read("src/page.jsx"));
  assert.ok(!notices(again.pi.records).includes(NOT_KEPT_LINE));
});

test("pi killed while a panel is given back: a session carried on finds plain code with the dialled value, says nothing wrong, and can undo and redo it", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const { pi, dials, read, seen, cwd } = await panelUp([anything(5000)], { home, session: true });
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  void pi.prompt("anything").catch(() => {});
  await seen.until((state) => state.working === true);
  await reached(read, DIALLED);
  assert.equal(read("src/page.jsx"), BAKED_40);
  await pi.kill();
  const again = await project([], { home, cwd, session: true, args: ["--continue"] });
  await new Promise((done) => setTimeout(done, 1000));
  assert.equal(read("src/page.jsx"), BAKED_40);
  const said = notices(again.pi.records);
  assert.ok(!said.some((line) => line === NOT_KEPT_LINE || line.startsWith("Some dial code") || line.startsWith("No panel")), JSON.stringify(said));
  await again.pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
  // The tool is on: redo puts the step forward and its panel back on, over the baked value.
  await again.pi.prompt("/redo");
  assert.equal(read("src/page.jsx"), DIALLED);
  await again.pi.prompt("/dials");
  assert.equal(read("src/page.jsx"), BAKED_40, "the dialled value was kept");
});

// Dials that stay: the panel that was up is laid over the next change with no model, and the side agent then
// makes the new panel with the earlier dials carried into it.
const RESTYLED = LAYOUT.replace("<body>", '<body className="app">');
const restyle = (words) => ({ says: words, then: [{ calls: [edit("src/layout.jsx", "<body>", '<body className="app">')] }] });
/** How many times any side agent was asked. */
const sidesAsked = (pi) => pi.requests().filter((request) => JSON.stringify(request.messages).includes("The designer asked: ")).length;
/** What the side agent was asked for `words`, as one text. */
const sideAsk = (pi, words) => JSON.stringify(pi.requests().filter((request) => JSON.stringify(request.messages).includes(`The designer asked: ${words}`)).at(-1)?.messages ?? "");

test("a change to another file: the panel that was up is back with its values before any side agent answers, and undo and redo move between the two panels", async () => {
  const { pi, dials, read, seen } = await panelUp([side("restyle", [{ wait: 1500, text: "" }]), restyle("restyle")]);
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  const before = seen.told.length;
  await pi.prompt("restyle");
  const back = await seen.until((state) => state.dialSet);
  assert.deepEqual(back.dialSet, { "talkman:page": { size: 40 } });
  assert.equal(read("src/page.jsx"), DIALLED, "the dials are in the file again");
  assert.equal(read("src/layout.jsx"), RESTYLED);
  assert.equal(seen.told.slice(before).some((state) => state.dials === undefined && "dials" in state), false);
  // The side agent for the new change adds nothing: the dials stay, and nothing is said of it.
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), DIALLED);
  assert.ok(!seen.lines().some((line) => line.startsWith("No panel") || line.startsWith("The dials are as they were")), JSON.stringify(seen.lines()));
  // Undo takes the change back, and the panel of the step before is up with its value.
  await pi.prompt("/undo");
  assert.equal(read("src/layout.jsx"), LAYOUT);
  assert.equal(read("src/page.jsx"), DIALLED);
  await pi.prompt("/redo");
  assert.equal(read("src/layout.jsx"), RESTYLED);
  assert.equal(read("src/page.jsx"), DIALLED);
  // Off: plain code with the value dialled, and no dial code.
  await pi.prompt("/dials");
  assert.equal(read("src/page.jsx"), BAKED_40);
});

// A page of several lines, so that a later change can be made beside the dials.
const TALL = 'export default function Page() {\n  return (\n    <main className="page">\n      <h1>Hello</h1>\n      <p>One</p>\n    </main>\n  );\n}\n';
const TALL_DIALLED = `import { useDialKit } from "./talkman-dials";\nexport default function Page() {\n  const d = useDialKit("Page", { size: [32, 8, 96] }, { id: "talkman:page" });\n  return (\n    <main className="page">\n      <h1 style={{ fontSize: d.size }}>Hello</h1>\n      <p>One</p>\n    </main>\n  );\n}\n`;
const TALL_40 = TALL.replace("<h1>", "<h1 style={{ fontSize: 40 }}>");
const TALL_BOTH = TALL_DIALLED.replace("{ size: [32, 8, 96] }", "{ size: [40, 8, 96], gap: [8, 0, 40] }").replace("<p>One</p>", "<p style={{ marginTop: d.gap }}>Two</p>");
/** The tool on, a page of several lines made, its panel up, and its dial moved to 40. */
async function tallUp(more = [], options = {}) {
  const made = await dialling([side("tall", [{ calls: [edit("src/page.jsx", TALL, TALL_DIALLED)] }]), { says: "tall", then: [{ calls: [edit("src/page.jsx", PAGE, TALL)] }] }, ...more], options);
  await made.pi.prompt("tall");
  await made.seen.until((state) => state.dials === "making");
  await made.seen.until((state) => state.dials === "on");
  assert.equal(made.read("src/page.jsx"), TALL_DIALLED);
  await made.dials({ "talkman:page": { size: 32 } });
  await made.dials({ "talkman:page": { size: 40 } });
  return made;
}
const retext = (words) => ({ says: words, then: [{ calls: [edit("src/page.jsx", "<p>One</p>", "<p>Two</p>")] }] });

test("a change beside the dials in their own file: the dials are laid over it, and the side agent is shown them to carry into the new panel, which takes their place", async () => {
  const { pi, dials, read, seen } = await tallUp([side("retext", [{ wait: 600, calls: [edit("src/page.jsx", TALL_40.replace("One", "Two"), TALL_BOTH)] }]), retext("retext")]);
  await pi.prompt("retext");
  await seen.until((state) => state.dialSet);
  assert.equal(read("src/page.jsx"), TALL_DIALLED.replace("One", "Two"), "the dials laid over the new change, with no model");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), TALL_BOTH, "the new panel, with the earlier dial in it");
  const ask = sideAsk(pi, "retext");
  assert.match(ask, /Dials the designer already has/);
  assert.ok(ask.includes("fontSize: d.size"), "the dials that are up are shown");
  assert.ok(ask.includes("fontSize: 40"), "the file it edits is plain, with the value dialled");
  // The earlier dial starts where it was left; a move of the new one is baked with it.
  await dials({ "talkman:page": { size: 40, gap: 8 } });
  await dials({ "talkman:page": { size: 40, gap: 16 } });
  await pi.prompt("/dials");
  assert.equal(read("src/page.jsx"), TALL_40.replace("<p>One</p>", "<p style={{ marginTop: 16 }}>Two</p>"));
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), TALL_40);
});

test("a side agent that leaves the earlier panel out of the new one is told so once", async () => {
  const only = `import { useDialKit } from "./talkman-dials";\n${TALL_40.replace("{\n  return (", '{\n  const g = useDialKit("Text", { gap: [8, 0, 40] }, { id: "talkman:text" });\n  return (').replace("<p>One</p>", "<p style={{ marginTop: g.gap }}>Two</p>")}`;
  const { pi, read, seen } = await tallUp([{ says: "your edit leaves it out", then: [{ calls: [edit("src/page.jsx", only, TALL_BOTH)] }] }, side("retext", [{ calls: [edit("src/page.jsx", TALL_40.replace("One", "Two"), only)] }]), retext("retext")]);
  await pi.prompt("retext");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), TALL_BOTH);
  assert.equal(pi.requests().filter((request) => JSON.stringify(request.messages).includes("already has the panel talkman:page, and your edit leaves it out")).length, 1);
});

test("a change on the very line a dial is read on: nothing is laid over it, and the side agent is still shown the dial to write again", async () => {
  const hi = TALL_40.replace(">Hello<", ">Hi<");
  const again = TALL_DIALLED.replace("[32, 8, 96]", "[40, 8, 96]").replace(">Hello<", ">Hi<");
  const { pi, read, seen } = await tallUp([side("rename", [{ wait: 400, calls: [edit("src/page.jsx", hi, again)] }]), { says: "rename", then: [{ calls: [edit("src/page.jsx", ">Hello<", ">Hi<")] }] }]);
  const text = await during({ pi, seen, read }, "rename");
  assert.ok(!text.includes("useDialKit"));
  assert.equal(read("src/page.jsx") === hi || read("src/page.jsx") === again, true);
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), again);
  assert.match(sideAsk(pi, "rename"), /Dials the designer already has/);
});

test("a dial moved while the new panel is made: the dials that are up stay, with the move, and that is said", async () => {
  const { pi, dials, read, seen } = await tallUp([side("retext", [{ wait: 1200, calls: [edit("src/page.jsx", TALL_40.replace("One", "Two"), TALL_BOTH)] }]), retext("retext")]);
  await pi.prompt("retext");
  await seen.until((state) => state.dials === "making");
  await dials({ "talkman:page": { size: 48 } });
  await seen.line("The dials are as they were: a dial was moved while the new ones were being made.");
  assert.equal(read("src/page.jsx"), TALL_DIALLED.replace("One", "Two"));
  await pi.prompt("/dials");
  assert.equal(read("src/page.jsx"), TALL.replace("<h1>", "<h1 style={{ fontSize: 48 }}>").replace("One", "Two"));
});

// Talking to the dials: the model passes on what is said of them, and the side agent makes them over.
const AS_SELECT = TALL_DIALLED.replace("{ size: [32, 8, 96] }", '{ size: { type: "select", options: ["32px", "40px", "48px"], default: "40px" } }');
const passOn = (words, request = words) => ({ says: words, then: [{ calls: [{ name: "dials", arguments: { request } }] }, { text: "" }] });
const aboutDials = (then) => ({ says: "About the dials themselves, the designer said: ", then });

test("something said of the dials: the model passes it on, no file is changed by the run, and the side agent makes the panel over", async () => {
  const { pi, read, seen } = await tallUp([aboutDials([{ wait: 300, calls: [edit("src/page.jsx", TALL_40, AS_SELECT)] }]), passOn("make that a select")]);
  const asked = pi.prompt("make that a select");
  await seen.until((state) => state.working === true);
  assert.equal(read("src/page.jsx"), TALL_DIALLED, "the panel stays up while the run is under way: it reaches for no file");
  await asked;
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on" && read("src/page.jsx") === AS_SELECT);
  const ask = sideAsk(pi, "make that a select");
  assert.match(ask, /No file was changed for it\./);
  assert.match(ask, /About the dials themselves, the designer said: make that a select/);
  assert.ok(ask.includes("size: [32, 8, 96]"), "the dials as they are were shown");
  // The step is the same one: one undo takes the page back to before it.
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

test("the model has the tool to pass things on to the dials only while the dials are on", async () => {
  const { pi, at } = await project([{ says: "hello", then: [{ text: "hi" }] }, { says: "again", then: [{ text: "hi" }] }, { says: "last", then: [{ text: "hi" }] }]);
  const seen = await page(at);
  const tools = (words) => (pi.requests().filter((request) => JSON.stringify(request.messages.at(-1)).includes(words)).at(-1)?.tools ?? []);
  await pi.prompt("hello");
  assert.equal(tools("hello").includes("undo"), true);
  assert.equal(tools("hello").includes("dials"), false);
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on");
  await pi.prompt("again");
  assert.equal(tools("again").includes("dials"), true);
  assert.ok(JSON.stringify(pi.requests().at(-1).messages[0]).includes("call the dials tool once"), "the model is told when to use it");
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state));
  await pi.prompt("last");
  assert.equal(tools("last").includes("dials"), false);
});

test("something said of the dials that the side agent changes nothing for: the dials stay, and that is said", async () => {
  const { pi, read, seen } = await tallUp([aboutDials([{ text: "" }]), passOn("make that a knob")]);
  await pi.prompt("make that a knob");
  await seen.line("The dials are as they were: nothing was changed in them.");
  assert.equal(read("src/page.jsx"), TALL_DIALLED);
});

test("something said of the dials before any change was made: said, and no side agent is asked", async () => {
  const { pi, seen } = await dialling([passOn("give me a slider")]);
  await pi.prompt("give me a slider");
  await seen.line("No dials: there is no change yet to make them for.");
  assert.equal(sidesAsked(pi), 0);
});

// A dial move is a step, and versions: what the page will say, through pi.

test("a dial move is a step: said from its values, undo sets the dial back, redo forward, then undo takes the change", async () => {
  const { pi, dials, read, seen } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await seen.line("Size 32 → 40");
  await pi.prompt("/undo");
  await seen.until((state) => state.line === "Took back: Size 40 → 32" && state.redo === true);
  await seen.until((state) => state.dialSet?.["talkman:page"]?.size === 32);
  assert.equal(read("src/page.jsx"), DIALLED, "a move writes no file");
  await pi.prompt("/redo");
  await seen.until((state) => state.line === "Put back: Size 32 → 40");
  await seen.until((state) => state.dialSet?.["talkman:page"]?.size === 40);
  await pi.prompt("/undo");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE, "the second undo takes back the change");
  // Each is a decision of the designer's, and written down as one.
  const decided = readFileSync(join(pi.home, "memory", "decisions.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(decided.map((one) => one.kind), ["change", "dial", "undo", "redo", "undo", "undo"]);
  assert.equal(decided[1].what, "Size 32 → 40");
  assert.equal(decided[2].what, "A dial back: Size 40 → 32");
});

test("a dial move after an undo drops what could be redone", async () => {
  const { pi, dials, seen } = await panelUp();
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 40 } });
  await pi.prompt("/undo");
  await seen.until((state) => state.redo === true);
  // The page sets what it was told: that is no move.
  await dials({ "talkman:page": { size: 32 } });
  await dials({ "talkman:page": { size: 50 } });
  await seen.until((state) => state.line === "Size 32 → 50" && !("redo" in state));
  await pi.prompt("/redo");
  await seen.line("Nothing to redo.");
});

/** A panel up for "greet", a dial moved to 40, and a second version made with "+". */
async function twoVersions(more = []) {
  const made = await panelUp([dialsIn("smaller", BAKED_40_HI, DIALLED_HI), run("smaller", "fontSize: 40 }}>Hello", "fontSize: 40 }}>Hi"), ...more]);
  await made.dials({ "talkman:page": { size: 32 } });
  await made.dials({ "talkman:page": { size: 40 } });
  await made.seen.until((state) => state.version === 1 && state.versions?.length === 1);
  await made.say({ type: "version", name: "V2" });
  await made.seen.until((state) => state.version === 2 && JSON.stringify(state.versions) === JSON.stringify([{ id: 1, name: "V1" }, { id: 2, name: "V2" }]));
  assert.equal(made.read("src/page.jsx"), DIALLED, "+ writes nothing");
  return made;
}

test("+ then a request, then the first version again, then undo there: each version's files, dials and line", async () => {
  const { pi, read, seen, say } = await twoVersions();
  await pi.prompt("smaller");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  assert.equal(read("src/page.jsx"), DIALLED_HI);
  await say({ type: "select", id: 1 });
  await seen.until((state) => state.version === 1 && state.line === "Went to V1: src/page.jsx." && state.dialSet?.["talkman:page"]?.size === 40);
  assert.equal(read("src/page.jsx"), DIALLED, "the first version's panel, as it was left");
  await pi.prompt("/undo");
  await seen.until((state) => state.line === "Took back: Size 40 → 32");
  await say({ type: "select", id: 2 });
  await seen.until((state) => state.version === 2);
  assert.equal(read("src/page.jsx"), DIALLED_HI, "the second version as it was left");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), DIALLED, "its undo takes back its own request, and its dials as it started are up");
  await seen.until((state) => state.dialSet?.["talkman:page"]?.size === 40);
  await pi.prompt("/undo");
  await seen.line("Nothing to undo.");
  assert.equal(read("src/page.jsx"), DIALLED);
});

test("reset in the second version goes back to where it started, with its dials", async () => {
  const { pi, read, seen } = await twoVersions();
  await pi.prompt("smaller");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  await pi.prompt("/reset");
  assert.equal(read("src/page.jsx"), DIALLED, "the files as it started, and its dials put on");
  await seen.until((state) => state.dialSet?.["talkman:page"]?.size === 40);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), DIALLED_HI);
});

test("a version removed, and renamed: the one before it is selected, and the names told", async () => {
  const { read, seen, say } = await twoVersions();
  await say({ type: "rename", id: 2, name: "Bigger" });
  await seen.until((state) => state.versions?.[1]?.name === "Bigger");
  await say({ type: "remove", id: 1 });
  await seen.line("The first version cannot be removed.");
  await say({ type: "remove", id: 2 });
  await seen.until((state) => state.version === 1 && state.versions?.length === 1);
  assert.equal(read("src/page.jsx"), DIALLED);
});

test("versions are told only while the dials are on, and are there again when they are", async () => {
  const { pi, seen } = await twoVersions();
  await pi.prompt("/dials");
  await seen.until((state) => !("dials" in state) && !("versions" in state) && !("version" in state));
  await pi.prompt("/dials");
  await seen.until((state) => state.dials === "on" && state.version === 2 && state.versions?.length === 2);
});

test("the handoff: what was asked along the versions, the files from the very first state, and the dials in effect", async () => {
  const { pi, at, seen, dials } = await twoVersions();
  await pi.prompt("smaller");
  await seen.until((state) => state.dials === "making");
  await seen.until((state) => state.dials === "on");
  // The new panel appears on the page, which tells where it starts.
  await dials({ "talkman:page": { size: 40 } });
  const answer = await fetch(`${at}/handoff`, { headers: { Origin: ORIGIN } });
  assert.equal(answer.status, 200);
  const text = await answer.text();
  assert.ok(text.startsWith(`Talkman's handoff for version "V2".`), text);
  assert.ok(text.includes(`  In "V1":\n    1. "greet"\n  In "V2" (this version):\n    2. "smaller"`), text);
  assert.ok(text.includes("  src/page.jsx:\n"), text);
  assert.ok(text.includes(`- export default function Page() {`) || text.includes(`-   return <main className="page"><h1>Welcome</h1></main>;`), text);
  assert.ok(text.includes(`+   return <main className="page"><h1 style={{ fontSize: 40 }}>Hi</h1></main>;`), text);
  assert.ok(!text.includes("useDialKit"), "the dials are baked into the file part");
  assert.ok(text.endsWith(`  Page (talkman:page), for "smaller":\n    size: 40\n`), text);
});

test("+ said while a request runs is done once it is over: the change stays with the version it was asked in", async () => {
  const made = await panelUp([dialsIn("smaller", HI, DIALLED_HI_ONLY), { says: "smaller", then: [{ wait: 1200, calls: [edit("src/page.jsx", "<h1>Hello</h1>", "<h1>Hi</h1>")] }] }]);
  const asked = made.pi.prompt("smaller");
  await made.seen.until((state) => state.working === true);
  await made.say({ type: "version" });
  await asked;
  // It waits for the panel being made for the change, too: the new version starts with it.
  await made.seen.until((state) => state.version === 2 && state.versions?.length === 2);
  assert.equal(made.read("src/page.jsx"), DIALLED_HI_ONLY);
  await made.pi.prompt("/undo");
  await made.seen.line("Nothing to undo.");
  await made.say({ type: "select", id: 1 });
  await made.seen.until((state) => state.version === 1);
  await made.pi.prompt("/undo");
  assert.equal(made.read("src/page.jsx"), DIALLED, "the first version's undo takes the change back");
});

test("versions are kept with the session: a session carried on has the same versions, names and selection", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-dials-home-"));
  open.push(async () => rmSync(home, { recursive: true, force: true }));
  const first = await panelUp([], { home, session: true });
  await first.say({ type: "version", name: "Bolder" });
  await first.seen.until((state) => state.version === 2);
  await first.say({ type: "rename", id: 1, name: "Start" });
  await first.seen.until((state) => state.versions?.[0]?.name === "Start");
  await first.pi.stop();
  const again = await project([], { home, session: true, cwd: first.cwd, args: ["--continue"] });
  const later = await page(again.at);
  await later.until((state) => state.dials === "on" && state.version === 2 && JSON.stringify(state.versions) === JSON.stringify([{ id: 1, name: "Start" }, { id: 2, name: "Bolder" }]));
});
