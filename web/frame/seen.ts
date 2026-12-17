// What is drawn, and what changed.
//
// Talkman changes code, and code is not what the designer looks at. After every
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
  /** For something added: what it holds that says or shows something, in the order drawn. */
  holds?: { tag: string; text: string }[];
  /** For something added: how many more such things it holds than `holds` lists. */
  more?: number;
  /** For something added: how many parts it holds that have no words: a bar, a line, a shape. */
  wordless?: number;
  /** The tag it had before, when the element was given another tag where it stands. */
  was?: string;
  /**
   * Where in the page as it was the change happened: for an element that changed or went,
   * where it was; for one that was added, the nearest thing around it that was already there.
   * Empty at the very top. What the designer pointed at is known by where it was, so this
   * says whether a change was to that thing, inside it, or somewhere else.
   */
  within?: string;
};

/** How many of the things a new element holds are listed. The rest are counted. */
const MAX_HELD = 12;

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
  if (before.tag !== after.tag) {
    change.was = before.tag;
    any = true;
  }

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
  // Which element now is which element before? An element is told by how it looks first, and by
  // being the same node second. A framework reuses a node for something else when it suits it:
  // put a button in before another, and the old button's node becomes the new button while the
  // old button gets a new node. To the designer a button was added, and that is what is reported.
  const looks = (facts: Facts) => [facts.tag, facts.cls, facts.own, facts.text, JSON.stringify(facts.attrs ?? {})].join("\u0001");
  const byUid = new Map(before.map((facts) => [facts.uid, facts]));
  const pairs = new Map<Facts, Facts>();
  const taken = new Set<Facts>();
  // First, the same node still looking the same: nothing happened to it but perhaps its place.
  for (const now of after) {
    const was = byUid.get(now.uid);
    if (was && looks(was) === looks(now)) {
      pairs.set(now, was);
      taken.add(was);
    }
  }
  // Then, another node that looks the same as one not yet accounted for: the same thing to look
  // at, made again or moved. It has the same tag, classes, attributes and words.
  const loose = new Map<string, Facts[]>();
  for (const was of before) {
    if (taken.has(was)) continue;
    const same = loose.get(looks(was));
    if (same) same.push(was);
    else loose.set(looks(was), [was]);
  }
  for (const now of after) {
    if (pairs.has(now)) continue;
    const was = loose.get(looks(now))?.shift();
    if (was) {
      pairs.set(now, was);
      taken.add(was);
    }
  }

  // Then, the same node looking different: it changed where it is.
  for (const now of after) {
    if (pairs.has(now)) continue;
    const was = byUid.get(now.uid);
    if (was && !taken.has(was)) {
      pairs.set(now, was);
      taken.add(was);
    }
  }

  // Then, another node with the same tag that shows the same words: the same thing written out
  // again a little differently, as when a whole block is retyped with a smaller icon in it.
  // Only where there are words to go by: an unnamed box could be anything.
  const worded = new Map<string, Facts[]>();
  for (const was of before) {
    if (taken.has(was) || !was.text) continue;
    const same = worded.get(`${was.tag}\u0001${was.text}`);
    if (same) same.push(was);
    else worded.set(`${was.tag}\u0001${was.text}`, [was]);
  }
  for (const now of after) {
    if (pairs.has(now) || !now.text) continue;
    const was = worded.get(`${now.tag}\u0001${now.text}`)?.shift();
    if (was) {
      pairs.set(now, was);
      taken.add(was);
    }
  }

  // Then, what sits in the same place with the same tag is taken for what was there, however it changed.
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

  // Last, what sits in the same place and shows the same words under another tag: the element
  // was given another tag where it stands, and what it holds is not gone.
  const placed = new Map<string, Facts>();
  for (const was of before) if (!taken.has(was) && was.text) placed.set(`${was.key}\u0001${was.text}`, was);
  for (const now of after) {
    if (pairs.has(now) || !now.text) continue;
    const was = placed.get(`${now.key}\u0001${now.text}`);
    if (was && !taken.has(was)) {
      pairs.set(now, was);
      taken.add(was);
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
    if (change.box || change.styles || change.words || change.hidden || change.attrs || change.was) changes.push(change);
  }

  // Something new is reported once, by its outermost element. What it holds is listed with
  // it, so that a new thing is not known by its wrapper alone.
  const fresh = after.filter((facts) => !pairs.has(facts));
  for (const change of changes) {
    if (change.what !== "added") continue;
    const inside = fresh.filter((facts) => facts.key.startsWith(`${change.key}/`));
    // What says something itself, or shows something and holds nothing further that is new.
    const telling = inside.filter(
      (facts) => facts.own || (facts.text && !inside.some((other) => other.key.startsWith(`${facts.key}/`))),
    );
    // A bar, a line, a shape: part of what was made, with nothing to name it by. It is counted.
    const wordless = inside.filter((facts) => !facts.own && !facts.text).length;
    if (wordless) change.wordless = wordless;
    if (!telling.length) continue;
    change.holds = telling.slice(0, MAX_HELD).map((facts) => ({ tag: facts.tag, text: facts.own || facts.text }));
    if (telling.length > MAX_HELD) change.more = telling.length - MAX_HELD;
  }

  const goneAt = new Set<string>();
  for (const was of before) {
    if (taken.has(was)) continue;
    goneAt.add(was.key);
    if (!goneAt.has(parentOf(was.key))) changes.push({ ...named("removed", was), within: was.key });
  }

  // Where each change happened, in the page as it was.
  const nowAt = new Map(after.map((facts) => [facts.key, facts]));
  for (const change of changes) {
    if (change.what === "removed") continue;
    change.within = "";
    for (let key = change.key; key; key = parentOf(key)) {
      const now = nowAt.get(key);
      const was = now && pairs.get(now);
      if (was) {
        change.within = was.key;
        break;
      }
    }
  }
  return changes;
}

