// A tiny server for the trial: a small design in a folder of its own, Talkman's real history over it, and the
// page that shows the design with DialKit beside it. Nothing here asks a model; the "agent changes" are made up.
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { History, disk } from "../../pi-mode/steps.ts";

const HERE = import.meta.dirname;
const DIALKIT = join(HERE, "node_modules", "dialkit", "dist", "vanilla");

const START_HTML = `<article class="card">
  <p class="kicker">This week</p>
  <h2 class="title">Autumn sale</h2>
  <p class="words">Warm coats and soft scarves, a third off until Sunday.</p>
</article>
`;
const START_CSS = `.card {
  width: 340px;
  padding: 28px;
  background: #ffffff;
  color: #1f2328;
  border: 1px solid #d0d7de;
  border-radius: var(--dial-radius, 8px);
  font-family: system-ui, sans-serif;
}
.kicker { margin: 0; color: var(--dial-accent, #8250df); font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; }
.title { margin: 6px 0 10px; font-size: 28px; }
.words { margin: 0; font-size: 15px; line-height: 1.5; }
`;

/** The made-up agent edits. Each is what was asked, and what it does to the files. */
const CHANGES = {
  1: { asked: "change the title to Spring sale", edit: { "card.html": (t) => t.replace("Autumn sale", "Spring sale") } },
  2: {
    asked: "add a button that says Buy now",
    edit: {
      "card.html": (t) => t.replace("</article>", `  <button class="buy">Buy now</button>\n</article>`),
      "card.css": (t) => t + `.buy { margin-top: 18px; padding: 10px 18px; border: 0; border-radius: 999px; background: var(--dial-accent, #8250df); color: #fff; font: inherit; font-weight: 600; }\n`,
    },
  },
  3: {
    asked: "make the card background dark",
    edit: { "card.css": (t) => t.replace("background: #ffffff;\n  color: #1f2328;\n  border: 1px solid #d0d7de;", "background: #1f2328;\n  color: #f6f8fa;\n  border: 1px solid #1f2328;") },
  },
  4: { asked: "make the words a bit bigger", edit: { "card.css": (t) => t.replace(".words { margin: 0; font-size: 15px;", ".words { margin: 0; font-size: 18px;") } },
};

/** A line diff by longest common run of lines: "-" what went, "+" what came, "  " what stayed. */
export function diff(before, after) {
  const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === null ? [] : after.replace(/\n$/, "").split("\n");
  const n = a.length;
  const m = b.length;
  const keep = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (i < n && (j === m || keep[i + 1][j] >= keep[i][j + 1])) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  // Only the lines that changed, with one line either side.
  const shown = out.map((line, k) => out.slice(Math.max(0, k - 1), k + 2).some((near) => !near.startsWith("  ")));
  return out.filter((_, k) => shown[k]).join("\n");
}

