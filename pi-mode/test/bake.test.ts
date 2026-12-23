import assert from "node:assert/strict";
import { test } from "node:test";
import { bake, check as checkAny, heard, lineIn } from "../dials/bake.ts";

/** The one import line the side agent is given for these files: they sit beside Talkman's mount file. */
const FROM = "./talkman-dials";
/** The check as the side agent's work is judged: with the import the file was given. */
const check = (plain: string, dialled: string, from = FROM) => checkAny(plain, dialled, from);

// A file as a step left it, and the same file with a panel of dials added by the side agent.
const PLAIN = `import { Shell } from "./shell";

export function Card() {
  return (
    <div className="card" style={{ borderRadius: 16 }}>
      <p>Don't wait</p>
    </div>
  );
}
`;

const CALL = `const p = useDialKit("Card", { radius: [16, 0, 64], tint: "#ff5500", on: true, motion: { type: "spring", visualDuration: 0.3, bounce: 0.2 }, shadow: { blur: [24, 0, 100] } }, { id: "talkman:card" });`;

const DIALLED = `import { useDialKit } from "./talkman-dials";
import { Shell } from "./shell";

export function Card() {
  ${CALL}
  return (
    <div className="card" style={{ borderRadius: p.radius, color: p.tint, opacity: p.on ? 1 : 0, boxShadow: \`0 0 \${p.shadow.blur}px black\` }} data-motion={p.motion}>
      <p>Don't wait</p>
    </div>
  );
}
`;

const VALUES = { "talkman:card": { radius: 20, tint: "#000", on: false, motion: { type: "spring", visualDuration: 0.5, bounce: 0 }, "shadow.blur": 8 } };

const BAKED = `import { Shell } from "./shell";

export function Card() {
  return (
    <div className="card" style={{ borderRadius: 20, color: "#000", opacity: false ? 1 : 0, boxShadow: "0 0 8px black" }} data-motion={{ type: "spring", visualDuration: 0.5, bounce: 0 }}>
      <p>Don't wait</p>
    </div>
  );
}
`;

/** The dialled file with one piece of it changed; fails loudly if the piece is not there. */
const swap = (from: string, to: string, text = DIALLED) => {
  assert.ok(text.includes(from), `fixture has ${from}`);
  return text.replace(from, to);
};

const refused = (dialled: string, why: RegExp, plain = PLAIN) => {
  const got = check(plain, dialled);
  assert.equal(got.ok, false, `refused: ${dialled}`);
  if (!got.ok) assert.match(got.why, why);
};

test("check accepts the strict shape and lists each dial's paths in the order of the config", () => {
  assert.deepEqual(check(PLAIN, DIALLED), {
    ok: true,
    client: false,
    dials: [{ id: "talkman:card", name: "p", title: "Card", paths: ["radius", "tint", "on", "motion", "shadow.blur"] }],
  });
});

test("check refuses an id that does not start talkman:", () => {
  refused(swap(`id: "talkman:card"`, `id: "card"`), /"card".*talkman:/);
});

test("check refuses a call with no id", () => {
  refused(swap(`, { id: "talkman:card" })`, `)`), /no id/);
});

test("check refuses a destructured call", () => {
  refused(swap(`const p = useDialKit`, `const { radius } = useDialKit`), /destructured/);
});

test("check refuses the values passed whole", () => {
  refused(swap(`data-motion={p.motion}`, `data-motion={fn(p)}`), /p is used whole/);
  refused(swap(`data-motion={p.motion}`, `data-motion={p.motion} {...p}`), /p is used whole/);
});

test("check refuses useDialKitController", () => {
  refused(swap(`  return (`, `  const c = useDialKitController();\n  return (`), /useDialKitController/);
});

test("check refuses an action control", () => {
  refused(swap(`on: true,`, `on: true, reset: { type: "action" },`), /action/);
});

test("check refuses two useDialKit calls in one component", () => {
  refused(swap(`  return (`, `  const q = useDialKit("More", { gap: 4 }, { id: "talkman:more" });\n  return (`), /two useDialKit calls/);
});

