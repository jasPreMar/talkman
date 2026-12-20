// Content script of the trial extension: DialKit's root and a "Changes" panel, from the isolated world.
// Nothing talks to Talkman here; the versions are made up. What happened is written on <html> for the test.
(() => {
  const { createDialRoot, createDialKit, DialStore } = window.DialKit;
  const CHANGES = "talkman:changes";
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

  const steps = ["make the title red", "add a third link"];
  const presetOf = [];
  let at = steps.length;
  let steering = false;
  const select = () => {
    steering = true;
    if (at === 0) DialStore.clearActivePreset(CHANGES);
    else DialStore.loadPreset(CHANGES, presetOf[at - 1]);
    steering = false;
    report.at = at;
    say();
  };
  createDialKit(
    "Changes",
    { undo: { type: "action", label: "Undo" }, redo: { type: "action", label: "Redo" }, handoff: { type: "action", label: "Copy handoff" } },
    {
      id: CHANGES,
      onAction: async (action) => {
        if (action === "undo" && at > 0) at -= 1;
        if (action === "redo" && at < steps.length) at += 1;
        if (action === "undo" || action === "redo") return select();
        const text = `Talkman made ${at} changes.\n${steps.slice(0, at).map((s, k) => `${k + 1}. Asked: "${s}"`).join("\n")}\n`;
        try {
          await navigator.clipboard.writeText(text);
          report.copied = text;
        } catch (error) {
          report.copied = `failed: ${error}`;
        }
        say();
      },
    },
  );
  DialStore.renamePreset(CHANGES, null, "Before any change");
  steering = true;
  for (const step of steps) presetOf.push(DialStore.savePreset(CHANGES, step));
  steering = false;
  DialStore.subscribe(CHANGES, () => {
    if (steering) return;
    const active = DialStore.getActivePresetId(CHANGES);
    at = active === null ? 0 : presetOf.indexOf(active) + 1;
    report.at = at;
    report.picked = (report.picked ?? 0) + 1;
    say();
  });
  report.mounted = true;
  report.at = at;
  report.presets = DialStore.getPresets(CHANGES).map((p) => p.name);
  report.isolated = typeof window.DialKit === "object";
  say();
})();
