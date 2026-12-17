// The keys that are held to point, and the settings file they are kept in.
//
// A shortcut is one key, or several held together, each known by its place on the keyboard (what a browser
// calls a key's `code`: "AltLeft", "KeyD"), so that it means the same key whatever the key types. There may
// be several shortcuts; holding any one of them points. They are a person's own, not a project's, so the
// file is in the home folder. This file knows nothing of pi, of the channel, or of a page.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** One shortcut: the keys held together. */
export type Keys = string[];

/** With nothing set: the left Option key (Alt, off a Mac). */
export const DEFAULT_KEYS: Keys[] = [["AltLeft"]];
/** The most shortcuts, and the most keys in one. */
const MOST_SHORTCUTS = 8;
const MOST_KEYS = 4;
/** The keys that save and close the recorder: neither can be a shortcut by itself. */
const KEPT = new Set(["Enter", "Escape"]);

/** Where the settings are kept: `TALKMAN_SETTINGS` names another file. */
export function settingsFile(): string {
  return process.env.TALKMAN_SETTINGS || join(homedir(), ".talkman", "settings.json");
}

/** What is given as shortcuts, taken only where it is shortcuts: each a few keys, none twice. */
export function checked(given: unknown): Keys[] {
  if (!Array.isArray(given)) return [];
  const all: Keys[] = [];
  const seen = new Set<string>();
  for (const one of given) {
    if (!Array.isArray(one)) continue;
    const keys = [...new Set(one.filter((key): key is string => typeof key === "string" && /^[A-Za-z][A-Za-z0-9]{0,29}$/.test(key)))].slice(0, MOST_KEYS);
    if (keys.length !== new Set(one).size && one.length <= MOST_KEYS) continue;
    if (!keys.length || (keys.length === 1 && KEPT.has(keys[0]))) continue;
    const same = [...keys].sort().join("+");
    if (seen.has(same)) continue;
    seen.add(same);
    all.push(keys);
    if (all.length === MOST_SHORTCUTS) break;
  }
  return all;
}

/** Everything the settings file holds, or nothing when it cannot be read. */
function read(file: string): Record<string, unknown> {
  try {
    const held = JSON.parse(readFileSync(file, "utf8"));
    return held && typeof held === "object" && !Array.isArray(held) ? held : {};
  } catch {
    return {};
  }
}

/** The shortcuts the settings file holds, or the usual one when it holds none. */
export function load(file: string): Keys[] {
  const keys = checked(read(file).pointKeys);
  return keys.length ? keys : DEFAULT_KEYS.map((one) => [...one]);
}

/** Keeps the shortcuts in the settings file, beside whatever else it holds. */
export function save(file: string, keys: Keys[]): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...read(file), pointKeys: keys }, null, 2)}\n`);
}