test("check refuses a read of a key the config does not have", () => {
  refused(swap(`color: p.tint`, `color: p.size`), /p\.size/);
  refused(swap(`\${p.shadow.blur}`, `\${p.shadow}`), /p\.shadow/);
});

test("check refuses \"use client\" added to a file the server must run", () => {
  const client = (text: string) => `"use client";\n${text}`;
  refused(client(swap(`export function Card`, `export default async function Card`)), /use client.*async/);
  refused(client(swap(`import { Shell }`, `import "server-only";\nimport { Shell }`)), /server-only/, swap(`import { Shell }`, `import "server-only";\nimport { Shell }`, PLAIN));
  refused(client(swap(`import { Shell }`, `import { headers } from "next/headers";\nimport { Shell }`)), /next\/headers/);
});

test("check says when \"use client\" was added, and only then", () => {
  const added = check(PLAIN, `"use client";\n${DIALLED}`);
  assert.equal(added.ok && added.client, true);
  const there = check(`"use client";\n${PLAIN}`, `"use client";\n${DIALLED}`);
  assert.equal(there.ok, true);
  assert.equal(there.ok && there.client, false);
});

test("bake puts each value in place of its read and takes the call and its import away", () => {
  assert.equal(bake(PLAIN, DIALLED, VALUES), BAKED);
});

test("bake takes out a \"use client\" it added, and keeps one that was there", () => {
  assert.equal(bake(PLAIN, `"use client";\n${DIALLED}`, VALUES), BAKED);
  assert.equal(bake(`"use client";\n${PLAIN}`, `"use client";\n${DIALLED}`, VALUES), `"use client";\n${BAKED}`);
});

test("bake changes only whole reads in code, never a longer key or text that looks like one", () => {
  const plain = `export function Tile() {
  return <div>p.radius</div>;
}
`;
  const dialled = `import { useDialKit } from "./talkman-dials";
export function Tile() {
  const p = useDialKit("Tile", { radius: 8, radiusLarge: 24 }, { id: "talkman:tile" });
  // p.radius is the small one
  const note = "p.radius";
  const more = 'p.radius';
  const label = \`p.radius is \${p.radius}\`;
  return <div title={note} data-big={p.radiusLarge}>p.radius {p.radius}</div>;
}
`;
  const baked = `export function Tile() {
  // p.radius is the small one
  const note = "p.radius";
  const more = 'p.radius';
  const label = "p.radius is 12";
  return <div title={note} data-big={40}>p.radius {12}</div>;
}
`;
  assert.equal(bake(plain, dialled, { "talkman:tile": { radius: 12, radiusLarge: 40 } }), baked);
});

test("bake keeps what else the file imports from dialkit", () => {
  const plain = PLAIN.replace(`import { Shell }`, `import { DialRoot } from "dialkit";\nimport { Shell }`);
  const dialled = DIALLED.replace(`import { Shell }`, `import { DialRoot } from "dialkit";\nimport { Shell }`);
  assert.equal(check(plain, dialled).ok, true);
  const baked = BAKED.replace(`import { Shell }`, `import { DialRoot } from "dialkit";\nimport { Shell }`);
  assert.equal(bake(plain, dialled, VALUES), baked);
});

test("bake gives null for a value of the wrong kind", () => {
  assert.notEqual(bake(PLAIN, DIALLED, VALUES), null);
  assert.equal(bake(PLAIN, DIALLED, { "talkman:card": { ...VALUES["talkman:card"], radius: "20" } }), null);
});

// What the config itself says each dial starts at.
const DEFAULTS_BAKED = BAKED.replace("borderRadius: 20", "borderRadius: 16").replace('color: "#000"', 'color: "#ff5500"').replace("opacity: false", "opacity: true").replace("0 0 8px", "0 0 24px").replace("visualDuration: 0.5, bounce: 0 }", "visualDuration: 0.3, bounce: 0.2 }");

test("a panel, or a dial, with no value told bakes with the value its own config starts at", () => {
  assert.equal(bake(PLAIN, DIALLED, {}), DEFAULTS_BAKED);
  const { "shadow.blur": _, ...rest } = VALUES["talkman:card"];
  assert.equal(bake(PLAIN, DIALLED, { "talkman:card": rest }), BAKED.replace("0 0 8px", "0 0 24px"));
});

