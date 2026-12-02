// Pablo's keys, pressed while the keyboard focus is inside the page being designed.
//
// A click on the design puts the focus in its frame, so the keys Pablo listens
// for are passed up to Pablo's own page. They stay with the design when it is
// using them: in a field, on a control, or when its own code handled the key.

type Post = (message: Record<string, unknown>) => void;

const FIELDS = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const USING_KEYS = `${FIELDS}, button, a[href], summary, [tabindex]:not([tabindex="-1"])`;
// Enter takes Pablo's offer to open another component, when one is standing.
const SHORTCUTS = new Set([" ", "t", "s", "m", "/", "Escape", "Enter"]);

export function forwardKeys(post: Post) {
  // Undo and redo belong to Pablo's history, wherever the keyboard focus is. The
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
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (!SHORTCUTS.has(key)) return;
      if ((event.target as Element | null)?.closest?.(USING_KEYS)) return;
      // Space would otherwise scroll the page.
      if (key === " ") event.preventDefault();
      post({ type: "shortcut", phase, key, repeat: event.repeat });
    });
  }
}
