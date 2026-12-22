// The script the page brings in, on a page reached at one address that is not this machine's: the app and the
// channel both behind it, the channel under a path of its own. That is how a page looks when the app and pi run
// on another machine and the browser reaches them through one link. Run in a real browser, with no pi and no model.
// It needs Playwright with a browser, which this folder does not bring; where there is none, it is skipped.
import assert from "node:assert/strict";
import { createServer, request as ask } from "node:http";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";
import { Channel } from "../page.ts";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const skip = chromium ? false : "Playwright is not installed";

/** A name for this machine that is not one of its own: the browser is told it is here. */
const NAME = "far.test";
const PATH = "/__talkman";

let browser;
let channel;
let port;
let front;
const heard = [];
/** Every address the channel was asked for through the one address. */
const passed = [];

before(async () => {
  if (skip) return;
  channel = new Channel({ heard: (said) => heard.push(said), pages: () => {} });
  port = await channel.open(0);
  // The one address: the app's page, with what says where its Talkman is, and the channel under its path,
  // asked as this machine's own page would ask it.
  front = createServer((request, response) => {
    if (request.url.startsWith(`${PATH}/`)) {
      const path = request.url.slice(PATH.length);
      passed.push(path);
      // A browser gives no origin for what it asks of its own page's address: it is given here, so the channel
      // knows a page asks, and which.
      const headers = { ...request.headers, host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${front.address().port}` };
      const onward = ask({ host: "127.0.0.1", port, path, method: request.method, headers }, (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
      });
      onward.on("error", () => response.destroy());
      return void request.pipe(onward);
    }
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end(`<!doctype html><html><head><script>window.__talkmanDoor=location.origin+"${PATH}";window.__talkmanOneAddress=true</script><script src="${PATH}/talkman.js" async></script></head><body><h1>Welcome</h1></body></html>`);
  });
  await new Promise((done) => front.listen(0, "127.0.0.1", done));
  browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1`] });
});

after(async () => {
  await browser?.close();
  channel?.close();
  front?.close();
});

test("a page at one address that is not this machine's finds its pi under that address, listens to it and speaks to it there", { skip }, async () => {
  const page = await browser.newPage();
  const page404 = [];
  page.on("response", (response) => {
    if (response.status() >= 400) page404.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(`http://${NAME}:${front.address().port}/`);
  await page.waitForFunction(() => window.__talkman?.state, null, { timeout: 5000 });
  // What pi tells reaches the page.
  channel.tell({ working: true, file: "src/page.jsx", line: null, at: null });
  await page.waitForFunction(() => window.__talkman.state.working === true, null, { timeout: 5000 });
  // What the page says reaches pi, and the line typed into the panel does too.
  assert.ok(await page.evaluate(() => window.__talkman.say("ask", { text: "make it blue" })));
  const until = Date.now() + 5000;
  while (!heard.some((said) => said.type === "hello") && Date.now() < until) await new Promise((done) => setTimeout(done, 25));
  assert.ok(heard.some((said) => said.type === "hello"));
  assert.ok(heard.some((said) => said.type === "ask" && said.text === "make it blue"));
  // Everything went through the one address: the script, which pi, the listening, what was said, the library.
  for (const path of ["/talkman.js", "/mine", "/events", "/say", "/source.js"]) assert.ok(passed.includes(path), `${path} was not asked through the one address: ${passed.join(" ")}`);
  assert.deepEqual(page404, []);
  await page.close();
});
