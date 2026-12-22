#!/usr/bin/env node
// One address for an app and its Talkman, for when both run on another machine: a cloud workspace with a
// link to look at it. The browser reaches the app's development server and pi's channel through this one
// address, and nothing of the person's own machine takes part.
//
// - `/__talkman/…` goes to pi's channel, as asked by a page of the app on that machine: the channel only
//   answers its own machine's pages, and finds which pi is a page's by the port of the page's address.
// - Everything else goes to the app's development server, the hot reload's open line too, as asked at its
//   own address, so that the server's checks of who asks pass.
// - Every page on the way out has the toolbar put in right after its head's tag, said to be at this one
//   address. A page that has the toolbar's tag of its own, for a pi on the machine the browser is on, has that
//   one made to do nothing: here it would look for a pi on the person's own machine. Anything else passes as it was.
// - With a sound door (`sound`, see sound.mjs), each page is given a script that sends the person's microphone here
//   while pi listens, and what it sends is handed on to the listener on this machine.
// - With a key, nothing is answered until the browser has given it once in the address (`?key=…`), after
//   which it keeps it.
//
//   node spikes/hosted/proxy.mjs --app 3400 [--pi 3418] [--port 8080] [--sound /tmp/mic.sock]
//
// TALKMAN_HOSTED_PORT names the port, TALKMAN_HOSTED_KEY the key, and TALKMAN_HOSTED_SOUND the sound door's socket.
import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, request as ask } from "node:http";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { openSound } from "./sound.mjs";

/** Where Talkman's own addresses are, under the one address. */
export const PATH = "/__talkman";
/** The port answered on, unless TALKMAN_HOSTED_PORT names another. */
export const PORT = 8080;
/** What a page is given, right after its head's tag: where its Talkman is, said to be this one address, and the script. */
export const TAG = `<script>window.__talkmanDoor=location.origin+"${PATH}";window.__talkmanOneAddress=true</script><script src="${PATH}/talkman.js" async></script>`;
/** Where a page sends its sound, and where its script for that is. */
const MIC = "/__talkman-mic";
/** What a page is given besides, where there is a sound door. */
const MIC_TAG = `<script src="${MIC}.js" async></script>`;
/** The most words a page may say of why it cannot hear. */
const MOST_WORDS = 400;
/** The cookie the key is kept in. */
const COOKIE = "talkman_key";
/**
 * The toolbar's tag for a pi on the browser's own machine, as an app's own layout has it: by its name now, and its
 * old one. It is left where it is and said to be plain text, which a browser does not fetch. Taken out, it came
 * back: React looks for each script its layout has by its address, and adds one that is not on the page.
 */
