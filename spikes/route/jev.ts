// Puts a sample of recorded changes to the decision model the mode's settings name, through pi, exactly as
// the mode asks it (pi-mode/route/judge.ts), and writes down what it answered and how long it took.
// THIS ASKS A REAL MODEL, which costs money: run it only on Jason's say.
//
//   node spikes/route/judge.mjs SESSIONS_FOLDER --n 200 --dump /tmp/sample.json
//   JUDGE_SAMPLE=/tmp/sample.json JUDGE_OUT=/tmp/jev.json pi --mode rpc --no-session -e spikes/route/jev.ts < /dev/null
//
// JUDGE_MODEL names another judge as provider/model. JUDGE_LIMIT asks only about the first few.
// JUDGE_ARMS names the ways of asking to try, of those below, with commas between: "mode" unless said.
import { readFileSync, writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { asking, tierOf } from "../../pi-mode/route/judge.ts";
import { DEFAULT_TIERS } from "../../pi-mode/route/router.ts";
import { judgeFrom } from "../../pi-mode/route/tiers.ts";

const SIZE = { fast: "small", standard: "middle", deep: "large" } as const;

type Change = { asked: string; size: string; rule: string; before?: { asked: string; change: string; around?: string } };

/** Other ways of asking, to try against the mode's own: several narrower questions in one call. */
const NARROW = {
  kind: {
    type: "choice" as const,
    instructions:
      "A designer is looking at a user interface in their browser and thinking out loud. Each thought is turned into a change to the interface's code. What does `thought` ask for? It often carries on from `thought_before` and the change made for it, `change_before` (lines taken away are marked -, lines put in +).",
    criteria: {
      adjust: "Changing a property of something already on screen: a value, colour, size, spacing, position, wording, or hiding or removing one thing",
      add: "Putting something on screen that is not there yet: a new element, control, block of content or behaviour",
      rework: "Rearranging, replacing or rebuilding a part of the screen, or showing several versions side by side",
      nothing: "Nothing to be seen is asked for: a remark, a doubt, thanks, or half a sentence",
    },
  },
  reach: {
    type: "choice" as const,
    instructions: "How much of what is on screen does `thought` touch?",
    criteria: { one: "One element", few: "Two to four elements, or one group of them", many: "A whole section, or much of the screen" },
  },
  code: {
    type: "choice" as const,
    instructions: "How much code will have to be written to do what `thought` asks?",
    criteria: { lines: "One to three lines changed", block: "Four to twenty lines", lots: "More than twenty lines" },
  },
};

/** The ways of asking that are tried: which questions, and whether the code being worked on is shown. */
const ARMS: Record<string, (change: Change) => { state: Record<string, unknown>; questions: Record<string, unknown> }> = {
  // The mode's own question, with the words and the change before. (It was "how big is the change" when the
  // first run was made, and has been "how many lines of code" since: see the README.)
  mode: (change) => asking({ asked: change.asked, before: change.before }),
  // The same, and the code around the last change, as it stands.
  "mode+code": (change) => {
    const asked = asking({ asked: change.asked, before: change.before });
    return { state: { ...asked.state, code_now: change.before?.around ?? "" }, questions: { size: { ...asked.questions.size, instructions: `${asked.questions.size.instructions} \`code_now\` is the code being worked on, as it stands.` } } };
  },
  // Narrower questions, with the words and the change before.
  narrow: (change) => ({ state: asking({ asked: change.asked, before: change.before }).state, questions: NARROW }),
  // Narrower questions and the code.
  "narrow+code": (change) => ({
    state: { ...asking({ asked: change.asked, before: change.before }).state, code_now: change.before?.around ?? "" },
    questions: { ...NARROW, kind: { ...NARROW.kind, instructions: `${NARROW.kind.instructions} \`code_now\` is the code being worked on, as it stands.` } },
  }),
};

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    const out = process.env.JUDGE_OUT!;
    try {
      const sample: Change[] = JSON.parse(readFileSync(process.env.JUDGE_SAMPLE!, "utf8")).slice(0, Number(process.env.JUDGE_LIMIT ?? 1e9));
      const setting = judgeFrom(readFileSync(DEFAULT_TIERS, "utf8"))!;
      const [provider, ...rest] = (process.env.JUDGE_MODEL ?? `${setting.provider}/${setting.model}`).split("/");
      const model = ctx.modelRegistry.findOfType("classifier", provider, rest.join("/"));
      if (!model) throw new Error(`pi has no decision model ${provider}/${rest.join("/")}`);
      const arms = (process.env.JUDGE_ARMS ?? "mode").split(",");
      const put = async (asked: { state: Record<string, unknown>; questions: Record<string, unknown> }) => {
        const started = performance.now();
        const result = await ctx.modelRegistry.classify(model, asked as never);
        const ms = performance.now() - started;
        if (result.stopReason !== "stop") return { ms, error: result.errorMessage ?? result.stopReason };
        const answers = Object.fromEntries(Object.entries(result.answers).map(([name, answer]) => [name, answer.type === "choice" ? answer.probabilities : answer]));
        const sizes = answers.size as { small?: number; middle?: number; large?: number } | undefined;
        return { ms, answers, size: sizes ? SIZE[tierOf({ small: sizes.small ?? 0, middle: sizes.middle ?? 0, large: sizes.large ?? 0 })] : undefined, cost: result.usage?.cost?.total ?? 0, tokens: result.usage?.input ?? 0 };
      };
      const rows: unknown[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < sample.length) {
          const change = sample[next++];
          const row: Record<string, unknown> = { asked: change.asked.slice(0, 200), size: change.size, rule: change.rule };
          for (const arm of arms) row[arm] = await put(ARMS[arm](change));
          rows.push(row);
        }
      }));
      writeFileSync(out, JSON.stringify({ model: `${provider}/${rest.join("/")}`, arms, rows }, null, 1));
    } catch (error) {
      writeFileSync(out, JSON.stringify({ error: String(error) }));
    }
    ctx.shutdown();
  });
}
