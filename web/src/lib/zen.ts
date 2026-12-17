// Talkman's controls getting out of the way.
//
// With the hands off the mouse the design is all there is to look at: the
// toolbar, the side panel and the view controls fade out once the pointer has
// rested, the way the pointer itself is put away. Moving the mouse brings
// them back, and so does the key that hides and shows them on purpose.
// Nothing else does: holding the talk key is not a reason to show them,
// since talking is what the hands are off the mouse for.

type Options = {
  /** How long the pointer rests before the controls go. */
  idleMs: number;
  /** After they are hidden or shown on purpose, how long a movement of the pointer is taken for the hand settling. */
  settleMs: number;
  /** The controls are in use (a field of Talkman's is being typed in), so they stay. */
  busy: () => boolean;
};

export function createZen(onChange: (hidden: boolean) => void, { idleMs, settleMs, busy }: Options) {
  let hidden = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let settledAt = 0;

  const set = (next: boolean) => {
    if (next === hidden) return;
    hidden = next;
    onChange(hidden);
  };
  const wait = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (busy()) wait();
      else set(true);
    }, idleMs);
  };
  wait();

  return {
    /** The pointer moved, anywhere: over the design or over Talkman's own controls. */
    moved() {
      if (Date.now() < settledAt) return;
      set(false);
      wait();
    },
    /** Hide them now, or bring them back, whatever the pointer is doing. */
    toggle() {
      settledAt = Date.now() + settleMs;
      set(!hidden);
      if (hidden) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else wait();
    },
    dispose() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