const LOCAL = /<script\b[^>]*\ssrc=(["']?)http:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:talkman|pablo)\.js\1(?=[\s>])[^>]*>\s*<\/script\s*>/gi;
/** The end of what has come of a page, where it may be the start of such a tag: it is held until the rest has come. */
const MAYBE = /<(?:s(?:c(?:r(?:i(?:p(?:t(?:\s[^>]*)?)?)?)?)?)?)?$|<script\b[^>]*\ssrc=(["']?)http:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:talkman|pablo)\.js\1(?=[\s>])[^>]*>[^<]*(?:<[^>]*)?$/i;
/** A page's head's tag. Not a header's. */
const HEAD = /<head(?:\s[^>]*)?>/i;
/** How much of a page is held while its head's tag is looked for: past this it goes on as it was. */
const MOST_HELD = 256 * 1024;

/** Whether what is asked is a page: only a page is given the toolbar, so only a page is asked for unpacked. */
function forPage(request) {
  const dest = request.headers["sec-fetch-dest"];
  if (dest) return dest === "document" || dest === "iframe";
  return request.method === "GET" && /text\/html/.test(request.headers.accept ?? "");
}

/** The key the browser has given, in its cookie, or undefined. */
function keptKey(request) {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(value.join("="));
  }
  return undefined;
}

/** The browser's cookies without the key, which is this address's own and not the app's. */
function withoutKey(cookie) {
  if (!cookie) return cookie;
  const left = cookie.split(";").map((part) => part.trim()).filter((part) => part && part.split("=")[0] !== COOKIE);
  return left.length ? left.join("; ") : undefined;
}

const same = (a, b) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Starts the one address. `app` is the development server's port on this machine, and `pi` the channel's,
 * or what gives it when asked (null while there is none). `sound` is where the sound door's socket is made: without
 * it no page is asked for a microphone. Gives the port it answers on, and a close.
 */
export async function startProxy({ port = Number(process.env.TALKMAN_HOSTED_PORT) || PORT, host = "0.0.0.0", app, pi, key = process.env.TALKMAN_HOSTED_KEY || undefined, sound = undefined }) {
  // The app is asked by the name "localhost": a development server lets this machine's pages in by it, and
  // Next.js lets no other name in to its own addresses (the hot reload among them) without being told.
  const appHost = `localhost:${app}`;
  const appOrigin = `http://${appHost}`;
  const appOrigins = [appOrigin, `http://127.0.0.1:${app}`];
  const piPort = typeof pi === "function" ? pi : () => pi;

  const door = sound ? await openSound(sound) : null;
  const tag = Buffer.from(door ? TAG + MIC_TAG : TAG);

  /** Whether the browser may be answered. Without a key, anyone who has the address may. */
  const allowed = (request) => !key || same(keptKey(request), key);

  /** The headers to ask the app or the channel with: as from the app's page on this machine. */
  function onward(headers, to, origin) {
    const made = { ...headers, host: to };
    // A browser gives no origin for what it asks its own page's address. The channel is given one anyway, so it knows a page asks, and which.
    if (made.origin || origin === "always") made.origin = appOrigin;
    if (made.referer) {
      try {
        const was = new URL(made.referer);
        made.referer = `${appOrigin}${was.pathname}${was.search}`;
      } catch {
        delete made.referer;
      }
    }
    const cookie = withoutKey(made.cookie);
    if (cookie) made.cookie = cookie;
    else delete made.cookie;
    return made;
  }

  function refuse(response, code, words) {
    response.writeHead(code, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    response.end(words);
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://here");
    // The key given in the address is kept by the browser, and the address is asked again without it.
    if (key && url.searchParams.has("key")) {
      if (!same(url.searchParams.get("key"), key)) return refuse(response, 403, "Not allowed.");
      url.searchParams.delete("key");
      response.writeHead(302, { Location: `${url.pathname}${url.search}`, "Set-Cookie": `${COOKIE}=${encodeURIComponent(key)}; Path=/; HttpOnly; SameSite=Lax`, "Cache-Control": "no-store" });
      return response.end();
    }
    if (!allowed(request)) return refuse(response, 403, "Not allowed. Open the address with ?key= once.");

    if (url.pathname.startsWith(`${PATH}/`)) {
      const channel = piPort();
      if (!channel) return refuse(response, 503, "Talkman is not running yet.");
      const path = request.url.slice(PATH.length);
      return pass(request, response, { port: channel, path, headers: onward(request.headers, `127.0.0.1:${channel}`, "always") }, false);
    }

    if (door && url.pathname === `${MIC}.js`) {
      response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return response.end(readFileSync(new URL("./mic-page.js", import.meta.url)));
    }
    // Why the page cannot hear, in words for the person: pi says them.
    if (door && url.pathname === MIC && request.method === "POST") {
      let words = "";
      request.setEncoding("utf8");
      request.on("data", (part) => (words = (words + part).slice(0, MOST_WORDS)));
      request.on("end", () => {
        // On one line, as pi's notices are.
        door.trouble(words.replace(/\s+/g, " ").trim() || "the browser gave no sound.");
        response.writeHead(204);
        response.end();
      });
      return;
    }

    const page = forPage(request);
    const headers = onward(request.headers, appHost);
    if (page) {
      // The page is asked for unpacked, to put the toolbar in, and afresh: a page the browser kept has none.
      headers["accept-encoding"] = "identity";
      delete headers["if-none-match"];
      delete headers["if-modified-since"];
    }
    pass(request, response, { port: app, path: request.url, headers }, page);
  });
  // A drawing takes a while to send, and pi's line to a page is kept open: neither is cut short here.
  server.requestTimeout = 0;
  server.headersTimeout = 60_000;

  /** Asks the app or the channel, and sends back what it answers: a page with the toolbar put in, when `page`. */
  function pass(request, response, { port, path, headers }, page) {
    const out = ask({ host: "127.0.0.1", port, path, method: request.method, headers }, (answer) => {
      const back = { ...answer.headers };
      // The app sending the browser on to its own address sends it on to the same place here.
      const own = typeof back.location === "string" && appOrigins.find((one) => back.location.startsWith(one));
      if (own) back.location = back.location.slice(own.length) || "/";
      const html = page && /text\/html/i.test(back["content-type"] ?? "") && !back["content-encoding"] && request.method !== "HEAD";
      if (!html) {
        response.writeHead(answer.statusCode, answer.statusMessage, back);
        // Pi's line to a page is sent on as it comes.
        response.flushHeaders();
        return void answer.pipe(response);
      }
      delete back["content-length"];
      delete back.etag;
      response.writeHead(answer.statusCode, answer.statusMessage, back);
      let held = Buffer.alloc(0);
      let done = false;
      /** Sends on what has come of the page with the local tag doing nothing, and holds its end while that may be the start of one. */
      let rest = "";
      const send = (bytes, last = false) => {
        // Read byte for byte, so that what is sent on is what came.
        const text = (rest + bytes.toString("latin1")).replace(LOCAL, (tag) => `<script type="text/plain"${tag.slice("<script".length)}`);
        const from = last ? null : MAYBE.exec(text);
        const until = from && text.length - from.index < MOST_HELD ? from.index : text.length;
        rest = text.slice(until);
        if (until) response.write(Buffer.from(text.slice(0, until), "latin1"));
      };
      answer.on("data", (part) => {
        if (done) return void send(part);
        held = Buffer.concat([held, part]);
        // Read byte for byte, so that what is sent on is what came.
        const found = HEAD.exec(held.toString("latin1"));
        if (found) {
          const at = found.index + found[0].length;
          response.write(Buffer.concat([held.subarray(0, at), tag]));
          send(held.subarray(at));
        } else if (held.length > MOST_HELD) send(held);
        else return;
        done = true;
        held = Buffer.alloc(0);
      });
      answer.on("end", () => {
        send(held, true);
        response.end();
      });
      answer.on("error", () => response.destroy());
    });
    out.on("error", () => (response.headersSent ? response.destroy() : refuse(response, 502, "Nothing answers there yet.")));
    request.pipe(out);
    // A browser that goes away takes the asking with it: pi's line to a page is closed.
    response.on("close", () => out.destroy());
  }

  // The hot reload's open line goes to the app as asked at its own address, and is joined end to end.
  server.on("upgrade", (request, socket, head) => {
    socket.on("error", () => {});
    if (!allowed(request)) {
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      return;
    }
    if (door && new URL(request.url ?? "/", "http://here").pathname === MIC) return void door.page(request, socket, head);
    const headers = onward(request.headers, appHost);
    const upstream = connect(app, "127.0.0.1", () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`];
      for (const [name, value] of Object.entries(headers)) for (const one of [value].flat()) lines.push(`${name}: ${one}`);
      upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
      if (head?.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on("error", () => socket.destroy());
    socket.on("close", () => upstream.destroy());
  });

  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, host, done);
  });
  return {
    port: server.address().port,
    close() {
      door?.close();
      server.closeAllConnections();
      server.close();
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { app: { type: "string" }, pi: { type: "string", default: "3418" }, port: { type: "string" }, host: { type: "string", default: "0.0.0.0" }, sound: { type: "string", default: process.env.TALKMAN_HOSTED_SOUND } } });
  if (!values.app) {
    console.error("Say the app's port: --app 3400");
    process.exit(2);
  }
  const one = await startProxy({ app: Number(values.app), pi: Number(values.pi), host: values.host, sound: values.sound, ...(values.port ? { port: Number(values.port) } : {}) });
  console.log(`The app and its Talkman are at http://localhost:${one.port}/${process.env.TALKMAN_HOSTED_KEY ? " (open it once with ?key=…)" : ""}`);
}
