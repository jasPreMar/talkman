// Runs the pi coding agent (https://github.com/earendil-works/pi, MIT) for Pablo's agent.
//
// Pablo's agent is Python and pi is a Node library, so this is the piece in
// between: one process, started by the agent, spoken to in JSON lines.
//
// pi reads and searches the project by itself. It never writes: each file its
// edit and write tools want written is handed to the agent, which puts it on
// screen as a step of Pablo's history and answers with what the page drew.
// pi is told that, and goes on until the model has no more to do: what was
// asked may take several edits, in one file or in several, and the first one
// showing on screen is not the end of it.
//
// In:   {t:"ask", n, root, system, prompt, model, url, key, max, effort}
//       {t:"wrote", n, w, ok, changed, text}     the answer to a "write"
//       {t:"more", n, prompt}                    the answer to an "idle": go on with this, or "" to end
//       {t:"stop", n}
// Out:  {t:"ready"}
//       {t:"doing", n, tool, args}               a tool call began
//       {t:"write", n, w, path, before, code}    a file to write, path inside root
//       {t:"failed", n, tool, text}              a tool call came to nothing, and the model was told why
//       {t:"call", n, input, output}             a model request ended, with its tokens
//       {t:"idle", n, said, edits}               the model stopped with no change on screen
//       {t:"done", n, calls, edits, landed, gaveUp, said, error}
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  createAgentSession,
  createEditToolDefinition,
  createWriteToolDefinition,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

const PROVIDER = "pablo";
const TOOLS = ["read", "grep", "find", "edit", "write"];
const EFFORTS = { none: "off", minimal: "minimal", low: "low", medium: "medium", high: "high" };

// pi wants its settings in a folder. Nothing of the designer's is kept there, and it goes when this does.
const home = mkdtempSync(join(tmpdir(), "pablo-pi-"));
process.on("exit", () => rmSync(home, { recursive: true, force: true }));

const out = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

/** The words of what a tool answered. */
const wordsOf = (content) => (Array.isArray(content) ? content.map((part) => part?.text ?? "").join(" ") : String(content ?? ""));

/** Each service a model is asked at, by its address and the model's id. */
const known = new Map();

async function modelAt(url, id, key) {
  const name = `${url} ${id}`;
  let found = known.get(name);
  if (!found) {
    const dir = join(home, String(known.size));
    mkdirSync(dir, { recursive: true });
    // The key is read from the environment each time a request is made, so it is never written down.
    const env = `PABLO_PI_KEY_${known.size}`;
    const models = { providers: { [PROVIDER]: { baseUrl: url, api: "openai-completions", apiKey: `$${env}`, models: [{ id }] } } };
    writeFileSync(join(dir, "models.json"), JSON.stringify(models));
    const runtime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: join(dir, "models.json") });
    const model = runtime.getModel(PROVIDER, id);
    if (!model) throw new Error(`pi does not know the model ${id}`);
    found = { dir, env, runtime, model };
    known.set(name, found);
  }
  process.env[found.env] = key;
  return found;
}

const asks = new Map();

