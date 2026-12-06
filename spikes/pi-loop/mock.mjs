// A stand-in model, so the plumbing can be checked without spending credits.
// It speaks the OpenAI chat API and knows two asks:
//   "Make the main heading blue."  one good edit.
//   "Make the heading bigger."     first an edit that shows nothing, then the real one,
//                                  to prove the loop keeps going when the screen does not change.
// A request with tools gets a tool call (pi); one without gets Pablo's own edit format.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const RULE = ".hero h1 { font-size: 48px; line-height: 1.1; margin: 0 0 16px; color: #111111; }";

export function startMock(appDir) {
  const file = join(appDir, "src/App.tsx");
  let requests = 0;
  const server = createServer((req, res) => {
    if (req.method === "GET") return res.writeHead(200, { "content-type": "application/json" }).end('{"object":"list","data":[]}');
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      requests++;
      const request = JSON.parse(body);
      const all = JSON.stringify(request.messages);
      const results = request.messages.filter((m) => m.role === "tool").length;
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (delta, finish = null) =>
        res.write(`data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", model: request.model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      const end = (finish) => {
        send({}, finish);
        res.write(`data: ${JSON.stringify({ id: "mock", object: "chat.completion.chunk", model: request.model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } })}\n\n`);
        res.end("data: [DONE]\n\n");
      };
      const edit = (oldText, newText, path = "src/App.tsx") => {
        const args = JSON.stringify({ path, edits: [{ oldText, newText }] });
        send({ role: "assistant", content: null, tool_calls: [{ index: 0, id: `call_${requests}`, type: "function", function: { name: "edit", arguments: "" } }] });
        for (let i = 0; i < args.length; i += 40) send({ tool_calls: [{ index: 0, function: { arguments: args.slice(i, i + 40) } }] });
        end("tool_calls");
      };
      const words = (text) => {
        send({ role: "assistant", content: text });
        end("stop");
      };
      const blue = all.includes("main heading blue");
      const bigger = all.includes("heading bigger");
      // The harder app: the button is written in another file.
      const wide = all.includes("plan buttons full width");
      const BUTTON = '<button className="button secondary">';
      if (wide && request.tools?.length) return results === 0 ? edit(BUTTON, '<button className="button secondary" style={{ width: "100%" }}>', "src/components/PricingCard.tsx") : words("Done.");
      if (wide && !all.includes("export function PricingCard")) return words('<elsewhere component="PricingCard">The plan buttons are written in PricingCard.</elsewhere>');
      if (wide) {
        const at = readFileSync(join(appDir, "src/components/PricingCard.tsx"), "utf8").split("\n").findIndex((text) => text.includes(BUTTON)) + 1;
        return words(`<sub line="${at}" label="Full width buttons">button secondary"> ==> button secondary" style={{ width: "100%" }}></sub>`);
      }
      if (request.tools?.length) {
        if (blue && results === 0) return edit("margin: 0 0 16px; color: #111111; }", "margin: 0 0 16px; color: #1d4ed8; }");
        if (bigger && results === 0) return edit("const styles = `", "const styles = `\n  /* heading */");
        if (bigger && results === 1) return edit(".hero h1 { font-size: 48px;", ".hero h1 { font-size: 64px;");
        return words("Done.");
      }
      const line = readFileSync(file, "utf8").split("\n").findIndex((text) => text.includes(".hero h1 {")) + 1;
      if (blue) return words(`<sub line="${line}" label="Heading blue">color: #111111 ==> color: #1d4ed8</sub>`);
      if (bigger) return words(`<sub line="${line}" label="Heading bigger">font-size: 48px ==> font-size: 64px</sub>`);
      return words("<wait/>");
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close(), rule: RULE })),
  );
}
