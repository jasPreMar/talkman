import { useEffect, useRef, type RefObject } from "react";

/**
 * Closes something that opened over the toolbar when the designer is done with
 * it: Escape, a press anywhere outside `root`, or the window losing the focus,
 * which is what a click on the design does, since the design is in its own frame.
 *
 * Escape is taken before the page's own shortcuts see it, so here it only closes
 * what is open. `close` is told whether the focus should go back to the button.
 */
export function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: (refocus: boolean) => void) {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      latest.current(true);
    };
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) latest.current(false);
    };
    const onBlur = () => latest.current(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, root]);
}
