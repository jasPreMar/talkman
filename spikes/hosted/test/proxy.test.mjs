// The one address, against a small app and a small channel of its own: no pi, no browser. Run: node --test (in spikes/hosted)
import assert from "node:assert/strict";
import { createServer, request as ask } from "node:http";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { startProxy } from "../proxy.mjs";

const TAG = `<script>window.__talkmanDoor=location.origin+"/__talkman";window.__talkmanOneAddress=true</script><script src="/__talkman/talkman.js" async></script>`;
const PAGE = `<!doctype html><html lang="en"><head><title>Home</title></head><body><h1>Welcome</h1><p>&lt;head&gt; in words</p></body></html>`;
/** Pages with the tag for a local pi, or what looks like it, and what each comes out as, besides the toolbar put in. */
const LOCAL_PAGES = [
  ['<script src="http://127.0.0.1:3418/talkman.js" async></script>', '<script type="text/plain" src="http://127.0.0.1:3418/talkman.js" async></script>'],
  ['<script src="http://localhost:3418/talkman.js" async=""></script>', '<script type="text/plain" src="http://localhost:3418/talkman.js" async=""></script>'],
  ['<script async src="http://127.0.0.1:3418/pablo.js"></script>', '<script type="text/plain" async src="http://127.0.0.1:3418/pablo.js"></script>'],
  ["<script defer src='http://localhost:3999/pablo.js'>\n</script>", "<script type=\"text/plain\" defer src='http://localhost:3999/pablo.js'>\n</script>"],
  // Any other script stays, one of this machine's among them, and so do words that only speak of the tag.
  ['<script src="http://127.0.0.1:3418/other.js" async></script>'],
  ['<script src="/talkman.js"></script>'],
  ['<script>x("<script src=\\"http://127.0.0.1:3418/talkman.js\\">")</script>'],
  ['<p>&lt;script src="http://127.0.0.1:3418/talkman.js"&gt;</p>'],
].map(([tag, out = tag]) => {
  const page = (one) => `<!doctype html><html><head><meta charset="utf-8">${one}<title>Café — home</title></head><body>${one}<p>1 < 2</p><script>go()</script></body></html>`;
  return { tag, from: page(tag), to: page(out) };
});
/** Bytes that are no page, with what looks like a head in them. */
const BYTES = Buffer.concat([Buffer.from("<head>"), Buffer.from([0, 1, 2, 255, 254, 0x3c]), Buffer.from("<head>")]);

let app;
let pi;
let proxy;
let locked;
/** What the app and the channel were last asked with, by path. */
const seen = new Map();
/** The streamed page waits for this before it ends. */
let goOn;

const listen = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));

before(async () => {
  app = createServer(async (request, response) => {
    seen.set(request.url, { headers: request.headers });
    if (request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Length": Buffer.byteLength(PAGE), ETag: '"one"' });
      return response.end(PAGE);
    }
    if (request.url === "/streamed") {
      // A page sent in pieces, as a framework streams one: the head's tag split across two, and the rest held back.
      response.writeHead(200, { "Content-Type": "text/html" });
      response.write("<!doctype html><html><he");
      await new Promise((done) => setTimeout(done, 50));
      response.write(`ad data-x="1"><meta charset="utf-8">`);
      await new Promise((done) => (goOn = done));
      return response.end("</head><body>Later</body></html>");
    }
    if (request.url.startsWith("/local")) {
      // A page whose own layout has the toolbar's tag for a pi on the browser's machine, sent whole or a few letters at a time.
      const page = LOCAL_PAGES[Number(new URL(request.url, "http://here").searchParams.get("n"))].from;
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      if (request.url.startsWith("/local-pieces")) {
        for (const part of page.match(/[^]{1,7}/gu)) {
          response.write(part);
          await new Promise((done) => setImmediate(done));
        }
        return response.end();
      }
      return response.end(page);
    }
    if (request.url === "/packed") {
      const packed = /gzip/.test(request.headers["accept-encoding"] ?? "");
      response.writeHead(200, { "Content-Type": "text/html", ...(packed ? { "Content-Encoding": "gzip" } : {}) });
      return response.end(packed ? gzipSync(PAGE) : PAGE);
    }
    if (request.url === "/bytes") {
      response.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": BYTES.length });
      return response.end(BYTES);
    }
    if (request.url === "/moved") {
      response.writeHead(307, { Location: `http://localhost:${app.address().port}/` });
      return response.end();
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(request.headers));
  });
  // A server that takes an upgrade and says back whatever it is sent, as a development server's hot reload is kept open.
  app.on("upgrade", (request, socket) => {
    seen.set(`upgrade ${request.url}`, { headers: request.headers });
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: echo\r\nConnection: Upgrade\r\n\r\n");
    socket.pipe(socket);
  });
  pi = createServer(async (request, response) => {
    seen.set(`pi ${request.method} ${request.url}`, { headers: request.headers });
    if (request.url === "/events") {
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
      // Held open: only what is sent now is seen.
      return response.write(`data: {"working":false}\n\n`);
    }
    if (request.method === "POST") {
      let length = 0;
      for await (const part of request) length += part.length;
      response.writeHead(200, { "Content-Type": "application/json" });
      return response.end(JSON.stringify({ length }));
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ port: 1 }));
  });
  const appPort = await listen(app);
  const piPort = await listen(pi);
  proxy = await startProxy({ port: 0, host: "127.0.0.1", app: appPort, pi: piPort });
  locked = await startProxy({ port: 0, host: "127.0.0.1", app: appPort, pi: () => piPort, key: "s3cret" });
});

