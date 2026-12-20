# DialKit Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A toolbar toggle that, while on, follows every request that changed files with a real DialKit panel made by a side agent, bakes what was dialled into plain code at the next request, and moves the panel with undo and redo.

**Architecture:** Pure pieces first (`dials/bake.ts` checks and bakes the strict shape by reading text; `steps.ts` gains a dial layer on a step; `dials/setup.ts` reads an app and installs). Then the side agent (`dials/side.ts`, a child pi in RPC mode), then the wiring in `extension.ts`, `page.ts` and `overlay.js`. The panel itself is DialKit's, drawn by the app's `<DialRoot />`; the page layer only follows DialKit's store and tells pi the values.

**Tech Stack:** Node 24 (TypeScript run directly), pi's extension API, `node --test`, Playwright for `overlay.test.mjs`, DialKit ≥ 3.0.0 in the app (never in `pi-mode/`).

**Spec:** `docs/superpowers/specs/2026-12-16-dialkit-mode-design.md`. Read it before any task. Read `AGENTS.md` and the "What the mode does" and "The toolbar" parts of `pi-mode/README.md` too.

## Global Constraints

- Tests first: write the test, run it, see it fail for the right reason, then write the code. A test that passes at once is changed until it can fail.
- No real model. Tests use the stand-in (`pi-mode/test/standin.mjs`, started through `test/rpc.mjs`).
- No `node_modules` inside `pi-mode/`. No parser is added: code is read with a small hand scanner that skips strings, template literals and comments, and refuses what it cannot read surely.
- Nothing in `pi-mode/` names an app, a design or a test case.
- Every line shown to the designer comes from the files, never from what a model said.
- Do not commit or push. Jason asks for commits himself. Leave the work in the tree.
- React only. DialKit floor: `3.0.0`. DialKit 3 needs no other package. Talkman's dials are known by an `id` that starts `talkman:`.
- Run from `pi-mode/`: `NODE_PATH=/Users/jason.marsh/code/web/node_modules/.pnpm/playwright@1.55.1/node_modules node --test`. Four tests in `page-mode`/`stream-mode` fail before this work for an old `/private/var` path reason; no others may fail.
- Before running any browser test after editing `overlay.js`: `node --check overlay.js`.
- Comments and README text in the repository's own voice: short plain sentences, what a thing is for.
- Exact lines shown to the designer:
  - `"DialKit needs React, Solid, Svelte or Vue."`
  - `"DialKit in Solid, Svelte and Vue apps is not built yet."`
  - `"This app's DialKit is older than 3.0.0."`
  - `"Installed dialkit."` / `"dialkit could not be installed: <first line of the error>"`
  - `"Making dials."` / `"No panel was made for this change."` / `"No panel: <why>"`
  - `"The dialled values were not kept."`
  - `"Dials are on."` / `"Dials are off."`

## Review Focus

1. A file edited by hand, or by the next run, while its panel is up: baking and undo must leave it alone and say the values were not kept. (Tasks 2, 6)
2. A key that is the start of another (`p.radius`, `p.radiusLarge`), or `p.radius` inside a string or comment: only whole reads in code are replaced. (Task 1)
3. A side agent that writes outside the shape, edits another file, or is still going when the designer asks again: nothing of it stays. (Tasks 4, 6)
4. An install that fails or hangs: the tool is off, the reason is shown, pi is not blocked. (Tasks 3, 6)
5. pi killed with a panel up: the next pi leaves no dial code. (Task 6)

---

### Task 0: A trial with a real model (needs Jason's say; do not start without it)

**Files:** Create `spikes/dials/` (a README of what was tried and found, and the five changed files with the dials a model wrote).

- [ ] **Step 1:** Ask Jason for his say and which model. Stop here if he has not given it.
- [ ] **Step 2:** Take five ordinary changes to `spikes/blank-app` (a radius, a colour, a spring, a spacing set as a Tailwind class, a server component). Give a model the rules of Task 4 by hand and record: was the shape kept, how long it took, which dials it chose.
- [ ] **Step 3:** Write what was found under "A trial first" in the spec. If the shape was broken more than once in five, stop and tell Jason before Task 1.

---

