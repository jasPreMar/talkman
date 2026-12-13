// Puts a sample of recorded changes to the decision model the mode's settings name, through pi, exactly as
// the mode asks it (pi-mode/route/judge.ts), and writes down what it answered and how long it took.
// THIS ASKS A REAL MODEL, which costs money: run it only on Jason's say.
//
//   node spikes/route/judge.mjs SESSIONS_FOLDER --n 200 --dump /tmp/sample.json
//   JUDGE_SAMPLE=/tmp/sample.json JUDGE_OUT=/tmp/jev.json pi --mode rpc --no-session -e spikes/route/jev.ts < /dev/null
//   node spikes/route/judge.mjs --score /tmp/jev.json
//
// JUDGE_MODEL names another judge as provider/model. JUDGE_LIMIT asks only about the first few.
import { readFileSync, writeFileSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { asking, tierOf } from "../../pi-mode/route/judge.ts";
import { DEFAULT_TIERS } from "../../pi-mode/route/router.ts";
import { judgeFrom } from "../../pi-mode/route/tiers.ts";

const SIZE = { fast: "small", standard: "middle", deep: "large" } as const;

export default function (pi: ExtensionAPI) {
  pi.on("session_start", async (_event, ctx) => {
    const out = process.env.JUDGE_OUT!;
    try {
      const sample = JSON.parse(readFileSync(process.env.JUDGE_SAMPLE!, "utf8")).slice(0, Number(process.env.JUDGE_LIMIT ?? 1e9));
      const setting = judgeFrom(readFileSync(DEFAULT_TIERS, "utf8"))!;
      const [provider, ...rest] = (process.env.JUDGE_MODEL ?? `${setting.provider}/${setting.model}`).split("/");
      const model = ctx.modelRegistry.findOfType("classifier", provider, rest.join("/"));
      if (!model) throw new Error(`pi has no decision model ${provider}/${rest.join("/")}`);
      const put = async (seen: { asked: string; before?: { asked: string; change: string } }) => {
        const started = performance.now();
        const result = await ctx.modelRegistry.classify(model, asking(seen));
        const ms = performance.now() - started;
        const answer = result.stopReason === "stop" ? result.answers.size : undefined;
        if (answer?.type !== "choice") return { ms, error: result.errorMessage ?? result.stopReason, usage: result.usage };
        const { small = 0, middle = 0, large = 0 } = answer.probabilities;
        return { ms, sizes: { small, middle, large }, size: SIZE[tierOf({ small, middle, large })], likeliest: answer.value, usage: result.usage };
      };
      const rows: unknown[] = [];
      let next = 0;
      await Promise.all(Array.from({ length: 4 }, async () => {
        while (next < sample.length) {
          const change = sample[next++];
          const words = await put({ asked: change.asked });
          const seen = await put({ asked: change.asked, before: change.before });
          rows.push({ asked: change.asked.slice(0, 200), size: change.size, rule: change.rule, words, seen });
        }
      }));
      writeFileSync(out, JSON.stringify({ model: `${provider}/${rest.join("/")}`, rows }, null, 1));
    } catch (error) {
      writeFileSync(out, JSON.stringify({ error: String(error) }));
    }
    ctx.shutdown();
  });
}
