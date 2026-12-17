import { describe, expect, it } from "vitest";
import type { PreviewInfo } from "./host";
import { MAX_ATTEMPTS, type PreviewAsk, type PreviewState, runPreview } from "./preview";

const URL = "/talkman-preview/src-components-gitbutton";
const INFO: PreviewInfo = {
  supported: true,
  kind: "next-app",
  file: "src/app/talkman-preview/src-components-gitbutton/page.tsx",
  url: URL,
  exists: false,
  rules: "the rules",
  importPath: "../../../components/GitButton",
  uses: [{ file: "src/app/page.tsx", text: "<GitButton />" }],
};

/** Runs the flow against stand-ins and records everything that happened. */
async function run(options: {
  info?: PreviewInfo;
  /** What looking at the preview finds each time: an error, or null when it is fine. */
  findings?: (string | null)[];
  write?: (ask: PreviewAsk) => Promise<string>;
  cancelAfterDescribe?: boolean;
}) {
  const states: PreviewState[] = [];
  const asks: PreviewAsk[] = [];
  const saved: string[] = [];
  const looks: boolean[] = [];
  const findings = [...(options.findings ?? [null])];
  const signal = { cancelled: false };
  await runPreview(
    {
      describe: async () => {
        if (options.cancelAfterDescribe) signal.cancelled = true;
        return options.info ?? INFO;
      },
      source: () => ({ code: "the source", names: ["GitButton"] }),
      write:
        options.write ??
        (async (ask) => {
          asks.push(ask);
          return `preview ${asks.length}`;
        }),
      save: async (code) => {
        saved.push(code);
      },
      inspect: async (first) => {
        looks.push(first);
        return findings.length ? findings.shift()! : null;
      },
    },
    signal,
    (state) => states.push(state),
  );
  return { states, asks, saved, looks };
}

describe("runPreview", () => {
  it("says so when the project cannot have previews, and asks the agent for nothing", async () => {
    const { states, asks } = await run({ info: { supported: false, reason: "Not yet." } });
    expect(states).toEqual([{ path: null, status: "unsupported", detail: "Not yet." }]);
    expect(asks).toEqual([]);
  });

  it("opens a preview that already exists without asking the agent", async () => {
    const { states, asks, saved } = await run({ info: { ...INFO, exists: true } });
    expect(states).toEqual([
      { path: URL, status: "opening", detail: "" },
      { path: URL, status: "ready", detail: "" },
    ]);
    expect(asks).toEqual([]);
    expect(saved).toEqual([]);
  });

  it("has a missing preview written, saves it, and only then shows it", async () => {
    const { states, asks, saved, looks } = await run({});
    expect(states).toEqual([
      { path: null, status: "making", detail: "" },
      { path: URL, status: "making", detail: "" },
      { path: URL, status: "ready", detail: "" },
    ]);
    expect(asks).toEqual([
      {
        importPath: INFO.importPath,
        rules: "the rules",
        uses: INFO.uses,
        code: "the source",
        names: ["GitButton"],
        previous: "",
        error: "",
      },
    ]);
    expect(saved).toEqual(["preview 1"]);
    // The page is being opened for the first time, not rewritten in place.
    expect(looks).toEqual([true]);
  });

  it("has a preview that breaks written again, with the attempt and what went wrong", async () => {
    const { states, asks, saved, looks } = await run({ findings: ["session is undefined", null] });
    expect(asks.map((ask) => [ask.previous, ask.error])).toEqual([
      ["", ""],
      ["preview 1", "session is undefined"],
    ]);
    expect(saved).toEqual(["preview 1", "preview 2"]);
    expect(looks).toEqual([true, false]);
    expect(states.at(-1)).toEqual({ path: URL, status: "ready", detail: "" });
  });

  it("gives up after a few attempts, goes back to the app, and says why", async () => {
    const { states, asks } = await run({ findings: Array(MAX_ATTEMPTS).fill("still broken") });
    expect(asks).toHaveLength(MAX_ATTEMPTS);
    expect(states.at(-1)).toEqual({ path: null, status: "failed", detail: "still broken" });
  });

  it("has an existing preview that no longer works written again", async () => {
    const { states, asks, looks } = await run({ info: { ...INFO, exists: true }, findings: ["props changed", null] });
    expect(asks.map((ask) => ask.error)).toEqual(["props changed"]);
    expect(looks).toEqual([true, false]);
    expect(states.map((state) => state.status)).toEqual(["opening", "making", "making", "ready"]);
  });

  it("treats an agent that cannot be reached as a failure, not a wait", async () => {
    const { states } = await run({
      write: async () => {
        throw new Error("The agent is not connected.");
      },
    });
    expect(states.at(-1)).toEqual({ path: null, status: "failed", detail: "The agent is not connected." });
  });

  it("changes nothing once it has been cancelled", async () => {
    const { states, asks } = await run({ cancelAfterDescribe: true });
    expect(states).toEqual([]);
    expect(asks).toEqual([]);
  });
});
