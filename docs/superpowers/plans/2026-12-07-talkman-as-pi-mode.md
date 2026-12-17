# Talkman as a mode of pi: stage one, implementation plan

**Goal:** a pi package in this repo that adds a `/talkman` mode to the normal pi, and a script that times a change.

**Architecture:** the package is plain TypeScript that pi loads as it is. What can be decided without pi (the history of steps, the line that says what happened, the rules) lives in small modules with their own tests. `extension.ts` only wires those to pi's events. The whole thing is then run through pi's RPC mode against a scripted stand-in for the model.

**Tech stack:** pi 1.8.0 (the copy in `agent/pi/node_modules`, never a second copy), Node 24 running `.ts` directly, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-07-talkman-as-pi-mode-design.md`

## Global constraints

- Nothing in the package names a project, a design or a test case.
- No real model is asked. No pi is installed globally. Nothing of today's Talkman, the Python agent or Tangent is changed or deleted.
- The package has no `node_modules` of its own: a second copy of pi's packages can get in the way of the one pi supplies.
- Tests first, each seen to fail.

## What was learned from pi before planning

Tried with a throwaway extension and the stand-in, over RPC:

- A command typed as a prompt (`/talkman`) is run by the extension and answered `handled`.
- `event.systemPromptOptions.sections[name] = text` in `before_agent_start` adds `<name>…</name>` to the end of the prompt. The options are built afresh for each run.
- `pi.setActiveTools(["read", "grep", "find", "edit", "write"])` is what the model is then given. pi's own are `read, bash, powershell, edit, write, grep, find, ls, codemode, tool_search`.
- `tool_call` comes before a write with the path as the model gave it and `ctx.cwd`; `event.input` can be changed. `tool_result` has `isError`.
- `agent_settled` is the end of a run, with `aborted`. `ctx.ui.notify` and `ctx.ui.setStatus` reach an RPC client as `extension_ui_request` records.
- A message returned from `before_agent_start` reaches the model as a user message after the prompt.
- A custom model service is a `models.json` in the folder named by `PI_CODING_AGENT_DIR`.

## Files

| File | What it is |
| --- | --- |
| `pi-mode/package.json` | The package: `pi.extensions`, the test command. |
| `pi-mode/steps.ts` | The history: what a run wrote, as one step; undo and redo; rebuilt from a record. |
| `pi-mode/outcome.ts` | The words: the line when a run ends, the line for an undo or redo, the note to the model. |
| `pi-mode/rules.ts` | Talkman's working rules, from `SYSTEM` in `agent/talkman/pi.py`. |
| `pi-mode/extension.ts` | The wiring to pi. |
| `pi-mode/test/standin.mjs` | The scripted stand-in for a model service. |
| `pi-mode/test/rpc.mjs` | Starts pi in RPC mode against the stand-in, for the tests and the speed script. |
| `pi-mode/speed/measure.mjs` | What a run's events say: time to the first write, time to the end, model calls. |
| `pi-mode/speed/run.mjs` | The speed script. |
| `pi-mode/speed/sample/`, `requests.json`, `standin.json` | A small app, what is asked of it, and the stand-in's script for it. |
| `pi-mode/README.md` | How to try it. |

## Task 1: the history (`steps.ts`)

```ts
export type Change = { path: string; before: string | null; after: string | null }; // null: no such file
export type Step = { changes: Change[] };
export type Entry = { kind: "step"; step: Step } | { kind: "undo" } | { kind: "redo" };
export type Moved = { moved: boolean; restored: string[]; left: string[] };
export interface Files { read(path: string): string | null; write(path: string, text: string): void; remove(path: string): void }
export class History {
  constructor(files: Files, entries?: Entry[], record?: (entry: Entry) => void);   // entries: a record to rebuild from; record: told each step, undo and redo as it happens
  touch(path: string): void;   // before a write: keep what the file holds, once for each file in a run
  get writing(): boolean;      // a run has touched something and has not ended
  end(): Step | null;          // the run is over: the files that now differ are one step; null when none do
  undo(): Moved | null;        // null: nothing to undo
  redo(): Moved | null;
}
export const disk: Files;
```

Tests (`test/steps.test.ts`), each a behaviour:
- two files touched and changed in one run are one step, and one undo puts both back
- a file touched twice keeps what it held before the first write
- a file touched and left the same is not part of the step; a run that changes nothing is no step
- undo removes a file the step made, and redo makes it again
- undo leaves alone a file changed since and says which; the others go back; the step counts as undone
- when every file of the step was changed since, nothing moves (`moved: false`)
- redo leaves alone a file that is no longer as the undo left it
- a new step after an undo ends what could be redone
- undo twice walks back two steps; with nothing left it is `null`
- a history rebuilt from its entries undoes and redoes the same way

## Task 2: the words (`outcome.ts`)

```ts
export function ended(run: { step: Step | null; failed: string[]; aborted: boolean; cwd: string }): string;
export function went(kind: "undo" | "redo", moved: Moved | null, cwd: string): string;
export function note(kind: "undo" | "redo", moved: Moved, cwd: string): string; // for the model
```

Paths are said from `cwd`. Tests (`test/outcome.test.ts`) pin: one file changed; a file made; several files; more than three; nothing changed; nothing changed with an edit that could not be made; a change with another edit that failed; stopped; undo and redo with nothing, with files put back, with a file left alone, with all left alone.

## Task 3: the stand-in and the RPC helper

`answer(script, messages)` in `test/standin.mjs` is pure and tested (`test/standin.test.mjs`): the entry is chosen by the words asked since the model last spoke; replies go in order within a run; past the end it says "ok". `test/rpc.mjs` exports `start({ cwd, script, args })` giving `{ prompt(text), records, requests(), stop() }`.

## Task 4: the mode (`extension.ts`, `rules.ts`), tested through pi (`test/mode.test.mjs`)

Each test starts pi on a temporary folder with the stand-in:
- off: the model is given pi's own tools and no rules
- `/talkman`: the model is given read, grep, find, edit, write (and undo, redo) and the rules; `/talkman` again gives pi's own back
- a run that edits two files ends with one line naming both, and `/undo` puts both back, `/redo` both forward
- after `/undo` the next thing asked carries a note to the model that the change was taken back
- a run whose edit fails and that changes nothing ends with "Nothing changed" and the edit that could not be made, whatever the model said
- `/undo` after the file was changed by something else leaves it alone and says so
- the model can take the last change back with the undo tool, and that is one undo, not an edit
- `--talkman` starts with the mode on

Decisions:
- `tool_call` rewrites the path of an edit or write to the full path it resolved, so pi writes exactly the file that was kept.
- The model gets `undo` and `redo` tools while the mode is on. Today's rules say going back is not an edit; without a tool the model would retype the old code by hand, which is a new step and not an undo.
- The line when a run ends is always put in pi's footer status. It is also shown as a notice, except when nothing was changed and nothing was tried: an answer to a question, or praise, gets no notice.
- `/undo` while a run is under way stops the run first, then takes back what it had written.
- The history is kept in the session with `pi.appendEntry("talkman", entry)` and rebuilt from the current branch on `session_start` and `session_tree`.
- Keys: `alt+z` undo, `alt+shift+z` redo.

## Task 5: the speed script

`measure.mjs`: `timesOf(records)` where each record is `{ at, record }`, giving `{ firstWrite, settled, calls, writes }` in milliseconds from the prompt being sent; a write is a `tool_execution_end` of edit or write that is not an error; a call is an assistant `message_end`. Tested (`test/measure.test.mjs`).

`run.mjs --standin | --provider P --model M [--app DIR] [--requests FILE] [--pi BIN] [--out FILE] [--only plain|talkman]`: copies the app to a temporary folder for each way, sends each request in turn in one session, checks by comparing files whether anything changed, prints a table and writes JSON. Without `--standin` it needs a provider and a model named, so it never asks a real model by accident. Tested end to end with `--standin` (`test/speed.test.mjs`).

## Review focus

- A write through a path the mode resolves differently from pi would be missed. (Covered by rewriting the path; test with a `./`-prefixed path.)
- A run stopped half way must still be one step that undo takes back.
- A session resumed or moved in the tree must not undo steps of another branch.
- Undo when the mode is off, and steps after the mode is switched off, must not surprise.
- A file with no final newline, an empty file, and a file made inside a new folder.