### Task 0b: Prove the store on the real DialKit 3 (before Tasks 3 and 7; it installs `dialkit@3` in `spikes/blank-app`: ask Jason first)

**Files:** Create `spikes/dials/store.test.mjs`, and a note in the spec under "What DialKit 3 changed".

- [ ] **Step 1:** With Jason's yes, install `dialkit@3` in `spikes/blank-app`. Read `node_modules/dialkit/dist/store/index.d.ts` and the package's `docs/reference.md`.
- [ ] **Step 2:** Write a test on the blank app's dev server, with one component holding `useDialKit("Try", { radius: [16, 0, 64] }, { id: "talkman:try" })`, that from page script alone: finds the panel by its id, reads its values, is told when one changes, and sets one so that what is rendered changes.
- [ ] **Step 3:** Write down in the spec the exact calls that did it. Where they differ from `getPanels`, `getValues`, `updateValues` and `subscribeGlobal`, change the text of Task 3's `MOUNT` and of Task 7 before building them.

---

### Task 1: The strict shape, checked and baked (`dials/bake.ts`)

**Files:**
- Create: `pi-mode/dials/bake.ts`
- Test: `pi-mode/test/bake.test.ts`

**Interfaces:**
- Produces:

```ts
export type Value = number | string | boolean | { [key: string]: Value };
/** By panel id, then by path ("key" or "folder.key"). */
export type Values = Record<string, Record<string, Value>>;
export type Dial = { id: string; name: string; paths: string[] };
export type Checked = { ok: true; dials: Dial[]; client: boolean } | { ok: false; why: string };
/** `plain` is the file as the step left it; `dialled` is the side agent's. `client` is whether "use client" was added. */
export function check(plain: string, dialled: string): Checked;
/** The file with every read replaced and every call, its import and an added "use client" gone. `null` when a value is missing or the file is not in shape. */
export function bake(plain: string, dialled: string, values: Values): string | null;
```

- [ ] **Step 1: Write the failing tests** in `test/bake.test.ts`. One test each, with these assertions:
  - `check` accepts `const p = useDialKit("Card", { radius: [16, 0, 64], tint: "#ff5500", on: true, motion: { type: "spring", visualDuration: 0.3, bounce: 0.2 }, shadow: { blur: [24, 0, 100] } }, { id: "talkman:card" })` with reads `p.radius`, `p.tint`, `p.on`, `p.motion`, `p.shadow.blur` → `{ ok: true, client: false, dials: [{ id: "talkman:card", name: "p", paths: ["radius", "tint", "on", "motion", "shadow.blur"] }] }` (paths in the order of the config).
  - `check` refuses, each with a `why` that names the thing: an `id` not starting `talkman:`; no `id`; `const { radius } = useDialKit(...)`; `p` passed whole (`fn(p)`, `{...p}`); `useDialKitController`; an action control; two `useDialKit` calls in one component; a read of a key the config does not have; `"use client"` added to a file with `async function` default export or an import of `server-only` or `next/headers`.
  - `check` gives `client: true` when `"use client"` is the first line of `dialled` and not of `plain`.
  - `bake` with `{ "talkman:card": { radius: 20, tint: "#000", on: false, motion: { type: "spring", visualDuration: 0.5, bounce: 0 }, "shadow.blur": 8 } }` gives a file with `20`, `"#000"`, `false`, the spring as an object literal and `8` in place of the reads; no `useDialKit`, no `dialkit` import, no added `"use client"`; every other byte as in `dialled`.
  - Review Focus 2: `p.radius` and `p.radiusLarge` both in the file, and `"p.radius"` in a string, a template literal's text and a comment: only the two real reads change, each to its own value. Inside a template literal's `${p.radius}` the read does change.
  - `bake` keeps an import of another name from `dialkit` (`import { DialRoot, useDialKit }` → `import { DialRoot }`).
  - `bake` returns `null` when a path has no value, and when `check` would refuse.
  - A hand-written `useDialKit("Mine", {...})` with no `talkman:` id in the same file is not counted in `dials`, not checked, and is still there after `bake`.
