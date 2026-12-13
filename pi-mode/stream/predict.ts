// From a file and an edit that is still being typed, works out what the file will most likely be when the
// edit is finished, in a form that can be handed to the app's development server now.
//
// The edit names old text and gives new text in its place, and of the new text only the beginning is there
// so far. A guess is
//   everything before the edit
// + the new text so far, cut at a place where it can be closed, and closed
// + the old lines the new text has not got to yet
// + everything after the edit.
// It is made at several places to cut, the latest first. The one who asks takes the first that passes the
// check (gate.ts).
import { closer, closersTo, type Cut, type Frame, frames, same, scan, type Scanned, type Stack } from "./scan.ts";

/** How many places to cut are tried before giving up. */
const TRIES = 8;
/** How far ahead in the old text a line typed again is looked for. */
const WINDOW = 40;

/** A line that says something: more than closing tags and punctuation. */
const significant = (line: string) => /[A-Za-z0-9]/.test(line.replace(/<\/[^>]*>/g, ""));

/** Where `oldText` is in `file`, when it is there exactly once. Otherwise -1. */
export function locate(file: string, oldText: string): number {
  if (!oldText) return -1;
  const at = file.indexOf(oldText);
  if (at < 0 || file.indexOf(oldText, at + 1) >= 0) return -1;
  return at;
}

/**
 * The whole lines an edit touches, where `a` and `b` are the start and end of its old text in `file`:
 * the start of the first line, and the end of the last with its line break.
 */
function lines(file: string, a: number, b: number): { la: number; lb: number } {
  const la = file.lastIndexOf("\n", a - 1) + 1;
  if (b > a && file[b - 1] === "\n") return { la, lb: b };
  const end = file.indexOf("\n", b);
  return { la, lb: end < 0 ? file.length : end + 1 };
}

