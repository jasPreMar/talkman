// A site's dials: the third file in a site's folder, dials.json, beside tweaks.css and changes.json.
//
// Each dial sets a CSS variable (`--tm-…`) that tweaks.css reads with var(), and the page sets each variable
// on the page from the dial's value. So moving a dial changes the site at once, and holds through a reload,
// as the value is in the file. There is no baking on a site: what the file holds is what is kept.
//
// The file is a list of groups, each a folder of the one DialKit panel:
//
//   [{ "id": "title", "title": "Title", "for": "make the title bigger",
//      "controls": { "size": { "type": "slider", "var": "--tm-title-size", "value": 40, "min": 16, "max": 96, "step": 1, "unit": "px" } } }]
//
// Talkman writes it (the dial agent, and each dial move), never the main agent. This file reads and checks it,
// writes values into it, checks what the dial agent made by reading it, and takes out dials whose variable
// tweaks.css no longer reads. It knows nothing of pi or of a page.

export type Slider = { type: "slider"; var: string; value: number; min: number; max: number; step?: number; unit?: string };
export type Color = { type: "color"; var: string; value: string };
export type Select = { type: "select"; var: string; value: string; options: string[] };
export type Toggle = { type: "toggle"; var: string; value: boolean; on: string; off: string };
export type Text = { type: "text"; var: string; value: string };
export type Control = Slider | Color | Select | Toggle | Text;
export type Group = { id: string; title: string; for?: string; controls: Record<string, Control> };
/** Values by group id, then by control key. */
export type Told = Record<string, Record<string, unknown>>;