- [ ] **Step 2:** `cd pi-mode && node --test test/bake.test.ts` → fails: cannot find `../dials/bake.ts`.
- [ ] **Step 3: Implement** `check` and `bake`. One scanner walks the text once, knowing whether it is in code, a string, a template's text, a `${}` or a comment (`stream/scan.ts` is a neighbour to read for the style). Values are written with `JSON.stringify`, objects without quotes on plain keys.
- [ ] **Step 4:** Run the test → all pass. Run `node --test test/` for the unit tests only if quick; the full suite is run in Task 8.

---

### Task 2: A step can carry a dial layer (`steps.ts`)

**Files:**
- Modify: `pi-mode/steps.ts`
- Test: `pi-mode/test/steps.test.ts` (add; keep every test that is there passing unchanged)

**Interfaces:**
- Consumes: `Values`, `bake` from Task 1 (passed in, not imported: `steps.ts` still knows nothing of pi or DialKit).
- Produces:

```ts
export type LayerFile = { path: string; plain: string; dialled: string };
/** `first` is what the values were when the panel came up or was last baked; `latest` what they are. */
export type Layer = { files: LayerFile[]; first: Values; latest: Values };
export type Step = { changes: Change[]; layer?: Layer };
export type Entry = /* as now */ | { kind: "layer"; layer: Layer } | { kind: "values"; latest: Values } | { kind: "baked"; files: { path: string; plain: string }[] };
export type Baked = { kept: string[]; back: string[]; lost: string[] };
// On History:
get current(): Step | null;              // the step last made or put forward; null at the start
get layerOn(): boolean;                  // the current step's dialled files are in the files now
setLayer(layer: Layer): void;            // on the current step; the files already hold `dialled`; layerOn becomes true
tellValues(latest: Values): void;        // on the current step's layer
putOn(): Moved | null;                   // writes `dialled` over each file that holds `plain`; null with no layer
takeOff(): Moved | null;                 // writes `plain` over each file that holds `dialled`
bakeLayer(baker: (plain: string, dialled: string, values: Values) => string | null): Baked | null;
get moved(): boolean;                    // the current layer's latest differs from its first
```

`Values` is declared in `steps.ts` as `Record<string, Record<string, unknown>>` so it imports nothing.

- [ ] **Step 1: Write the failing tests:**
  - `setLayer` then `undo()`: the layer comes off first (file holds `plain`), then the step is undone (file holds `before`). `redo()` puts the step forward only; `putOn()` after it writes `dialled`.
  - Undo of the step after a layered one: afterwards `current` is the layered step, `layerOn` is false, and `putOn()` writes `dialled` and returns the path in `restored`.
  - `bakeLayer` with nothing moved: each file goes back to `plain` byte for byte; result `{ kept: [], back: [path], lost: [] }`; the step's `after` is unchanged.
  - `bakeLayer` with a value moved: the file holds what `baker` returned; the step's change for that path has that as its `after`; the layer's `plain` is that; `first` equals `latest`; `layerOn` is false; result `{ kept: [path], back: [], lost: [] }`. A later `undo()` puts `before` back.
  - Review Focus 1: a file changed by something else while the layer is on: `bakeLayer`, `takeOff` and `undo` leave it alone; `bakeLayer` puts it in `lost`; `undo` lists it in `left`.
  - `baker` returning `null` for a moved file: the file goes back to `plain`, and the path is in `lost`.
  - The history rebuilt from its entries (`new History(files, entries)`) has the same `current`, layer, `latest` and baked `after` as the one that wrote them. `layerOn` is false after a rebuild.
  - With no layer: `putOn`, `takeOff`, `bakeLayer` return `null`, and `undo`/`redo` behave exactly as before.
- [ ] **Step 2:** `node --test test/steps.test.ts` → the new tests fail (`setLayer is not a function`).
- [ ] **Step 3: Implement.** `setLayer`, `tellValues` and a bake each `record` their entry. `undo()` and `redo()` call `takeOff()` first when `layerOn`.
- [ ] **Step 4:** Run → all pass, old and new.

---

### Task 3: Reading an app and setting it up (`dials/setup.ts`)

**Files:**
- Create: `pi-mode/dials/setup.ts`
- Test: `pi-mode/test/setup.test.ts`

**Interfaces:**
- Produces:

