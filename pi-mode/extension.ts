// Pablo as a mode of pi. `/pablo` switches it on and off.
//
// While it is on, pi has Pablo's role in place of its own, with tools that only read and edit; a run is over
// when its edits are made, without the model being asked again; everything written for one thing asked is
// one step that `/undo` and `/redo` move without asking the model; and when a run ends, one line says what
// changed, worked out from the files and not from what the model said.
//
// While it is on, the designer's own page can also listen: it is told when pi is working, the file being
// edited and where in it, and each line the mode shows, and it can say things back.
//
// This file is only the wiring to pi. The history is in steps.ts, the words in outcome.ts, the rules in
// rules.ts, how a tool's path is read in paths.ts, where in a file an edit is in where.ts, and the channel
// to the page in page.ts.
import { createEditToolDefinition, createReadToolDefinition, createWriteToolDefinition, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readFileSync, writeFileSync } from "node:fs";
import { Type } from "typebox";
import { relative } from "node:path";
import { ended, note, went } from "./outcome.ts";
import { Channel, PORT, type Said } from "./page.ts";
import { fileOf } from "./paths.ts";
import { rangesOf } from "./lines.ts";
import { lineTools } from "./linetools.ts";
import { shown } from "./shown.ts";
import { changed, found, pathOf } from "./where.ts";
import { RULES, RULES_BY_LINE } from "./rules.ts";
import { disk, type Entry, History, type Step } from "./steps.ts";

/** What the model may use while the mode is on: reading, searching, editing, and going back. */
const READ_AND_EDIT = ["read", "grep", "find", "edit", "write"];
const BACK = ["undo", "redo"];
/** pi's own, for when what was active before the mode is not known. */
const USUAL = ["read", "bash", "edit", "write"];
const WRITES = new Set(["edit", "write"]);
/**
 * Edits are made by line and not by matching text (see lines.ts and linetools.ts). A trial, switched on with
 * PABLO_EDIT=lines, so that the two ways can be measured side by side. Without it nothing here is different.
 */
const BY_LINE = process.env.PABLO_EDIT === "lines";
const STATUS = "pablo";
/** Where pi's footer says which page is listening. */
const PAGE_STATUS = "pablo-page";
/** What other extensions can listen for: everything a page says. */
const PAGE_SAID = "pablo:page";
/**
 * What other extensions are told when the mode is switched on or off: `{ on, ctx, until }`. `ctx` is a way to
 * pi's footer and notices. What one of them starts in answer it adds to `until`, and the switch waits for it.
 */
const MODE_SET = "pablo:mode";
/** What is kept in the session: the steps, the mode with the tools pi had before it, and notes not yet given. */
const HISTORY = "pablo-history";
const MODE = "pablo-mode";
const NOTE = "pablo-note";
/** How long an undo waits for a run it stopped to be over. */
const STOP_WAIT_MS = 10_000;

type Mode = { on: boolean; own?: string[] };
type Note = { text?: string; told?: boolean };
/** One run, or the part of it that answers one thing asked. */
type Run = { tried: Map<string, boolean>; calls: Map<string, string>; back: boolean };
const fresh = (): Run => ({ tried: new Map(), calls: new Map(), back: false });

