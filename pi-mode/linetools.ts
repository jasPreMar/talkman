// The read, edit and write tools the model has when edits are made by line (see lines.ts). They take the
// place of pi's own while the mode is on and TALKMAN_EDIT=lines; pi's own are given back when it is off.
//
//   read   pi's own, with each line's number put in front.
//   edit   `{ path, edits: [{ from, to, text }] }`: replace lines by number. No old text is typed.
//   write  pi's own, but only for a file that is not there yet.
//
// A number is only as good as the picture of the file it was read from. So for each file the text the model
// was last shown is kept, and an edit is made only when the file still holds exactly that. When it does not
// (the designer saved it, something else changed it, an undo moved it, or the model never saw it), nothing
// is changed and the model is shown the file as it is, to make the edit again by the numbers that are true.
import { createReadToolDefinition, createWriteToolDefinition, type ToolDefinition } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { Type } from "typebox";
import { apply, type LineEdit, MARK, numbered } from "./lines.ts";
import { fileOf } from "./paths.ts";
import { shown } from "./shown.ts";

export type Files = {
  /** What a file truly holds, or null when it cannot be read. Everything here reads through this, and only this. */
  read(file: string): string | null;
  /** Puts the text in the file. Everything here writes through this, and only this. */
  save(file: string, text: string): void;
  /** A file was changed, from `was` (null when it was not there) to `made`. */
  changed(file: string, cwd: string, was: string | null, made: string): void;
};