export const DIALS = "dials.json";
const KINDS = ["slider", "color", "select", "toggle", "text"];
const UNITS = new Set(["", "px", "rem", "em", "%", "vw", "vh", "ms", "s", "deg", "ch", "fr"]);
const ID = /^[a-z0-9][a-z0-9-]*$/;
const KEY = /^[a-zA-Z][a-zA-Z0-9]*$/;
const VAR = /^--tm-[a-z0-9][a-z0-9-]*$/;
const COLOR = /^(#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s/]+\))$/;
/** A variable read with var(), with or without a fallback. */
const READ = /var\(\s*(--tm-[a-z0-9][a-z0-9-]*)\s*(?:,[^()]*(?:\([^()]*\)[^()]*)*)?\)/g;

/** Whether a value can go into a stylesheet as a variable's value, as it is. */
function safe(value: string): boolean {
  if (value.length > 200 || /[;{}<>\\]|\/\*|\*\//.test(value)) return false;
  return (value.match(/"/g)?.length ?? 0) % 2 === 0 && (value.match(/'/g)?.length ?? 0) % 2 === 0;
}
const plain = (one: unknown): one is Record<string, unknown> => one !== null && typeof one === "object" && !Array.isArray(one);
const finite = (one: unknown): one is number => typeof one === "number" && Number.isFinite(one);

/** Why a control is wrong, or null. */
function wrongControl(name: string, one: unknown, vars: Set<string>): string | null {
  if (!plain(one)) return `${name}: it is not an object`;
  if (!KINDS.includes(one.type as string)) return `${name}: the type ${JSON.stringify(one.type)} is not slider, color, select, toggle or text`;
  if (typeof one.var !== "string" || !VAR.test(one.var)) return `${name}: its var ${JSON.stringify(one.var)} does not start --tm-`;
  if (vars.has(one.var)) return `${name}: the var ${one.var} is set by another dial`;
  vars.add(one.var);
  if (one.type === "slider") {
    if (!finite(one.min) || !finite(one.max) || one.min >= one.max) return `${name}: its min and max are not two numbers, the smaller first`;
    if (!finite(one.value) || one.value < one.min || one.value > one.max) return `${name}: its value ${JSON.stringify(one.value)} is not between ${one.min} and ${one.max}`;
    if (one.step !== undefined && (!finite(one.step) || one.step <= 0)) return `${name}: its step is not a number above 0`;
    if (one.unit !== undefined && (typeof one.unit !== "string" || !UNITS.has(one.unit))) return `${name}: the unit ${JSON.stringify(one.unit)} is not one CSS has`;
    return null;
  }
  if (one.type === "color") return typeof one.value === "string" && COLOR.test(one.value.trim()) ? null : `${name}: ${JSON.stringify(one.value)} is not a colour`;
  if (one.type === "select") {
    if (!Array.isArray(one.options) || !one.options.length || !one.options.every((option) => typeof option === "string" && option && safe(option))) return `${name}: its options are not a list of CSS values`;
    return one.options.includes(one.value) ? null : `${name}: its value ${JSON.stringify(one.value)} is not one of its options`;
  }
  if (one.type === "toggle") {
    if (typeof one.value !== "boolean") return `${name}: its value is not true or false`;
    return typeof one.on === "string" && typeof one.off === "string" && one.on && one.off && safe(one.on) && safe(one.off) ? null : `${name}: its on and off are not CSS values`;
  }
  return typeof one.value === "string" && one.value.trim() && safe(one.value) ? null : `${name}: its value cannot be put in a stylesheet as it is`;
}

/** A site's dials as its file holds them, or why they cannot be read. No file, or nothing in it, is no dials. */
export function readDials(text: string | null): { ok: true; groups: Group[] } | { ok: false; why: string } {
  if (text === null || !text.trim()) return { ok: true, groups: [] };
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch (error) {
    return { ok: false, why: `it is not JSON (${(error as Error).message})` };
  }
  if (!Array.isArray(read)) return { ok: false, why: "it is not a list of groups" };
  const ids = new Set<string>();
  const vars = new Set<string>();
  for (const [n, group] of read.entries()) {
    const at = `group ${n + 1}`;
    if (!plain(group)) return { ok: false, why: `${at}: it is not an object` };
    if (typeof group.id !== "string" || !ID.test(group.id)) return { ok: false, why: `${at}: its id ${JSON.stringify(group.id)} is not lower-case letters, digits and dashes` };
    if (ids.has(group.id)) return { ok: false, why: `${at}: the id "${group.id}" is used twice` };
    ids.add(group.id);
    if (typeof group.title !== "string" || !group.title.trim()) return { ok: false, why: `${at}: it has no title` };
    if (group.for !== undefined && typeof group.for !== "string") return { ok: false, why: `${at}: its "for" is not words` };
    if (!plain(group.controls)) return { ok: false, why: `${group.id}: its controls are not an object` };
    for (const [key, control] of Object.entries(group.controls)) {
      if (!KEY.test(key)) return { ok: false, why: `${group.id}: the key ${JSON.stringify(key)} is not a name of letters and digits` };
      const wrong = wrongControl(`${group.id}.${key}`, control, vars);
      if (wrong) return { ok: false, why: wrong };
    }
  }
  return { ok: true, groups: read as Group[] };
}

/** A control's value as the stylesheet is given it. */
export function cssOf(control: Control): string {
  if (control.type === "slider") return `${control.value}${control.unit ?? ""}`;
  if (control.type === "toggle") return control.value ? control.on : control.off;
  return control.value.trim();
}

/** Each variable a site's dials set, with its value for the stylesheet. */
export function varsOf(groups: Group[]): Record<string, string> {
  return Object.fromEntries(groups.flatMap((group) => Object.values(group.controls).map((control) => [control.var, cssOf(control)])));
}

/** The `--tm-` variables a stylesheet reads. */
export function reads(css: string): Set<string> {
  return new Set([...css.matchAll(READ)].map((found) => found[1]));
}

/** The stylesheet with each var() of a dial put back as the dial's value: what the page draws. */
export function substitute(css: string, groups: Group[]): string {
  const values = varsOf(groups);
  return css.replace(READ, (whole, name: string) => values[name] ?? whole);
}

/**
 * Whether what the dial agent made is in shape, read from the files: dials.json valid, every dial's variable
 * read in tweaks.css, every `--tm-` variable tweaks.css reads set by a dial, and the page the same as before,
 * which is: each stylesheet with its variables put back as their values is the same text.
 */
export function siteCheck(given: { cssBefore: string; cssAfter: string; dialsBefore: string | null; dialsAfter: string | null }): { ok: true; groups: Group[] } | { ok: false; why: string } {
  const after = readDials(given.dialsAfter);
  if (!after.ok) return { ok: false, why: `dials.json is not valid: ${after.why}` };
  const before = readDials(given.dialsBefore);
  const read = reads(given.cssAfter);
  for (const group of after.groups) {
    for (const [key, control] of Object.entries(group.controls)) if (!read.has(control.var)) return { ok: false, why: `the dial ${group.id}.${key} sets ${control.var}, which tweaks.css does not read` };
  }
  const set = new Set(Object.keys(varsOf(after.groups)));
  for (const name of read) if (!set.has(name)) return { ok: false, why: `tweaks.css reads ${name}, which no dial sets` };
  if (substitute(given.cssBefore, before.ok ? before.groups : []) !== substitute(given.cssAfter, after.groups)) {
    return { ok: false, why: "the page would not look the same: a dial does not start at the value it took the place of, or something else in tweaks.css changed" };
  }
  return { ok: true, groups: after.groups };
}

const written = (groups: Group[]) => `${JSON.stringify(groups, null, 2)}\n`;

/**
 * dials.json with every dial whose variable `css` no longer reads taken out, and a group left with none: the
 * main agent may write a plain value where a dial was. Null when nothing is to go, or the file cannot be read.
 */
export function prune(css: string, text: string | null): string | null {
  const read = readDials(text);
  if (!read.ok) return null;
  const used = reads(css);
  let gone = false;
  const kept = read.groups.flatMap((group) => {
    const controls = Object.fromEntries(Object.entries(group.controls).filter(([, control]) => used.has(control.var) || !(gone = true)));
    return Object.keys(controls).length ? [{ ...group, controls }] : [];
  });
  return gone ? written(kept) : null;
}

/** Whether a value told is one the control can hold. */
function takes(control: Control, value: unknown): boolean {
  if (control.type === "slider") return finite(value) && value >= control.min && value <= control.max;
  if (control.type === "color") return typeof value === "string" && COLOR.test(value.trim());
  if (control.type === "select") return typeof value === "string" && control.options.includes(value);
  if (control.type === "toggle") return typeof value === "boolean";
  return typeof value === "string" && Boolean(value.trim()) && safe(value);
}

/**
 * dials.json with the values told written in, and what moved, from and to: a dial move. Only values of dials
 * there are, that the dial can hold and that differ from the file's. Null when nothing moved.
 */
export function withValues(text: string | null, told: Told): { text: string; move: { from: Told; to: Told } } | null {
  const read = readDials(text);
  if (!read.ok) return null;
  const from: Told = {};
  const to: Told = {};
  const groups = read.groups.map((group) => {
    const values = told[group.id];
    if (!plain(values)) return group;
    const controls = { ...group.controls };
    for (const [key, control] of Object.entries(group.controls)) {
      if (!(key in values) || !takes(control, values[key]) || values[key] === control.value) continue;
      controls[key] = { ...control, value: values[key] } as Control;
      (from[group.id] ??= {})[key] = control.value;
      (to[group.id] ??= {})[key] = values[key];
    }
    return { ...group, controls };
  });
  return Object.keys(to).length ? { text: written(groups), move: { from, to } } : null;
}
