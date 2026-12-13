// How much of a change is on the page, going by what the rig reads of the page (run.mjs writes a line for
// every element that takes up room: the element, where it is, how big, how it looks and its own words),
// and what drawing changes while they are typed gained over a run.
//
// Asked by itself of a run the rig saved, it says what that run gained:
//   node spikes/rig/seen.mjs <out>/results.json [seconds that make a long wait, 4 if not given]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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

/** The middle of some numbers, or null when there are none. Of an even count, half way between the two in the middle. */
export function middle(numbers) {
  const there = numbers.filter((number) => number != null).sort((a, b) => a - b);
  if (!there.length) return null;
  const half = Math.floor(there.length / 2);
  return there.length % 2 ? there[half] : Math.round((there[half - 1] + there[half]) / 2);
}

/**
 * What drawing changes while they are typed gained over a run of the rig.
 *  runs: the rig's runs, each with `ms` (fileWritten, firstShown, halfShown: ms from the words reaching pi,
 *        or null), `pieces` (how many were written before the edit was made) and `pageFailed`
 *  long: a wait this long or longer, to the edit being made, is a long one
 * A change gained when something of it, or half of it, was on the page before its edit was made, and by as
 * long as that was before the edit: without drawing early nothing of a change shows until its edit is made
 * (the page then takes about another 0.1 s to draw it, which is not counted). A change whose pieces were
 * taken back because the page failed on one gained nothing, whatever showed before that: it was on the page
 * and then gone again.
 *
 * Says, of the changes (the runs that wrote a file) and again of the long waits among them:
 *  changes       how many there were
 *  brought       how many brought something new that could be seen, and so have a half to speak of (the rest
 *                took something away, moved it, or changed what the rig does not read)
 *  seen, half    of how many something, and half, was on the page before the edit was made
 *  middleMsSeen, middleMsHalf   how long before the edit, in the middle of those
 * and of the long waits also `seenUnder` and `halfUnder`: of how many it was there sooner than `long`.
 */
export function gained(runs, long = 4000) {
  const of = (wrote) => {
    const kept = wrote.filter((run) => run.pieces && !run.pageFailed.length);
    const before = (stage) => kept.filter((run) => run.ms[stage] != null && run.ms[stage] < run.ms.fileWritten);
    const seen = before("firstShown");
    const half = before("halfShown");
    return {
      counts: {
        changes: wrote.length,
        brought: wrote.filter((run) => run.ms.halfShown != null).length,
        seen: seen.length,
        middleMsSeen: middle(seen.map((run) => run.ms.fileWritten - run.ms.firstShown)),
        half: half.length,
        middleMsHalf: middle(half.map((run) => run.ms.fileWritten - run.ms.halfShown)),
      },
      seen,
      half,
    };
  };
  const wrote = runs.filter((run) => run.ms.fileWritten != null);
  const waits = of(wrote.filter((run) => run.ms.fileWritten >= long));
  return {
    ...of(wrote).counts,
    long: { ms: long, ...waits.counts, seenUnder: waits.seen.filter((run) => run.ms.firstShown < long).length, halfUnder: waits.half.filter((run) => run.ms.halfShown < long).length },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [saved, long] = process.argv.slice(2);
  if (!saved) {
    console.error("node spikes/rig/seen.mjs <out>/results.json [seconds that make a long wait]");
    process.exit(2);
  }
  const { runs } = JSON.parse(readFileSync(saved, "utf8"));
  console.log(JSON.stringify(long ? gained(runs, Number(long) * 1000) : gained(runs), null, 1));
}
