// Listens to the channel as a page would, for the tests: each thing told, in order.
import { createServer } from "node:net";

/** Starts listening at `url` as a page at `origin`. `next()` gives the next thing told, and waits for it. */
export async function listen(url, origin) {
  const stop = new AbortController();
  const response = await fetch(url, { headers: { Origin: origin, Accept: "text/event-stream" }, signal: stop.signal });
  if (response.status !== 200) throw new Error(`The channel answered ${response.status}.`);
  const told = [];
  const waiting = [];
  /** The lines of the status panel it was sent, in order. */
  const lines = [];
  /** Each time it was asked for what is drawn on it, in order. */
  const asks = [];
  /** Each site's tweaks it was sent, in order. */
  const tweaks = [];
  (async () => {
    let buffer = "";
    const decoder = new TextDecoder();
    try {
      for await (const part of response.body) {
        buffer += decoder.decode(part, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end).split("\n");
          const data = block.filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
          buffer = buffer.slice(end + 2);
          if (!data) continue;
          const value = JSON.parse(data);
          // A line of the status panel comes under a name of its own, and is no part of how things stand.
          if (block.includes("event: log")) {
            lines.push(value);
            continue;
          }
          if (block.includes("event: draw")) {
            asks.push(value);
            continue;
          }
          if (block.includes("event: tweaks")) {
            tweaks.push(value);
            continue;
          }
          const wait = waiting.shift();
          if (wait) wait(value);
          else told.push(value);
        }
      }
    } catch {
      // Closed.
    }
  })();
  return {
    next: (ms = 5000) =>
      told.length
        ? Promise.resolve(told.shift())
        : new Promise((done, fail) => {
            const timer = setTimeout(() => fail(new Error(`Nothing was told in ${ms} ms.`)), ms);
            waiting.push((value) => {
              clearTimeout(timer);
              done(value);
            });
          }),
    lines,
    asks,
    tweaks,
    close: () => stop.abort(),
  };
}

/**
 * A page that watches as the mode's own script does, on a page that draws at once and never fails: it says
 * hello, and says each piece of a change is drawn as soon as it is told of it. `drawn: false` makes it one
 * that never says so, and `failing` one that shows an error of its development server's when it says hello.
 * It listens once `join` finds pi answering at `at`, and stops when pi stops answering there.
 * `say` says something more to pi, `told` is every state it was told with when (`heardAt`, in ms), `lines`
 * is every line of the status panel it was sent, and
 * `close` takes the page away.
 */
export function watcher(at, origin, { drawn = true, failing = false } = {}) {
  let open = null;
  const told = [];
  /** The lines of the status panel it was sent. */
  const lines = [];
  const say = (said) => fetch(`${at}/say`, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(said) }).then((response) => response.ok, () => false);
  /** Listens, if pi is answering there and it is not listening already. Gives whether it is listening now. */
  async function join() {
    if (open) return true;
    const mine = new AbortController();
    let response;
    try {
      response = await fetch(`${at}/events`, { headers: { Origin: origin, Accept: "text/event-stream" }, signal: mine.signal });
    } catch {
      return false;
    }
    if (response.status !== 200) return false;
    open = mine;
    (async () => {
      let buffer = "";
      const decoder = new TextDecoder();
      try {
        for await (const part of response.body) {
          buffer += decoder.decode(part, { stream: true });
          let end;
          while ((end = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, end).split("\n");
            const data = block.filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
            buffer = buffer.slice(end + 2);
            if (!data) continue;
            if (block.includes("event: log")) {
              lines.push(JSON.parse(data));
              continue;
            }
            const state = JSON.parse(data);
            told.push({ ...state, heardAt: performance.now() });
            if (drawn && state.at?.early && state.at.piece) void say({ type: "drawn", piece: state.at.piece });
          }
        }
      } catch {
        // Closed.
      } finally {
        if (open === mine) open = null;
      }
    })();
    await say({ type: "hello", url: `${origin}/`, failing });
    return true;
  }
  /** Keeps trying until it is listening. Gives false when time is up. */
  async function joined(ms = 10_000) {
    const until = Date.now() + ms;
    while (!(await join())) {
      if (Date.now() > until) return false;
      await new Promise((done) => setTimeout(done, 20));
    }
    return true;
  }
  return { join, joined, say, told, lines, close: () => open?.abort() };
}

/** A port nothing is using now. */
export function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}