```ts
export type Manager = "pnpm" | "yarn" | "bun" | "npm";
export type App =
  | { ok: true; dir: string; manager: Manager; missing: string[]; mount: string | null; rooted: boolean }
  | { ok: false; why: string };
/** `mount` is the path of the file that hands over the store, when it is there; `rooted` is whether some file of the app imports it. */
export function look(cwd: string): App;
/** Where the mount file goes: `src/` when the app has one, else `dir`. `.tsx` when the app has a tsconfig, else `.jsx`. */
export function mountPath(app: App & { ok: true }): string;
export const MOUNT: string; // the file's text
/** Runs the manager's add in `dir`. Rejects with the first line of what it printed. `TALKMAN_DIALS_INSTALL` names a program to run in its place. */
export function install(app: App & { ok: true }, signal?: AbortSignal): Promise<void>;
```

`MOUNT` is a client component named `TalkmanDials`, default export, that renders `<DialRoot />`, imports `dialkit/styles.css`, and sets `window.__talkmanDials = DialStore` (from `dialkit/store`) in an effect. Where the app already renders a `DialRoot` of its own (some file other than the mount imports `DialRoot` from `dialkit`), `look` still reports `mount: null` until the mount is there, and the mount written is the variant without `<DialRoot />`: export `MOUNT_STORE_ONLY` for it.

- [ ] **Step 1: Write the failing tests**, each in a temp folder:
  - `package.json` with `react` and a `pnpm-lock.yaml` → `{ ok: true, manager: "pnpm", missing: ["dialkit"], mount: null, rooted: false }`. `yarn.lock`, `bun.lock`/`bun.lockb`, `package-lock.json` and no lock file give `yarn`, `bun`, `npm`, `npm`.
  - No `react` but `vue` (or `svelte`, `solid-js`) → `{ ok: false, why: "DialKit in Solid, Svelte and Vue apps is not built yet." }`. None of the four, or no `package.json` at or above `cwd` → `"DialKit needs React, Solid, Svelte or Vue."`.
  - `node_modules/dialkit/package.json` at `1.4.3` or `2.9.0` → `"This app's DialKit is older than 3.0.0."`. At `3.0.0` → `missing: []`.
  - `cwd` two folders below a `package.json` with `react`, with a `package.json` without it in between → `dir` is the one with `react`.
  - The mount file written at `mountPath` and imported from another file → `mount` is its path and `rooted: true`.
  - An app where a file of its own imports `DialRoot` from `dialkit`: `mountText(app)` is `MOUNT_STORE_ONLY`; otherwise `MOUNT`. (Add `export function mountText(app: App & { ok: true }): string` to the interface.)
  - `install` with `TALKMAN_DIALS_INSTALL` set to a script that exits 0 resolves, and the script was run in `dir` with `dialkit@3` as its argument; one that prints `no network` and exits 1 rejects with `no network`; aborting the signal kills it and rejects (Review Focus 4).
- [ ] **Step 2:** Run → fails: no `../dials/setup.ts`.
- [ ] **Step 3: Implement.** Arguments: `pnpm add`, `yarn add`, `bun add`, `npm install`, each followed by `dialkit@3`. `rooted` is found by searching the app's source files (not `node_modules`, not dot folders) for an import whose path ends in the mount's name.
- [ ] **Step 4:** Run → pass.

---

### Task 4: The side agent (`dials/side.ts`, `dials/agent.ts`, `dials/rules.ts`)

**Files:**
- Create: `pi-mode/dials/side.ts` (starts the child and waits), `pi-mode/dials/agent.ts` (the extension the child pi loads), `pi-mode/dials/rules.ts` (its prompt)
- Test: `pi-mode/test/side.test.mjs`

**Interfaces:**
- Consumes: `Step` from `steps.ts`.
- Produces:

```ts
export type Asked = { cwd: string; words: string; files: { path: string; before: string | null; after: string }[]; root?: string; provider?: string; model?: string };
/** Resolves when the child has ended. The child edits the real files. It never rejects for a model's mistake. */
export function makeDials(asked: Asked, signal: AbortSignal): Promise<void>;
export const DIAL_RULES: string;  // rules.ts
export const ROOT_RULES: string;  // rules.ts: the one-line edit that renders the mount file from the app's root
```

