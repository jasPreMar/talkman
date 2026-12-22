// The sound door of the one address (proxy.mjs): the person's microphone is in their browser, and the listener
// that turns sound into words is on this machine. A page sends its sound over a WebSocket, and it is handed on,
// as it came, to whoever is at a socket only this machine has: mic.mjs, which the listener runs for its microphone.
//
// A page sends binary messages of 16 kHz sound, one channel, 16-bit samples with the low byte first. One page is
// heard at a time: the latest to come. The one before it is closed with 4001, which says that another took its place.
//
// At the socket each message is a kind (one byte), its length (four, the low byte first) and what it holds.
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer } from "node:net";

/** The kinds of message at the socket: sound, and words that say why there is none. */
export const SOUND = 0;
export const TROUBLE = 1;
/** Said to a page when another page's sound is taken in its place. */
export const ANOTHER = 4001;
/** The most one message of a page may hold: half a minute of sound. */
const MOST = 1_000_000;
/** How long why a page cannot hear is kept for a mic.mjs that is not there yet, in ms: the model may still be loading. */
const KEEP_MS = 30_000;
/** What a WebSocket's answer is made from, the same for every one (RFC 6455). */
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** One message as it is written at the socket. */
export function message(kind, bytes) {
  const head = Buffer.alloc(5);
  head[0] = kind;
  head.writeUInt32LE(bytes.length, 1);
  return Buffer.concat([head, bytes]);
}

/** Gives a taker of bytes, in lumps of any size, that hands `take(kind, bytes)` each message of the socket's as it is whole. */
export function messages(take) {
  let kept = Buffer.alloc(0);
  return (bytes) => {
    kept = kept.length ? Buffer.concat([kept, bytes]) : bytes;
    while (kept.length >= 5) {
      const end = 5 + kept.readUInt32LE(1);
      if (kept.length < end) return;
      take(kept[0], kept.subarray(5, end));
      kept = kept.subarray(end);
    }
  };
}

/** One frame to a page: never masked, and never long. */
const frame = (op, bytes = Buffer.alloc(0)) => Buffer.concat([Buffer.from([0x80 | op, bytes.length]), bytes]);
const closing = (code) => frame(8, Buffer.from([code >> 8, code & 255]));

/**
 * Reads what a page sends: hands `take` each binary message whole, answers a ping, and calls `end(code)` when the
 * page closes the line, or sends what cannot be read.
 */
function frames(socket, take, end) {
  let kept = Buffer.alloc(0);
  let parts = [];
  let size = 0;
  let binary = false;
  return (bytes) => {
    kept = kept.length ? Buffer.concat([kept, bytes]) : bytes;
    while (kept.length >= 2) {
      const last = (kept[0] & 0x80) !== 0;
      const op = kept[0] & 15;
      let length = kept[1] & 127;
      let at = 2;
      if (length === 126) {
        if (kept.length < 4) return;
        length = kept.readUInt16BE(2);
        at = 4;
      } else if (length === 127) {
        if (kept.length < 10) return;
        length = Number(kept.readBigUInt64BE(2));
        at = 10;
      }
      // A browser always masks what it sends.
      if ((kept[1] & 0x80) === 0) return end(1002);
      if (length + size > MOST) return end(1009);
      if (kept.length < at + 4 + length) return;
      const mask = kept.subarray(at, at + 4);
      const body = Buffer.from(kept.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      kept = kept.subarray(at + 4 + length);
      if (op === 8) return end(1000);
      if (op === 9) socket.write(frame(10, body));
      if (op > 2) continue;
      if (op !== 0) binary = op === 2;
      parts.push(body);
      size += body.length;
      if (!last) continue;
      const whole = Buffer.concat(parts);
      parts = [];
      size = 0;
      if (binary) take(whole);
    }
  };
}

/**
 * Opens the sound door, with its socket for this machine at `path`. Gives `page(request, socket, head)`, which takes
 * a page's asking for a line, `trouble(words)`, why a page cannot hear, and `close()`.
 */
export async function openSound(path) {
  /** Whoever hands the sound to a listener: mic.mjs, once it is there. */
  const listeners = new Set();
  /** The page that is heard: what ends its line. */
  let heard = null;
  /** Why the page cannot hear, while no one has been there to be told. */
  let why = null;
  let forget;
  const settle = () => {
    why = null;
    clearTimeout(forget);
  };

  const server = createServer((socket) => {
    listeners.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => listeners.delete(socket));
    socket.resume();
    if (why !== null) {
      socket.write(message(TROUBLE, Buffer.from(why)));
      settle();
    }
  });
  // One left by a proxy that was killed is in the way of this one.
  rmSync(path, { force: true });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(path, done);
  });

  return {
    page(request, socket, head) {
      const key = request.headers["sec-websocket-key"];
      if (!key || !/websocket/i.test(request.headers.upgrade ?? "")) return void socket.end("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      const accept = createHash("sha1").update(`${key}${GUID}`).digest("base64");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
      socket.setNoDelay(true);
      let over = false;
      const end = (code) => {
        if (over) return;
        over = true;
        if (heard === end) heard = null;
        socket.end(closing(code));
      };
      heard?.(ANOTHER);
      heard = end;
      settle();
      const take = (sound) => {
        if (over || sound.length === 0 || sound.length % 2) return;
        for (const one of listeners) one.write(message(SOUND, sound));
      };
      const read = frames(socket, take, end);
      socket.on("data", (bytes) => over || read(bytes));
      socket.on("close", () => end(1000));
      if (head?.length) read(head);
    },
    trouble(words) {
      settle();
      if (listeners.size) {
        for (const one of listeners) one.write(message(TROUBLE, Buffer.from(words)));
        return;
      }
      why = words;
      forget = setTimeout(settle, KEEP_MS);
      forget.unref();
    },
    close() {
      settle();
      heard?.(1001);
      for (const one of listeners) one.destroy();
      server.close();
      rmSync(path, { force: true });
    },
  };
}
