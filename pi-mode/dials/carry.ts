// Carrying dials over a change, without a model.
//
// A panel is baked before each run, so the run reads and edits plain code. When the run has made its change,
// the dials that were up are put back into the files as they now are: what the dials added to a file (the
// import, the call, the reads) is laid over the run's own change to it, line by line. Where the two touched
// the same lines there is nothing sure to lay, and that file's dials are left to the side agent.
//
// `merge` is a three-way merge by whole lines: `base` is the file baked, `ours` the same with its dials in,
// `theirs` the file as the run left it.

/** The most pairs of lines compared; a file past it is not carried. */
const MOST_COMPARED = 4_000_000;

/** A run of lines of `base`, from `s` up to `e`, replaced by `lines`. */
type Hunk = { s: number; e: number; lines: string[] };

/** What turns `a` into `b`, as hunks over `a`, or null when the two are too long to compare. */
function hunks(a: string[], b: string[]): Hunk[] | null {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  if (n * m > MOST_COMPARED) return null;
  // The longest run of lines the two share, in order, from the end back.
  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] = a[head + i] === b[head + j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }
  const out: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const change = () => (open ??= { s: head + i, e: head + i, lines: [] });
  while (i < n || j < m) {
    if (i < n && j < m && a[head + i] === b[head + j]) {
      if (open) out.push(open);
      open = null;
      i += 1;
      j += 1;
    } else if (j < m && (i === n || table[i * width + j + 1] >= table[(i + 1) * width + j])) {
      change().lines.push(b[head + j]);
      j += 1;
    } else {
      change().e = head + i + 1;
      i += 1;
    }
  }
  if (open) out.push(open);
  return out;
}

const same = (one: Hunk, other: Hunk) => one.s === other.s && one.e === other.e && one.lines.length === other.lines.length && one.lines.every((line, n) => line === other.lines[n]);
/**
 * Whether two hunks touch the same lines of the base. Lines added count as touching the place they are added
 * at, so two that add at one place meet, and so does one that adds at either end of lines the other changed:
 * which comes first is not known.
 */
const meet = (one: Hunk, other: Hunk) => (one.s === one.e || other.s === other.e ? one.s <= other.e && other.s <= one.e : one.s < other.e && other.s < one.e);

/**
 * `theirs` with what turned `base` into `ours` laid over it, or null when both changed the same lines, or
 * the files are too long to compare. Line endings are kept as each line has them.
 */
export function merge(base: string, ours: string, theirs: string): string | null {
  if (base === theirs) return ours;
  if (base === ours) return theirs;
  const lines = (text: string) => text.split(/(?<=\n)/);
  const from = lines(base);
  const mine = hunks(from, lines(ours));
  const other = hunks(from, lines(theirs));
  if (!mine || !other) return null;
  const all: Hunk[] = [];
  for (const hunk of mine) {
    const twin = other.find((one) => meet(one, hunk));
    if (twin && !same(twin, hunk)) return null;
    all.push(hunk);
  }
  for (const hunk of other) if (!mine.some((one) => same(one, hunk))) all.push(hunk);
  all.sort((one, two) => one.s - two.s);
  const out: string[] = [];
  let at = 0;
  for (const hunk of all) {
    out.push(...from.slice(at, hunk.s), ...hunk.lines);
    at = hunk.e;
  }
  out.push(...from.slice(at));
  return out.join("");
}