/** What pi's read adds after the lines when there are more: it is not part of the file, so it gets no number. */
const TRAILER = /\n\n\[[^\]\n]*\]$/;
/** What pi's read gives in place of a first line too long to show. */
const TOO_LONG = /^\[Line \d+ is /;

/** The text of a read, with the number of each line in front. `first` is the number of the first line read. */
export function numberedRead(text: string, first: number): string {
  if (TOO_LONG.test(text)) return text;
  const trailer = text.match(TRAILER)?.[0] ?? "";
  const body = trailer ? text.slice(0, -trailer.length) : text;
  return numbered(body, first) + trailer;
}

const EDIT_DESCRIPTION = `Edit a single file by the numbers of its lines. A file is shown to you with each line's number and the mark ${MARK} in front of it. Each edit puts its text in place of lines from to to, both included. To put text in before a line and take nothing out, give to as one less than from. To take lines out, give empty text. Every edit in one call counts lines as you were last shown the file, not as earlier edits of the same call leave it. Edits may not overlap. The text is the new lines only, whole lines with their indentation, without line numbers. Do not type back code that is already in the file.`;

/** The three tools, in the order read, edit, write. `seen` is what the model was last shown of each file. */
export function lineTools(cwd: string, files: Files, seen: Map<string, string> = new Map()): ToolDefinition[] {
  const ownRead = createReadToolDefinition(cwd);
  const ownWrite = createWriteToolDefinition(cwd);
  const here = (ctx: { cwd?: string } | undefined) => ctx?.cwd ?? cwd;
  /** The file as the model is shown it when an edit is not made: whole and numbered, or "" when it is too long to show whole. */
  const view = (text: string) => shown(null, text, numbered);

  const read = {
    ...ownRead,
    description: `${ownRead.description} Each line is shown with its number and the mark ${MARK} in front of it; neither is in the file.`,
    async execute(id: string, input: { path: string; offset?: number; limit?: number }, signal: AbortSignal | undefined, onUpdate: never, ctx: { cwd?: string }) {
      const result = await ownRead.execute(id, input as never, signal, onUpdate, ctx as never);
      const file = fileOf(input.path, here(ctx));
      const text = files.read(file);
      // A picture comes with words about it, which are not lines of a file.
      if (text === null || result.content.some((part) => part.type !== "text")) return result;
      seen.set(file, text);
      const first = typeof input.offset === "number" && input.offset > 1 ? Math.floor(input.offset) : 1;
      return { ...result, content: result.content.map((part) => (part.type === "text" ? { ...part, text: numberedRead(part.text, first) } : part)) };
    },
  };

  const edit = {
    name: "edit",
    label: "Edit",
    description: EDIT_DESCRIPTION,
    promptSnippet: "Replace lines of a file, by their numbers",
    promptGuidelines: [
      "Use edit to change a file by the numbers of its lines, as you were last shown it. Give from and to, then only the new text for those lines.",
      "With edit, never type back code that is already in the file, and never put line numbers in the text.",
      "With edit, when a change touches several places in one file, give them as several edits in one call. Each counts lines as you were last shown the file.",
    ],
    // The model is held to the order below, as with pi's own edit: the file first, and each edit's numbers before
    // its text, so that where a change goes is known before what it is. Left free, a model gives the path last.
    constrainedSampling: { type: "json_schema" as const, strict: "prefer" as const },
    parameters: Type.Object({
      path: Type.String({ description: "Path to the file to edit (relative or absolute)" }),
      edits: Type.Array(
        Type.Object({
          from: Type.Integer({ description: "The first line to replace, counted from 1 as the file was last shown to you." }),
          to: Type.Integer({ description: "The last line to replace. One less than from puts the text in before line from and takes nothing out." }),
          text: Type.String({ description: "The new text for those lines: whole lines, without line numbers. Empty takes the lines out." }),
        }),
        { description: "One or more replacements of lines. All count lines as the file was last shown to you. They must not overlap." },
      ),
    }),
    async execute(_id: string, input: { path: string; edits: LineEdit[] }, _signal: AbortSignal | undefined, _onUpdate: never, ctx: { cwd?: string }) {
      const file = fileOf(input.path, here(ctx));
      const disk = files.read(file);
      if (disk === null) throw new Error(`There is no file at ${input.path} to edit. A new file is made with the write tool.`);
      const last = seen.get(file);
      if (last !== disk) {
        const why = last === undefined ? "You have not been shown this file, so you do not have the numbers of its lines." : "This file has changed since you were last shown it, so the numbers you have are not its lines now.";
        const more = view(disk);
        if (more) seen.set(file, disk);
        throw new Error(`${why} Nothing was changed. ${more ? `Make the edit again by these numbers.\n\n${more}` : "Read the lines you need, then make the edit again."}`);
      }
      let made: string;
      try {
        made = apply(disk, input.edits);
      } catch (error) {
        const more = view(disk);
        throw new Error(`${error instanceof Error ? error.message : String(error)} Nothing was changed.${more ? `\n\n${more}` : ""}`);
      }
      files.save(file, made);
      seen.set(file, made);
      files.changed(file, here(ctx), disk, made);
      const count = input.edits.length;
      return { content: [{ type: "text" as const, text: `Made ${count} edit${count === 1 ? "" : "s"} to ${input.path}.\n\n${shown(disk, made, numbered)}` }], details: {}, terminate: true };
    },
  };

  const write = {
    ...ownWrite,
    description: `Make a new file with this content. It only makes a file that is not there yet: a file that exists is changed with the edit tool. Parent folders are made as needed.`,
    promptSnippet: "Make a new file",
    promptGuidelines: ["Use write only to make a file that does not exist yet. A file that exists is changed with edit, however much of it changes."],
    async execute(id: string, input: { path: string; content: string }, signal: AbortSignal | undefined, onUpdate: never, ctx: { cwd?: string }) {
      const file = fileOf(input.path, here(ctx));
      if (existsSync(file)) {
        const disk = files.read(file);
        const more = disk === null ? "" : view(disk);
        if (more && disk !== null) seen.set(file, disk);
        throw new Error(`${input.path} already exists, and the write tool only makes a new file. Nothing was changed. Change it with the edit tool, by the numbers of its lines.${more ? `\n\n${more}` : ""}`);
      }
      const result = await ownWrite.execute(id, input as never, signal, onUpdate, ctx as never);
      if ((result as { isError?: boolean }).isError) return result;
      const made = files.read(file);
      if (made !== null) {
        seen.set(file, made);
        files.changed(file, here(ctx), null, made);
      }
      return { ...result, terminate: true };
    },
  };

  return [read, edit, write] as unknown as ToolDefinition[];
}