`root` is the mount file's path: when given, the ask is the setup's one line (`ROOT_RULES`), and the child may edit any source file of the app but only by adding an import and one element.

- [ ] **Step 1: Read pi's documentation** on RPC mode, `-e`, and how to start pi with no packaged extensions and a fixed set of tools. Check with a throwaway extension that a child started with only `dials/agent.ts` does not load the `talkman-pi-mode` package (it must not open a channel or the microphone). Write what was found as a comment at the top of `side.ts`.
- [ ] **Step 2: Write the failing tests** (stand-in script, temp app):
  - A script whose reply edits a changed file: after `makeDials` the file on disk holds the edit.
  - The child's first request (read from the stand-in's `requests.jsonl`) has `DIAL_RULES` as its system prompt, and its user message holds the designer's words and each changed file's path with its before and after.
  - Review Focus 3: a reply that edits a file not in `files` → that file is unchanged, and the model is told the edit was refused. A reply that calls a tool other than read and edit → refused.
  - Aborting the signal while the stand-in is slow (`delay: 1500`) → the promise resolves within 500 ms and no child process is left (`alive(pid)` false).
  - With `root` set: the system prompt is `ROOT_RULES`, and an edit to a file outside `files` is allowed.
  - `provider` and `model`, when given, are passed to the child as `--provider` and `--model`; when not given, neither flag is passed.
- [ ] **Step 3:** Run → fails: no `../dials/side.ts`.
- [ ] **Step 4: Implement.** `side.ts` spawns `process.env.PI_BIN ?? "pi"` with `--mode rpc --no-session` and `-e dials/agent.ts`, hands the ask over in an env var or a temp file, sends one prompt, waits for the agent to settle, then ends the child. `agent.ts` replaces the system prompt, refuses tool calls on other paths in `tool_call`, and ends the run at its edits as the mode does. `DIAL_RULES` states the strict shape of Task 1 word for word (one call, `id` starting `talkman:`, reads as `NAME.key` only, the seven control kinds, when `"use client"` may be added, that a Tailwind class or a constant in the changed file may be rewritten into a read and a style sheet may not be touched), says to choose the few values a designer would want to feel for this request, and to change nothing else.
- [ ] **Step 5:** Run → pass.

---

### Task 5: What a page is told and tells (`page.ts`)

**Files:**
- Modify: `pi-mode/page.ts`
- Test: `pi-mode/test/page.test.ts`

**Interfaces:**
- Produces, in `State`: `dials?: "on" | "making" | "none"`, `dialsWhy?: string`, `dialSet?: Values` (values the page is to put into the store for a panel that came back).
- Produces: `POST /dials` with `{ values: Values }` → `heard({ type: "dialValues", values })`, answering 200. A page says `{ type: "dials" }` through `/say` to switch the tool (no change needed if `/say` passes any type through; add a test either way).

- [ ] **Step 1: Write the failing tests:** `tell({ dials: "making" })` reaches a listening page; `rest()` and `close()` clear `dials`, `dialsWhy` and `dialSet`; `POST /dials` with values is heard as `dialValues` with them; a body that is not `{ values: object }` answers 400 and nothing is heard; a `POST /dials` from an origin the channel does not serve is refused as the other posts are.
- [ ] **Step 2:** Run → the new tests fail. **Step 3:** Implement. **Step 4:** Run → pass.

---

### Task 6: The tool in the mode (`extension.ts`)

