// Builds all-runs.html in the runs folder: every run's picture, cut to its card, and its numbers.
const fs = require("fs");
const path = require("path");
const sessions = process.argv[2];
const out = process.argv[3];

const runs = [
  { dir: "1-haiku", rank: 4, why: "Acted on nearly everything and was the quickest, and it has your real words in every section. But it looks the roughest: the logo is not the thick bubbly one you asked for, and the middle section is loose with a large gap under it.", name: "1. Haiku", what: "Same test, smallest model", box: [432, 388, 846, 1311], said: 30, changes: 26, med: "3.7", slow: "9.8", cost: "0.02", row: 1 },
  { dir: "2-sonnet", rank: 3, why: "Followed nearly everything, and the layout is close. The bars are thin lines and not the pill shapes you asked for, it made up a name where you gave it the words, and the labels were left as stand-ins.", name: "2. Sonnet", what: "The baseline every change is judged against", box: [480, 524, 798, 1175], said: 35, changes: 30, med: "4.8", slow: "10.3", cost: "0.24", row: 1 },
  { dir: "3-opus", rank: 1, why: "Got through the most, with the bubbly logo, icons drawn from dots, labels out to the sides and your own words in the last two sections. One build error showed on screen and was fixed when you said so.", name: "3. Opus", what: "Same test, largest model. Ran a few seconds over", box: [480, 531, 798, 1168], said: 44, changes: 36, med: "4.2", slow: "7.1", cost: "0.55", row: 1 },
  { dir: "4-sonnet-thinking-low", rank: 5, why: "Answered five half-sentences in words and did nothing. The labels are right, but their lines stretch across the whole card, and the rings are faint.", name: "4. Sonnet, less reasoning", what: "Asked for reasoning off; pi used “low” instead", box: [456, 538, 822, 1161], said: 38, changes: 30, med: "4.8", slow: "9.7", cost: "0.23", row: 2 },
  { dir: "5-sonnet-take-back", rank: 6, why: "Fewest changes. It skipped your request for bigger circles with more space, the bottom text is not what you said, and it filled the card with a coffee shop you never mentioned.", name: "5. Sonnet, take-back", what: "A reply was stopped when you kept talking, with no time limit", box: [496, 585, 782, 1115], said: 29, changes: 23, med: "4.3", slow: "9.9", cost: "0.25", row: 2 },
  { dir: "6-sonnet-file-after-edit", rank: 2, why: "The cleanest Sonnet card, and your words were followed closely, with the header text exactly as you spelled it. It did nothing with your description of the four icons, and it took \u201cpretty close\u201d for an undo.", name: "6. Sonnet, no rereading", what: "The model is handed the file after every edit, so it never reads it again. Take-back off", box: [464, 495, 814, 1204], said: 31, changes: 24, med: "4.8", slow: "6.9", cost: "0.33", row: 2 },
];

// A reread: a reply that reads a file the model had already read or edited.
for (const run of runs) {
  const start = fs.readFileSync(path.join(out, run.dir, "session.txt"), "utf8").trim().slice(0, 24);
  const file = fs.readdirSync(sessions).find((name) => name.startsWith(start));
  const lines = fs.readFileSync(path.join(sessions, file), "utf8").split("\n").filter(Boolean).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return null;
    }
  }).filter(Boolean);
  const seen = new Set();
  let again = 0;
  for (const line of lines) {
    if (line.type !== "message" || line.message.role !== "assistant" || line.message.stopReason === "aborted") continue;
    const calls = (line.message.content || []).filter((part) => part.type === "toolCall");
    if (calls.some((call) => call.name === "read" && seen.has(call.arguments.path))) again += 1;
    for (const call of calls) if (["read", "edit", "write"].includes(call.name)) seen.add(call.arguments.path);
  }
  run.again = again;
}

