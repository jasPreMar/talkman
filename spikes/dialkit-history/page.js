// The page of the trial. The versions, each version's undo/redo line and each version's dial values live on
// the server; DialKit shows them and steers them, with its own controls only, in ONE panel named "Talkman":
//   - no row per change. Dials show up only when the (stand-in) dial agent adds them for a change, one folder
//     per change, named by the words asked, and they accumulate. Each dial drives the card (a CSS variable).
//   - DialKit's one Copy copies Talkman's handoff in place of DialKit's prompt, with the dial values.
//   - DialKit's "+" makes a version, on purpose only; its thumbnails switch between versions, files and dials.
//   - DialKit's reset arrow takes the selected version back to where it started: Talkman's file changes and
//     the dial values together. For that, the panel has one hidden row that counts what Talkman changed since
//     the version started ("talkmanChanges", default 0): the arrow is live when only files changed, and when
//     it sets that row to 0 the page asks the server to take the files back.
// Undo and redo are Talkman's own toolbar's (its More panel, and Cmd/Ctrl+Z), told to the server by the
// channel. Nothing of ours is drawn in the panel.
const { createDialRoot, createDialKit, DialStore } = window.DialKit;
/** The panel's name, which DialKit shows as its title and writes in its Copy prompt. */
const PANEL = "Talkman";
const ID = "talkman";
/** The hidden row: how many things Talkman changed since the selected version started (file changes, clears). */
const MARKS = "talkmanChanges";

const post = async (path, body = {}) => {
  const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) {
    window.refused = `${path}: ${await response.text()}`;
    return fetch("/state").then((r) => r.json());
  }
  return response.json();
};

window.root = createDialRoot({ position: "top-right", defaultOpen: true });

/** The design: card.html in the stage, card.css as a stylesheet, both fetched again after each move. */
async function refreshDesign() {
  const [html] = await Promise.all([
    fetch("/design/card.html", { cache: "no-store" }).then((r) => r.text()),
    new Promise((done) => {
      const old = document.getElementById("design-css");
      const next = old.cloneNode();
      next.href = `/design/card.css?${Date.now()}`;
      next.onload = next.onerror = () => {
        old.remove();
        done();
      };
      old.after(next);
    }),
  ]);
  document.getElementById("stage").innerHTML = html;
}

/** Server version id -> DialKit preset id. The server's "base" is DialKit's base version (preset id null). */
const presetOf = new Map([["base", null]]);
const versionOf = (preset) => [...presetOf].find(([, p]) => p === preset)?.[0];
let state = { selected: "base", versions: [] };
const selectedVersion = () => state.versions.find((v) => v.id === state.selected);
/** True while this page moves DialKit itself, so that is not taken for something he did. */
let steering = false;
const steer = (fn) => {
  steering = true;
  try {
    return fn();
  } finally {
    steering = false;
  }
};
/** True from a move of his in DialKit until the page has read it: the server's values must not overwrite it. */
let pending = false;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** A dial's DialKit config with another default: the value the version started with. */
const withDefault = (config, value) => (Array.isArray(config) ? [value, ...config.slice(1)] : { ...config, default: value });
/**
 * The panel's config for a version: the hidden row, then one folder per dial group shown, its defaults being
 * where the version started (a carried group's values at "+", an own group's dial defaults). The reset arrow
 * goes to these.
 */
const configOf = (version) => {
  const config = { [MARKS]: [0, 0, 1000, 1] };
  for (const group of version?.dials ?? []) {
    if (group.shown) config[group.key] = Object.fromEntries(Object.entries(group.dials).map(([key, dial]) => [key, withDefault(dial.config, group.defaults[key])]));
  }
  return config;
};
/** The values the server holds for a version, as DialKit's flat paths. */
const valuesOf = (version) => {
  const values = { [MARKS]: version?.marks ?? 0 };
  for (const group of version?.dials ?? []) if (group.shown) for (const key of Object.keys(group.dials)) values[`${group.key}.${key}`] = group.values[key];
  return values;
};
let shownConfig = "";