test("text, colour and select start at their default; a select with none written and no value cannot be baked", () => {
  const plain = `export function Tag() {\n  return <b title="b" data-c="#000">Hi</b>;\n}\n`;
  const config = (select: string) => `{ label: { type: "text", default: "Hi" }, ink: { type: "color", default: "#000" }, pick: ${select} }`;
  const dialled = (select: string) => `import { useDialKit } from "./talkman-dials";\nexport function Tag() {\n  const t = useDialKit("Tag", ${config(select)}, { id: "talkman:tag" });\n  return <b title={t.pick} data-c={t.ink}>{t.label}</b>;\n}\n`;
  assert.equal(bake(plain, dialled(`{ type: "select", options: ["a", "b"], default: "b" }`), {}), `export function Tag() {\n  return <b title={"b"} data-c={"#000"}>{"Hi"}</b>;\n}\n`);
  assert.equal(bake(plain, dialled(`{ type: "select", options: ["a", "b"] }`), {}), null);
  assert.notEqual(bake(plain, dialled(`{ type: "select", options: ["a", "b"] }`), { "talkman:tag": { pick: "a" } }), null);
});

test("bake works from the file as it is now: a change made beside the dials is kept, and the dials go", () => {
  const now = swap(`      <p>Don't wait</p>`, `      <p>Don't wait</p>\n      <p>Added by hand</p>`);
  assert.equal(bake(PLAIN, now, VALUES), BAKED.replace(`      <p>Don't wait</p>`, `      <p>Don't wait</p>\n      <p>Added by hand</p>`));
  const indented = DIALLED.replace(/\n {4}</g, "\n      <");
  const baked = bake(PLAIN, indented, VALUES);
  assert.ok(baked && !baked.includes("useDialKit") && !baked.includes("dialkit"), String(baked));
  assert.match(baked!, /\n {6}<div className="card" style=\{\{ borderRadius: 20/);
});

test("bake gives null when the file is not in shape", () => {
  assert.notEqual(bake(PLAIN, DIALLED, VALUES), null);
  assert.equal(bake(PLAIN, swap(`color: p.tint`, `color: p.size`), VALUES), null);
});

test("bake keeps a negative number or a spring a valid expression where it lands", () => {
  const dialled = `import { useDialKit } from "./talkman-dials";

export function Move() {
  const p = useDialKit("Move", { x: [0, -50, 50], spring: { type: "spring", visualDuration: 0.3, bounce: 0.2 } }, { id: "talkman:move" });
  const go = () => p.spring;
  return <div style={{ left: 2 ** p.x, width: p.x.toFixed(1) }} data-go={go} />;
}
`;
  const out = bake("", dialled, { "talkman:move": { x: -5, spring: { type: "spring", visualDuration: 0.4, bounce: 0.1 } } });
  assert.ok(out);
  assert.match(out, /const go = \(\) => \(\{ type: "spring", visualDuration: 0\.4, bounce: 0\.1 \}\);/);
  assert.match(out, /left: 2 \*\* \(-5\), width: \(-5\)\.toFixed\(1\)/);
});

test("a file that uses DialKit's own useDialKit is refused, since Talkman's would have its name", () => {
  const mine = `export function Mine() {
  const m = useDialKit("Mine", { size: 3 });
  return <i>{m.size}</i>;
}
`;
  const plain = `import { useDialKit } from "dialkit";\n${PLAIN}\n${mine}`;
  refused(`import { useDialKit } from "dialkit";\n${DIALLED}\n${mine}`, /already uses DialKit's own useDialKit/, plain);
});

test("a file from a session before the mount had its hook, its useDialKit from dialkit, still bakes; one written by hand beside it is left in place", () => {
  const mine = `export function Mine() {
  const m = useDialKit("Mine", { size: 3 });
  return <i>{m.size}</i>;
}
`;
  const old = DIALLED.replace(`from "./talkman-dials"`, `from "dialkit"`);
  assert.equal(bake(PLAIN, old, VALUES), BAKED);
  assert.deepEqual(checkAny(PLAIN, old).ok, true, "read as a file already up");
  assert.equal(check(PLAIN, old).ok, false, "never taken from the side agent");
  const plain = `import { useDialKit } from "dialkit";\n${PLAIN}\n${mine}`;
  const dialled = `import { useDialKit } from "dialkit";\n${old.replace(`import { useDialKit } from "dialkit";\n`, "")}\n${mine}`;
  const got = checkAny(plain, dialled);
  assert.equal(got.ok, true, JSON.stringify(got));
  assert.deepEqual(got.ok && got.dials.map((dial) => dial.id), ["talkman:card"]);
  assert.equal(bake(plain, dialled, VALUES), `import { useDialKit } from "dialkit";\n${BAKED}\n${mine}`);
});

test("check takes Talkman's useDialKit only from the line given for the file", () => {
  const from = (line: string) => swap(`import { useDialKit } from "./talkman-dials";`, line);
  assert.equal(check(PLAIN, from(`import { useDialKit } from "../talkman-dials";`), "../talkman-dials").ok, true);
  refused(DIALLED.replace("./talkman-dials", "../talkman-dials"), /useDialKit is imported from "\.\.\/talkman-dials", not from "\.\/talkman-dials"/);
  refused(from(`import { useDialKit } from "dialkit";`), /useDialKit is imported from "dialkit", not from "\.\/talkman-dials"/);
  refused(from(`import { useDialKit } from "@/talkman-dials";`), /useDialKit is imported from "@\/talkman-dials", not from "\.\/talkman-dials"/);
  refused(from(""), /useDialKit is not imported from "\.\/talkman-dials"/);
  assert.equal(whereOf(from(`import { useDialKit } from "dialkit";`)), `useDialKit is imported from "dialkit", not from "./talkman-dials", line 1`);
});

test("check refuses a file it cannot read surely", () => {
  refused(swap(`  return (`, `  const s = "open;\n  return (`), /could not be read/);
});

/** Where check gave up, for one it refuses. */
const whereOf = (dialled: string, plain = PLAIN) => {
  const got = check(plain, dialled);
  assert.equal(got.ok, false, `refused: ${dialled}`);
  return got.ok ? "" : got.where ?? "";
};

test("a refusal says in full where check gave up: what it found and its line in the dialled text; a file it cannot read gives the line even in the short reason", () => {
  // Line 6 of the dialled text: two imports, a blank line, the component, the call, then this.
  const regex = swap(`  return (`, `  if (s) {} /p.radius/.test(s);\n  return (`);
  assert.equal(check(PLAIN, regex).ok ? "" : (check(PLAIN, regex) as { why: string }).why, "the file could not be read surely at line 6");
  assert.equal(whereOf(regex), "the file could not be read surely at line 6: a / that may start a regular expression or divide");
  assert.equal(whereOf(swap(`  return (`, `  const s = "open;\n  return (`)), "the file could not be read surely at line 6: a string that is not closed on its line");
  assert.equal(whereOf(swap(`id: "talkman:card"`, `id: "card"`)), `the id "card" does not start with talkman:, line 5`);
  assert.equal(whereOf(swap(`data-motion={p.motion}`, `data-motion={fn(p)}`)), "p is used whole, not as p.key, line 7");
  assert.equal(whereOf(DIALLED, swap("export function", "export function Other() { return /x/ }\nexport function", PLAIN).replace("/x/ }", "/x }")), "the step's file could not be read surely at line 3 of it: a regular expression that is not closed on its line");
  assert.equal(whereOf(DIALLED.slice(0, -2)), "the file could not be read surely at line 11: a bracket, string or element left open at the end");
});

test("an attribute's value joined to more code is refused with its line, and named as what it is", () => {
  const joined = swap(`<div className="card"`, `<div className="card " + p.tint`);
  const got = check(PLAIN, joined);
  assert.equal(got.ok, false);
  if (got.ok) return;
  assert.equal(got.why, "the file could not be read surely at line 7");
  assert.equal(got.where, "the file could not be read surely at line 7: an attribute's value must be one string or one {expression}");
  assert.equal(got.line, 7);
  // After an attribute's {expression} too.
  const after = swap(`data-motion={p.motion}`, `data-motion={p.motion} + 1`);
  assert.match(whereOf(after), /an attribute's value must be one string or one \{expression\}$/);
  // Any other stray mark in a tag is named as it is.
  assert.match(whereOf(swap(`<div className="card"`, `<div % className="card"`)), /a % inside an element's tag$/);
});

test("check reads a comment inside an element's tag and a division after a non-null assertion", () => {
  const dialled = swap(`data-motion={p.motion}>`, `data-motion={p.motion}\n      // a note\n      /* another */\n      data-n={list[0]! / 2}>`);
  assert.equal(check(PLAIN, dialled).ok, true, JSON.stringify(check(PLAIN, dialled)));
});

// What a review found: inputs that were accepted and baked wrong. Each must now bake right or be refused.

test("a slash after a closing brace is refused when the line could hold a regular expression or a division", () => {
  const regex = swap(`  return (`, `  if (s) {} /p.radius/.test(s);\n  return (`);
  refused(regex, /could not be read/);
  assert.equal(bake(PLAIN, regex, VALUES), null);
  const sure = swap(`  return (`, `  const half = (p.radius + 1) / 2;\n  return (`);
  assert.match(bake(PLAIN, sure, VALUES) ?? "", /const half = \(20 \+ 1\) \/ 2;/);
});

test("a slash after a closing bracket divides, however many slashes its line holds", () => {
  // After a bracketed value, an index, a call, a ++ and a non-null assertion: each is a value, so each slash divides.
  for (const line of [
    "const a = (p.radius * Math.PI) / 180 + s / 126;",
    "const a = list[0] / 2 + p.radius / 3;",
    "const a = Math.max(s, 1) / 2 / p.radius;",
    "let i = 0; i++ / 2 + p.radius / 3;",
    "const a = (s as number)! / 2 + p.radius / 3;",
    "const a = s.if(1) / 2 + p.radius / 3;",
    "const a = s?.for(1) / 2 + p.radius / 3;",
  ]) {
    const dialled = swap(`  return (`, `  ${line}\n  return (`);
    const got = check(PLAIN, dialled);
    assert.equal(got.ok, true, `${line}: ${JSON.stringify(got)}`);
    assert.ok(bake(PLAIN, dialled, VALUES)?.includes(line.replace("p.radius", "20")), line);
  }
});

test("a slash after the head of an if, a while or a for starts a regular expression, and a name in it is no read", () => {
  for (const head of ["if (s)", "while (s)", "for (;;)", "for await (const x of s)", "if ((s))"]) {
    const dialled = swap(`  return (`, `  ${head} /p.radius/.test(s);\n  return (`);
    const got = check(PLAIN, dialled);
    assert.equal(got.ok, true, `${head}: ${JSON.stringify(got)}`);
    assert.ok(bake(PLAIN, dialled, VALUES)?.includes(`  ${head} /p.radius/.test(s);\n`), head);
  }
});

test("anything after the call but a semicolon and the end of the line is refused", () => {
  for (const tail of [`, q = 5;`, ` as any;`, `!;`, `.radius;`, `; const q = 1;`]) refused(swap(`{ id: "talkman:card" });`, `{ id: "talkman:card" })${tail}`), /useDialKit/);
  refused(swap(`  const p = useDialKit`, `  let x = 1; const p = useDialKit`), /useDialKit/);
  refused(swap(`{ id: "talkman:card" });\n  return (`, `{ id: "talkman:card" })\n  ;(x)\n  return (`), /useDialKit/);
});

test("every useDialKit in the code is accounted for", () => {
  refused(swap(`= useDialKit("Card"`, `= useDialKit<any>("Card"`), /useDialKit/);
  refused(swap(`  return (`, `  const h = useDialKit;\n  return (`), /useDialKit/);
  refused(swap(`  return (`, `  const h = kit.useDialKit("X", {}, { id: "talkman:x" });\n  return (`), /useDialKit/);
});

test("each shape of import bakes to a valid import with only useDialKit gone, or is refused", () => {
  // As a session before the mount had its hook wrote them, with useDialKit from dialkit beside other names.
  const imported = (line: string) => swap(`import { useDialKit } from "./talkman-dials";`, line);
  const baked = (line: string) => BAKED.replace(`import { Shell }`, `${line}\nimport { Shell }`);
  assert.equal(bake(PLAIN, imported(`import { type DialConfig, useDialKit } from "dialkit";`), VALUES), baked(`import { type DialConfig } from "dialkit";`));
  assert.equal(bake(PLAIN, imported(`import DK, { useDialKit } from "dialkit";`), VALUES), baked(`import DK from "dialkit";`));
  assert.equal(bake(PLAIN, imported(`import {\n  DialRoot,\n  useDialKit,\n} from "dialkit";`), VALUES), baked(`import {\n  DialRoot,\n} from "dialkit";`));
  assert.equal(bake(PLAIN, imported(`import { useDialKit, DialRoot } from "dialkit";`), VALUES), baked(`import { DialRoot } from "dialkit";`));
  refused(imported(`import { useDialKit as useKit } from "./talkman-dials";`), /useDialKit/);
  refused(imported(`import { type useDialKit } from "./talkman-dials";`), /useDialKit/);
  refused(imported(`import * as D from "./talkman-dials";`), /useDialKit/);
  assert.equal(bake(PLAIN, imported(`import { useDialKit as useKit } from "./talkman-dials";`), VALUES), null);
});

test("check and bake never throw, whatever they are given", () => {
  const texts = [DIALLED, DIALLED.replace(`import { useDialKit }`, `import DK, { useDialKit }`)];
  for (const text of texts) {
    for (let cut = 0; cut <= text.length; cut += 1) {
      const part = text.slice(0, cut);
      assert.doesNotThrow(() => check(PLAIN, part));
      assert.doesNotThrow(() => bake(PLAIN, part, VALUES));
      assert.doesNotThrow(() => check(part, DIALLED));
    }
  }
});

test("\"use client\" is found as the first statement, however it is written, and taken out again", () => {
  for (const [head, line] of [
    ["// a note\n", `"use client";\n`],
    ["﻿", `"use client";\n`],
    ["", `'use client'\n`],
    ["", `"use client" ;\n`],
    ["/* a note */\n", `'use client';\n`],
  ]) {
    const plain = head + PLAIN;
    const dialled = head + line + DIALLED;
    const got = check(plain, dialled);
    assert.equal(got.ok && got.client, true, `${JSON.stringify(head + line)} ${JSON.stringify(got)}`);
    assert.equal(bake(plain, dialled, VALUES), head + BAKED);
    const server = (text: string) => text.replace(`export function Card`, `export default async function Card`);
    refused(server(dialled), /use client.*async/, server(plain));
    const marked = (text: string) => text.replace(`import { Shell }`, `import "server-only";\nimport { Shell }`);
    refused(marked(dialled), /server-only/, marked(plain));
  }
  refused(swap(`import { Shell } from "./shell";\n`, `import { Shell } from "./shell";\n"use client";\n`), /use client/);
});

test("a second dialled call anywhere in the same component is refused", () => {
  refused(swap(`  return (`, `  if (x) {\n    const q = useDialKit("Q", { a: 1 }, { id: "talkman:q" });\n    use(q.a);\n  }\n  return (`), /two useDialKit calls/);
});

test("a file with CRLF line ends bakes with CRLF throughout and no stray line", () => {
  const crlf = (text: string) => text.replace(/\n/g, "\r\n");
  assert.equal(bake(crlf(PLAIN), crlf(DIALLED), VALUES), crlf(BAKED));
});

test("an object value at the start of a statement is put in parentheses", () => {
  const out = bake(PLAIN, swap(`  return (`, `  p.motion.bounce;\n  return (`), VALUES);
  assert.match(out ?? "", /\n {2}\(\{ type: "spring", visualDuration: 0\.5, bounce: 0 \}\)\.bounce;\n/);
});

test("a read used as a type is refused", () => {
  refused(swap(`  return (`, `  const r: typeof p.radius = 1;\n  return (`), /typeof/);
});

test("the call written out in a comment of the step's file does not make it hand-written", () => {
  const got = check(`// ${CALL}\n${PLAIN}`, DIALLED);
  assert.equal(got.ok, true, JSON.stringify(got));
  assert.deepEqual(got.ok && got.dials.map((dial) => dial.id), ["talkman:card"]);
});

test("bake gives null for each file check refuses, so a slip in one check still leaves no broken file", () => {
  const outOfShape = [
    swap(`data-motion={p.motion}`, `data-motion={fn(p)}`),
    swap(`  return (`, `  const h = useDialKit;\n  return (`),
    swap(`  return (`, `  if (x) {\n    const q = useDialKit("Q", { a: 1 }, { id: "talkman:q" });\n    use(q.a);\n  }\n  return (`),
    swap(`color: p.tint`, `color: p.size`),
    swap(`{ id: "talkman:card" });`, `{ id: "talkman:card" }), q = 5;`),
  ];
  for (const dialled of outOfShape) {
    assert.equal(bake(PLAIN, dialled, { ...VALUES, "talkman:q": { a: 2 } }), null, dialled);
  }
});

test("values a page tells are read in either shape: folder paths flat or nested, a spring kept whole, the id with or without talkman:", () => {
  const got = check(PLAIN, DIALLED);
  assert.ok(got.ok);
  const dials = got.ok ? got.dials : [];
  const nested = { card: { radius: 20, tint: "#000", on: false, motion: { type: "spring", visualDuration: 0.5, bounce: 0 }, shadow: { blur: 8 } } };
  assert.deepEqual(heard(nested, dials), VALUES);
  assert.deepEqual(heard(VALUES, dials), VALUES);
  assert.equal(bake(PLAIN, DIALLED, heard(nested, dials)), bake(PLAIN, DIALLED, VALUES));
  assert.deepEqual(heard({ "talkman:other": { x: 1 }, card: "not a panel", nothing: null }, dials), {});
});

test("a line of the dialled file is found in the baked one: a line kept or changed in place moves up past the lines taken out", () => {
  const lineOf = (text: string, piece: string) => text.split("\n").findIndex((line) => line.includes(piece)) + 1;
  for (const piece of ["export function Card", "<div className", "Don't wait", "</div>", "  );"]) {
    assert.equal(lineIn(DIALLED, BAKED, lineOf(DIALLED, piece)), lineOf(BAKED, piece), piece);
  }
  // The call's own line is gone: the line after it stands for it.
  assert.equal(lineIn(DIALLED, BAKED, lineOf(DIALLED, "useDialKit(")), lineOf(BAKED, "return ("));
  assert.equal(lineIn(DIALLED, DIALLED, 7), 7);
  // A line taken out just above a line changed in place.
  const before = "import { useDialKit } from \"./talkman-dials\";\nexport function P() {\n  const d = useDialKit(\"P\", { s: 32 }, { id: \"talkman:p\" });\n  return <h1 style={{ fontSize: d.s }}>Hi</h1>;\n}\n";
  const after = "export function P() {\n  return <h1 style={{ fontSize: 40 }}>Hi</h1>;\n}\n";
  assert.equal(lineIn(before, after, 4), 2);
  assert.equal(lineIn(before, after, 3), 2);
  assert.equal(lineIn(before, after, 5), 3);
  assert.equal(lineIn("a\nb\n", "a\n", 9), 2);
});

test("an import taken out from the first line, with a blank line after it, leaves no blank first line", () => {
  const plain = "export function Card() {\n  return <div style={{ borderRadius: 16 }} />;\n}\n";
  const dialled = 'import { useDialKit } from "./talkman-dials";\n\nexport function Card() {\n  const d = useDialKit("Card", { radius: [16, 0, 64] }, { id: "talkman:card" });\n  return <div style={{ borderRadius: d.radius }} />;\n}\n';
  assert.equal(bake(plain, dialled, { "talkman:card": { radius: 30 } }), plain.replace("16", "30"));
  // A file that began with a blank line of its own keeps it.
  assert.equal(bake(`\n${plain}`, `\n${dialled}`, { "talkman:card": { radius: 30 } }), `\n\n${plain.replace("16", "30")}`);
});

// A template that holds only values the bake writes is written as an ordinary string.
const BOX_PLAIN = `export function Box() {\n  return <div style={{ padding: "10px 18px", gap: "24px" }} />;\n}\n`;
const boxDialled = (padding: string, gap = "`${b.gap}px`", config = "{ paddingY: [10, 0, 40], paddingX: [18, 0, 40], gap: [24, 0, 64] }") =>
  `import { useDialKit } from "./talkman-dials";\nexport function Box() {\n  const b = useDialKit("Box", ${config}, { id: "talkman:box" });\n  return <div style={{ padding: ${padding}, gap: ${gap} }} />;\n}\n`;

test("a template that holds only baked numbers is written as a double-quoted string", () => {
  assert.equal(bake(BOX_PLAIN, boxDialled("`${b.paddingY}px ${b.paddingX}px`"), {}), BOX_PLAIN);
  assert.equal(bake(BOX_PLAIN, boxDialled("`${b.paddingY}px ${b.paddingX}px`"), { "talkman:box": { paddingY: 12, gap: 28 } }), BOX_PLAIN.replace("10px", "12px").replace("24px", "28px"));
});

test("a template with an expression the bake did not write is left a template, with the value put in as now", () => {
  assert.equal(bake(BOX_PLAIN, boxDialled("`${b.paddingY}px ${size}px`"), {}), BOX_PLAIN.replace('"10px 18px"', "`${10}px ${size}px`"));
});

test("a tagged template is left as it is, with the value put in", () => {
  const plain = "export function Box() {\n  return <div className={css`gap: 24px;`} />;\n}\n";
  const dialled = `import { useDialKit } from "./talkman-dials";\nexport function Box() {\n  const b = useDialKit("Box", { gap: [24, 0, 64] }, { id: "talkman:box" });\n  return <div className={css\`gap: \${b.gap}px;\`} />;\n}\n`;
  assert.equal(bake(plain, dialled, {}), plain.replace("gap: 24px;", "gap: ${24}px;"));
});

test("a template whose text has a double quote or a backslash folds with them escaped, and so does a baked string", () => {
  const plain = 'export function Box() {\n  return <div title="x" />;\n}\n';
  const dialled = `import { useDialKit } from "./talkman-dials";\nexport function Box() {\n  const b = useDialKit("Box", { word: { type: "text", default: "hi" } }, { id: "talkman:box" });\n  return <div title={\`say "\${b.word}" \\\\ \\\`ok\\\`\`} />;\n}\n`;
  assert.equal(bake(plain, dialled, { "talkman:box": { word: 'a"b' } }), 'export function Box() {\n  return <div title={"say \\"a\\"b\\" \\\\ `ok`"} />;\n}\n');
});

test("a template with a line break in its text is left a template", () => {
  const plain = 'export function Box() {\n  return <div title="x" />;\n}\n';
  const dialled = `import { useDialKit } from "./talkman-dials";\nexport function Box() {\n  const b = useDialKit("Box", { gap: [24, 0, 64] }, { id: "talkman:box" });\n  return <div title={\`\${b.gap}\npx\`} />;\n}\n`;
  assert.equal(bake(plain, dialled, {}), 'export function Box() {\n  return <div title={`${24}\npx`} />;\n}\n');
});

test("a template is folded when the dials are taken out of a file something else changed", () => {
  const now = boxDialled("`${b.paddingY}px ${b.paddingX}px`").replace("  return <div", "  // mine\n  return <div");
  assert.equal(bake(BOX_PLAIN, now, { "talkman:box": { paddingX: 20 } }), BOX_PLAIN.replace("18px", "20px").replace("  return <div", "  // mine\n  return <div"));
});

test("a template holding a baked boolean is left a template, with the value put in", () => {
  const plain = 'export function Box() {\n  return <div title="x" />;\n}\n';
  const dialled = `import { useDialKit } from "./talkman-dials";\nexport function Box() {\n  const b = useDialKit("Box", { on: true }, { id: "talkman:box" });\n  return <div title={\`is \${b.on}\`} />;\n}\n`;
  assert.equal(bake(plain, dialled, {}), 'export function Box() {\n  return <div title={`is ${true}`} />;\n}\n');
});