after(() => {
  goOn?.();
  for (const server of [app, pi]) server?.closeAllConnections();
  for (const server of [app, pi]) server?.close();
  proxy?.close();
  locked?.close();
});

/** Asks the one address, as a browser at another name would, and gives the answer with its body as bytes. */
function get(path, headers = {}, { to = proxy, method = "GET", body } = {}) {
  return new Promise((done, fail) => {
    const one = ask({ host: "127.0.0.1", port: to.port, path, method, headers: { host: "preview.test", ...headers } }, async (response) => {
      const parts = [];
      for await (const part of response) parts.push(part);
      done({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) });
    });
    one.on("error", fail);
    one.end(body);
  });
}

const PAGE_ASKED = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };

test("a page has the toolbar put in right after its head's tag, and its length is no longer said", async () => {
  const got = await get("/", PAGE_ASKED);
  assert.equal(got.status, 200);
  assert.equal(got.body.toString(), PAGE.replace("<head>", `<head>${TAG}`));
  assert.equal(got.headers["content-length"], undefined);
  // Asked again, it is not just the page the browser kept from before: that had no toolbar.
  assert.equal(seen.get("/").headers["if-none-match"], undefined);
});

test("a page sent in pieces has it put in once its head's tag has come, without waiting for the rest", { timeout: 3000 }, async () => {
  const got = await new Promise((done, fail) => {
    const one = ask({ host: "127.0.0.1", port: proxy.port, path: "/streamed", headers: { host: "preview.test", ...PAGE_ASKED } }, (response) => {
      let text = "";
      response.on("data", (part) => {
        text += part;
        // What came so far reaches the browser while the app still holds the rest.
        if (text.includes(TAG)) goOn();
      });
      response.on("end", () => done(text));
    });
    one.on("error", fail);
    one.end();
  });
  assert.equal(got, `<!doctype html><html><head data-x="1">${TAG}<meta charset="utf-8"></head><body>Later</body></html>`);
});

test("a page's own tag for a pi on the browser's machine is made to do nothing, whole or in pieces, and nothing else is touched", async () => {
  for (const [n, { tag, to }] of LOCAL_PAGES.entries()) {
    for (const path of ["/local", "/local-pieces"]) {
      const got = await get(`${path}?n=${n}`, PAGE_ASKED);
      assert.equal(got.body.toString(), to.replace("<head>", `<head>${TAG}`), `${path}: ${tag}`);
    }
  }
});

test("a page that ends in the middle of what may be the tag is sent on whole", async () => {
  LOCAL_PAGES.push({ from: '<html><head></head><body>cut <script src="http://127.0.0.1:3418/talk' });
  const got = await get(`/local?n=${LOCAL_PAGES.length - 1}`, PAGE_ASKED);
  assert.equal(got.body.toString(), LOCAL_PAGES.at(-1).from.replace("<head>", `<head>${TAG}`));
});

test("a browser that takes packed pages is sent this one unpacked, with the toolbar in", async () => {
  const got = await get("/packed", { ...PAGE_ASKED, "accept-encoding": "gzip, deflate, br" });
  assert.equal(seen.get("/packed").headers["accept-encoding"], "identity");
  assert.equal(got.headers["content-encoding"], undefined);
  assert.ok(got.body.toString().includes(`<head>${TAG}<title>`));
});

test("what is not a page passes as it was, byte for byte", async () => {
  const got = await get("/bytes", { "accept-encoding": "gzip" });
  assert.deepEqual(got.body, BYTES);
  assert.equal(got.headers["content-length"], String(BYTES.length));
  assert.equal(seen.get("/bytes").headers["accept-encoding"], "gzip");
});