/**
 * The readings a look can be measured from. Mostly that is the latest one. A
 * change that takes the place of another (a second try at the same thing) is
 * measured from the state before both, so the readings of the last few states
 * are kept under their names.
 */
/**
 * The styles that make an element look as it does: the ones a bare element of its kind, put
 * on the same page, does not have. Colours that only follow the colour of the text (the
 * caret's, the outline's, an underline's) are left out, since the text's colour says them.
 */
export function stylesApart(styles: Record<string, string>, bare: Record<string, string>): Record<string, string> {
  const apart: Record<string, string> = {};
  for (const [name, value] of Object.entries(styles)) {
    if (bare[name] === value) continue;
    const follows = name !== "color" && name !== "background-color" && name.endsWith("color") && value === styles.color;
    if (!follows) apart[name] = value;
  }
  return apart;
}

export class Readings {
  private kept = new Map<string, { facts: Facts[]; view: string }>();
  private last: { id: string | null; facts: Facts[]; view: string } | null = null;

  constructor(private max = 6) {}

  /**
   * What is on screen now, known as `id` when it is a state's. `view` is the size of the
   * window it was read in: the same page is drawn differently in a window of another size.
   */
  keep(id: string | null, facts: Facts[], view = "") {
    this.last = { id, facts, view };
    if (!id) return;
    this.kept.delete(id);
    this.kept.set(id, { facts, view });
    for (const oldest of this.kept.keys()) {
      if (this.kept.size <= this.max) break;
      this.kept.delete(oldest);
    }
  }

  /**
   * The reading to measure from: the one kept as `since` when there is one, else the latest.
   * Never one read in a window of another size than `view`: what differs between those two
   * is where the window put things, not what a change did. Then there is nothing to measure from.
   */
  before(since?: string | null, view = ""): { id: string | null; facts: Facts[] } | null {
    const kept = since ? this.kept.get(since) : undefined;
    if (kept && since && kept.view === view) return { id: since, facts: kept.facts };
    return this.last && this.last.view === view ? { id: this.last.id, facts: this.last.facts } : null;
  }

  /** The state that was read last, when what was read last was a state. */
  latest(): string | null {
    return this.last?.id ?? null;
  }

  /** The size of window the last reading was taken in. Null before anything was read. */
  viewed(): string | null {
    return this.last ? this.last.view : null;
  }
}
