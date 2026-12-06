// The pi version: a coding agent with read, search and edit tools, kept short.
//
// The designer's words and the file go in. After each edit the page is looked
// at. If the screen changed, the run stops there: one model call. If nothing
// changed or the build broke, that goes back to the agent as the edit's result
// and it keeps going, with its tools, until the change lands or the limit is hit.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

const SYSTEM = `You change the source of a running web app for a designer who is watching the screen.

- Make the change they ask for with the edit tool, in as few steps as you can. The top file that draws the screen is given to you: do not read it again.
- Parts of the screen are written in other files that the top file imports (components, styles, content). When the change belongs in one of those, read that file and change it there.
- Change only what was asked, and only where it was asked. "This" means the one thing they pointed at, not everything like it.
- Do not explain, plan or ask. Edit.
- After an edit you are told what happened on screen. If nothing changed, or the page broke, look again and fix it. You may read and search the project.
- When the change is on screen, stop.`;

const PROVIDER = "spike";
const MAX_CALLS = 12;

/**
 * @param {{ appDir: string, file: string, model: string, baseUrl: string, apiKey: string, agentDir: string, stopEarly: boolean }} options
 */
export async function makePi(options) {
  const { appDir, file, model: modelId, baseUrl, apiKey, agentDir, stopEarly } = options;
  mkdirSync(agentDir, { recursive: true });
  // The key is read from the environment when a request is made: it is never written down.
  process.env.PI_SPIKE_KEY = apiKey;
  writeFileSync(
    join(agentDir, "models.json"),
    JSON.stringify({ providers: { [PROVIDER]: { baseUrl, api: "openai-completions", apiKey: "$PI_SPIKE_KEY", models: [{ id: modelId }] } } }, null, 2),
  );
  const modelRuntime = await ModelRuntime.create({ authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json") });
  const model = modelRuntime.getModel(PROVIDER, modelId);
  if (!model) throw new Error(`pi does not know the model ${modelId}`);

  return {
    name: stopEarly ? "pi" : "pi (no early stop)",
    /** One ask, in a new conversation. `screen()` says what the page shows now, against how it started. */
    async run(ask, screen) {
      const say = ask.say;
      const state = { calls: 0, edits: 0, failed: [], landed: false, gaveUp: false, said: "", steps: [] };
      let session;
      const watch = (pi) => {
        pi.on("tool_result", async (event) => {
          if (event.toolName !== "edit" && event.toolName !== "write") return undefined;
          if (event.isError) {
            state.failed.push(text(event.content).slice(0, 160));
            return undefined;
          }
          state.edits++;
          const seen = await screen();
          if (seen.ok) {
            state.landed = true;
            if (stopEarly) void session.abort();
            return undefined;
          }
          return { content: [...event.content, { type: "text", text: seen.text }] };
        });
      };
      const resourceLoader = new DefaultResourceLoader({
        cwd: appDir,
        agentDir,
        systemPrompt: SYSTEM,
        extensionFactories: [watch],
        noSkills: true,
        noPromptTemplates: true,
        noThemes: true,
        noContextFiles: true,
      });
      await resourceLoader.reload();
      ({ session } = await createAgentSession({
        cwd: appDir,
        agentDir,
        model,
        modelRuntime,
        thinkingLevel: "off",
        resourceLoader,
        tools: ["read", "grep", "find", "edit", "write"],
        sessionManager: SessionManager.inMemory(appDir),
        settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }),
      }));
      session.subscribe((event) => {
        if (event.type === "tool_execution_start") state.steps.push(`${event.toolName} ${JSON.stringify(event.args ?? {}).slice(0, 110)}`);
        if (event.type === "tool_execution_end" && event.isError) state.steps.push(`  failed: ${JSON.stringify(event.result?.content ?? "").slice(0, 140)}`);
        if (event.type === "message_end" && event.message?.role === "assistant") {
          const words = (event.message.content ?? []).filter((part) => part.type === "text").map((part) => part.text).join(" ").trim();
          if (words) state.steps.push(`says: ${words.slice(0, 140)}`);
          // Stopping a run leaves an empty "aborted" message behind: no request was made for it.
          if (event.message.stopReason === "aborted") return;
          state.calls++;
          const error = event.message.errorMessage;
          if (error && !state.landed) state.failed.push(String(error).slice(0, 200));
          if (state.calls >= MAX_CALLS && !state.landed) {
            state.gaveUp = true;
            void session.abort();
          }
        }
      });
      const code = readFileSync(join(appDir, file), "utf8");
      try {
        const point = ask.point
          ? `\nWhile saying it they pointed at one element: <${ask.point.tag}> showing "${ask.point.text}"${ask.point.cls ? `, class "${ask.point.cls}"` : ""}. It is drawn by the component ${ask.point.by[0]}${ask.point.by[1] ? `, which ${ask.point.by.slice(1).join(", then ")} uses` : ""}.\n`
          : "";
        await session.prompt(`The designer said: "${say}"\n${point}\nThe top file of the screen is ${file}. It reads now:\n\n<file path="${file}">\n${code}</file>`);
      } catch (err) {
        if (!state.landed && !state.gaveUp) state.failed.push(String(err?.message ?? err).slice(0, 200));
      } finally {
        state.said = (session.getLastAssistantText?.() ?? "").slice(0, 200);
        session.dispose();
      }
      return state;
    },
    async close() {},
  };
}

const text = (content) => (content ?? []).map((part) => part.text ?? "").join(" ");