/** Each dial drives the card through its CSS variable: the live value while shown, the kept one once cleared. */
let setVars = new Set();
function applyDials() {
  const version = selectedVersion();
  const live = DialStore.getValues(ID);
  const stage = document.getElementById("stage");
  const now = new Set();
  for (const group of version?.dials ?? []) {
    for (const [key, dial] of Object.entries(group.dials)) {
      const path = `${group.key}.${key}`;
      const value = group.shown && path in live ? live[path] : group.values[key];
      const css = dial.map ? dial.map[value] : `${value}${dial.unit ?? ""}`;
      if (css === undefined) continue;
      stage.style.setProperty(dial.css, css);
      now.add(dial.css);
    }
  }
  for (const name of setVars) if (!now.has(name)) stage.style.removeProperty(name);
  setVars = now;
}

/** Makes DialKit match the server: the versions, their names, which is selected, its dials and their values. */
function follow(next) {
  state = next;
  steer(() => {
    const live = new Set(next.versions.map((v) => v.id));
    const presets = () => DialStore.getPresets(ID);
    // Versions gone from the server (deleted some other way) go from DialKit too.
    for (const [id, preset] of presetOf) {
      if (live.has(id)) continue;
      presetOf.delete(id);
      if (preset !== null) DialStore.deletePreset(ID, preset);
    }
    for (const version of next.versions) {
      if (presetOf.has(version.id)) continue;
      // One he made with DialKit's "+": the server was told its preset id (tag).
      const made = version.tag && presets().some((p) => p.id === version.tag) && versionOf(version.tag) === undefined;
      presetOf.set(version.id, made ? version.tag : DialStore.savePreset(ID, version.name));
    }
    // Names: the server's are his (a rename he made in DialKit was sent there first).
    for (const version of next.versions) {
      const preset = presetOf.get(version.id);
      const name = preset === null ? DialStore.getBaseName(ID) : presets().find((p) => p.id === preset)?.name;
      if (name !== version.name) DialStore.renamePreset(ID, preset, version.name);
    }
    const want = presetOf.get(next.selected);
    if (DialStore.getActivePresetId(ID) !== want) {
      if (want === null) DialStore.clearActivePreset(ID);
      else DialStore.loadPreset(ID, want);
    }
    // The selected version's folders. A new config makes DialKit reconcile every version it stores to it (a
    // folder not in it is dropped from all of them, a changed default rewrites values that held the old
    // one), so what DialKit stores per version is not trusted: the server's values are set on every switch.
    const version = selectedVersion();
    const config = configOf(version);
    if (JSON.stringify(config) !== shownConfig) {
      window.panel.updateConfig(config);
      shownConfig = JSON.stringify(config);
    }
    if (!pending) {
      DialStore.updateValues(ID, valuesOf(version));
      // What the server says is what the selected version holds: DialKit then counts no edits on it, so "+"
      // and its pictures treat it as a version that is up to date.
      DialStore.keepEdits(ID);
    }
  });
  applyDials();
}

/** Talkman's handoff for the selected version without the dials, kept ready so that a Copy is answered at once. */
let handoff = "";

/** One thing at a time: the design is drawn before DialKit moves, so a picture taken then shows it. */
let queue = Promise.resolve();
const run = (job) => (queue = queue.then(job).catch((error) => console.error(error)));
const apply = async (next) => {
  const [text] = await Promise.all([fetch("/handoff?dials=0").then((r) => r.text()), refreshDesign()]);
  handoff = text;
  follow(next);
};

/** The dial values he moved in DialKit that the server does not have yet: { groupId: { key: value } }. */
function dialEdits() {
  const values = DialStore.getValues(ID);
  const edits = {};
  for (const group of selectedVersion()?.dials ?? []) {
    if (!group.shown) continue;
    for (const key of Object.keys(group.dials)) {
      const path = `${group.key}.${key}`;
      if (path in values && !same(values[path], group.values[key])) (edits[group.id] ??= {})[key] = values[path];
    }
  }
  return Object.keys(edits).length ? edits : null;
}

