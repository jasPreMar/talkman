// Listens to the channel as a page would, for the tests: each thing told, in order.
import { createServer } from "node:net";

/** Starts listening at `url` as a page at `origin`. `next()` gives the next thing told, and waits for it. */
export async function listen(url, origin) {
  const stop = new AbortController();
  const response = await fetch(url, { headers: { Origin: origin, Accept: "text/event-stream" }, signal: stop.signal });
  if (response.status !== 200) throw new Error(`The channel answered ${response.status}.`);
  const told = [];
  const waiting = [];
  (async () => {
    let buffer = "";
    const decoder = new TextDecoder();
    try {
      for await (const part of response.body) {
        buffer += decoder.decode(part, { stream: true });
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const data = buffer.slice(0, end).split("\n").filter((line) => line.startsWith("data: ")).map((line) => line.slice(6)).join("\n");
          buffer = buffer.slice(end + 2);
          if (!data) continue;
          const value = JSON.parse(data);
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
    close: () => stop.abort(),
  };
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