// A development server lets in this machine's pages by the name "localhost" (Next.js lets no other in to its own addresses without being told).
test("the app is asked as this machine's own page would ask it", async () => {
  const got = await get("/headers", { origin: "https://preview.test", referer: "https://preview.test/a?b=1" });
  const headers = JSON.parse(got.body);
  assert.equal(headers.host, `localhost:${app.address().port}`);
  assert.equal(headers.origin, `http://localhost:${app.address().port}`);
  assert.equal(headers.referer, `http://localhost:${app.address().port}/a?b=1`);
});

test("where the app sends the browser on to its own address, it is sent on to the same place here", async () => {
  const got = await get("/moved");
  assert.equal(got.status, 307);
  assert.equal(got.headers.location, "/");
});

test("Talkman's own addresses reach pi's channel, as asked by a page of the app on this machine", async () => {
  const got = await get("/__talkman/mine");
  assert.equal(got.status, 200);
  const headers = seen.get("pi GET /mine").headers;
  assert.equal(headers.host, `127.0.0.1:${pi.address().port}`);
  // A browser gives no origin when it asks its own page's address: the app's is given, so the channel knows which app's page asks.
  assert.equal(headers.origin, `http://localhost:${app.address().port}`);
});

test("what pi tells reaches the page at once, with the line kept open", async () => {
  const first = await new Promise((done, fail) => {
    const one = ask({ host: "127.0.0.1", port: proxy.port, path: "/__talkman/events", headers: { host: "preview.test", accept: "text/event-stream" } }, (response) => {
      response.once("data", (part) => {
        done({ text: String(part), type: response.headers["content-type"] });
        one.destroy();
      });
    });
    one.on("error", (error) => (error.code === "ECONNRESET" ? null : fail(error)));
    setTimeout(() => fail(new Error("Nothing came through in a second.")), 1000);
    one.end();
  });
  assert.equal(first.type, "text/event-stream");
  assert.equal(first.text, `data: {"working":false}\n\n`);
});

test("a drawing of eight megabytes reaches pi whole", async () => {
  const body = Buffer.alloc(8_000_000, 97);
  const got = await get("/__talkman/draw", { "content-type": "text/plain" }, { method: "POST", body });
  assert.equal(got.status, 200);
  assert.deepEqual(JSON.parse(got.body), { length: 8_000_000 });
});

/** Asks for an upgrade, says "ping" on it, and gives what came back, or the refusal. */
function upgrade(path, headers = {}, to = proxy) {
  return new Promise((done, fail) => {
    const one = ask({ host: "127.0.0.1", port: to.port, path, headers: { host: "preview.test", connection: "Upgrade", upgrade: "websocket", origin: "http://preview.test", ...headers } });
    one.on("upgrade", (response, socket) => {
      socket.write("ping");
      socket.once("data", (part) => {
        socket.destroy();
        done({ status: response.statusCode, said: String(part) });
      });
    });
    one.on("response", (response) => done({ status: response.statusCode }));
    one.on("error", fail);
    one.end();
  });
}

test("the app's hot reload is kept open through the one address, asked as this machine's page would", async () => {
  const got = await upgrade("/_next/webpack-hmr?id=1");
  assert.deepEqual(got, { status: 101, said: "ping" });
  const headers = seen.get("upgrade /_next/webpack-hmr?id=1").headers;
  assert.equal(headers.host, `localhost:${app.address().port}`);
  assert.equal(headers.origin, `http://localhost:${app.address().port}`);
});

test("with a key, nothing is answered without it", async () => {
  assert.equal((await get("/", PAGE_ASKED, { to: locked })).status, 403);
  assert.equal((await get("/__talkman/mine", {}, { to: locked })).status, 403);
  assert.equal((await get("/?key=wrong", PAGE_ASKED, { to: locked })).status, 403);
  assert.equal((await upgrade("/_next/webpack-hmr", {}, locked)).status, 403);
});

test("the key given once in the address is kept by the browser, and sent on with the key taken out", async () => {
  const given = await get("/a?b=1&key=s3cret", PAGE_ASKED, { to: locked });
  assert.equal(given.status, 302);
  assert.equal(given.headers.location, "/a?b=1");
  const cookie = given.headers["set-cookie"][0];
  assert.match(cookie, /HttpOnly/);
  const kept = cookie.split(";")[0];
  assert.equal((await get("/", { ...PAGE_ASKED, cookie: kept }, { to: locked })).status, 200);
  assert.equal((await get("/__talkman/mine", { cookie: kept }, { to: locked })).status, 200);
  assert.equal((await upgrade("/_next/webpack-hmr", { cookie: kept }, locked)).status, 101);
  // The key is the proxy's own: the app is not sent it.
  assert.doesNotMatch(seen.get("/").headers.cookie ?? "", /s3cret/);
});