**Files:**
- Modify: `pi-mode/extension.ts`
- Create: `pi-mode/dials/held.ts` (the record on disk while a layer is on; read `stream/record.ts` and reuse `Records` if its shape fits, else follow it)
- Test: `pi-mode/test/dials-mode.test.mjs` (new; pattern of `page-mode.test.mjs`: `project()`, `listen()`, stand-in script), `pi-mode/test/held.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces: `/dials` (switches the tool), `/dials model <provider> <id>` and `/dials model` (back to the session's); a session entry `talkman-dials` `{ on: boolean, provider?, model? }`; env `TALKMAN_DIALS_INSTALL` passed through.

Behaviour, in the order to build and test it. Each line is one test in `dials-mode.test.mjs`, written and seen to fail before its code:

- [ ] **Step 1: Switching.** `/dials` in a React app with DialKit present and the mount there: the page is told `dials: "on"`, the status panel logs `Dials are on.`; again → `dials` not there, `Dials are off.`. A page that says `dials` does the same. In an app without React: `dials: "none"`, `dialsWhy` the exact line, and the tool stays off. On or off survives `pi --continue` (start with `session: true`).
- [ ] **Step 2: Setup.** With `dialkit` missing and `TALKMAN_DIALS_INSTALL` a script that writes the packages into `node_modules`: `/dials` runs it, writes the mount file at `mountPath`, runs the side agent with `root` (scripted to add the import), makes the mount file and the root's line one history step, logs `Installed dialkit.`, and tells `dials: "on"`. `/undo` then removes both and switches the tool off. An install that exits 1: `dials` not on, the line `dialkit could not be installed: …` is shown, and a prompt sent right after still runs (Review Focus 4). A side agent that adds no line: the mount file is removed again and the tool is off with `No panel: the app's root was not found.`.
- [ ] **Step 3: After a run.** Tool on; a scripted main reply edits `src/page.jsx`; a scripted side reply adds an in-shape `useDialKit`. The page is told, in order: `working: false` with the outcome line (before any `dials: "making"`), then `dials: "making"`, then `dials: "on"`. The file holds the dialled text; `/undo` gives the file as it was before the request. With the tool off, no second request reaches the stand-in.
- [ ] **Step 4: Out of shape.** A side reply that destructures: the file is back as the step left it, the panel logs `No panel was made for this change.`, `dials` is `"on"`. A side reply with no edit: the same. A step that changed no file: the side agent is not started.
- [ ] **Step 5: Asking during it** (Review Focus 3). Side reply slow (`delay`); a prompt sent while `dials: "making"`: the side child is gone, the file is as the step left it before the new run reads it, and the new run's step is made from that.
- [ ] **Step 6: Values and baking.** After a panel is up, `POST /dials` with first values, then with one moved. A new prompt: before the model's first request the file holds the baked text (assert on what the stand-in was sent, or on the file at `agent_start`); the step dialled now has that as its `after` (`/undo` twice gives the original). With nothing moved, the file is the step's own text byte for byte. Switching the tool off bakes the same way; so does `/talkman` off and closing pi (`session_shutdown`).
- [ ] **Step 7: Undo and redo.** Two layered requests. `/undo`: the first request's dialled text is in the file again and the page is told `dialSet` with that layer's latest values. `POST /dials` with a moved value, then `/redo`: the second request's text is back, and `The dialled values were not kept.` is logged. With the tool off, `/undo` puts no layer on.
- [ ] **Step 8: Changed by hand** (Review Focus 1). With a panel up, the test writes the file itself; a new prompt: the file is not touched by the bake, and `The dialled values were not kept.` is logged.
- [ ] **Step 9: Killed** (Review Focus 5). `test/held.test.ts` first: a record written for a layer, read by a second `Held` after the first pi's pid is gone, puts each file that still holds `dialled` back to `plain` and leaves a changed one. Then in `dials-mode`: kill pi (`SIGKILL`) with a panel up, start another in the same folder with the same running dir: the file holds the step's text and the line `The dialled values were not kept.` is shown.
- [ ] **Step 10:** Run `node --test test/dials-mode.test.mjs test/held.test.ts` → all pass. Run `test/mode.test.mjs` and `test/page-mode.test.mjs` → nothing new fails.

Where things go: bake in the `input`/`before_agent_start` path before anything is read, and in `switchMode(false)` and `session_shutdown`; the side agent is started from `agent_settled` after `close()` returned a step; `go()` calls `history.putOn()` after a move when the tool is on and tells `dialSet`. The side agent's `AbortController` is aborted by a new prompt, by undo, by the tool going off and by shutdown. The model used is the `talkman-dials` entry's, else `ctx.model`.

---

### Task 7: The button and the store (`overlay.js`)

**Files:**
- Modify: `pi-mode/overlay.js`
- Test: `pi-mode/test/overlay.test.mjs`

