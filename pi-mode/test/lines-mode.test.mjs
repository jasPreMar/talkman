// Editing by line, run through pi itself with the scripted stand-in. It is switched on with TALKMAN_EDIT=lines.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";

const PAGE = 'import { Button } from "./button";\n\nexport default function Page() {\n  return <main><h1>Welcome</h1><Button /></main>;\n}\n';
const BUTTON = 'export function Button() {\n  return <button className="plain">Start</button>;\n}\n';
const HELLO = "  return <main><h1>Hello</h1><Button /></main>;";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  delete process.env.TALKMAN_EDIT;
  delete process.env.TALKMAN_PAGE_PORT;
});

async function project(script, { lines = true, ...options } = {}) {
  if (lines) process.env.TALKMAN_EDIT = "lines";
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-lines-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  writeFileSync(join(cwd, "src/button.jsx"), BUTTON);
  const pi = await start({ cwd, script, ...options });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  return { cwd, pi, read: (path) => readFileSync(join(cwd, path), "utf8"), write: (path, text) => writeFileSync(join(cwd, path), text) };
}

const look = (path) => ({ calls: [{ name: "read", arguments: { path } }] });
const change = (path, ...edits) => ({ calls: [{ name: "edit", arguments: { path, edits } }] });
const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));
const shownOf = (request) => request.messages.filter((message) => message.role === "tool").map(wordsOf);
const systemOf = (request) => request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");

test("a read in the mode shows numbered lines, and an edit of a line by number is made", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [look("src/page.jsx"), change("src/page.jsx", { from: 4, to: 4, text: HELLO }), { text: "" }] }]);
  await pi.prompt("/talkman");
  const run = await pi.prompt("say hello");
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"));
  const [looked, edited] = shownOf(pi.requests().at(-1)).slice(-1).concat(shownOf(pi.requests()[1]));
  assert.match(shownOf(pi.requests()[1])[0], /^1│import \{ Button \}/, "the read is numbered");
  assert.match(shownOf(pi.requests()[1])[0], /\n4│  return <main><h1>Welcome/);
  assert.equal(pi.requests().length, 2, "the run ends at its edit: a look, then the edit, and the model is not asked again");
  assert.match(notices(run.records).join("\n"), /Changed src\/page\.jsx/);
  void looked, edited;
});

