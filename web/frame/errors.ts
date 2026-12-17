// Whether a change broke the page.
//
// After each change to a project's file Talkman asks the page whether it is
// showing an error, and takes the change back if it is. The page can only be
// believed about errors the change caused. A dev tool's own panel that was
// there all along, or a request the app fails every few seconds, would
// otherwise undo every change made. So only what is new since the change
// counts: something the page shows now and did not show before, or an error
// thrown since that had never been thrown before.

const MAX_CHARS = 700;
const MAX_KNOWN = 300;

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);

export function createErrorWatch() {
  /** Errors the page threw before the change being judged, which are therefore not its doing. */
  const usual = new Set<string>();
  /** Errors already put down to a change. The same one again, from the next attempt, is still that change's. */
  const blamed = new Set<string>();
  let since: string[] = [];
  /** What the page's own error display held before the change. */
  let showing: string | null = null;

  return {
    /** The page threw an error. */
    saw(message: string) {
      since.push(squeeze(message));
    },
    /** A change is about to be made. `overlay` is what the page's error display holds now, if anything. */
    mark(overlay: string | null) {
      for (const message of since) {
        if (!blamed.has(message) && usual.size < MAX_KNOWN) usual.add(message);
      }
      since = [];
      showing = overlay ? squeeze(overlay) : null;
    },
    /** The error the change caused, or null. `overlay` is what the page's error display holds now. */
    check(overlay: string | null): string | null {
      const now = overlay ? squeeze(overlay) : null;
      if (now && now !== showing) return now;
      const fresh = [...new Set(since)].filter((message) => !usual.has(message));
      for (const message of fresh) blamed.add(message);
      return fresh.length ? squeeze(fresh.join(" | ")) : null;
    },
  };
}
