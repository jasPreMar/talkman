// A change that belongs to another component.
//
// Pablo works on one file. When the designer asks for a change to something
// that file only uses, the agent says so and names the component. This finds
// that component's file among the project's files, so it can be offered, and
// decides when the offer stands and when Enter takes it.
//
// Nothing here reads a project's configuration. An import is followed the way
// it is written: a relative one from the file that has it, and any other by
// the end of its path, since an alias only ever renames the front of one.

import type { OpenHint } from "./protocol";

export type { OpenHint };

const squash = (text: string) => text.replace(/[-_.\s]/g, "").toLowerCase();
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** A path without its ending: `src/ui/button.tsx` is `src/ui/button`. */
const bare = (path: string) => path.replace(/\.[^./]+$/, "");

/** How much of their folders two paths share: files of one app share more than files of two. */
function shared(a: string, b: string): number {
  const one = folderOf(a).split("/");
  const other = folderOf(b).split("/");
  let same = 0;
  while (same < one.length && same < other.length && one[same] === other[same]) same++;
  return same;
}

/** The likeliest of several files: the one nearest the file being worked on, then the shortest path. */
function nearest(found: string[], from: string): string | null {
  const others = found.filter((file) => file !== from);
  if (!others.length) return null;
  return others.sort((a, b) => shared(b, from) - shared(a, from) || a.length - b.length || a.localeCompare(b))[0];
}

function normalise(path: string): string {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

const isIndex = (file: string) => bare(nameOf(file)) === "index";

/** The file an import names, written the way the importing file wrote it. */
function fromImport(files: string[], from: string, source: string): string | null {
  const fits = (base: string) => files.filter((file) => file === base || bare(file) === base || bare(file) === `${base}/index`);
  if (source.startsWith(".")) return nearest(fits(normalise(`${folderOf(from)}/${source}`)), from);
  // An alias or a package: only the end of the path is the same as on disk. Try the
  // longest end first, so `@/components/ui/button` is not taken for any `button`.
  const parts = normalise(source).split("/");
  for (let skip = 0; skip < parts.length; skip++) {
    const tail = parts.slice(skip).join("/");
    // A single name is too little to go on: that is what looking by name is for.
    if (!tail.includes("/")) break;
    const found = files.filter((file) => {
      const path = bare(file);
      return path === tail || path.endsWith(`/${tail}`) || path.endsWith(`/${tail}/index`);
    });
    const best = nearest(found, from);
    if (best) return best;
  }
  return null;
}

/** A file named after the component, however the project spells its file names. */
function byName(files: string[], from: string, component: string): string | null {
  const want = squash(component);
  if (!want) return null;
  const found = files.filter((file) => {
    const stem = bare(nameOf(file));
    return squash(stem) === want || (stem === "index" && squash(nameOf(folderOf(file))) === want);
  });
  return nearest(found, from);
}

/** The file the page itself saw the component come from, as a path inside the session. */
function seen(files: string[], from: string, file: string): string | null {
  const path = file.replace(/\\/g, "/");
  const found = files.filter((one) => path === one || path.endsWith(`/${one}`));
  // The longest is the whole path inside the project, not a file elsewhere with the same ending.
  return found.filter((one) => one !== from).sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * The file of the session's project a component is written in, or null when it
 * is not one of them (it comes from a package) or is the file already open.
 *
 * @param files   the project's interface files, as paths inside the session
 * @param from    the file being worked on, whose import this is
 * @param defines for each component's name, the files that define it, when the host could say
 */
export function resolveComponent(
  files: string[],
  from: string,
  hint: OpenHint,
  defines: Record<string, string[]> = {},
): string | null {
  if (hint.file) {
    const file = seen(files, from, hint.file);
    if (file) return file;
  }
  /** Where a component is defined says more than what a file happens to be called. */
  const written = (component: string) => nearest(defines[component] ?? [], from) ?? byName(files, from, component);
  const imported = hint.source ? fromImport(files, from, hint.source) : null;
  // An index file usually only passes components on: the component's own file is the better place.
  if (imported && !isIndex(imported)) return imported;
  const own = written(hint.component);
  if (own || imported) return own ?? imported;
  // A component from a package has no file here. What uses it may have.
  for (const other of hint.others) {
    const file = written(other);
    if (file) return file;
  }
  return null;
}

type Entry = { id: number; kind: string };

/**
 * The offer that stands: the last thing in the record, when it is Pablo saying a
 * change belongs to another component. Anything said, typed or changed after it
 * means the designer has moved on, and the offer goes.
 */
export function offerIn<T extends Entry>(log: T[]): (Extract<T, { kind: "say" }> & { open: OpenHint }) | null {
  const last = log[log.length - 1] as (T & { open?: OpenHint }) | undefined;
  if (!last || last.kind !== "say" || !last.open) return null;
  return last as unknown as Extract<T, { kind: "say" }> & { open: OpenHint };
}

/**
 * The file a change was just made in from here, when that is the last thing that
 * happened: it is offered to open, for looking at the component it belongs to.
 */
export function changedElsewhere<T extends Entry>(log: T[]): string | null {
  const last = log[log.length - 1] as (T & { side?: string }) | undefined;
  return last && last.kind === "op" && last.side ? last.side : null;
}

/**
 * The file offered to open, if any. Inside another app none is: the designer
 * there sees a screen and not its files, so a change made in another file is
 * simply made, and where it was written is not put to them.
 */
export function offerToOpen(file: string | null, where: { embedded: boolean; declined: boolean }): string | null {
  return where.embedded || where.declined ? null : file;
}

type Key = { key: string; shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean; defaultPrevented: boolean; repeat: boolean };
/** What has the keyboard focus. `composer` is Pablo's own text box. */
export type Focus = { tag: string; value: string; composer: boolean; editable: boolean } | null;

const USES_ENTER = new Set(["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A", "SUMMARY"]);

/**
 * Whether this key press takes the offer. Enter does, unless Enter already
 * means something where the focus is: text waiting to be sent, a button, a
 * link, another field. From Pablo's text box it does only while the box is empty.
 */
export function enterOpens(event: Key, focus: Focus): boolean {
  if (event.key !== "Enter" || event.repeat || event.defaultPrevented) return false;
  if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
  if (!focus) return true;
  if (focus.composer) return focus.value.trim() === "";
  return !focus.editable && !USES_ENTER.has(focus.tag);
}
