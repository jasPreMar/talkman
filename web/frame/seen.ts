// What is drawn, and what changed.
//
// Pablo changes code, and code is not what the designer looks at. After every
// change the canvas reads back what it actually drew: each element's size and
// place, its words, whether it can be seen, and every style the browser
// computed for it. Two such readings are compared here, so a change can be
// described by what it did on screen (or by the fact that it did nothing)
// and not by what it was meant to do.
//
// Nothing in this file knows what is being designed or which styles matter:
// every element and every computed style is compared alike.

/** Left, top, width and height in CSS pixels, measured from the top left of the document. */
export type Box = [number, number, number, number];

/** One element as it is drawn. */
export type Facts = {
  /** Stays with the element itself from one look to the next, for as long as it is the same element. */
  uid: number;
  /** Where it sits in the tree: its position among its parent's elements, from the root down ("0/2/1"). */
  key: string;
  tag: string;
  /** The line of the source it was written on, or 0 when that is not known. */
  line: number;
  /** What it shows, with everything inside it: its words, its placeholder, the name of its icon. It names the element. */
  text: string;
  /** The words written in the element itself, without those of the elements inside it. */
  own: string;
  cls: string;
  box: Box;
  /** Why it cannot be seen, or empty when it can. */
  hidden: string;
  /** Every style the browser computed for it. Not read for elements out of view. */
  styles?: Record<string, string>;
  /**
   * Its attributes, other than the ones that act through its styles. Most are not drawn at all
   * (a tooltip, a link's address, a name for screen readers), so a difference here is kept
   * apart from what can be seen: it is something that changed and may not show.
   */
  attrs?: Record<string, string>;
};

const SIDES = ["left", "top", "width", "height"] as const;
export type Side = (typeof SIDES)[number];

export type Change = {
  what: "changed" | "added" | "removed";
  key: string;
  tag: string;
  line: number;
  text: string;
  /** Size or place, before and after, where they differ. */
  box?: Partial<Record<Side, [number, number]>>;
  /** Computed styles, before and after, where they differ. */
  styles?: Record<string, [string, string]>;
  words?: [string, string];
  hidden?: [string, string];
  /** Attributes, before and after, where they differ. "" stands for not set. */
  attrs?: Record<string, [string, string]>;
};

/** A size or place counts as changed from this many pixels: less is rounding. */
const MOVED = 0.5;

const parentOf = (key: string) => key.slice(0, Math.max(0, key.lastIndexOf("/")));

const named = (what: Change["what"], facts: Facts): Change => ({
  what,
  key: facts.key,
  tag: facts.tag,
  line: facts.line,
  text: facts.text,
});

/** What differs between one element drawn before and after, or null when nothing does. */
function differ(before: Facts, after: Facts): Change | null {
  const change = named("changed", after);
  let any = false;

  const box: Change["box"] = {};
  SIDES.forEach((side, i) => {
    if (Math.abs(before.box[i] - after.box[i]) >= MOVED) box[side] = [before.box[i], after.box[i]];
  });
  if (Object.keys(box).length) {
    change.box = box;
    any = true;
  }

  if (before.styles && after.styles) {
    const styles: NonNullable<Change["styles"]> = {};
    for (const name of new Set([...Object.keys(before.styles), ...Object.keys(after.styles)])) {
      const was = before.styles[name] ?? "";
      const is = after.styles[name] ?? "";
      if (was !== is) styles[name] = [was, is];
    }
    if (Object.keys(styles).length) {
      change.styles = styles;
      any = true;
    }
  }

  // Only its own words: what an element inside it says is that element's change.
  if (before.own !== after.own) {
    change.words = [before.own, after.own];
    any = true;
  }
  if (before.hidden !== after.hidden) {
    change.hidden = [before.hidden, after.hidden];
    any = true;
  }
  if (before.attrs && after.attrs) {
    const attrs: NonNullable<Change["attrs"]> = {};
    for (const name of new Set([...Object.keys(before.attrs), ...Object.keys(after.attrs)])) {
      const was = before.attrs[name] ?? "";
      const is = after.attrs[name] ?? "";
      if (was !== is) attrs[name] = [was, is];
    }
    if (Object.keys(attrs).length) {
      change.attrs = attrs;
      any = true;
    }
  }
  return any ? change : null;
}

/**
 * What changed on screen between two looks, in the order the elements are
 * drawn, with what is gone last.
 */
export function compare(before: Facts[], after: Facts[]): Change[] {
  // The same element is the same element. One that was made again in the same
  // place, with the same tag, is taken for the one that was there.
  const byUid = new Map(before.map((facts) => [facts.uid, facts]));
  const pairs = new Map<Facts, Facts>();
  const taken = new Set<Facts>();
  for (const now of after) {
    const was = byUid.get(now.uid);
    if (was) {
      pairs.set(now, was);
      taken.add(was);
    }
  }
  const spare = new Map<string, Facts>();
  for (const was of before) if (!taken.has(was)) spare.set(`${was.key} ${was.tag}`, was);
  for (const now of after) {
    if (pairs.has(now)) continue;
    const was = spare.get(`${now.key} ${now.tag}`);
    if (was) {
      pairs.set(now, was);
      taken.add(was);
      spare.delete(`${now.key} ${now.tag}`);
    }
  }

  const changes: Change[] = [];
  const changedAt = new Map<string, Change>();
  const addedAt = new Set<string>();
  for (const now of after) {
    const was = pairs.get(now);
    if (!was) {
      addedAt.add(now.key);
      // A new thing is reported once, by its outermost element.
      if (!addedAt.has(parentOf(now.key))) changes.push(named("added", now));
      continue;
    }
    const change = differ(was, now);
    if (!change) continue;
    // A style an element hands down to what is inside it changes on all of them at
    // once. It is reported where it starts.
    const above = changedAt.get(parentOf(now.key));
    if (change.styles && above?.styles) {
      for (const [name, [from, to]] of Object.entries(change.styles)) {
        const theirs = above.styles[name];
        if (theirs && theirs[0] === from && theirs[1] === to) delete change.styles[name];
      }
      if (!Object.keys(change.styles).length) delete change.styles;
    }
    // What was handed down still counts for this element's own children.
    changedAt.set(now.key, { ...change, styles: differ(was, now)?.styles });
    if (change.box || change.styles || change.words || change.hidden || change.attrs) changes.push(change);
  }

  const goneAt = new Set<string>();
  for (const was of before) {
    if (taken.has(was)) continue;
    goneAt.add(was.key);
    if (!goneAt.has(parentOf(was.key))) changes.push(named("removed", was));
  }
  return changes;
}
