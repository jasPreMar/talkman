// A tiny server for the trial: a small design in a folder of its own, versions made on purpose, each with its
// own undo/redo line (one of Talkman's real History per version) and its own dial values, and the page that
// shows the design with DialKit beside it. It also opens a real Talkman channel (pi-mode/page.ts), so the page
// carries Talkman's own toolbar: its undo and redo move the selected version's line. Nothing here asks a model:
// the "agent changes" are made up, and so is the "dial agent" that adds dials for some of them a moment later.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Channel } from "../../pi-mode/page.ts";
import { History, disk } from "../../pi-mode/steps.ts";

const HERE = import.meta.dirname;
const DIALKIT = join(HERE, "node_modules", "dialkit", "dist", "vanilla");
/** The trial's own Talkman channel. Not 3418: that is the port the real Talkman's tag names. */
export const TALKMAN_PORT = 3481;

const START_HTML = `<article class="card">
  <p class="kicker">This week</p>
  <h2 class="title">Autumn sale</h2>
  <p class="words">Warm coats and soft scarves, a third off until Sunday.</p>
</article>
`;
const START_CSS = `.card {
  width: 340px;
  padding: 28px;
  background: #ffffff;
  color: #1f2328;
  border: 1px solid #d0d7de;
  border-radius: 8px;
  font-family: system-ui, sans-serif;
}
.kicker { margin: 0; color: #8250df; font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; }
.title { margin: 6px 0 10px; font-size: 28px; }
.words { margin: 0; font-size: 15px; line-height: 1.5; }
`;

/**
 * The made-up agent edits: what was asked, what it does to the files, and, for some, the dials the dial agent
 * adds for it a moment later. A dial is a DialKit control (its config value, as DialKit takes it) and the CSS
 * variable it drives; the change's CSS reads that variable, so the dial moves the card only while the change
 * is in the files.
 */
export const CHANGES = {
  1: { asked: "change the title to Spring sale", edit: { "card.html": (t) => t.replace("Autumn sale", "Spring sale") } },
  2: {
    asked: "add a button that says Buy now",
    edit: {
      "card.html": (t) => t.replace("</article>", `  <button class="buy">Buy now</button>\n</article>`),
      "card.css": (t) => t + `.buy { margin-top: 18px; padding: 10px 18px; border: 0; border-radius: var(--dial-buy-shape, 999px); background: var(--dial-buy-colour, #8250df); color: #fff; font: inherit; font-weight: 600; }\n`,
    },
    dials: {
      colour: { config: { type: "color", default: "#8250df", allowGradient: false }, css: "--dial-buy-colour" },
      shape: { config: { type: "select", options: ["pill", "rounded", "square"], default: "pill" }, css: "--dial-buy-shape", map: { pill: "999px", rounded: "10px", square: "0px" } },
    },
  },
  3: {
    asked: "make the card background dark",
    edit: { "card.css": (t) => t.replace("background: #ffffff;\n  color: #1f2328;\n  border: 1px solid #d0d7de;", "background: var(--dial-card-background, #1f2328);\n  color: #f6f8fa;\n  border: 1px solid transparent;") },
    dials: { background: { config: { type: "color", default: "#1f2328", allowGradient: false }, css: "--dial-card-background" } },
  },
  4: { asked: "make the words a bit bigger", edit: { "card.css": (t) => t.replace(".words { margin: 0; font-size: 15px;", ".words { margin: 0; font-size: 18px;") } },
  5: { asked: "change the kicker to Today only", edit: { "card.html": (t) => t.replace("This week", "Today only") } },
  6: {
    asked: "make the card corners rounder",
    edit: { "card.css": (t) => t.replace("border-radius: 8px;", "border-radius: var(--dial-card-radius, 20px);") },
    dials: { radius: { config: [20, 0, 48, 1], css: "--dial-card-radius", unit: "px" } },
  },
  7: {
    asked: "give the card a soft shadow",
    edit: { "card.css": (t) => t.replace("  font-family: system-ui", "  box-shadow: 0 12px var(--dial-card-shadow, 32px) rgb(0 0 0 / 0.22);\n  font-family: system-ui") },
    dials: { blur: { config: [32, 0, 80, 1], css: "--dial-card-shadow", unit: "px" } },
  },
};
/**
 * The file in the working folder that holds the selected version's dial values, as the real product would
 * hold them in code: { groupId: { key: value } }, only the values moved off their defaults. History tracks it,
 * so a dial move is an ordinary step whose change is this file, and undo and redo of any step move it too.
 */