test("after an edit by line, the model is shown the file as it now is, numbered", async () => {
  const { pi } = await project([
    { says: "say hello", then: [look("src/page.jsx"), change("src/page.jsx", { from: 4, to: 4, text: HELLO })] },
    { says: "and again", then: [change("src/page.jsx", { from: 2, to: 1, text: "// greeting" })] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("and again");
  const shown = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(shown, /4│  return <main><h1>Hello<\/h1>/, `the file after the first edit, numbered: ${shown}`);
});

test("two edits in one reply both count lines as last shown", async () => {
  const { pi, read } = await project([{ says: "both", then: [look("src/page.jsx"), change("src/page.jsx", { from: 1, to: 1, text: 'import { Button } from "./button";\nimport "./x.css";' }, { from: 4, to: 4, text: HELLO })] }]);
  await pi.prompt("/talkman");
  await pi.prompt("both");
  assert.equal(read("src/page.jsx"), 'import { Button } from "./button";\nimport "./x.css";\n\nexport default function Page() {\n' + HELLO + "\n}\n");
});

test("a file changed on disk since it was shown: the edit is refused, the file is shown, and the model tries again", async () => {
  const { pi, read, write } = await project([
    { says: "look", then: [look("src/page.jsx"), { text: "" }] },
    { says: "say hello", then: [change("src/page.jsx", { from: 4, to: 4, text: HELLO }), change("src/page.jsx", { from: 5, to: 5, text: HELLO }), { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("look");
  write("src/page.jsx", "// a note\n" + PAGE);
  await pi.prompt("say hello");
  const refused = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(refused, /changed since you were last shown it/);
  assert.match(refused, /1│\/\/ a note\n2│import/, "and is shown the file as it is, numbered");
  assert.equal(read("src/page.jsx"), "// a note\n" + PAGE.replace("Welcome", "Hello"), "the second try, by the new numbers, is made; the first changed nothing");
});

test("an edit to a file the model was never shown is refused in the same way", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [change("src/page.jsx", { from: 4, to: 4, text: HELLO }), change("src/page.jsx", { from: 4, to: 4, text: HELLO }), { text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.match(shownOf(pi.requests()[1]).at(-1), /have not been shown/);
  assert.match(shownOf(pi.requests()[1]).at(-1), /4│  return <main><h1>Welcome/);
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"));
});

test("overlapping edits are refused, and nothing is changed", async () => {
  const { pi, read } = await project([{ says: "clash", then: [look("src/page.jsx"), change("src/page.jsx", { from: 3, to: 4, text: "a" }, { from: 4, to: 5, text: "b" }), { text: "" }] }]);
  await pi.prompt("/talkman");
  const run = await pi.prompt("clash");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.match(shownOf(pi.requests().at(-1)).at(-1), /overlap/);
  assert.match(notices(run.records).join("\n"), /could not/i);
});

test("write makes a new file, and is refused for a file that exists", async () => {
  const { pi, read, cwd } = await project([
    { says: "new one", then: [{ write: { path: "src/card.jsx", content: "export const Card = () => null;\n" } }] },
    { says: "rewrite", then: [{ write: { path: "src/page.jsx", content: "gone\n" } }, change("src/page.jsx", { from: 4, to: 4, text: HELLO }), { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("new one");
  assert.ok(existsSync(join(cwd, "src/card.jsx")));
  await pi.prompt("rewrite");
  const refused = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(refused, /already exists/);
  assert.match(refused, /4│  return <main><h1>Welcome/, "and is shown the file, so the edit needs no read");
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"), "the edit that followed, by the numbers shown with the refusal, is made");
});

test("a file the model wrote can be edited by line without a read", async () => {
  const { pi, read } = await project([
    { says: "new one", then: [{ write: { path: "src/card.jsx", content: "a\nb\nc\n" } }] },
    { says: "change it", then: [change("src/card.jsx", { from: 2, to: 2, text: "B" })] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("new one");
  await pi.prompt("change it");
  assert.equal(read("src/card.jsx"), "a\nB\nc\n");
});

test("one thing asked is still one undo step", async () => {
  const { pi, read } = await project([{ says: "both", then: [{ calls: [{ name: "read", arguments: { path: "src/page.jsx" } }, { name: "read", arguments: { path: "src/button.jsx" } }] }, { calls: [{ name: "edit", arguments: { path: "src/page.jsx", edits: [{ from: 4, to: 4, text: HELLO }] } }, { name: "edit", arguments: { path: "src/button.jsx", edits: [{ from: 2, to: 2, text: '  return <button className="plain">Begin</button>;' }] } }] }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("both");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
});

test("the role and the tool tell the model to edit by line, and write only new files", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("hello");
  const system = systemOf(pi.requests()[0]);
  assert.match(system, /by the numbers of its lines/);
  assert.match(system, /write tool only makes a new file/);
  assert.doesNotMatch(system, /oldText/, "nothing of pi's own edit tool is left in what the model is told");
});

test("with the mode off, read, edit and write are pi's own", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [look("src/page.jsx"), { calls: [{ name: "edit", arguments: { path: "src/page.jsx", edits: [{ oldText: "Welcome", newText: "Hello" }] } }] }, { write: { path: "src/button.jsx", content: "x\n" } }, { text: "" }] }]);
  await pi.prompt("say hello");
  assert.doesNotMatch(shownOf(pi.requests()[1])[0], /1│/);
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"));
  assert.equal(read("src/button.jsx"), "x\n");
});

test("switched off again, the tools are pi's own again", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ calls: [{ name: "edit", arguments: { path: "src/page.jsx", edits: [{ oldText: "Welcome", newText: "Hello" }] } }] }, { text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"));
});

test("without TALKMAN_EDIT=lines, the mode edits by text as before", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }] }], { lines: false });
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.equal(read("src/page.jsx"), PAGE.replace("Welcome", "Hello"));
});

test("a page is told the lines an edit names while it is still being typed, and the lines that changed once it is made", async () => {
  const port = await freePort();
  process.env.TALKMAN_PAGE_PORT = String(port);
  const { pi, cwd, read } = await project(
    [
      { says: "look", then: [look("src/page.jsx"), { text: "" }] },
      { says: "greet", then: [change("src/page.jsx", { from: 3, to: 4, text: "export default function Page() {\n" + HELLO + "\n  // more" })] },
    ],
    { typing: 40 },
  );
  await pi.prompt("/talkman");
  await pi.prompt("look");
  const page = await listen(`http://127.0.0.1:${port}/events`, "http://localhost:3400");
  await page.next();
  const run = pi.prompt("greet");
  let told;
  do told = await page.next();
  while (!told.at);
  assert.deepEqual(told.at, { path: join(cwd, "src/page.jsx"), lines: [[3, 4]], written: false }, "by the numbers, before the text has arrived");
  assert.equal(read("src/page.jsx"), PAGE);
  do told = await page.next();
  while (!told.at?.written);
  assert.deepEqual(told.at, { path: join(cwd, "src/page.jsx"), lines: [[4, 5]], written: true });
  await run;
  page.close();
});
