// Versions: a line of the history for each, of which one is selected. It knows nothing of pi.
//
// A version is the files and the dials as one line left them. There is always the first, the session's own.
// A new one starts from the files as they are, with an empty line, and is selected; the one left keeps its
// line and where it was in it. Selecting another takes the dials that are up off and moves each file to what
// that version holds, leaving alone a file something else changed since, as undo does. Only the selected
// version's line is walked by undo, redo and reset.
//
// Everything is recorded as entries among the history's own, in order: a step, a move or an undo goes to the
// version selected when it was written, so the entries rebuild every version, line and name.
import { type Baker, type Entry, type Files, History, type Layer, type Moved } from "./steps.ts";

/** What was asked in a version, in order: `back` is a change taken back, `reset` a reset. */
export type Asked = { words: string; back?: true; reset?: true };
/** The words asked in each version along the way to one: each as it was when "+" left it. */
export type Trail = { name: string; asked: Asked[] };
/** The entries a version act is written down as. */
export type VersionEntry =
  | { kind: "version"; id: number; name: string; start: { path: string; text: string | null }[]; trail: Trail[]; base?: Layer }
  | { kind: "select"; id: number }
  | { kind: "remove"; id: number }
  | { kind: "rename"; id: number; name: string };
export type Kept = Entry | VersionEntry;

type Version = { id: number; name: string; line: History; start: Map<string, string | null>; trail: Trail[] };

const VERSION_KINDS = new Set(["version", "select", "remove", "rename"]);

export class Versions {
  private readonly files: Files;
  private readonly record: (entry: Kept) => void;
  private readonly takeOut: Baker | null;
  private versions: Version[];
  private chosen: Version;
  private next = 2;
  /** What each file held before Talkman first changed it, in any version. */
  private readonly firsts = new Map<string, string | null>();

  constructor(files: Files, entries: Kept[] = [], record: (entry: Kept) => void = () => {}, takeOut: Baker | null = null) {
    this.files = files;
    this.record = record;
    this.takeOut = takeOut;
    this.chosen = this.made(1, "V1", new Map(), [], null);
    this.versions = [this.chosen];
    for (const entry of entries) {
      if (VERSION_KINDS.has(entry.kind)) this.replay(entry as VersionEntry);
      else {
        this.saw(entry as Entry);
        this.chosen.line.replay(entry as Entry);
      }
    }
  }

  private made(id: number, name: string, start: Map<string, string | null>, trail: Trail[], base: Layer | null): Version {
    const line = new History(this.files, [], (entry) => this.keep(entry), this.takeOut, base);
    return { id, name, line, start, trail };
  }

  private keep(entry: Kept): void {
    if (!VERSION_KINDS.has(entry.kind)) this.saw(entry as Entry);
    this.record(entry);
  }

  /** A step's files, or those amended into one, are known from it on, with what they held first. */
  private saw(entry: Entry): void {
    const changes = entry.kind === "step" ? entry.step.changes : entry.kind === "amend" ? entry.changes : [];
    for (const change of changes) if (!this.firsts.has(change.path)) this.firsts.set(change.path, change.before);
  }

  private replay(entry: VersionEntry): void {
    if (entry.kind === "version") this.open(entry);
    else if (entry.kind === "select") this.chosen = this.find(entry.id) ?? this.chosen;
    else if (entry.kind === "remove") this.versions = this.versions.filter((one) => one.id !== entry.id || one === this.versions[0]);
    else if (entry.kind === "rename") {
      const found = this.find(entry.id);
      if (found) found.name = entry.name;
    }
  }

  private open(entry: VersionEntry & { kind: "version" }): Version {
    const version = this.made(entry.id, entry.name, new Map(entry.start.map((file) => [file.path, file.text])), entry.trail, entry.base ?? null);
    this.versions = [...this.versions, version];
    this.chosen = version;
    this.next = Math.max(this.next, entry.id + 1);
    return version;
  }

  private find(id: unknown): Version | undefined {
    return this.versions.find((one) => one.id === id);
  }

