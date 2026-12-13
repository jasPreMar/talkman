// How much of a change is on the page, going by what the rig reads of the page (run.mjs writes a line for
// every element that takes up room: the element, where it is, how big, how it looks and its own words).

/** A line without where its element stands: the same element moved is the same line. */
export const unplaced = (line) => line.replace(/^(\S+) -?\d+ -?\d+ /, "$1 ");

/** How many there are of each line, places left off. */
function count(lines) {
  const counted = new Map();
  for (const line of lines) {
    const key = unplaced(line);
    counted.set(key, (counted.get(key) ?? 0) + 1);
  }
  return counted;
}

/**
 * How much of a change is on the page at a moment, from 0 to 1.
 *  before, after: the page's lines before the change and when it is finished
 *  now: its lines at the moment asked about
 * The change is the lines the finished page has and the page before did not, places left off: what a change
 * only moves is not part of it, and neither is what it takes away. The share is how many of those lines are
 * there now. Null when the change brings nothing that can be seen, so there is nothing to have a share of.
 */
export function share(before, after, now) {
  const was = count(before);
  const is = count(now);
  let fresh = 0;
  let there = 0;
  for (const [line, wanted] of count(after)) {
    const had = was.get(line) ?? 0;
    if (wanted <= had) continue;
    fresh += wanted - had;
    there += Math.min(wanted - had, Math.max(0, (is.get(line) ?? 0) - had));
  }
  return fresh ? there / fresh : null;
}