export function startServer({ port = 0, dir } = {}) {
  const folder = dir ?? realpathSync(mkdtempSync(join(tmpdir(), "talkman-dialkit-")));
  const file = (name) => join(folder, name);
  disk.write(file("card.html"), START_HTML);
  disk.write(file("card.css"), START_CSS);

  const history = new History(disk);
  /** What History does not tell: the steps it made, with the words asked, and how many are in the files. */
  let steps = [];
  let at = 0;
  /** Each step's own number, so the page can tell a step it knows from a new one made after going back. */
  let serial = 0;
  const listeners = new Set();
  const tell = () => {
    for (const response of listeners) response.write(`data: ${JSON.stringify(state())}\n\n`);
  };
  const state = () => ({
    at,
    canRedo: history.canRedo,
    steps: steps.map((step, k) => ({ n: k + 1, id: step.id, asked: step.asked, files: step.changes.map((c) => basename(c.path)) })),
  });

  function change(n) {
    const made = CHANGES[n];
    if (!made) throw new Error(`No change ${n}`);
    for (const [name, edit] of Object.entries(made.edit)) {
      history.touch(file(name));
      disk.write(file(name), edit(disk.read(file(name))));
    }
    const step = history.end();
    if (!step) return false;
    steps = [...steps.slice(0, at), { id: ++serial, asked: made.asked, changes: step.changes }];
    at = steps.length;
    return true;
  }
  const undo = () => (history.undo() ? (at -= 1, true) : false);
  const redo = () => (history.redo() ? (at += 1, true) : false);
  /** By repeated undo and redo. The real thing wants a "go to step N" of its own in History. */
  function goto(n) {
    if (!(n >= 0 && n <= steps.length)) throw new Error(`No step ${n}`);
    while (at > n) if (!undo()) break;
    while (at < n) if (!redo()) break;
  }
  function handoff() {
    const done = steps.slice(0, at);
    const lines = [`Talkman made ${done.length} change${done.length === 1 ? "" : "s"} to the design. Make the same changes in the real code.`];
    if (steps.length > at) lines.push(`(${steps.length - at} later change${steps.length - at === 1 ? " was" : "s were"} taken back and ${steps.length - at === 1 ? "is" : "are"} left out.)`);
    done.forEach((step, k) => {
      lines.push("", `${k + 1}. Asked: "${step.asked}"`);
      for (const c of step.changes) lines.push(`   ${basename(c.path)}:`, diff(c.before, c.after).replace(/^/gm, "     "));
    });
    return lines.join("\n") + "\n";
  }

  const send = (response, status, type, body) => {
    response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(body);
  };
  const body = (request) =>
    new Promise((done) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk));
      request.on("end", () => {
        try {
          done(text ? JSON.parse(text) : {});
        } catch {
          done({});
        }
      });
    });
  const STATIC = {
    "/": [join(HERE, "index.html"), "text/html; charset=utf-8"],
    "/page.js": [join(HERE, "page.js"), "text/javascript"],
    "/dialkit/browser.global.js": [join(DIALKIT, "browser.global.js"), "text/javascript"],
    "/dialkit/styles.css": [join(DIALKIT, "styles.css"), "text/css"],
    "/design/card.html": [file("card.html"), "text/html; charset=utf-8"],
    "/design/card.css": [file("card.css"), "text/css"],
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://here");
    try {
      if (request.method === "GET" && STATIC[url.pathname]) {
        const [path, type] = STATIC[url.pathname];
        return send(response, 200, type, readFileSync(path));
      }
      if (request.method === "GET" && url.pathname === "/state") return send(response, 200, "application/json", JSON.stringify(state()));
      if (request.method === "GET" && url.pathname === "/handoff") return send(response, 200, "text/plain; charset=utf-8", handoff());
      if (request.method === "GET" && url.pathname === "/events") {
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        response.write(`data: ${JSON.stringify(state())}\n\n`);
        listeners.add(response);
        request.on("close", () => listeners.delete(response));
        return;
      }
      if (request.method === "POST") {
        const asked = await body(request);
        if (url.pathname === "/change") change(Number(asked.n));
        else if (url.pathname === "/undo") undo();
        else if (url.pathname === "/redo") redo();
        else if (url.pathname === "/goto") goto(Number(asked.step));
        else return send(response, 404, "text/plain", "no such thing");
        tell();
        return send(response, 200, "application/json", JSON.stringify(state()));
      }
      send(response, 404, "text/plain", "no such thing");
    } catch (error) {
      send(response, 400, "text/plain", String(error.message));
    }
  });

  return new Promise((done) =>
    server.listen(port, "127.0.0.1", () =>
      done({
        url: `http://127.0.0.1:${server.address().port}/`,
        folder,
        read: (name) => readFileSync(file(name), "utf8"),
        close: () =>
          new Promise((closed) => {
            for (const response of listeners) response.end();
            server.close(() => {
              if (!dir) rmSync(folder, { recursive: true, force: true });
              closed();
            });
          }),
      }),
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const running = await startServer({ port: Number(process.env.PORT ?? 3480) });
  console.log(`Open ${running.url}\nThe design's files are in ${running.folder}`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => running.close().then(() => process.exit(0)));
}
