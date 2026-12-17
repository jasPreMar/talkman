// Talkman's keys, pressed while the keyboard focus is inside the page being designed.
//
// A click on the design puts the focus in its frame, so the keys Talkman listens
// for are passed up to Talkman's own page. They stay with the design when it is
// using them: in a field, on a control, or when its own code handled the key.

type Post = (message: Record<string, unknown>) => void;

const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const USING_KEYS = `${FIELDS}, button, a[href], summary, [tabindex]:not([tabindex="-1"])`;
// Enter takes Talkman's offer to open another component, when one is standing.
const SHORTCUTS = new Set(["t", "s", "m", "/", "Escape", "Enter"]);

export function forwardKeys(post: Post) {
  // Undo and redo belong to Talkman's history, wherever the keyboard focus is. The
  // one exception is a field that is being typed in, which keeps its own undo.
  window.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    if ((event.target as Element | null)?.closest?.(FIELDS)) return;
    event.preventDefault();
    post({ type: "key", key, shift: event.shiftKey });
  });

  for (const phase of ["keydown", "keyup"] as const) {
    window.addEventListener(phase, (event) => {
      // Command is the talk key, held by itself. Pressed with another key it is a shortcut of
      // the browser's or the design's, and Talkman's page is told so it stops listening.
      if (event.key === "Meta") {
        post({ type: "shortcut", phase, key: "Meta", repeat: event.repeat, shift: event.shiftKey });
        return;
      }
      // Shift held with Command is not a shortcut: it sends what is said to the slower model.
      if (event.key === "Shift" && event.metaKey) {
        if (phase === "keydown") post({ type: "shortcut", phase, key: "Shift", repeat: false });
        return;
      }
      if (event.metaKey && phase === "keydown") post({ type: "shortcut", phase, key: "MetaChord", repeat: false });
      // Command and full stop hides Talkman's controls or brings them back, wherever the keyboard is.
      if (event.metaKey && event.key === "." && phase === "keydown" && !event.repeat) {
        event.preventDefault();
        post({ type: "shortcut", phase, key: "Meta.", repeat: false });
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (!SHORTCUTS.has(key)) return;
      if ((event.target as Element | null)?.closest?.(USING_KEYS)) return;
      post({ type: "shortcut", phase, key, repeat: event.repeat });
    });
  }
  // The window lost the keyboard with Command down (switching apps): the key's release is never heard here.
  window.addEventListener("blur", () => post({ type: "shortcut", phase: "keyup", key: "Meta", repeat: false }));
}