/** How a line starts, which says what kind of line it is: `<li`, `</ul`, `const`. */
const lead = (line: string) => line.match(/^<\/?[\w.:-]*|^[^\s<({[=:"'`]+/)?.[0] ?? "";

/** The words of a line: names, class names, numbers. Two lines are as alike as the share of words they have in common. */
const words = (line: string) => new Set(line.match(/[A-Za-z0-9_$#%.:/[\]-]+/g) ?? []);
function likeness(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const word of a) if (b.has(word)) both += 1;
  return both / (a.size + b.size - both);
}

/**
 * The name a line declares, where it begins with that: of a function, a class, a value or a type. A name is
 * declared once where it stands. So a new line that declares what the next old line declares is that line,
 * changed, and the old one cannot stay.
 */
export function declared(line: string): string | null {
  return /^(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*\s*|(?:function|const|let|var|class|interface|type|enum)\s+)([A-Za-z_$][\w$]*)/.exec(line)?.[1] ?? null;
}

/** What it costs to read a new line as one the old text did not have, by whether it says anything. */
const ADDED = 0.5;
const ADDED_SLIGHT = 0.05;
/** Old lines passed over on the way to one typed again: a little for doing it, and a little for each. */
const PASSED = 0.15;
const PASSED_EACH = 0.01;
/**
 * A new line is read as an old one changed only when it starts the same way and shares most of its words
 * with it. Read wrongly as a change, a new line would take the place of an old line that was to stay. So
 * when in doubt it is read as new, and the old line stays until the edit shows what becomes of it.
 */
const LIKE = 0.6;
const changedCost = (like: number) => 0.1 + 0.7 * (1 - like);

/**
 * One line of the new text, read against the old lines. `at` and `end` are where it is in the new text.
 * `before` and `after` are how many old lines are done with before it and after it. Its kind is
 *   "same"  an old line typed again (old lines passed over on the way to it are gone)
 *   "new"   a line the old text did not have: it goes before the old lines not reached yet
 *   "swap"  the next old line, changed: it takes that line's place
 *   "open"  not to be told yet: an old line being typed again, or a line that may be new or may be the next
 *           old line changed. Nothing from there on is shown until more is typed.
 */
type Row = { at: number; end: number; kind: "same" | "new" | "swap" | "open"; before: number; after: number };
type Step = { kind: "same" | "new" | "swap"; from: number; passed?: number };

/**
 * Reads the new text so far against the old lines, and gives a row for every new line, the last unfinished
 * one too. The whole lines are read all at once, the way a comparison of two texts reads them: the reading
 * that leaves least unexplained is taken, so a line typed again further on settles what the lines before it
 * were. The last whole line has nothing after it to settle it. It is believed only when it is plain: an old
 * line typed again where it stood, or a new line unlike the old line it would stand in for.
 */
function align(oldLines: string[], newText: string): Row[] {
  const old = oldLines.map((line) => line.trim());
  const parts = newText.split("\n");
  const fresh = parts.slice(0, -1).map((line) => line.trim());
  const W = fresh.length;
  const M = old.length;
  const oldWords = old.map(words);
  const freshWords = fresh.map(words);
  const oldDeclared = old.map(declared);

  // cost[i][j]: the least it costs to read the first i new lines as having done with the first j old lines.
  const cost = Array.from({ length: W + 1 }, () => new Float64Array(M + 1).fill(Infinity));
  const how: (Step | null)[][] = Array.from({ length: W + 1 }, () => new Array<Step | null>(M + 1).fill(null));
  cost[0][0] = 0;
  const take = (i: number, j: number, value: number, step: Step) => {
    if (value < cost[i][j] - 1e-9) {
      cost[i][j] = value;
      how[i][j] = step;
    }
  };
  for (let i = 0; i < W; i++) {
    const line = fresh[i];
    const weighty = significant(line);
    const declares = declared(line);
    for (let j = 0; j <= M; j++) {
      const c = cost[i][j];
      if (c === Infinity) continue;
      take(i + 1, j, c + (weighty ? ADDED : ADDED_SLIGHT), { kind: "new", from: j });
      if (j === M) continue;
      if (line === old[j]) take(i + 1, j + 1, c, { kind: "same", from: j });
      else if (weighty && significant(old[j])) {
        // The same thing declared again is the old line changed, however few of its words are left.
        const again = declares !== null && declares === oldDeclared[j];
        const like = again ? 1 : lead(line) === lead(old[j]) ? likeness(freshWords[i], oldWords[j]) : 0;
        if (like >= LIKE) take(i + 1, j + 1, c + changedCost(like), { kind: "swap", from: j });
      }
      // The same line further on: the old lines between are passed over. Only for a line that says something.
      if (!weighty) continue;
      for (let k = 1; k < WINDOW && j + k < M; k++) {
        if (old[j + k] === line) take(i + 1, j + k + 1, c + PASSED + PASSED_EACH * k, { kind: "same", from: j, passed: k });
      }
    }
  }
  // The reading that costs least; of equals, the one that is done with the fewest old lines.
  let m = 0;
  for (let j = 1; j <= M; j++) if (cost[W][j] < cost[W][m] - 1e-9) m = j;
  const steps = new Array<Step & { to: number }>(W);
  for (let i = W, j = m; i > 0; i--) {
    const step = how[i][j]!;
    steps[i - 1] = { ...step, to: j };
    j = step.from;
  }

  const rows: Row[] = [];
  let at = 0;
  for (let i = 0; i < W; i++) {
    const step = steps[i];
    const row: Row = { at, end: at + parts[i].length, kind: step.kind, before: step.from, after: step.to };
    rows.push(row);
    at += parts[i].length + 1;
    if (i < W - 1) continue;
    // The last whole line: believed only when plain.
    const next = old[step.from];
    const plain = (step.kind === "same" && !step.passed) || (step.kind === "new" && (!significant(fresh[i]) || next === undefined || lead(fresh[i]) !== lead(next)));
    if (!plain) {
      row.kind = "open";
      return rows;
    }
  }
  // The line still being typed: an old line typed again, or changed, cannot be told from a new one yet.
  // "Starts the same way" counts a line that starts with a bracket or a quote too: one row of data typed
  // in place of another looks like nothing else until it is whole.
  const last = parts[parts.length - 1].trim();
  const open = last !== "" && m < M && (old[m].startsWith(last) || lead(last) === lead(old[m]));
  rows.push({ at, end: at + parts[parts.length - 1].length, kind: open ? "open" : "new", before: m, after: m });
  return rows;
}

/** How many old lines are done with when the new text is cut at `pos`. Null: it cannot be cut there. */
function reached(rows: Row[], text: string, pos: number): number | null {
  let row = rows[rows.length - 1];
  for (const each of rows) {
    if (pos <= each.end) {
      row = each;
      break;
    }
  }
  if (pos > row.end || row.kind === "open") return pos <= row.at ? row.before : null;
  if (!text.slice(row.at, pos).trim()) return row.before;
  if (row.kind === "new") return row.before;
  // An old line typed again or changed stands in for the old one only once the whole of it is there.
  return text.slice(pos, row.end).trim() === "" ? row.after : null;
}

/**
 * Whether `next` may follow `body` where they meet. Markup may: two elements side by side are two elements.
 * Code may not always, and what goes wrong still parses: in a list, two items with no comma between are
 * one thing (`[a]` then `[b]` reads as `[a][b]`, the first indexed by the second), and anywhere a line that
 * starts with a bracket carries on the line before it.
 */
function joins(body: string, next: string, within: Frame | undefined): boolean {
  const a = body.trimEnd().slice(-1);
  const b = next.trimStart()[0] ?? "";
  if (!a || !b) return true;
  if (within?.t === "el") return true;
  if (within?.t === "bracket") return a === "," || a === "[" || b === "," || b === "]";
  if ("([`".includes(b)) return ",;{([".includes(a);
  return true;
}

/** What `refit` works from: the cut, how far the new text has reached, and the two texts with what is open in each. */
type Fit = {
  cut: Cut;
  /** How many old lines are done with at the cut. */
  m: number;
  rows: Row[];
  /** The start and the end of the old lines in `text`, which is the file up to the end of them. */
  la: number;
  lb: number;
  text: string;
  oldStarts: number[];
  oldLines: string[];
  was: Scanned;
  endOfOld: Stack;
  /** What is open in the new text at the end of one of its lines. */
  nowAt: (pos: number) => { stack: Stack; lex: unknown } | undefined;
};

/**
 * The old lines not reached yet, made to fit under what the new text has open, when the two do not line up
 * as they stand. That is so when the new text has put something around a part it is typing again (one
 * element turned into a list drawn from data, or wrapped in another), or has taken away what was around it.
 * A model types most of a large part again unchanged, so the lines it has not got to yet are the best guess
 * at what it will type next: they are kept, inside what is now around them.
 *
 * What is open in the old text at the old line not reached yet is held against what is open in the new text
 * at the cut. Two of them are the same thing when the old line that opened one was typed again (or changed)
 * as the new line that opened the other. What is open only in the new text is new around the part: it is
 * closed where the part it is around closes. What is open only in the old text is gone from around the
 * part: the old lines that only close it are left out.
 *
 * Gives what closes the new text at the cut, the old lines to stand after it, what they stand in, and how
 * many old lines are then done with. Null when it cannot be done line by line.
 */
function refit({ cut, m, rows, la, lb, text, oldStarts, oldLines, was, endOfOld, nowAt }: Fit): { closers: string; rest: string; base: Frame[]; reach: number } | null {
  const stackAt = (j: number) => (j < oldLines.length ? was.at(oldStarts[j]) : { stack: endOfOld, lex: null });
  const start = stackAt(m);
  if (!start || start.lex) return null;
  const T = frames(start.stack);
  const C = frames(cut.stack);
  const inside = (list: Frame[]) => {
    const k = list.findIndex((frame) => frame.at >= la);
    return k < 0 ? list.length : k;
  };
  const p = inside(T);
  if (p !== inside(C)) return null;
  for (let k = 0; k < p; k++) if (!same(T[k], C[k])) return null;
  const A = T.slice(p);
  const B = C.slice(p);
  if (!A.length) return null;
  const lineOf = (pos: number) => {
    let j = 0;
    while (j + 1 < oldStarts.length && oldStarts[j + 1] <= pos) j += 1;
    return j;
  };
  const typedAgain = (row: Row) => row.kind === "same" || row.kind === "swap";
  // Which of the old is which of the new.
  const twin = new Map<Frame, Frame>();
  const taken = new Set<Frame>();
  // Old things whose opening line was typed again, and that the new text has since closed (or opened as
  // something else): what the old text still has inside them is done with.
  const shut = new Set<Frame>();
  for (const a of A) {
    const j = lineOf(a.at);
    const row = rows.find((each) => typedAgain(each) && each.after === j + 1 && la + each.end <= cut.pos);
    if (!row) continue;
    const b = B.find((frame) => !taken.has(frame) && frame.at >= la + row.at && frame.at <= la + row.end && same(frame, a));
    if (!b) {
      shut.add(a);
      continue;
    }
    twin.set(a, b);
    taken.add(b);
  }
  // What is around a line typed again is what was around it, however much the line that opened it was
  // changed (too much to be read as the same line). So from the last old line typed again before the cut,
  // going outwards: the elements around it in the old text and those around it in the new are each other's,
  // one for one, for as long as neither is already something else's. One that the new text has closed
  // since is done with in the old text too. Where the two stop matching, what is left over on either side
  // is what was put around the part, or taken from around it.
  const anchor = rows.findLast((row) => typedAgain(row) && la + row.end <= cut.pos);
  const after = anchor && anchor.after === m ? nowAt(la + anchor.end) : null;
  if (after && !after.lex) {
    const olds = A.filter((frame) => frame.t === "el");
    const news = frames(after.stack).slice(p).filter((frame) => frame.t === "el");
    for (let x = olds.length - 1, y = news.length - 1; x >= 0 && y >= 0; x--, y--) {
      const a = olds[x];
      const b = news[y];
      if (twin.get(a) === b) continue;
      const closed = !B.includes(b);
      if (shut.has(a) && closed) continue;
      if (twin.has(a) || shut.has(a) || taken.has(b)) break;
      if (closed) shut.add(a);
      else {
        twin.set(a, b);
        taken.add(b);
      }
    }
  }
  if (!twin.size) return null;
  // Twins are nested the same way in both.
  let lastTwin = -1;
  for (const a of A) {
    const b = twin.get(a);
    if (!b) continue;
    const k = B.indexOf(b);
    if (k <= lastTwin) return null;
    lastTwin = k;
  }
  // Nothing inside a thing that is closed can still be open.
  const outer = A.findIndex((a) => shut.has(a));
  if (outer >= 0 && A.slice(outer).some((a) => twin.has(a))) return null;
  // What the new text has open inside the innermost of those is its own, and is closed at the cut.
  let s = B.length - 1;
  while (s >= 0 && !taken.has(B[s])) s -= 1;
  let closers = "";
  for (let k = B.length - 1; k > s; k--) {
    const c = closer(B[k]);
    if (c === null) return null;
    closers += c;
  }
  const around = new Set(B.slice(0, s + 1).filter((frame) => !taken.has(frame)));
  const open = new Set(A);
  const lineAt = (j: number) => text.slice(oldStarts[j], j + 1 < oldLines.length ? oldStarts[j + 1] : lb);
  let rest = "";
  let j = m;
  // How many old lines are done with: more than `m` when lines inside a closed thing are left out.
  let reach = m;
  if (outer >= 0) {
    // The old lines inside the closed thing are left out, up to and with the line that closes it. An old
    // line put after the new text that closed it would stand outside what it was written for (a shape
    // outside its drawing): it parses, and breaks when drawn.
    const depth = p + outer;
    let closed = false;
    for (; j < oldLines.length && !closed; j++) {
      const next = stackAt(j + 1);
      if (!next || next.lex) return null;
      const S1 = frames(next.stack);
      if (S1[depth] === A[outer]) continue;
      // The line that closes it must close just that, and say nothing more.
      if (S1.length !== depth || significant(lineAt(j))) return null;
      for (let k = 0; k < depth; k++) if (S1[k] !== T[k]) return null;
      closed = true;
    }
    if (!closed) return null;
    for (const a of A.slice(outer)) open.delete(a);
    reach = j;
  }
  for (; j < oldLines.length && open.size; j++) {
    const here = stackAt(j);
    const next = stackAt(j + 1);
    if (!here || !next || here.lex || next.lex) return null;
    const S0 = frames(here.stack);
    const S1 = frames(next.stack);
    let common = 0;
    while (common < S0.length && common < S1.length && S0[common] === S1[common]) common += 1;
    // A line that closes something from outside the edit as well cannot be taken apart.
    if (common < p) return null;
    const closed = S0.slice(common).filter((frame) => open.has(frame));
    const kept = closed.filter((frame) => twin.has(frame));
    const gone = closed.filter((frame) => !twin.has(frame));
    if (kept.length && gone.length) return null;
    const line = lineAt(j);
    if (gone.length) {
      // Only a line that does nothing but close is left out.
      if (significant(line) || S1.length > common) return null;
      for (const frame of gone) open.delete(frame);
      continue;
    }
    rest += line.endsWith("\n") ? line : `${line}\n`;
    if (!kept.length) continue;
    const places = kept.map((frame) => B.indexOf(twin.get(frame)!)).sort((x, y) => x - y);
    // Something new between two things this one line closes would have to be closed in the middle of it.
    for (let k = places[0]; k <= places[places.length - 1]; k++) if (around.has(B[k])) return null;
    let extra = "";
    for (let k = places[0] - 1; k >= 0 && around.has(B[k]); k--) {
      const c = closer(B[k]);
      if (c === null) return null;
      extra += c;
      around.delete(B[k]);
    }
    if (extra) rest += `${line.match(/^[ \t]*/)![0]}${extra}\n`;
    for (const frame of kept) open.delete(frame);
  }
  // What is still open is closed after the edit, by lines the edit does not touch: that only fits when it
  // is open in both, with nothing new around it.
  if ([...open].some((frame) => !twin.has(frame)) || around.size) return null;
  rest += text.slice(j < oldLines.length ? oldStarts[j] : lb, lb);
  return { closers, rest, base: C.slice(0, p + s + 1), reach };
}

/** An element written with a capital or a dot is a component: it is not shown the moment it is opened. */
const component = (name: string | undefined) => /^[A-Z]/.test(name ?? "") || (name ?? "").includes(".");

/**
 * Whether cutting here shows a part of what is being typed, and not something else. Markup grows the way it
 * is written: half of an element's children is half of the element. An expression does not: half of
 * `list.map(...)` is the bare list. So a cut is taken only
 *  - among an element's children, or straight after a whole element;
 *  - between whole statements, at the depth the edit started at;
 *  - between the whole rows of a list of plain data.
 * And never anywhere inside something written out to be handed on that is not whole yet, however far
 * inside, since half of it is not it:
 *  - a thing written out with its names (`{ label: ..., icon: ... }`). Closed where it stands it lacks what
 *    was to come, and what was to be made of it is not typed yet either, so the page would be handed the
 *    thing itself. A page given a list of such things to show as its content does not draw: it fails.
 *  - a list written out, but for the whole rows above. It may be one row, read by its places.
 *  - what a call is handed (`createPortal(<div>...</div>, where)`): the call would go without the rest.
 *    What a function given to the call draws is the function's own, and grows as markup does.
 * `extra` is what is open at the cut beyond what the old lines to follow stand in, and `base` is the
 * innermost thing they stand in.
 */
function grows(cut: Cut, extra: Frame[], base: Frame | undefined, lineEnd: boolean, before: string): boolean {
  if (extra.some((frame) => frame.t === "object")) return false;
  // A block straight inside a call's parenthesis is the body of a function given to it.
  if (extra.some((frame, k) => frame.call && extra[k + 1]?.t !== "fn" && extra[k + 1]?.t !== "brace")) return false;
  const inner = extra[extra.length - 1];
  // One list of rows of plain data, grown a whole row at a time. A list of bare values is not grown: it may
  // be one row itself, read by place, and half a row is not a row.
  if (extra.some((frame) => frame.t === "bracket")) return extra.length === 1 && /[\]}]\s*,\s*$/.test(before);
  if (!inner) {
    // At the depth the edit started at: anywhere among an element's children, else only after a whole statement.
    if (base?.t === "el") return true;
    return cut.kind === "sep" || cut.kind === "closed" || cut.kind === "jsx" || (cut.kind === "end" && lineEnd);
  }
  if (inner.t === "el") return !(cut.kind === "opened" && component(inner.name));
  return cut.kind === "jsx";
}

/** The old lines to stand after the new text at a cut: where they start, what is open there, and how many old lines are then done with. */
type Tail = { from: number; stack: Stack; kept: boolean; reach: number };

/**
 * The guesses for one edit still being typed, best first: each is the whole file.
 *  file: the file, with every finished edit of the call already made
 *  a, b: where this edit's old text starts and ends in `file`
 *  typed: the new text so far
 * The old lines the new text has not reached are kept after it. Nothing is taken away until the new text
 * has passed it, so an old line the edit does away with can stand beside what takes its place for a while.
 * Dropping them once the edit looked like a replacement was tried on recorded work, and took away, for
 * seconds, lines the model was about to type again.
 */
export function* guesses(file: string, a: number, b: number, typed: string): Generator<string> {
  const { la, lb } = lines(file, a, b);
  const prefix = file.slice(0, la);
  const suffix = file.slice(lb);
  const old = file.slice(la, lb);
  const fresh = file.slice(la, a) + typed;

  // The old text: what is open at the start of each of its lines, and at its end.
  const oldStarts = [la];
  for (let i = old.indexOf("\n"); i >= 0 && i + 1 < old.length; i = old.indexOf("\n", i + 1)) oldStarts.push(la + i + 1);
  const was = scan(prefix + old, { marks: [...oldStarts, lb], from: la });
  const start = was.at(la);
  // An edit that starts in the middle of a string or a comment is not guessed at.
  if (!start || start.lex) return;
  const oldLines = old.endsWith("\n") ? old.slice(0, -1).split("\n") : old.split("\n");
  const endOfOld = was.at(lb)?.stack ?? null;

  const rows = align(oldLines, fresh);
  // What is open in the new text is kept at the end of each of its lines too (for `refit`).
  const now = scan(prefix + fresh, { marks: [...new Set([la, ...rows.map((row) => la + row.end)])].sort((x, y) => x - y), from: la });
  const ended: Tail = { from: lb, stack: endOfOld, kept: false, reach: oldLines.length };
  // Where the old text's last lines begin that say nothing themselves: they only close what was opened.
  let closing = oldLines.length;
  while (closing > 0 && !significant(oldLines[closing - 1])) closing -= 1;

  let tried = 0;
  for (let k = now.cuts.length - 1; k >= 0 && tried < TRIES; k--) {
    const cut = now.cuts[k];
    // The old lines not reached yet, going by the new text up to this cut and not by what is typed after it.
    const m = reached(rows, fresh, cut.pos - la);
    if (m === null) continue;
    const kept: Tail = { from: m < oldLines.length ? oldStarts[m] : lb, stack: m < oldLines.length ? was.at(oldStarts[m])!.stack : endOfOld, kept: true, reach: m };
    // With the old lines not reached yet kept first. Without them when that cannot be closed or the check
    // turns it down (the same thing declared twice, say), but never when lines that say something would
    // be left out to make it fit: better no guess than one that takes away what may be meant to stay.
    const tails = m >= oldLines.length ? [ended] : closing > m ? [kept] : [kept, ended];
    const open = frames(cut.stack);
    let counted = false;
    for (const tail of tails) {
      let closers = closersTo(cut.stack, tail.stack);
      let base = frames(tail.stack);
      let rest = (prefix + old).slice(tail.from, lb);
      // The old lines not reached yet do not fit under what the new text has open: they may still, once
      // what is new around them (or gone from around them) is allowed for.
      if (closers === null && tail.kept && tail.reach < oldLines.length) {
        const made = refit({ cut, m: tail.reach, rows, la, lb, text: prefix + old, oldStarts, oldLines, was, endOfOld, nowAt: (pos) => now.at(pos) });
        if (made) ({ closers, rest, base } = made);
      }
      if (closers === null) continue;
      const before = fresh.slice(0, cut.pos - la);
      if (!grows(cut, open.slice(base.length), base[base.length - 1], /\n[ \t]*$/.test(before), before)) continue;
      if (!counted) tried += 1;
      counted = true;
      // The indent of a line not typed yet is left off.
      let body = before.replace(/[ \t]+$/, "") + closers;
      if (!body.trim()) body = "";
      if (!joins(body, rest || suffix, base[base.length - 1])) continue;
      if (body && !body.endsWith("\n") && (rest || old.endsWith("\n"))) body += "\n";
      yield prefix + body + rest + suffix;
    }
  }
}