**Interfaces:**
- Consumes: `dials`, `dialsWhy`, `dialSet` from the state; `window.__talkmanDials` (DialKit's `DialStore`: `getPanels()`, `getValues(id)`, `updateValues(id, values)`, `subscribeGlobal(listener)`); `POST /dials`; `talkman.say("dials")`.

The button is `data-tool="dials"`: a toggle like the microphone, a row in the More panel with a pin (unpinned to begin with), `aria-pressed` true when `dials` is `"on"` or `"making"`, the lit look when on, a slow pulse while `"making"`, `disabled` with `dialsWhy` as its tip when `"none"`. `HINTS.dials = ["Dials", "⌥D"]`; Option D says `dials`. Its icon is three short sliders. Both themes style it through the rules that already style the microphone's on state.

- [ ] **Step 1: Write the failing tests** (the test page defines a pretend `window.__talkmanDials` with those four methods):
  - The More panel has a `dials` row after the five tools and before Theme; pinned, the button is on the toolbar between More and the microphone. Clicking it, and Option D, each say `dials`.
  - `channel.tell({ dials: "on" })` → `aria-pressed="true"` and the lit colours; `"making"` → pressed and an animation running; `{ dials: "none", dialsWhy: "DialKit needs React, Solid, Svelte or Vue." }` → `disabled`, and the tip holds that line; nothing told → not pressed.
  - A panel `talkman:card` registered in the pretend store: within 300 ms pi hears `dialValues` `{ "talkman:card": {...} }`. A value changed twice within 50 ms is told once, with the last value. A panel whose id does not start `talkman:` is never told.
  - `channel.tell({ dialSet: { "talkman:card": { radius: 20 } } })` with that panel registered → the store's `updateValues` was called once with it; told before the panel registers, it is applied when the panel does; it is not applied a second time for the same `dialSet`.
  - With no `window.__talkmanDials`, nothing throws and nothing is posted.
- [ ] **Step 2:** `node --check overlay.js`, then run with `--test-name-pattern="dials"` → fail. **Step 3:** Implement (the store may appear after the layer starts: look for it when a state arrives and on an interval of 500 ms while `dials` is on). **Step 4:** Run the whole `test/overlay.test.mjs` → all pass (112 before this task, plus the new ones).

---

### Task 8: A real DialKit, the README, and the whole suite

**Files:**
- Create: `spikes/dials/` real-server test (`spikes/dials/dials.test.mjs`, pattern of `spikes/lines`), using `spikes/blank-app` with `dialkit@3` installed there
- Modify: `pi-mode/README.md` (a "Dials" section after "The pencil", and a row in the toolbar's table), `AGENTS.md` (one line under "Where things are" for the spec, one under "Working on the mode" for the spike's test)

- [ ] **Step 1: Write the real-server test:** the blank app with the mount file and one component holding an in-shape `useDialKit` with `id: "talkman:try"`. In a browser: `window.__talkmanDials.getPanels()` has a panel whose id is `talkman:try` (if DialKit's panel ids are not the `id` given, find what they are and change Task 7's code and tests to match, and say so in the README); `updateValues` moves what is rendered; the page layer posts the values; and the file baked with those values renders the same computed style as the dialled one did.
- [ ] **Step 2:** Run it → fix what it finds in Tasks 1, 3 and 7.
- [ ] **Step 3:** Write the README section from the spec: what the tool does, setting up, the strict shape, baking, undo, what is not kept and when it is said.
- [ ] **Step 4:** Full runs: `cd pi-mode && NODE_PATH=… node --test` (only the four old failures), `cd voice && node --test`, `cd spikes/lines && node --test`, `cd spikes/stream && node --test`.
- [ ] **Step 5:** Report to Jason: what was built, the test counts, and what was not seen by eye. Do not commit.

---

## After this plan: the timeline

The spec's "Stage two: the timeline" is not planned here. It starts with a trial on the real DialKit 3 (with Jason's say) of the three things that section lists as not yet known, and its tasks are written after that. Tasks 2, 4, 5 and 6 are to be built so that a layer is not tied to dials: a layer is files, values and a baker, and nothing in `steps.ts`, `dials/side.ts` or `dials/held.ts` may assume `useDialKit`.
