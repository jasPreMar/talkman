// Which pi is an app's own: the record each pi in the mode keeps, and how a folder is matched to one.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { all, folderOf, nearest, portOf, remove, write } from "../running.ts";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-running-")));
  made.push(dir);
  return dir;
}
const one = (cwd: string, port: number, started = 1, pid = process.pid) => ({ pid, cwd, port, started });

test("a pi's record is kept in the folder, read back, and taken away", () => {
  const dir = join(folder(), "not", "yet", "made");
  write(dir, one("/work/app", 4000));
  assert.deepEqual(all(dir), [one("/work/app", 4000)]);
  remove(dir, process.pid);
  assert.deepEqual(all(dir), []);
});

test("the record of a pi that is gone is ignored, and cleared away", async () => {
  const dir = folder();
  const gone = spawn(process.execPath, ["-e", ""]);
  await new Promise((done) => gone.on("exit", done));
  write(dir, one("/work/app", 4000, 1, gone.pid));
  write(dir, one("/work/other", 4001));
  assert.deepEqual(all(dir), [one("/work/other", 4001)]);
  assert.deepEqual(readdirSync(dir), [`${process.pid}.json`]);
});

test("what is in the folder and is no record is passed over", () => {
  const dir = folder();
  writeFileSync(join(dir, `${process.pid}.json`), "not json");
  writeFileSync(join(dir, "hears"), String(process.pid));
  assert.deepEqual(all(dir), []);
  assert.deepEqual(all(join(dir, "nothing-here")), []);
});

test("an app's pi is the one started in its folder", () => {
  const pis = [one("/work/app", 4000), one("/work/other", 4001)];
  assert.equal(nearest("/work/app", pis)?.port, 4000);
  assert.equal(nearest("/work/other", pis)?.port, 4001);
  assert.equal(nearest("/work/third", pis), null);
  assert.equal(nearest("/work/app-two", pis), null);
});

test("a server started inside the pi's folder, or the pi inside the server's, is still the same app: the nearest wins", () => {
  const pis = [one("/work/repo", 4000), one("/work/repo/apps/site", 4001), one("/work/else", 4002)];
  assert.equal(nearest("/work/repo/apps/site/app", pis)?.port, 4001);
  assert.equal(nearest("/work/repo/apps", pis)?.port, 4000);
  assert.equal(nearest("/work/repo/packages/ui", pis)?.port, 4000);
  assert.equal(nearest("/work", [one("/work/repo/apps/site", 4001), one("/work/else/deep/down", 4002)])?.port, 4001);
  // The root of the disk holds everything and is no one's app.
  assert.equal(nearest("/", pis), null);
  assert.equal(nearest("/work/app", [one("/", 4000)]), null);
});

test("of two pis as near, the one started later is the app's", () => {
  assert.equal(nearest("/work/app", [one("/work/app", 4000, 5), one("/work/app", 4001, 9)])?.port, 4001);
});

test("the port of a page is read from its address", () => {
  assert.equal(portOf("http://localhost:6014"), 6014);
  assert.equal(portOf("http://localhost"), 80);
  assert.equal(portOf("https://localhost"), 443);
  assert.equal(portOf("nothing"), null);
});

test("the folder a program listening on a port was started in is found, and none for a port no one listens on", async () => {
  const dir = folder();
  const free = await new Promise<number>((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
  const server = spawn(process.execPath, ["-e", `require("node:http").createServer().listen(${free}, "127.0.0.1", () => console.log("up"))`], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] });
  try {
    await new Promise((done) => server.stdout.once("data", done));
    assert.equal(await folderOf(free), dir);
  } finally {
    server.kill();
    await new Promise((done) => server.on("exit", done));
  }
  assert.equal(await folderOf(free), null);
});

test("so is the folder of a program whose name has a bracket that is not closed, as a development server's may be cut short", async () => {
  const dir = folder();
  // Linux keeps the first 15 letters of a program's name: this one is kept as "a-server (v12.3", which some lsof cannot read past.
  const server = spawn(process.execPath, ["-e", `process.title = "a-server (v12.3.4)"; const one = require("node:http").createServer().listen(0, "127.0.0.1", () => console.log(one.address().port))`], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const port = Number(await new Promise((done) => server.stdout.once("data", done)));
    assert.equal(await folderOf(port), dir);
  } finally {
    server.kill();
    await new Promise((done) => server.on("exit", done));
  }
});
