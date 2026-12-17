// Whether the pointer is pointing.
//
// What the pointer is on goes along with whatever the designer says or types,
// so there has to be a way to say something about nothing in particular. A
// pointer counts as pointing while it is showing over the design. Left still
// for a while it is hidden, and then it points at nothing until it moves
// again. Over Talkman's own toolbar it is off the design and points at nothing.

/** A pointer that has not moved for this long is put away. */
export const IDLE_MS = 4000;

export type Presence = {
  /** Showing over the design: what it is on counts. */
  pointing: boolean;
  /** Over the design but put away for not moving, so it is hidden. */
  idle: boolean;
};

export function createPresence(onChange: (state: Presence) => void, idleMs = IDLE_MS) {
  let over = false;
  let idle = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let told = "";

  const tell = () => {
    const state = { pointing: over && !idle, idle: over && idle };
    const key = `${state.pointing}${state.idle}`;
    if (key === told) return;
    told = key;
    onChange(state);
  };
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wait = () => {
    stop();
    timer = setTimeout(() => {
      timer = null;
      idle = true;
      tell();
    }, idleMs);
  };

  return {
    /** The pointer moved, clicked or scrolled over the design. */
    moved() {
      over = true;
      idle = false;
      wait();
      tell();
    },
    /** The pointer left the design: for Talkman's own controls, or the window. */
    left() {
      over = false;
      idle = false;
      stop();
      tell();
    },
    /**
     * Words are being said or typed. A pointer that is showing stays for them, so
     * it lasts through a long sentence. One that is put away stays put away.
     */
    keep() {
      if (over && !idle) wait();
    },
    pointing: () => over && !idle,
  };
}