/** He did something in DialKit itself ("+", a thumbnail, delete, rename, a dial, the reset arrow): tell the server. */
async function sync() {
  if (!pending) return;
  pending = false;
  const presets = DialStore.getPresets(ID);
  const ids = new Set(presets.map((p) => p.id));
  let versions = false;
  // Deleted with DialKit's x.
  for (const [id, preset] of [...presetOf]) {
    if (preset === null || ids.has(preset)) continue;
    presetOf.delete(id);
    state = await post("/delete", { version: id });
    versions = true;
  }
  // Made with DialKit's "+": it is already selected in DialKit. Natively the edits made on the version he
  // was on go with the new one and that one keeps what it held before them; here they are first written to
  // the server for the version he was on, so it is kept exactly as it was at the press.
  for (const preset of presets) {
    if (versionOf(preset.id) !== undefined) continue;
    state = await post("/version", { for: state.selected, name: preset.name, tag: preset.id, dials: dialEdits() });
    versions = true;
  }
  // Renamed with a double-click.
  for (const version of state.versions) {
    const preset = presetOf.get(version.id);
    if (preset === undefined) continue;
    const name = preset === null ? DialStore.getBaseName(ID) : presets.find((p) => p.id === preset)?.name;
    if (name && name !== version.name) state = await post("/rename", { version: version.id, name });
  }
  // Selected a thumbnail (in the strip or the grid), or DialKit selected another after a delete. The values
  // DialKit shows then are what it kept for that version, not the server's: they are not read as dial moves.
  const active = versionOf(DialStore.getActivePresetId(ID));
  if (active !== undefined && active !== state.selected) {
    state = await post("/select", { version: active });
    versions = true;
  }
  if (!versions) {
    const version = selectedVersion();
    const values = DialStore.getValues(ID);
    // The hidden row went to 0 while Talkman had changed something: the reset arrow. Back to the start.
    if (version && version.marks > 0 && values[MARKS] === 0) state = await post("/reset", { for: version.id });
    else {
      const edits = dialEdits();
      if (edits) state = await post("/dials", { for: version.id, values: edits });
    }
  }
  await apply(state);
}

/** The dial part of the handoff, from DialKit's live values (the same words as server.mjs's dialSection). */
function liveDials() {
  const values = DialStore.getValues(ID);
  const groups = (selectedVersion()?.dials ?? []).map((group) => ({
    asked: group.asked,
    cleared: !group.shown,
    values: Object.fromEntries(Object.keys(group.dials).map((key) => [key, group.shown && `${group.key}.${key}` in values ? values[`${group.key}.${key}`] : group.values[key]])),
  }));
  const lines = ["", "Dial values, by the change they belong to (make them the values in the code):"];
  if (!groups.length) lines.push("  No dials.");
  for (const group of groups) {
    lines.push(`  "${group.asked}"${group.cleared ? " (its dials were cleared from the panel; these values stay in the design)" : ""}:`);
    for (const [key, value] of Object.entries(group.values)) lines.push(`    ${key}: ${typeof value === "string" ? JSON.stringify(value) : String(value)}`);
  }
  return lines.join("\n") + "\n";
}
window.fullHandoff = () => handoff + liveDials();

/**
 * DialKit's prompt for our panel: "Update the createDialKit configuration for "Talkman" with these values:"
 * and the values as JSON. Known by its first words and either the panel's name or the hidden row's key in
 * the JSON, so a change of hook name or of the sentence's middle does not lose it.
 */
const ourPrompt = (text) => typeof text === "string" && text.startsWith("Update the ") && (text.includes(`configuration for "${PANEL}"`) || text.includes(`"${MARKS}":`));
{
  // DialKit's own Copy button writes with navigator.clipboard.writeText. For our panel's prompt, what is
  // written is Talkman's handoff; any other text is written as it came.
  const clipboard = navigator.clipboard;
  const write = clipboard.writeText.bind(clipboard);
  clipboard.writeText = (text) => {
    const ours = ourPrompt(text);
    const out = ours ? window.fullHandoff() : text;
    document.getElementById("handoff").textContent = out;
    window.copied = { from: ours ? "talkman" : "other", text: out };
    return write(out);
  };
}
/** The same as DialKit's "+", without the UI. */
window.newVersion = () => run(async () => apply(await post("/version", { for: state.selected })));

window.panel = createDialKit(PANEL, configOf(null), { id: ID });
shownConfig = JSON.stringify(configOf(null));
DialStore.subscribe(ID, () => {
  applyDials();
  if (steering) return;
  pending = true;
  run(sync);
});

for (const button of document.querySelectorAll("[data-change]")) {
  button.addEventListener("click", () => run(async () => apply(await post("/change", { for: state.selected, n: Number(button.dataset.change) }))));
}
// Stand-in for saying "clear out the dials": the dial agent takes the dials out of the panel.
document.getElementById("clear-dials").addEventListener("click", () => run(async () => apply(await post("/clear", { for: state.selected }))));
new EventSource("/events").onmessage = (event) => run(() => apply(JSON.parse(event.data)));
window.ready = () => queue;
