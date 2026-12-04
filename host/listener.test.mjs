import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { folderListeningOn } from "./listener.mjs";
import { freePort } from "./runner.mjs";

/** A process listening on a spare port, started in `cwd`. Resolves with its port and a way to stop it. */
async function listenerIn(cwd) {
  const child = spawn(
    process.execPath,
    ["-e", "const s=require('node:http').createServer(()=>{}).listen(0,'127.0.0.1',()=>console.log(s.address().port))"],
    { cwd, stdio: ["ignore", "pipe", "inherit"] },
  );
  const port = await new Promise((resolve) => child.stdout.once("data", (data) => resolve(Number(String(data).trim()))));
  return { port, stop: () => new Promise((resolve) => (child.once("exit", resolve), child.kill("SIGTERM"))) };
}

test("folder of a listening child", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pablo-listener-"));
  const { port, stop } = await listenerIn(tmp);
  t.after(stop);
  assert.equal(await folderListeningOn(port), fs.realpathSync(tmp));
});

test("null for a free port", async () => {
  assert.equal(await folderListeningOn(await freePort()), null);
});