/** A file's text, or null when it cannot be read: then it is simply not shown. */
function textOf(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export default function pablo(pi: ExtensionAPI): void {
  let on = false;
  /** The tools pi had before the mode was switched on, to give back when it is switched off. */
  let own: string[] | undefined;
  let history = new History(disk);
  /** What the model is to be told at its next turn about changes taken back or put forward. */
  let notes: string[] = [];
  /** For each file, whether its last edit could not be made ("" is an edit that never had a file). */
  let run = fresh();
  /** A run is under way. */
  let running = false;
  /** Those waiting for a run that was stopped to be over, to be given the step it left. */
  let settling: ((step: Step | null) => void)[] = [];

  /** pi's footer and notices, as last given: what a page says arrives outside any of pi's own events. */
  let ui: ExtensionContext["ui"] | undefined;
  /** The page last heard from, as the footer names it. */
  let pageName = "";
  const channel = new Channel({
    heard(said: Said) {
      if (said.type === "hello" && typeof said.url === "string") {
        try {
          pageName = new URL(said.url).host;
        } catch {
          pageName = "";
        }
        ui?.setStatus(PAGE_STATUS, pageName ? `page · ${pageName}` : "page");
      }
      pi.events.emit(PAGE_SAID, said);
    },
    pages(count) {
      if (count === 0) ui?.setStatus(PAGE_STATUS, undefined);
    },
  });

  pi.registerFlag("pablo", { description: "Start in Pablo mode", type: "boolean", default: false });

  /** The mode's line in pi's footer. A line that says what happened is also told to the page. */
  const show = (ctx: ExtensionContext, line?: string) => {
    ctx.ui.setStatus(STATUS, on ? (line ? `pablo · ${line}` : "pablo") : undefined);
    if (on && line) channel.tell({ line });
  };

  /** Tells other extensions the mode was switched, and waits for what they do about it. */
  async function announce(ctx: ExtensionContext) {
    const until: Promise<unknown>[] = [];
    pi.events.emit(MODE_SET, { on, ctx, until });
    await Promise.allSettled(until);
  }

  /** The channel to the page is open while the mode is on, and only then. The mode works the same without it. */
  async function page(ctx: ExtensionContext) {
    ui = ctx.ui;
    if (!on) {
      channel.close();
      channel.tell({ working: false, file: null, line: null, at: null });
      return;
    }
    if (channel.isOpen) return;
    const port = Number(process.env.PABLO_PAGE_PORT ?? PORT);
    try {
      await channel.open(port);
    } catch (error) {
      const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
      ctx.ui.notify(busy ? `Something is already using port ${port}, most likely another pi in Pablo mode. This one works as usual, but the page will not be told what it does.` : `The page will not be told what pi does: ${error}`, "warning");
    }
  }
  /**
   * Tells the page the file an edit is to, and the lines it will replace when the call's arguments say: the
   * file as it is now is searched for each text to be replaced. A whole file to be written says nothing of where.
   */
  function point(file: string, cwd: string, args: unknown) {
    const edits = (args as { edits?: unknown } | undefined)?.edits;
    const text = Array.isArray(edits) ? textOf(file) : null;
    // An edit by line says where it is by number; one by text is searched for.
    const named = Array.isArray(edits) ? rangesOf(edits as { from?: unknown; to?: unknown }[]) : [];
    const lines = named.length ? named : text === null ? [] : found(text, edits as { oldText?: unknown }[]);
    channel.tell({ file: relative(cwd, file), at: lines.length ? { path: file, lines, written: false } : null });
  }
  /** The mode's tools are active: only the mode makes undo and redo so. */
  const modeTools = () => pi.getActiveTools().some((name) => BACK.includes(name));

  /**
   * The mode, the steps and the notes as the session's current branch has them. pi has already put back the
   * tools the session last had, which may be the mode's own, so what pi had before the mode is read from
   * the session and never from what is active now.
   */
  async function restore(ctx: ExtensionContext, reason: string) {
    const entries: Entry[] = [];
    let mode: Mode | undefined;
    notes = [];
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type !== "custom") continue;
      if (entry.customType === HISTORY) entries.push(entry.data as Entry);
      if (entry.customType === MODE) mode = entry.data as Mode;
      if (entry.customType === NOTE) {
        const kept = entry.data as Note;
        if (kept.told) notes = [];
        else if (kept.text) notes.push(kept.text);
      }
    }
    history = new History(disk, entries, (entry) => pi.appendEntry(HISTORY, entry));
    run = fresh();
    const flag = pi.getFlag("pablo") === true;
    // The flag is for the start of pi. After that the session says, so moving in its tree does not switch the mode back on.
    const was = on;
    on = mode ? (flag && reason === "startup") || mode.on : flag && reason !== "tree";
    own = mode?.own ?? (modeTools() ? USUAL : pi.getActiveTools());
    if (on !== was) changeOver();
    if (on) pi.setActiveTools([...READ_AND_EDIT, ...BACK]);
    else if (modeTools()) pi.setActiveTools(own);
    if (on !== (mode?.on ?? false)) pi.appendEntry(MODE, { on, own } satisfies Mode);
    if (on || was) show(ctx);
    await page(ctx);
    if (on !== was) await announce(ctx);
  }

  pi.on("session_start", async (event, ctx) => restore(ctx, event.reason));
  pi.on("session_tree", async (_event, ctx) => restore(ctx, "tree"));

  pi.registerCommand("pablo", {
    description: "Switch Pablo mode on or off: small changes to a running app, one undoable step for each thing asked",
    handler: async (args, ctx) => {
      // A run is all in the mode or all out of it, so that what it writes is never half a step.
      if (!ctx.isIdle()) {
        ctx.ui.notify("Pablo mode can be switched when pi has finished.", "warning");
        return;
      }
      const asked = args.trim().toLowerCase();
      const next = asked === "on" ? true : asked === "off" ? false : !on;
      if (next !== on) {
        on = next;
        changeOver();
        if (on) {
          own = modeTools() ? USUAL : pi.getActiveTools();
          pi.setActiveTools([...READ_AND_EDIT, ...BACK]);
        } else {
          pi.setActiveTools(own ?? USUAL);
        }
        pi.appendEntry(MODE, { on, own } satisfies Mode);
        ctx.ui.setStatus(STATUS, on ? "pablo" : undefined);
        await page(ctx);
        await announce(ctx);
      }
      ctx.ui.notify(on ? "Pablo mode is on. Say what to change. /undo and /redo move one change at a time, and /pablo leaves." : "Pablo mode is off.", "info");
    },
  });

  /** What was written since the last thing asked is one step, and one line says what changed. */
  function close(ctx: ExtensionContext, aborted: boolean, over = true): Step | null {
    const step = history.end();
    const failed = [...run.tried].filter(([, bad]) => bad).map(([path]) => path);
    const line = ended({ step, failed, aborted, cwd: ctx.cwd });
    // An answer in words, or the model going back, is not announced: only what was done to the files, or tried.
    if (step || run.tried.size) ctx.ui.notify(line, step && !failed.length ? "info" : "warning");
    // The page is told the run is over and what it did at once, so it never sees one without the other.
    const said = step || !run.back;
    channel.tell({ file: null, at: null, ...(over ? { working: false } : {}), ...(said ? { line } : {}) });
    if (said) show(ctx, line);
    run = fresh();
    return step;
  }

  async function go(kind: "undo" | "redo", ctx: ExtensionContext) {
    if (!ctx.isIdle()) {
      // Only an undo, in the mode, stops a run: it takes back what that run wrote, and nothing before it.
      if (kind !== "undo" || !on || !running) {
        ctx.ui.notify("pi is working. Try again when it has finished.", "warning");
        return;
      }
      const settled = new Promise<Step | null>((done) => settling.push(done));
      ctx.abort();
      const step = await Promise.race([settled, new Promise<null>((done) => setTimeout(() => done(null), STOP_WAIT_MS).unref())]);
      if (!step) {
        const line = "Stopped before it changed anything.";
        ctx.ui.notify(line, "info");
        show(ctx, line);
        return;
      }
    }
    const moved = kind === "undo" ? history.undo() : history.redo();
    const line = went(kind, moved, ctx.cwd);
    ctx.ui.notify(line, moved?.moved ? "info" : "warning");
    show(ctx, line);
    if (moved?.moved) {
      const text = note(kind, moved, ctx.cwd);
      notes.push(text);
      pi.appendEntry(NOTE, { text } satisfies Note);
    }
  }

  pi.registerCommand("undo", { description: "Take back the last change Pablo mode made, without asking the model", handler: async (_args, ctx) => go("undo", ctx) });
  pi.registerCommand("redo", { description: "Put back the change last taken back, without asking the model", handler: async (_args, ctx) => go("redo", ctx) });
  pi.registerShortcut("alt+z", { description: "Take back the last change (Pablo mode)", handler: async (ctx) => go("undo", ctx) });
  pi.registerShortcut("alt+shift+z", { description: "Put the change back (Pablo mode)", handler: async (ctx) => go("redo", ctx) });

  // In the mode a run is over when its edits are made. pi would ask the model once more after every edit, which
  // is a second wait for whatever is said next, and a reply in words that the designer was never to get. pi ends
  // a run only when every tool call of a reply says so, and a call that fails says nothing: so a reply that also
  // looks at a file is carried on, and so is one with an edit that could not be made, for the model to put right.
  // The tools are pi's own, unchanged, and with the mode off they are exactly pi's own.
  //
  // In the mode an edit also shows the model the file as it now is (see shown.ts), made or not, so that it has
  // no reason to read the file again before its next edit. A whole file just written needs no showing.
  const usual: unknown[] = [];
  for (const own of [createEditToolDefinition(process.cwd()), createWriteToolDefinition(process.cwd())]) {
    usual.push({
      ...own,
      async execute(id, input, signal, onUpdate, ctx) {
        if (!on) return own.execute(id, input as never, signal, onUpdate, ctx);
        const cwd = ctx?.cwd ?? process.cwd();
        const file = typeof (input as { path?: unknown }).path === "string" && (input as { path: string }).path ? fileOf((input as { path: string }).path, cwd) : "";
        const was = file ? textOf(file) : null;
        const path = own.name === "edit" ? file : "";
        const before = path ? was : null;
        let result: Awaited<ReturnType<typeof own.execute>>;
        try {
          result = await own.execute(id, input as never, signal, onUpdate, ctx);
        } catch (error) {
          // Not made: pi's own reason, and the file as it is, so the model can put the edit right without reading first.
          const now = path && !signal?.aborted ? textOf(path) : null;
          const more = now === null ? "" : shown(null, now);
          if (!more || !(error instanceof Error)) throw error;
          throw new Error(`${error.message}\n\n${more}`, { cause: error });
        }
        if ((result as { isError?: boolean }).isError) return result;
        // The page is told the lines that changed, from the file itself, for it to show once it has drawn them.
        const made = file ? textOf(file) : null;
        const lines = made === null ? [] : changed(was, made);
        if (lines.length) channel.tell({ file: relative(cwd, file), at: { path: file, lines, written: true } });
        const now = path ? made : null;
        const more = now === null ? "" : shown(before, now);
        return { ...result, content: more ? [...result.content, { type: "text" as const, text: more }] : result.content, terminate: true };
      },
    });
  }
  for (const tool of usual) pi.registerTool(tool as never);

  // Editing by line (the trial): while the mode is on, read, edit and write are the ones in linetools.ts, and
  // when it is off they are pi's own again, exactly. One tool answers to each name at a time, so they are
  // changed over when the mode is switched.
  const byLine = BY_LINE
    ? lineTools(process.cwd(), {
        read: textOf,
        save: (file, text) => writeFileSync(file, text),
        changed(file, cwd, was, made) {
          const lines = changed(was, made);
          if (lines.length) channel.tell({ file: relative(cwd, file), at: { path: file, lines, written: true } });
        },
      })
    : [];
  function changeOver() {
    if (!BY_LINE) return;
    for (const tool of on ? byLine : [createReadToolDefinition(process.cwd()), ...usual]) pi.registerTool(tool as never);
  }

  // The model goes back with a tool, so that going back is one undo and never old code typed in again.
  for (const kind of ["undo", "redo"] as const) {
    pi.registerTool({
      name: kind,
      label: kind === "undo" ? "Undo" : "Redo",
      description: kind === "undo" ? "Take back the last change made to the files, whole, as it was before that change." : "Put back the change that was last taken back.",
      promptSnippet: kind === "undo" ? "Take back the last change to the files" : "Put back the change last taken back",
      defaultActive: false,
      parameters: Type.Object({}),
      async execute(_id, _params, _signal, _onUpdate, ctx) {
        if (history.writing) throw new Error(`You have already edited files in this reply, so ${kind} cannot be used now. Put them right with the edit tool.`);
        const moved = kind === "undo" ? history.undo() : history.redo();
        const line = went(kind, moved, ctx.cwd);
        run.back = true;
        ctx.ui.notify(line, moved?.moved ? "info" : "warning");
        show(ctx, line);
        return { content: [{ type: "text", text: line }], details: {} };
      },
    });
  }

  pi.on("before_agent_start", async (event) => {
    if (on) {
      // The role opens the prompt in place of pi's own opening. pi's is for a coding assistant, and brings rules
      // with it that tell the model to reply and to name files, which is the opposite of the role.
      const options = event.systemPromptOptions;
      options.customPrompt = BY_LINE ? RULES_BY_LINE : RULES;
      // What pi says about using each tool the model has goes with its own opening, so it is given again here.
      const guidance = [...new Set(options.selectedTools.flatMap((name) => options.toolGuidelines[name] ?? []))];
      if (guidance.length) (options.sections ??= {}).editing = guidance.map((rule) => `- ${rule}`).join("\n");
    }
    if (!notes.length) return undefined;
    const told = notes.join("\n");
    notes = [];
    pi.appendEntry(NOTE, { told: true } satisfies Note);
    return { message: { customType: NOTE, content: told, display: false } };
  });

  pi.on("agent_start", async () => {
    running = true;
    if (on) channel.tell({ working: true, file: null, line: null, at: null });
  });

  // Something else asked while a run is under way joins that run. What was written before it is a step of
  // its own, so each thing asked can be taken back by itself.
  pi.on("message_start", async (event, ctx) => {
    if (on && event.message.role === "user" && (history.writing || run.tried.size)) close(ctx, false, false);
  });

  // While the model is still typing an edit, the text it means to replace says where the edit will be. The
  // page is told then, which is seconds before the edit is made: what is being changed shows while it waits.
  pi.on("message_update", async (event, ctx) => {
    if (!on) return;
    const typed = event.assistantMessageEvent;
    if (typed.type !== "toolcall_start" && typed.type !== "toolcall_delta" && typed.type !== "toolcall_end") return;
    const call = typed.type === "toolcall_end" ? typed.toolCall : typed.partial.content[typed.contentIndex];
    if (call?.type !== "toolCall" || !WRITES.has(call.name)) return;
    const path = pathOf(call.arguments, typed.type === "toolcall_end");
    if (path) point(fileOf(path, ctx.cwd), ctx.cwd, call.arguments);
  });

  // Before a write: keep what the file holds. The path is made whole, so pi writes exactly the file that was kept.
  pi.on("tool_call", async (event, ctx) => {
    if (!on || !WRITES.has(event.toolName)) return undefined;
    const input = event.input as { path?: unknown };
    if (typeof input.path !== "string" || !input.path) return undefined;
    const file = fileOf(input.path, ctx.cwd);
    input.path = file;
    history.touch(file);
    return undefined;
  });

  // Whether each edit was made is taken from where pi reports every call, the ones it refuses before they run included.
  pi.on("tool_execution_start", async (event, ctx) => {
    if (!on || !WRITES.has(event.toolName)) return;
    const path = (event.args as { path?: unknown } | undefined)?.path;
    const file = typeof path === "string" && path ? fileOf(path, ctx.cwd) : "";
    run.calls.set(event.toolCallId, file);
    if (file) point(file, ctx.cwd, event.args);
  });

  pi.on("tool_execution_end", async (event) => {
    if (!on || !WRITES.has(event.toolName)) return;
    const path = run.calls.get(event.toolCallId) ?? "";
    // An edit that is made answers for one before it that had no file to its name: the model tried again.
    if (!event.isError) run.tried.delete("");
    run.tried.set(path, event.isError);
  });

  pi.on("agent_settled", async (event, ctx) => {
    running = false;
    const waiting = settling;
    settling = [];
    const step = on || history.writing ? close(ctx, event.aborted) : null;
    for (const done of waiting) done(step);
    channel.tell({ working: false, file: null, at: null });
  });

  pi.on("session_shutdown", async () => channel.close());
}