const H = 600;
const PAD = 12;
const fig = (run) => {
  const [x0, y0, x1, y1] = run.box;
  const s = H / (y1 - y0 + 2 * PAD);
  return `<figure><figcaption>${run.name}<span>${run.what}</span></figcaption><div class="crop" style="width:${Math.round((x1 - x0 + 2 * PAD) * s)}px"><img src="${run.dir}/page.png" alt="the card from run ${run.name}" style="width:${Math.round(1280 * s)}px; left:${-Math.round((x0 - PAD) * s)}px; top:${-Math.round((y0 - PAD) * s)}px"></div></figure>`;
};
const row = (run) => {
  const base = run.dir === "2-sonnet";
  return `<tr${base ? ' class="base"' : ""}><td class="rank">${run.rank}</td><td class="name">${run.name}${base ? " (baseline)" : ""}</td><td class="why">${run.why}</td><td>${run.said}</td><td>${run.changes}</td><td>${run.med} s</td><td>${run.slow} s</td><td>${run.again}</td><td>$${run.cost}</td></tr>`;
};

const html = `<!doctype html>
<meta charset="utf-8">
<title>The card test, every run so far</title>
<style>
  body { margin: 0; padding: 36px 40px 44px; width: 1500px; background: #fff; font: 15px/1.35 -apple-system, "Helvetica Neue", sans-serif; color: #111; }
  h1 { margin: 0 0 4px; font-size: 24px; }
  p.lede { margin: 0 0 28px; color: #555; max-width: 900px; }
  h2 { margin: 36px 0 14px; font-size: 16px; }
  .row { display: flex; gap: 28px; align-items: flex-start; }
  figure { margin: 0; }
  figcaption { margin-bottom: 10px; font-weight: 600; height: 60px; max-width: 330px; }
  figcaption span { display: block; font-weight: 400; color: #666; font-size: 13px; }
  .crop { position: relative; overflow: hidden; height: ${H}px; border: 1px solid #e2e2e2; border-radius: 8px; background: #fff; }
  .crop img { position: absolute; }
  .ref img { height: ${H}px; display: block; border: 1px solid #e2e2e2; border-radius: 8px; }
  table { border-collapse: collapse; font-variant-numeric: tabular-nums; }
  th, td { text-align: right; padding: 7px 16px; border-bottom: 1px solid #e8e8e8; }
  th { font-weight: 600; font-size: 13px; color: #555; vertical-align: bottom; }
  th, td { vertical-align: top; white-space: nowrap; }
  th:first-child, td:first-child { text-align: left; padding-left: 0; }
  td.rank { font-weight: 600; font-size: 18px; }
  th.name, td.name, th.why, td.why { text-align: left; }
  td.name { font-weight: 600; }
  td.why { white-space: normal; width: 520px; color: #333; }
  tr.base td { background: #f6f6f6; }
  p.note { color: #666; font-size: 13px; max-width: 900px; margin: 14px 0 0; }
</style>
<h1>The card test, every run so far</h1>
<p class="lede">Each run is five minutes of you describing the same card out loud, starting from the blank app. Each picture is the page as it stood when you stopped, cut to the card and scaled to one height.</p>
<h2>Three models, same test</h2>
<div class="row">
  <figure class="ref"><figcaption>Your image<span>The design being recreated</span></figcaption><img src="reference.png" alt="the design being recreated"></figure>
  ${runs.filter((run) => run.row === 1).map(fig).join("\n  ")}
</div>
<h2>Changes tried on Sonnet</h2>
<div class="row">
  ${runs.filter((run) => run.row === 2).map(fig).join("\n  ")}
</div>
<h2>Ranked by how well the card matches what you said</h2>
<table>
  <tr><th>Rank</th><th class="name">Run</th><th class="why">Why</th><th>Things<br>you said</th><th>Changes<br>made</th><th>Typical wait,<br>last word to change</th><th>Slow end<br>of the wait</th><th>Times it reread<br>a file</th><th>Cost</th></tr>
  ${[...runs].sort((a, b) => a.rank - b.rank).map(row).join("\n  ")}
</table>
<p class="note">The ranking is my reading of each card against your words in that run, not a measurement. You said different things each time, so a run is only held to what you asked of it. The slow end is the wait that nine changes in ten came in under. A reread is a reply spent reading a file the model had already read or edited. Two runs of the same set-up differ by about half a second on the typical wait, so a smaller gap than that means nothing.</p>
`;
fs.writeFileSync(path.join(out, "all-runs.html"), html);
console.log(runs.map((run) => `${run.dir}: rereads ${run.again}`).join(" | "));
