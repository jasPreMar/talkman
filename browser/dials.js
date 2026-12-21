// What Talkman's extension adds for the dials on a page of any site: the site's dials file put on the page,
// and DialKit's own panel for it.
//
// A site's dials are a file of its own beside its stylesheet (dials.json, see pi-mode/site/dials.ts), sent
// here with its tweaks. Each dial sets a CSS variable that the site's stylesheet reads, so the variables are
// set on the page from the file, in a stylesheet of their own; and while a dial is moved, from where it is.
//
// The panel is DialKit's (its script-tag build, vendored in vendor/dialkit), run here in the content script's
// own world, as the app's mount runs it in an app (pi-mode/dials/setup.ts): one DialKit panel, "Talkman",
// whose folders are the file's groups, with the hidden row the page keeps for the reset arrow. It is given to
// the page script as the mount gives it, `window.__talkmanDials` (DialKit's store) and `window.__talkmanPanel`,
// so everything the page script does with DialKit's own buttons is done here as it is in an app.
//
// DialKit's root is put in an element of Talkman's own in the browser's top layer (a popover), so that no part
// of the site, whatever its z-index, is drawn over it. Its "All versions" grid, which DialKit puts on the body
// below its panel, is put in the top layer too when it opens.
(() => {
  const talkman = window.__talkman;
  if (!talkman) return;
  // The script-tag build is the extension's own script before this one: in the same world, its global is ours.
  const kit = typeof DialKit === "object" && DialKit ? DialKit : null;

  const PANEL = "talkman";
  const NAME = "Talkman";
  /** A row the page keeps at 1 while a reset could take something back, so DialKit's reset arrow is live. Hidden by the extension's own stylesheet. */
  const HIDDEN = "talkmanChanges";
  /** How the page script knows each group: its id after this. */
  const OURS = "talkman:";

  // The variables: what the file says, and while the panel is up, where its dials are.
  const vars = new CSSStyleSheet();
  const adopt = () => {
    if (!document.adoptedStyleSheets.includes(vars)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, vars];
  };
  /** A control's value as the stylesheet is given it, as pi-mode/site/dials.ts has it. */
  const cssOf = (control, value) => (control.type === "slider" ? `${value}${control.unit || ""}` : control.type === "toggle" ? (value ? control.on : control.off) : String(value).trim());
  /** Whether a value from the panel can be put in the stylesheet: of the control's kind, and with nothing that would end the rule. */
  const fits = (control, value) => {
    if (control.type === "slider") return typeof value === "number" && Number.isFinite(value);
    if (control.type === "toggle") return typeof value === "boolean";
    return typeof value === "string" && value.trim() !== "" && !/[;{}<>\\]|\/\*/.test(value);
  };

  /** The site's groups as its file last held them. */
  let groups = [];
  let shown = false;
  /** Each group's folder key in the one panel, by its id: DialKit makes the folder's title from its key. */
  let keys = new Map();
  const keyFor = (group, taken) => {
    const base = String(group.title).replace(/\./g, "").replace(/\s+(?=[A-Z])/g, "").trim() || "Dials";
    let key = base;
    for (let n = 2; key === HIDDEN || taken.has(key); n += 1) key = `${base} ${n}`;
    return key;
  };
  /** A control as DialKit's config has it, starting where the file has it. */
  function configOf(control) {
    if (control.type === "slider") return control.step === undefined ? [control.value, control.min, control.max] : [control.value, control.min, control.max, control.step];
    if (control.type === "color") return { type: "color", default: control.value, allowGradient: false };
    if (control.type === "select") return { type: "select", options: control.options, default: control.value };
    if (control.type === "toggle") return control.value;
    return { type: "text", default: control.value };
  }
  function panelConfig() {
    const config = { [HIDDEN]: [0, 0, 1, 1] };
    const taken = new Set();
    const next = new Map();
    for (const group of groups) {
      const was = keys.get(group.id);
      const key = was && !taken.has(was) ? was : keyFor(group, taken);
      taken.add(key);
      next.set(group.id, key);
      config[key] = Object.fromEntries(Object.entries(group.controls).map(([name, control]) => [name, configOf(control)]));
    }
    keys = next;
    return config;
  }

  /** Sets every variable: the file's values, and while the panel is up, the panel's. */
  function setVars() {
    const live = shown && kit ? kit.DialStore.getValues(PANEL) || {} : {};
    const lines = [];
    for (const group of groups) {
      for (const [name, control] of Object.entries(group.controls)) {
        const path = `${keys.get(group.id)}.${name}`;
        const value = path in live && fits(control, live[path]) ? live[path] : control.value;
        lines.push(`  ${control.var}: ${cssOf(control, value)};`);
      }
    }
    const text = lines.length ? `html {\n${lines.join("\n")}\n}\n` : "";
    if (text !== setVars.last) {
      vars.replaceSync(text);
      setVars.last = text;
    }
    adopt();
  }
  setVars.last = null;

  // The top layer, and DialKit's root in it.
  let layer = null;
  let root = null;
  let unfollow = null;
  function place() {
    if (!layer) {
      layer = document.createElement("talkman-dials");
      layer.setAttribute("popover", "manual");
      document.documentElement.append(layer);
      root = kit.createDialRoot({ position: "top-right", defaultOpen: true, target: layer });
    }
    if (!layer.isConnected) document.documentElement.append(layer);
    if (!layer.matches(":popover-open")) layer.showPopover();
  }
  // DialKit's grid of versions goes on the body: it is put in the top layer, above the panel, where it is.
  if (kit) {
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.classList.contains("dialkit-version-overlay") || node.hasAttribute("popover")) continue;
          node.setAttribute("popover", "manual");
          try {
            node.showPopover();
          } catch {
            // Already gone.
          }
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  /** A press is held: a value the file brings is set when it is let go, so a dial is not pulled from under the hand. */
  let pressed = false;
  let late = false;
  addEventListener("pointerdown", () => (pressed = true), true);
  for (const type of ["pointerup", "pointercancel"]) {
    addEventListener(
      type,
      () => {
        pressed = false;
        if (late) setTimeout(rebuild, 120);
      },
      true,
    );
  }
  /** The file's values as they were last set into the panel, by path: only what the file changes is set again. */
  let fromFile = new Map();
  /** Makes the panel the file's: its folders, and the values the file changed. */
  function rebuild() {
    late = false;
    if (!shown || !kit) return;
    if (pressed) {
      late = true;
      return;
    }
    kit.DialStore.updatePanel(PANEL, NAME, panelConfig());
    const now = kit.DialStore.getValues(PANEL) || {};
    const set = {};
    const seen = new Map();
    for (const group of groups) {
      for (const [name, control] of Object.entries(group.controls)) {
        const path = `${keys.get(group.id)}.${name}`;
        seen.set(path, JSON.stringify(control.value));
        if (fromFile.get(path) !== JSON.stringify(control.value) && JSON.stringify(now[path]) !== JSON.stringify(control.value)) set[path] = control.value;
      }
    }
    fromFile = seen;
    if (Object.keys(set).length) kit.DialStore.updateValues(PANEL, set);
    setVars();
  }

  /** What the page script is given, as the app's mount gives it: the panel, shown or not, and its folders by the ids it knows them by. */
  const panel = {
    id: PANEL,
    hidden: HIDDEN,
    show(on) {
      if (!kit || on === shown) return;
      shown = on;
      if (on) {
        place();
        kit.DialStore.registerPanel(PANEL, NAME, panelConfig());
        fromFile = new Map(groups.flatMap((group) => Object.entries(group.controls).map(([name, control]) => [`${keys.get(group.id)}.${name}`, JSON.stringify(control.value)])));
        unfollow = kit.DialStore.subscribe(PANEL, setVars);
      } else {
        unfollow?.();
        unfollow = null;
        kit.DialStore.unregisterPanel(PANEL);
        if (layer?.matches(":popover-open")) layer.hidePopover();
      }
      setVars();
    },
    shown: () => shown,
    folders: () => groups.map((group) => ({ id: `${OURS}${group.id}`, key: keys.get(group.id), title: group.title })),
  };
  if (kit) {
    window.__talkmanDials = kit.DialStore;
    window.__talkmanPanel = panel;
  }

  /** The site's dials, each time its tweaks are put on. */
  talkman.putDials = (given) => {
    groups = Array.isArray(given) ? given : [];
    if (shown) rebuild();
    else {
      panelConfig();
      setVars();
    }
  };
})();