export const DIALS_FILE = "dials.json";
/** What a dial's config holds as its default. */
const defaultOf = (config) => (Array.isArray(config) ? config[0] : config.default);
const clone = (value) => structuredClone(value);

/** A line diff by longest common run of lines: "-" what went, "+" what came, "  " what stayed. */
export function diff(before, after) {
  const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === null ? [] : after.replace(/\n$/, "").split("\n");
  const n = a.length;
  const m = b.length;
  const keep = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (i < n && (j === m || keep[i + 1][j] >= keep[i][j + 1])) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  // Only the lines that changed, with one line either side.
  const shown = out.map((line, k) => out.slice(Math.max(0, k - 1), k + 2).some((near) => !near.startsWith("  ")));
  return out.filter((_, k) => shown[k]).join("\n");
}

/** How a dial value reads in the handoff. */
export const shownValue = (value) => (typeof value === "string" ? JSON.stringify(value) : String(value));

/**
 * The dial values in effect, grouped by the change they belong to: the handoff's last part. `groups` is
 * [{ asked, cleared, values }]. Shared with the page, which writes the same part from DialKit's live values
 * at the moment of a Copy.
 */
export function dialSection(groups) {
  const lines = ["", "Dial values, by the change they belong to (make them the values in the code):"];
  if (!groups.length) lines.push("  No dials.");
  for (const group of groups) {
    lines.push(`  "${group.asked}"${group.cleared ? " (its dials were cleared from the panel; these values stay in the design)" : ""}:`);
    for (const [key, value] of Object.entries(group.values)) lines.push(`    ${key}: ${shownValue(value)}`);
  }
  return lines.join("\n") + "\n";
}

