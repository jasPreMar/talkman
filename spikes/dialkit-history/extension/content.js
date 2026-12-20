// Content script of the trial extension: DialKit's root with ONE "Talkman" panel, from the isolated world, in
// the same model as the page trial. No row per change: dial folders show up only when the (fake) dial agent
// adds them for a change, a moment after it, and accumulate. DialKit's "+" makes a version on purpose (the
// version left kept as it is; the new one starts with the same "files" and dials at the same values, which
// become its defaults); each version keeps its own line and dial values. DialKit's reset arrow takes the
// version back to where it started (a hidden row counts the changes since, so the arrow is live when only
// "files" changed). DialKit's Copy copies a handoff. No buttons of ours. There is no Talkman toolbar here, so
// the script takes Cmd/Ctrl+Z itself. Nothing talks to Talkman: the "files" are the list of the words asked
// that are in effect. What happened is written on <html> for the test.
(() => {
  const { createDialRoot, createDialKit, DialStore } = window.DialKit;
  const ID = "talkman";
  const PANEL = "Talkman";
  const MARKS = "talkmanChanges";
  const report = {};
  const say = () => (document.documentElement.dataset.talkmanTrial = JSON.stringify(report));
  const violations = [];
  document.addEventListener("securitypolicyviolation", (event) => {
    violations.push(`${event.violatedDirective} ${event.blockedURI}`);
    report.violations = violations;
    say();
  });

  // With ?talkman-top in the page's address, the root goes in a popover of our own, which is in the
  // browser's top layer: above any z-index the page uses.
  let target;
  if (new URLSearchParams(location.search).has("talkman-top")) {
    target = document.createElement("div");
    target.setAttribute("popover", "manual");
    target.className = "talkman-top-layer";
    // Set through the CSSOM: a style attribute would be inline style under the page's rules.
    Object.assign(target.style, { inset: "0", width: "100vw", height: "100vh", margin: "0", padding: "0", border: "0", background: "transparent", pointerEvents: "none", overflow: "visible" });
    document.body.append(target);
    target.showPopover();
  }
  const root = createDialRoot({ position: "top-right", defaultOpen: true, ...(target ? { target } : {}) });
  if (target) root.element.style.pointerEvents = "auto";

  /** The fake dial agent's dials, by the words asked. A colour and a select, so their pickers can be checked. */
  const DIALS = {
    "add a third link": { colour: { type: "color", default: "#0969da", allowGradient: false }, style: { type: "select", options: ["plain", "underlined", "bold"], default: "plain" } },
    "make the corners rounder": { radius: [12, 0, 40, 1] },
  };
  const DIAL_DELAY = 300;
  const clone = (value) => structuredClone(value);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const defaultOf = (config) => (Array.isArray(config) ? config[0] : config.default);
  const withDefault = (config, value) => (Array.isArray(config) ? [value, ...config.slice(1)] : { ...config, default: value });
  // DialKit's title from a key puts a space before each capital; none here, so the words are the key.
  const keyOf = (asked) => asked.replace(/\./g, "").replace(/^./, (c) => c.toUpperCase());

  let stepSerial = 0;
  const step = (asked) => ({ id: ++stepSerial, asked });
  const group = (s) => {
    const defaults = Object.fromEntries(Object.entries(DIALS[s.asked]).map(([k, c]) => [k, clone(defaultOf(c))]));
    return { key: keyOf(s.asked), asked: s.asked, step: s.id, dials: DIALS[s.asked], defaults, values: clone(defaults), cleared: false, startCleared: false };
  };
  /** Each version: its DialKit preset id (null for the base), its line of steps, how many are in effect, its dial groups. */
  const first = [step("make the title red"), step("add a third link")];
  const versions = [{ preset: null, line: first, at: 2, base: [], groups: [group(first[1])], clears: 0 }];
  let selected = versions[0];
  const inEffect = (v, g) => g.step === null || v.line.findIndex((s) => s.id === g.step) < v.at && v.line.some((s) => s.id === g.step);
  const shownGroups = (v) => v.groups.filter((g) => inEffect(v, g) && !g.cleared);
  const files = (v) => [...v.base, ...v.line.slice(0, v.at).map((s) => s.asked)];

  let steering = false;
  const steer = (fn) => {
    steering = true;
    try {
      fn();
    } finally {
      steering = false;
    }
  };
  const nameOf = (v) => (v.preset === null ? DialStore.getBaseName(ID) : DialStore.getPresets(ID).find((p) => p.id === v.preset)?.name);
  const configOf = (v) => {
    const config = { [MARKS]: [0, 0, 1000, 1] };
    for (const g of shownGroups(v)) config[g.key] = Object.fromEntries(Object.entries(g.dials).map(([k, c]) => [k, withDefault(c, g.defaults[k])]));
    return config;
  };
  const valuesOf = (v) => {
    const values = { [MARKS]: v.at + v.clears };
    for (const g of shownGroups(v)) for (const k of Object.keys(g.dials)) values[`${g.key}.${k}`] = g.values[k];
    return values;
  };
  /** The dial values moved in DialKit, written to the selected version. */
  const takeDials = () => {
    const values = DialStore.getValues(ID);
    for (const g of shownGroups(selected)) for (const k of Object.keys(g.dials)) if (`${g.key}.${k}` in values) g.values[k] = clone(values[`${g.key}.${k}`]);
  };

  let shownConfig = "";
  const show = () => {
    steer(() => {
      const config = configOf(selected);
      if (JSON.stringify(config) !== shownConfig) {
        panel.updateConfig(config);
        shownConfig = JSON.stringify(config);
      }
      DialStore.updateValues(ID, valuesOf(selected));
      DialStore.keepEdits(ID);
    });
    report.versions = versions.map((v) => ({ name: nameOf(v), at: v.at, line: v.line.map((s) => s.asked), dials: Object.fromEntries(shownGroups(v).map((g) => [g.key, g.values])) }));
    report.selected = nameOf(selected);
    report.files = files(selected);
    report.folders = shownGroups(selected).map((g) => g.key);
    say();
  };

  const panel = createDialKit(PANEL, configOf(selected), { id: ID });

  /** He did something in DialKit itself: "+", a thumbnail, delete, a dial, or the reset arrow. */
  DialStore.subscribe(ID, () => {
    if (steering) return;
    const ids = new Set(DialStore.getPresets(ID).map((p) => p.id));
    let moved = false;
    for (const v of [...versions]) if (v.preset !== null && !ids.has(v.preset)) versions.splice(versions.indexOf(v), 1);
    for (const id of ids) {
      if (versions.some((v) => v.preset === id)) continue;
      // "+": the version he was on keeps every dial value it had at the press (DialKit would give the
      // unsaved ones to the new version only); the new one starts from the same "files" with no line, and
      // with the dial groups in effect carried at their values, which become its defaults.
      takeDials();
      const groups = selected.groups.filter((g) => inEffect(selected, g)).map((g) => ({ ...g, step: null, defaults: clone(g.values), values: clone(g.values), startCleared: g.cleared }));
      const made = { preset: id, line: [], at: 0, base: files(selected), groups, clears: 0 };
      versions.push(made);
      selected = made;
      moved = true;
    }
    const active = DialStore.getActivePresetId(ID);
    const to = versions.find((v) => v.preset === active);
    if (to && to !== selected) {
      selected = to;
      moved = true;
    }
    if (!moved) {
      const values = DialStore.getValues(ID);
      if (values[MARKS] === 0 && selected.at + selected.clears > 0) {
        // The reset arrow: back to where the version started. Its own steps' dials go with them (redo brings them back).
        selected.at = 0;
        selected.clears = 0;
        for (const g of selected.groups) {
          g.cleared = g.startCleared;
          if (g.step === null) g.values = clone(g.defaults);
        }
      } else takeDials();
    }
    report.picked = (report.picked ?? 0) + 1;
    show();
  });

  // An agent change, from the test (the page's world can post to the content script; nothing else crosses).
  // A change after an undo drops the steps undone, and their dials. Some get dials a moment later.
  // { talkmanTrial: "clear" } is what saying "clear out the dials" would do.
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    if (event.data?.talkmanTrial === "clear") {
      const shown = shownGroups(selected);
      if (!shown.length) return;
      for (const g of shown) g.cleared = true;
      selected.clears += 1;
      return show();
    }
    if (event.data?.talkmanTrial !== "change") return;
    const version = selected;
    const dropped = new Set(version.line.slice(version.at).map((s) => s.id));
    version.groups = version.groups.filter((g) => !dropped.has(g.step));
    const made = step(String(event.data.asked));
    version.line = [...version.line.slice(0, version.at), made];
    version.at = version.line.length;
    show();
    if (DIALS[made.asked]) {
      setTimeout(() => {
        if (!versions.includes(version) || !version.line.includes(made)) return;
        version.groups.push(group(made));
        if (version === selected) show();
      }, DIAL_DELAY);
    }
  });

  // Undo and redo: Talkman's toolbar has these keys; this fake has no toolbar, so it takes them. Not in a field.
  window.addEventListener("keydown", (event) => {
    const field = event.composedPath()[0];
    if (field instanceof Element && (field.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName))) return;
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.code !== "KeyZ") return;
    event.preventDefault();
    selected.at = Math.max(0, Math.min(selected.line.length, selected.at + (event.shiftKey ? 1 : -1)));
    show();
  });

  // DialKit's own Copy writes with navigator.clipboard.writeText. In this isolated world that is the content
  // script's own navigator, which DialKit uses: the page's world keeps its own, untouched. For our panel's
  // prompt only, the handoff is written in its place.
  const ourPrompt = (text) => typeof text === "string" && text.startsWith("Update the ") && (text.includes(`configuration for "${PANEL}"`) || text.includes(`"${MARKS}":`));
  const handoff = () => {
    const values = DialStore.getValues(ID);
    const lines = [`Talkman's handoff for version "${nameOf(selected)}".`, ...files(selected).map((s, k) => `${k + 1}. Asked: "${s}"`)];
    if (selected.at < selected.line.length) lines.push(`Taken back and left out: ${selected.line.slice(selected.at).map((s) => `"${s.asked}"`).join(", ")}`);
    lines.push("Dial values, by the change they belong to:");
    for (const g of selected.groups.filter((g) => inEffect(selected, g))) {
      lines.push(`  "${g.asked}"${g.cleared ? " (cleared from the panel)" : ""}:`);
      for (const k of Object.keys(g.dials)) lines.push(`    ${k}: ${JSON.stringify(!g.cleared && `${g.key}.${k}` in values ? values[`${g.key}.${k}`] : g.values[k])}`);
    }
    return lines.join("\n") + "\n";
  };
  const clipboard = navigator.clipboard;
  const write = clipboard.writeText.bind(clipboard);
  clipboard.writeText = (text) => {
    const ours = ourPrompt(text);
    const out = ours ? handoff() : text;
    report.copied = { from: ours ? "talkman" : "other", text: out };
    say();
    return write(out);
  };

  report.mounted = true;
  report.isolated = typeof window.DialKit === "object";
  show();
})();