async function ask({ n, root, system, prompt, model: id, url, key, max = 12, effort }) {
  const state = { calls: 0, edits: 0, landed: false, gaveUp: false, stopped: false, error: "", w: 0, waiting: new Map(), wrote: new Map(), more: null, session: null };
  asks.set(n, state);
  let said = "";
  try {
    const { dir, runtime, model } = await modelAt(url, id, key);

    /** A file pi wants written. The agent has the page write it, and says what came of it. */
    const write = async (full, content) => {
      const path = relative(root, full);
      if (!path || path.startsWith("..") || isAbsolute(path)) throw new Error("That file is outside the project, so it was not written.");
      let before = "";
      try {
        before = await readFile(full, "utf8");
      } catch {
        // A file that is not there yet.
      }
      if (state.stopped) throw new Error("Stopped.");
      const w = ++state.w;
      const answer = await new Promise((done, fail) => {
        state.waiting.set(w, { done, fail });
        out({ t: "write", n, w, path, before, code: content });
      });
      if (!answer.ok) throw new Error(`${answer.text} The file was put back as it was.`);
      state.wrote.set(resolve(full), answer);
    };
    const files = { readFile: (full) => readFile(full), access: (full) => access(full), mkdir: async () => {}, writeFile: write };

    const watch = (pi) => {
      pi.on("tool_result", async (event) => {
        if (event.toolName !== "edit" && event.toolName !== "write") return undefined;
        const full = resolve(root, String(event.input?.path ?? ""));
        const answer = state.wrote.get(full);
        state.wrote.delete(full);
        if (event.isError) out({ t: "failed", n, tool: event.toolName, text: wordsOf(event.content).slice(0, 300) });
        if (event.isError || !answer) return undefined;
        state.edits++;
        if (answer.changed) state.landed = true;
        const note = answer.changed ? (answer.text ? `On screen: ${answer.text}` : "") : answer.text || "Nothing changed on screen.";
        return note ? { content: [...event.content, { type: "text", text: note }] } : undefined;
      });
    };

    const resourceLoader = new DefaultResourceLoader({
      cwd: root,
      agentDir: dir,
      systemPrompt: system,
      extensionFactories: [watch],
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
    });
    await resourceLoader.reload();
    const { session } = await createAgentSession({
      cwd: root,
      agentDir: dir,
      model,
      modelRuntime: runtime,
      thinkingLevel: EFFORTS[effort] ?? "off",
      resourceLoader,
      tools: TOOLS,
      // The same edit and write tools pi has, writing through Pablo.
      customTools: [createEditToolDefinition(root, { operations: files }), createWriteToolDefinition(root, { operations: files })],
      sessionManager: SessionManager.inMemory(root),
      settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }),
    });
    state.session = session;
    session.subscribe((event) => {
      if (event.type === "tool_execution_start") out({ t: "doing", n, tool: event.toolName, args: event.args ?? {} });
      if (event.type !== "message_end" || event.message?.role !== "assistant") return;
      // Stopping a run leaves an empty "aborted" message behind: no request was made for it.
      if (event.message.stopReason === "aborted") return;
      state.calls++;
      const usage = event.message.usage ?? {};
      out({ t: "call", n, input: usage.input ?? 0, output: usage.output ?? 0 });
      if (event.message.errorMessage && !state.landed) state.error = String(event.message.errorMessage).slice(0, 400);
      if (state.calls >= max) {
        // Enough. With nothing on screen it is given up; with a change on screen, that change stands.
        if (!state.landed) state.gaveUp = true;
        void session.abort();
      }
    });
    if (state.stopped) return;
    try {
      let next = prompt;
      while (next && !state.stopped) {
        await session.prompt(next);
        next = "";
        // It stopped with nothing of its own on screen. The agent may send it on, in the same run.
        if (!state.landed && !state.error && !state.gaveUp && !state.stopped) {
          const last = session.getLastAssistantText?.() ?? "";
          next = await new Promise((more) => {
            state.more = more;
            out({ t: "idle", n, said: last, edits: state.edits });
          });
        }
      }
    } finally {
      said = session.getLastAssistantText?.() ?? "";
      session.dispose();
    }
  } catch (err) {
    if (!state.landed && !state.gaveUp && !state.stopped) state.error ||= String(err?.message ?? err).slice(0, 400);
  } finally {
    asks.delete(n);
    for (const { fail } of state.waiting.values()) fail(new Error("Stopped."));
    if (!state.stopped) {
      out({ t: "done", n, calls: state.calls, edits: state.edits, landed: state.landed, gaveUp: state.gaveUp, said, error: state.error });
    }
  }
}

function hear(message) {
  if (message.t === "ask") return void ask(message);
  const state = asks.get(message.n);
  if (!state) return;
  if (message.t === "wrote") {
    const waiting = state.waiting.get(message.w);
    state.waiting.delete(message.w);
    waiting?.done(message);
  } else if (message.t === "more") {
    const more = state.more;
    state.more = null;
    more?.(String(message.prompt ?? ""));
  } else if (message.t === "stop") {
    state.stopped = true;
    state.more?.("");
    state.more = null;
    for (const { fail } of state.waiting.values()) fail(new Error("Stopped."));
    state.waiting.clear();
    void state.session?.abort();
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  try {
    hear(JSON.parse(line));
  } catch (err) {
    console.error("[pi runner] could not act on a message:", err?.message ?? err);
  }
});
// The agent that started this is gone: so is this.
process.stdin.on("end", () => process.exit(0));
out({ t: "ready" });