export async function startServer({ port = 0, dir, talkmanPort = 0, dialDelay = 600 } = {}) {
  const folder = dir ?? realpathSync(mkdtempSync(join(tmpdir(), "talkman-dialkit-")));
  const file = (name) => join(folder, name);
  disk.write(file("card.html"), START_HTML);
  disk.write(file("card.css"), START_CSS);

  /** Every file any version has written, so a version's files can be put back whole. */
  const tracked = new Set(["card.html", "card.css", DIALS_FILE]);
  const snapshot = () => Object.fromEntries([...tracked].map((name) => [name, disk.read(file(name))]));
  /** Puts the files back as a snapshot holds them. A file it does not name did not exist then. */
  const restore = (files) => {
    for (const name of tracked) {
      const text = files[name] ?? null;
      if (text === null) disk.remove(file(name));
      else disk.write(file(name), text);
    }
  };
  /** The very first state, before any change in any version: what the handoff is measured from. */
  const origin = snapshot();

  /**
   * The versions, in the order they were made. Each has its own History (its undo/redo line), the steps it
   * made with the words asked (History does not keep those), how many of them are in the files (`at`), and,
   * while it is not the selected one, its files as it was left. `trail` is the way here: the words asked in
   * each version before this one was made from it, frozen when it was made.
   *
   * The steps are of two kinds: an agent change (`kind: "change"`, with the words asked) and a dial move
   * (`kind: "dials"`, with the line that says what moved). Both are steps of the one History, in the order
   * they were made.
   *
   * `dials` are the dial groups of the version, one per change the dial agent added dials for. A group either
   * came with the version ("carried": made in a version before, its values then are its defaults here, as
   * if baked into the code) or belongs to one of this version's own steps (`step`). A group is in effect while
   * it is carried or its step is in the files; it is shown in DialKit while in effect and not cleared. A
   * group's values are its defaults with what DIALS_FILE holds for it laid over them.
   * `clears` counts "Clear the dials" since the version started: with `at`, what the reset arrow takes back.
   */
  const versions = [];
  let serial = 0;
  let selected;
  const make = (name, trail, tag = null, dials = []) => {
    const version = { id: versions.length === 0 ? "base" : `version-${++serial}`, name, tag, history: new History(disk), steps: [], at: 0, left: null, trail, dials, clears: 0 };
    versions.push(version);
    return version;
  };
  // DialKit names its base version "V1" and each new one "V<highest + 1>"; the server does the same.
  selected = make("V1", []);
  let stepSerial = 0;
  let groupSerial = 0;

  const find = (id) => {
    const version = versions.find((v) => v.id === id);
    if (!version) throw new Error(`No version ${id}`);
    return version;
  };
  /** What DIALS_FILE holds for a version: the selected one's is on disk, another's as it was left. */
  const moved = (version) => {
    const text = version === selected ? disk.read(file(DIALS_FILE)) : version.left?.[DIALS_FILE];
    return text ? JSON.parse(text) : {};
  };
  const valuesOf = (version, group, held = moved(version)) => ({ ...clone(group.defaults), ...clone(held[group.id] ?? {}) });
  const inEffect = (version, group) => group.step === null || version.steps.findIndex((s) => s.id === group.step) < version.at && version.steps.some((s) => s.id === group.step);
  const listeners = new Set();
  const tell = () => {
    for (const response of listeners) response.write(`data: ${JSON.stringify(state())}\n\n`);
  };
  const state = () => ({
    selected: selected.id,
    versions: versions.map((v) => ({
      id: v.id,
      name: v.name,
      tag: v.tag,
      at: v.at,
      canRedo: v.history.canRedo,
      // What the hidden row of the panel counts: what the reset arrow would take back besides dial values.
      marks: v.at + v.clears,
      steps: v.steps.map((step, k) => ({ n: k + 1, id: step.id, kind: step.kind, asked: step.asked, files: step.changes.map((c) => basename(c.path)) })),
      // The dial groups in effect, in the order they came: shown ones are drawn as DialKit folders.
      dials: (() => {
        const held = moved(v);
        return v.dials
          .filter((group) => inEffect(v, group))
          .map((group) => ({ id: group.id, key: group.key, asked: group.asked, carried: group.step === null, shown: !group.cleared, dials: group.dials, defaults: group.defaults, values: valuesOf(v, group, held) }));
      })(),
    })),
  });

  /**
   * A folder key for a dial group: DialKit shows it as the folder's title, made from the key (formatLabel): a
   * space put before every capital and the first letter made capital. So the space before a capital is left
   * out of the key, and the title reads as the words ("says Buy now", not "says  Buy now"). Dots would be a
   * path in DialKit.
   */
  const folderKey = (version, asked) => {
    const words = asked.replace(/\./g, "").replace(/\s+/g, " ").trim().replace(/ ([A-Z])/g, "$1");
    const base = words.charAt(0).toUpperCase() + words.slice(1);
    const taken = new Set(version.dials.map((g) => g.key));
    let key = base;
    for (let k = 2; taken.has(key); k++) key = `${base} ${k}`;
    return key;
  };

  /** The stand-in dial agent: a moment after a change that it thinks would help to tweak, it adds that change's dials. */
  const timers = new Set();
  function dialAgent(version, step, made) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      // The step may have been dropped (a change after an undo) or its version deleted in the meantime.
      if (!versions.includes(version) || !version.steps.some((s) => s.id === step.id)) return;
      const defaults = Object.fromEntries(Object.entries(made.dials).map(([key, dial]) => [key, clone(defaultOf(dial.config))]));
      version.dials.push({ id: `dials-${++groupSerial}`, key: folderKey(version, made.asked), asked: made.asked, step: step.id, dials: made.dials, defaults, cleared: false, startCleared: false });
      channel.log("outcome", `Dials added for "${made.asked}": ${Object.keys(made.dials).join(", ")}`, { ok: true });
      tell();
    }, dialDelay);
    timers.add(timer);
  }

  /** An agent change: one undo/redo step in the selected version's line. It never makes a version. */
  function change(n) {
    const made = CHANGES[n];
    if (!made) throw new Error(`No change ${n}`);
    const { history } = selected;
    for (const [name, edit] of Object.entries(made.edit)) {
      tracked.add(name);
      history.touch(file(name));
      disk.write(file(name), edit(disk.read(file(name)) ?? ""));
    }
    channel.log("asked", made.asked);
    const done = history.end();
    if (!done) return outcome("Nothing changed.", false);
    const step = add({ kind: "change", asked: made.asked, changes: done.changes });
    if (made.dials) dialAgent(selected, step, made);
    return outcome(`Changed: "${made.asked}"`);
  }
  /**
   * A step joins the selected version's line where it is. A step after an undo drops this version's redo, as
   * History does, and the dials of the changes dropped.
   */
  function add(step) {
    const dropped = new Set(selected.steps.slice(selected.at).map((s) => s.id));
    selected.dials = selected.dials.filter((group) => !dropped.has(group.step));
    step.id = ++stepSerial;
    selected.steps = [...selected.steps.slice(0, selected.at), step];
    selected.at = selected.steps.length;
    return step;
  }
  /** How a step reads in the toolbar's line: an agent change by its words, a dial move by what moved. */
  const said = (step, back) => (step.kind === "dials" ? (back ? step.back : step.asked) : `"${step.asked}"`);
  /** One step back or on in the selected version's line, as History moves it. Dial groups follow their step. */
  function undo() {
    const step = selected.steps[selected.at - 1];
    if (!selected.history.undo()) return outcome("Nothing to undo.", false);
    selected.at -= 1;
    return outcome(`Took back: ${said(step, true)}`);
  }
  function redo() {
    const step = selected.steps[selected.at];
    if (!selected.history.redo()) return outcome("Nothing to redo.", false);
    selected.at += 1;
    return outcome(`Put back: ${said(step, false)}`);
  }
  /** What the toolbar's light says after each move, and whether its Redo can be pressed: as extension.ts tells it. */
  function outcome(line, ok = true) {
    channel.log("outcome", line, ok ? { ok: true } : {});
    channel.tell({ line, redo: selected.history.canRedo ? true : undefined });
    return ok;
  }

  /** A dial's name as DialKit shows it (its formatLabel), for the toolbar's line. */
  const label = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()).trim();
  /**
   * One dial move (one gesture of his in DialKit: a drag, a typed value, a choice, a folder's reset or dice),
   * for the selected version: { groupId: { key: value } }. It is one step of the version's line: DIALS_FILE
   * touched, written and ended, as an agent change writes its files. Nothing that differs, no step.
   */
  function setDials(values) {
    const held = moved(selected);
    const next = clone(held);
    const went = [];
    const back = [];
    for (const [id, set] of Object.entries(values ?? {})) {
      const group = selected.dials.find((g) => g.id === id);
      if (!group || !inEffect(selected, group) || group.cleared) continue;
      const was = valuesOf(selected, group, held);
      for (const [key, value] of Object.entries(set ?? {})) {
        if (!(key in group.dials) || JSON.stringify(was[key]) === JSON.stringify(value)) continue;
        const own = (next[group.id] ??= {});
        if (JSON.stringify(value) === JSON.stringify(group.defaults[key])) delete own[key];
        else own[key] = clone(value);
        if (!Object.keys(own).length) delete next[group.id];
        went.push(`${label(key)} ${was[key]} → ${value}`);
        back.push(`${label(key)} ${value} → ${was[key]}`);
      }
    }
    if (!went.length) return false;
    const { history } = selected;
    history.touch(file(DIALS_FILE));
    disk.write(file(DIALS_FILE), JSON.stringify(next, null, 2) + "\n");
    const done = history.end();
    if (!done) return false;
    add({ kind: "dials", asked: went.join(", "), back: back.join(", "), changes: done.changes });
    channel.log("asked", `moved a dial: ${went.join(", ")}`);
    return outcome(went.join(", "));
  }
  /** What saying "clear out the dials" would do: the dials go from the panel; their values stay in the design. */
  function clearDials() {
    const shown = selected.dials.filter((g) => inEffect(selected, g) && !g.cleared);
    if (!shown.length) return outcome("No dials to clear.", false);
    for (const group of shown) group.cleared = true;
    selected.clears += 1;
    channel.log("asked", "clear out the dials");
    return outcome(`Cleared the dials: ${shown.map((g) => `"${g.asked}"`).join(", ")}`);
  }
  /**
   * DialKit's reset arrow: back to where the selected version started. Not a step of its own: a jump to the
   * line's start, every step (changes and dial moves) taken back by Talkman's undo, one at a time, so redo
   * brings each back in turn. The dial values go back with their moves; clears are taken back (and not
   * redone). The dials of this version's own changes go with their changes.
   */
  function reset() {
    while (selected.at > 0 && selected.history.undo()) selected.at -= 1;
    for (const group of selected.dials) group.cleared = group.startCleared;
    selected.clears = 0;
    return outcome(`Back to where "${selected.name}" started`);
  }

  /**
   * On purpose only: the version he was on is kept exactly as it is (files, line, dial values). The new one
   * starts from the files as they are now, with an empty line, and with every dial group in effect carried at
   * its present values, which become its defaults (in the real product, the moment they are baked into code).
   */
  function newVersion({ name, tag, dials } = {}) {
    const from = selected;
    if (dials) setDials(dials);
    from.left = snapshot();
    const highest = versions.reduce((max, v) => Math.max(max, Number(/^(?:V|Version )(\d+)$/.exec(v.name)?.[1] ?? 0)), 1);
    const trail = [...from.trail, { id: from.id, name: from.name, asked: from.steps.slice(0, from.at).filter((s) => s.kind === "change").map((s) => s.asked) }];
    // DIALS_FILE is left as it is: it holds the values moved off the old defaults, which are now the defaults.
    const held = moved(from);
    const carried = from.dials
      .filter((group) => inEffect(from, group))
      .map((group) => ({ ...group, step: null, defaults: valuesOf(from, group, held), startCleared: group.cleared }));
    selected = make(typeof name === "string" && name.trim() ? name.trim() : `V${highest + 1}`, trail, tag ?? null, carried);
    channel.tell({ line: `New version "${selected.name}"`, redo: undefined });
    return selected;
  }
  /** Switching: the version left keeps its files; the files go to where the target version was left. */
  function select(id) {
    const to = find(id);
    if (to === selected) return;
    selected.left = snapshot();
    restore(to.left);
    to.left = null;
    selected = to;
    channel.tell({ line: `On version "${to.name}"`, redo: to.history.canRedo ? true : undefined });
  }
  /** DialKit's delete: the version and its line go. If it was selected, the one before it is (DialKit's rule). */
  function remove(id) {
    const version = find(id);
    const k = versions.indexOf(version);
    if (k === 0) throw new Error("The base version cannot be deleted");
    if (version === selected) select(versions[k - 1].id);
    versions.splice(k, 1);
  }
  function rename(id, name) {
    if (typeof name === "string" && name.trim()) find(id).name = name.trim();
  }

  /** The dial groups in effect in the selected version, for the handoff. */
  const dialGroups = () => selected.dials.filter((g) => inEffect(selected, g)).map((g) => ({ asked: g.asked, cleared: g.cleared, values: valuesOf(selected, g) }));
  /** Talkman's handoff for the selected version. With `dials: false`, without the dial values (the page adds them, live). */
  function handoff({ dials = true } = {}) {
    const named = (seg) => versions.find((v) => v.id === seg.id)?.name ?? `${seg.name} (since deleted)`;
    // The words asked: the agent changes. Dial moves are not listed one by one; their values are, below.
    const done = selected.steps.slice(0, selected.at).filter((s) => s.kind === "change");
    const undone = selected.steps.slice(selected.at).filter((s) => s.kind === "change");
    const lines = [`Talkman's handoff for version "${selected.name}". Make the real code match the design as it is in this version.`];
    lines.push("", "What was asked, along the versions that led here:");
    let k = 0;
    let any = false;
    for (const seg of selected.trail) {
      if (!seg.asked.length) continue;
      any = true;
      lines.push(`  In "${named(seg)}":`);
      for (const asked of seg.asked) lines.push(`    ${++k}. "${asked}"`);
    }
    if (done.length) {
      any = true;
      lines.push(`  In "${selected.name}" (this version):`);
      for (const step of done) lines.push(`    ${++k}. "${step.asked}"`);
    }
    if (!any) lines.push("  Nothing yet.");
    if (undone.length) lines.push(`  (Taken back in "${selected.name}" and left out: ${undone.map((s) => `"${s.asked}"`).join(", ")}.)`);
    lines.push("", "What changed in the files, from the very first state (before any change in any version) to now:");
    const now = snapshot();
    let changed = false;
    for (const name of tracked) {
      if (name === DIALS_FILE) continue; // the dial values are their own part of the handoff
      const before = origin[name] ?? null;
      const after = now[name] ?? null;
      if (before === after) continue;
      changed = true;
      lines.push(`  ${name}${before === null ? " (new)" : after === null ? " (removed)" : ""}:`, diff(before, after).replace(/^/gm, "    "));
    }
    if (!changed) lines.push("  No file differs.");
    return lines.join("\n") + "\n" + (dials ? dialSection(dialGroups()) : "");
  }

  const send = (response, status, type, body) => {
    response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(body);
  };
  const body = (request) =>
    new Promise((done) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk));
      request.on("end", () => {
        try {
          done(text ? JSON.parse(text) : {});
        } catch {
          done({});
        }
      });
    });
  const STATIC = {
    "/page.js": [join(HERE, "page.js"), "text/javascript"],
    "/dialkit/browser.global.js": [join(DIALKIT, "browser.global.js"), "text/javascript"],
    "/dialkit/styles.css": [join(DIALKIT, "styles.css"), "text/css"],
    "/design/card.html": [file("card.html"), "text/html; charset=utf-8"],
    "/design/card.css": [file("card.css"), "text/css"],
  };

  /**
   * Talkman's own channel, as pi-mode/extension.ts opens it, with no pi: it serves /talkman.js (the toolbar),
   * tells the page how things stand, and gives us what the page says. The toolbar's Undo and Redo (in its
   * More panel, and its Cmd/Ctrl+Z) say "undo" and "redo": they move the selected version's line.
   */
  const heard = [];
  const channel = new Channel({
    heard(said) {
      heard.push(said);
      if (said.type === "undo" || said.type === "redo") {
        if (said.type === "undo") undo();
        else redo();
        tell();
      }
    },
    pages: () => {},
  });
  const talkman = await channel.open(talkmanPort);

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://here");
    try {
      // The page, with the Talkman tag pointed at this trial's channel.
      if (request.method === "GET" && url.pathname === "/") {
        return send(response, 200, "text/html; charset=utf-8", readFileSync(join(HERE, "index.html"), "utf8").replaceAll(`127.0.0.1:${TALKMAN_PORT}/`, `127.0.0.1:${talkman}/`));
      }
      if (request.method === "GET" && url.pathname === "/changes") {
        return send(response, 200, "application/json", JSON.stringify(Object.fromEntries(Object.entries(CHANGES).map(([n, c]) => [n, { asked: c.asked, dials: Boolean(c.dials) }]))));
      }
      if (request.method === "GET" && STATIC[url.pathname]) {
        const [path, type] = STATIC[url.pathname];
        return send(response, 200, type, readFileSync(path));
      }
      if (request.method === "GET" && url.pathname === "/state") return send(response, 200, "application/json", JSON.stringify(state()));
      if (request.method === "GET" && url.pathname === "/handoff") return send(response, 200, "text/plain; charset=utf-8", handoff({ dials: url.searchParams.get("dials") !== "0" }));
      if (request.method === "GET" && url.pathname === "/events") {
        response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        response.write(`data: ${JSON.stringify(state())}\n\n`);
        listeners.add(response);
        request.on("close", () => listeners.delete(response));
        return;
      }
      if (request.method === "POST") {
        const asked = await body(request);
        // Every write names the version it is for; one for a version no longer selected is refused, so a
        // late write from the page never lands on another version.
        if (asked.for !== undefined && asked.for !== selected.id) return send(response, 409, "text/plain", `Not on ${asked.for}`);
        if (url.pathname === "/change") change(Number(asked.n));
        else if (url.pathname === "/undo") undo();
        else if (url.pathname === "/redo") redo();
        else if (url.pathname === "/dials") setDials(asked.values);
        else if (url.pathname === "/clear") clearDials();
        else if (url.pathname === "/reset") reset();
        else if (url.pathname === "/version") newVersion(asked);
        else if (url.pathname === "/select") select(asked.version);
        else if (url.pathname === "/delete") remove(asked.version);
        else if (url.pathname === "/rename") rename(asked.version, asked.name);
        else return send(response, 404, "text/plain", "no such thing");
        tell();
        return send(response, 200, "application/json", JSON.stringify(state()));
      }
      send(response, 404, "text/plain", "no such thing");
    } catch (error) {
      send(response, 400, "text/plain", String(error.message));
    }
  });

  return new Promise((done) =>
    server.listen(port, "127.0.0.1", () =>
      done({
        url: `http://127.0.0.1:${server.address().port}/`,
        talkman: `http://127.0.0.1:${talkman}/`,
        heard,
        folder,
        read: (name) => readFileSync(file(name), "utf8"),
        close: () =>
          new Promise((closed) => {
            for (const timer of timers) clearTimeout(timer);
            for (const response of listeners) response.end();
            channel.close();
            server.close(() => {
              if (!dir) rmSync(folder, { recursive: true, force: true });
              closed();
            });
          }),
      }),
    ),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const running = await startServer({ port: Number(process.env.PORT ?? 3480), talkmanPort: Number(process.env.TALKMAN_PORT ?? TALKMAN_PORT) });
  console.log(`Open ${running.url}\nTalkman's toolbar comes from ${running.talkman}talkman.js\nThe design's files are in ${running.folder}`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => running.close().then(() => process.exit(0)));
}
