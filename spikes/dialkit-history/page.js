// The page of the trial. Talkman's history lives on the server; DialKit only shows it and steers it.
// Each step of the history is a version of the "Changes" panel. Selecting a version moves the files there.
const { createDialRoot, createDialKit, DialStore } = window.DialKit;
const CHANGES = "talkman:changes";
const CARD = "talkman:card";
const query = new URLSearchParams(location.search);

const post = (path, body = {}) =>
  fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

window.root = createDialRoot({ position: "top-right", defaultOpen: true });

if (query.get("tidy")) {
  // DialKit's "+" (New version) and each version's delete, hidden for the Changes panel only.
  const style = document.createElement("style");
  style.textContent = `.dialkit-versions[data-panel="${CHANGES}"] .dialkit-versions-button[data-primary],
    .dialkit-versions[data-panel="${CHANGES}"] .dialkit-version-thumb-delete { display: none !important; }`;
  document.head.append(style);
}
if (query.get("hidecopy")) {
  // DialKit's own Copy button hangs on button.dialkit-action[data-action="copy"]. Not a documented hook.
  const style = document.createElement("style");
  style.textContent = '.dialkit-root button.dialkit-action[data-action="copy"] { display: none !important; }';
  document.head.append(style);
}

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

/** Step id from the server -> DialKit preset id. Step 0 ("before any change") is DialKit's base version. */
const presetOf = new Map();
let state = { at: 0, steps: [] };
/** True while this page moves DialKit's selection itself, so that is not taken for the user's choice. */
let steering = false;
const steer = (fn) => {
  steering = true;
  try {
    return fn();
  } finally {
    steering = false;
  }
};

/** Makes DialKit's versions match the history: drop the cut-off ones, add new ones, select where it is. */
function follow(next) {
  state = next;
  if (query.get("panels") === "none") return;
  steer(() => {
    const live = new Set(next.steps.map((s) => s.id));
    for (const [id, preset] of presetOf) {
      if (!live.has(id)) {
        DialStore.deletePreset(CHANGES, preset);
        presetOf.delete(id);
      }
    }
    for (const step of next.steps) {
      if (presetOf.has(step.id)) continue;
      // A new version is made from where the panel stands, and is selected.
      presetOf.set(step.id, DialStore.savePreset(CHANGES, step.asked));
    }
    const want = next.at === 0 ? null : presetOf.get(next.steps[next.at - 1].id);
    if (DialStore.getActivePresetId(CHANGES) !== want) {
      if (want === null) DialStore.clearActivePreset(CHANGES);
      else DialStore.loadPreset(CHANGES, want);
    }
  });
}

/** One at a time: the design is drawn before the versions move, so a new version's picture shows it. */
let queue = Promise.resolve();
const apply = (next) => (queue = queue.then(async () => {
  await refreshDesign();
  follow(next);
}));

/** The user picked a version in DialKit (a thumbnail, or the grid): move the files there. */
function picked() {
  if (steering) return;
  const active = DialStore.getActivePresetId(CHANGES);
  let step = 0;
  if (active !== null) {
    const id = [...presetOf].find(([, preset]) => preset === active)?.[0];
    // A version the user made with DialKit's own "+" stands for no step.
    if (id === undefined) return;
    step = state.steps.findIndex((s) => s.id === id) + 1;
  }
  if (step !== state.at) post("/goto", { step }).then(apply);
}

async function copyHandoff() {
  const text = await fetch("/handoff").then((r) => r.text());
  const dials = query.get("panels") === "none" ? {} : DialStore.getValues(CARD);
  const full = `${text}\nDial values ("Card"): ${JSON.stringify(dials)}\n`;
  document.getElementById("handoff").textContent = full;
  try {
    await navigator.clipboard.writeText(full);
    window.copied = true;
  } catch (error) {
    window.copied = String(error);
  }
}
window.copyHandoff = copyHandoff;

if (query.get("panels") !== "none") {
  window.changes = createDialKit(
    "Changes",
    { undo: { type: "action", label: "Undo" }, redo: { type: "action", label: "Redo" }, handoff: { type: "action", label: "Copy handoff" } },
    {
      id: CHANGES,
      onAction: (action) => {
        if (action === "undo") post("/undo").then(apply);
        else if (action === "redo") post("/redo").then(apply);
        else if (action === "handoff") copyHandoff();
      },
    },
  );
  DialStore.renamePreset(CHANGES, null, "Before any change");
  DialStore.subscribe(CHANGES, picked);

  // Stand-in for dials the dial agent would add: they change the card through CSS variables.
  window.card = createDialKit("Card", { radius: [8, 0, 40], accent: { type: "color", default: "#8250df", allowGradient: false } }, { id: CARD });
  window.card.subscribe((values) => {
    const stage = document.getElementById("stage");
    stage.style.setProperty("--dial-radius", `${values.radius}px`);
    stage.style.setProperty("--dial-accent", values.accent);
  });
}

for (const button of document.querySelectorAll("[data-change]")) {
  button.addEventListener("click", () => post("/change", { n: Number(button.dataset.change) }).then(apply));
}
new EventSource("/events").onmessage = (event) => apply(JSON.parse(event.data));
window.ready = () => queue;
