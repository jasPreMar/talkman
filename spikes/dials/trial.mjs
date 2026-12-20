// A trial of the dials' side agent on a real model. It costs money: run it only with Jason's say.
//
// Each case is one ordinary change to a React file, as a run of Talkman would leave it: the designer's words,
// the file before and the file after. The real side agent (pi-mode/dials/side.ts) is asked for dials, in a
// folder of its own, and what it wrote is read by the real check (pi-mode/dials/bake.ts). Recorded for each:
// whether the shape was kept, how long it took, which dials were chosen, and whether an unmoved panel bakes
// back to the file as the change left it. What each model wrote is kept in trial/<model>/<case>/.
//
//   cd spikes/dials && node trial.mjs anthropic claude-sonnet-5-5
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bake, check } from "../../pi-mode/dials/bake.ts";
import { importOf } from "../../pi-mode/dials/setup.ts";
import { makeDials } from "../../pi-mode/dials/side.ts";

const here = dirname(fileURLToPath(import.meta.url));
const [provider, model] = process.argv.slice(2);
if (!provider || !model) {
  console.error("usage: node trial.mjs <provider> <model>");
  process.exit(2);
}

const CASES = [
  {
    name: "radius",
    words: "make the card's corners rounder",
    path: "app/card.tsx",
    before: `export function Card({ title, body }: { title: string; body: string }) {
  return (
    <div style={{ borderRadius: 8, padding: 24, background: "#ffffff", boxShadow: "0 1px 3px rgba(0,0,0,0.12)" }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>{title}</h2>
      <p style={{ color: "#555555" }}>{body}</p>
    </div>
  );
}
`,
    after: (text) => text.replace("borderRadius: 8", "borderRadius: 20"),
  },
  {
    name: "colour",
    words: "make the button green",
    path: "app/buy.tsx",
    before: `"use client";

import { useState } from "react";

export function Buy({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      onClick={() => setBusy(true)}
      disabled={busy}
      style={{ background: "#2563eb", color: "#ffffff", padding: "10px 18px", borderRadius: 10, border: "none" }}
    >
      {busy ? "One moment" : label}
    </button>
  );
}
`,
    after: (text) => text.replace("#2563eb", "#16a34a"),
  },
  {
    name: "spring",
    words: "make the panel slide in with more bounce",
    path: "app/drawer.tsx",
    before: `"use client";

import { motion } from "motion/react";

export function Drawer({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <motion.aside
      animate={{ x: open ? 0 : 320 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      style={{ position: "fixed", top: 0, right: 0, width: 320, height: "100%", background: "#111827" }}
    >
      {children}
    </motion.aside>
  );
}
`,
    after: (text) => text.replace("stiffness: 300, damping: 30", "stiffness: 260, damping: 14"),
  },
  {
    name: "class",
    words: "give the list more room between its rows",
    path: "app/list.tsx",
    before: `export function List({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2 p-4">
      {items.map((item) => (
        <li key={item} className="rounded-md bg-white px-3 py-2 text-sm shadow-sm">
          {item}
        </li>
      ))}
    </ul>
  );
}
`,
    after: (text) => text.replace("gap-2", "gap-6"),
  },
  {
    name: "server",
    words: "make the heading bigger",
    path: "app/page.tsx",
    before: `import { headers } from "next/headers";

export default async function Page() {
  const host = (await headers()).get("host");
  return (
    <main style={{ padding: 48 }}>
      <h1 style={{ fontSize: 28, fontWeight: 600 }}>Welcome</h1>
      <p>Served from {host}</p>
    </main>
  );
}
`,
    after: (text) => text.replace("fontSize: 28", "fontSize: 44"),
  },
];

const out = join(here, "trial", model);
mkdirSync(out, { recursive: true });
const results = [];

for (const one of CASES) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-trial-"));
  const file = join(cwd, one.path);
  const after = one.after(one.before);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, after);
  const began = Date.now();
  await makeDials({ cwd, words: one.words, files: [{ path: one.path, before: one.before, after, from: importOf(join(cwd, one.path), join(cwd, "talkman-dials.tsx")) }], provider, model }, new AbortController().signal);
  const seconds = Math.round((Date.now() - began) / 100) / 10;
  const dialled = readFileSync(file, "utf8");
  rmSync(cwd, { recursive: true, force: true });

  const kept = join(out, one.name);
  mkdirSync(kept, { recursive: true });
  writeFileSync(join(kept, "before.tsx"), one.before);
  writeFileSync(join(kept, "after.tsx"), after);
  writeFileSync(join(kept, "dialled.tsx"), dialled);

  const result = { case: one.name, words: one.words, seconds, edited: dialled !== after };
  if (result.edited) {
    const checked = check(after, dialled, importOf(join(cwd, one.path), join(cwd, "talkman-dials.tsx")));
    result.shape = checked.ok ? "kept" : `broken: ${checked.why}`;
    if (checked.ok) {
      result.dials = checked.dials.map((dial) => `${dial.id}: ${dial.paths.join(", ")}`);
      const unmoved = bake(after, dialled, {});
      result.unmoved = unmoved === null ? "could not be baked" : unmoved === after ? "bakes back byte for byte" : "bakes to different text";
      if (unmoved !== null && unmoved !== after) writeFileSync(join(kept, "baked.tsx"), unmoved);
    }
  } else {
    result.shape = "no edit made";
  }
  results.push(result);
  console.log(JSON.stringify(result));
}

writeFileSync(join(out, "results.json"), `${JSON.stringify(results, null, 2)}\n`);