  /** The selected version's line. */
  get line(): History {
    return this.chosen.line;
  }

  get selected(): number {
    return this.chosen.id;
  }

  get list(): { id: number; name: string }[] {
    return this.versions.map(({ id, name }) => ({ id, name }));
  }

  /** What each file held before Talkman first changed it. */
  get first(): ReadonlyMap<string, string | null> {
    return this.firsts;
  }

  /** What a version has a file hold: as its line has it, else as it started, else as it first was. */
  private holding(version: Version, path: string, holds = version.line.holds()): string | null {
    if (holds.has(path)) return holds.get(path)!;
    if (version.start.has(path)) return version.start.get(path)!;
    return this.firsts.get(path) ?? null;
  }

  /** The words asked in each version along the way to the selected one, its own last. */
  trail(): Trail[] {
    return [...this.chosen.trail, { name: this.chosen.name, asked: askedIn(this.chosen.line) }];
  }

  /**
   * A new version, selected, from the files as they are, with an empty line. `base` is the layer that is up,
   * with its plain text baked with the values in effect: its dials are up in the new version, and nothing is
   * written. Its name is the one given, or "V" and its number.
   */
  add(name?: string, base: Layer | null = null): number {
    const id = this.next;
    const start = [...this.firsts.keys()].map((path) => ({ path, text: base?.files.find((file) => file.path === path)?.plain ?? this.files.read(path) }));
    const entry: VersionEntry = { kind: "version", id, name: name?.trim() || `V${id}`, start, trail: this.trail(), ...(base ? { base: structuredClone(base) } : {}) };
    this.chosen.line.leave();
    const version = this.open(entry);
    if (base) version.line.putOn();
    this.record(entry);
    return id;
  }

  /**
   * Selects another version: the dials that are up are taken off, and each file goes to what that version
   * holds. A file something else changed since is left alone. Its dials are not put on. `null` when it is
   * the one selected or there is none.
   */
  select(id: number): Moved | null {
    const to = this.find(id);
    const from = this.chosen;
    if (!to || to === from) return null;
    const off = from.line.current?.layer ? from.line.takeOff() : null;
    const restored: string[] = [];
    const left = [...(off?.left ?? [])];
    const was = from.line.holds();
    const want = to.line.holds();
    for (const path of this.firsts.keys()) {
      const held = this.holding(from, path, was);
      const text = this.holding(to, path, want);
      if (held === text || left.includes(path)) continue;
      if (this.files.read(path) !== held) {
        left.push(path);
        continue;
      }
      if (text === null) this.files.remove(path);
      else this.files.write(path, text);
      restored.push(path);
    }
    from.line.leave();
    this.chosen = to;
    this.record({ kind: "select", id });
    const all = [...new Set([...restored, ...(off?.restored ?? [])])].filter((path) => !left.includes(path));
    return { moved: all.length > 0, restored: all, left };
  }

  /**
   * Removes a version, never the first. The selected one is left for the one listed before it first. Gives
   * what that moved, or `null` when it cannot be removed.
   */
  remove(id: number): Moved | null {
    const at = this.versions.findIndex((one) => one.id === id);
    if (at <= 0) return null;
    const moved = this.chosen.id === id ? this.select(this.versions[at - 1].id)! : { moved: false, restored: [], left: [] };
    this.versions = this.versions.filter((one) => one.id !== id);
    this.record({ kind: "remove", id });
    return moved;
  }

  rename(id: number, name: string): boolean {
    const found = this.find(id);
    if (!found || !name.trim()) return false;
    found.name = name.trim();
    this.record({ kind: "rename", id, name: found.name });
    return true;
  }
}

/** The words asked in a line: those of each step in the files, and those taken back, named so. */
function askedIn(line: History): Asked[] {
  const { steps, at } = line.line;
  return steps.flatMap((step, i): Asked[] => {
    const back = i >= at ? { back: true as const } : {};
    if (step.reset) return [{ words: "", reset: true, ...back }];
    return step.asked ? [{ words: step.asked, ...back }] : [];
  });
}
