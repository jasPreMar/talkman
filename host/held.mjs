// What a session commits, when some of its changes were only to the data stories are shown with.
//
// A change to a story's file or to mock data is for looking: it stays on disk for the session
// and is left out of the commit. The exception is a change made with a change to the design,
// to keep the story working with it: that one is committed, without the data changes around it.
// So such a file has two versions, the one on disk and the one to commit, and the second is
// made here from the last commit and the changes that went with the design.

import { changedFiles, headText, merge3 as gitMerge3 } from "./git.mjs";
import { isMockData } from "./storybook.mjs";

/**
 * A file as it is to be committed: `head`, with each change that went with the design made
 * on it in order. A change is the file before and after it, as it was on disk, so it is made
 * by a three-way merge. `clean` is false when one of them could not be made, and the text is
 * then what there was before it.
 */
export async function toCommit(head, steps, merge3 = gitMerge3) {
  let text = head;
  for (const step of steps) {
    const merged = await merge3(step.before, text, step.code);
    if (!merged.clean) return { text, clean: false };
    text = merged.text;
  }
  return { text, clean: true };
}

const sameStep = (a, b) => a.before === b.before && a.code === b.code;
const same = (a, b) => a.length === b.length && a.every((step, index) => sameStep(step, b[index]));

/**
 * The changes still to be made on the last commit: those that stand and no commit has taken,
 * after taking back out, newest first, those a commit took that no longer stand.
 */
export function pending(standing, taken) {
  const back = taken.filter((step) => !standing.some((other) => sameStep(step, other))).reverse();
  return [
    ...back.map((step) => ({ before: step.code, code: step.before })),
    ...standing.filter((step) => !taken.some((other) => sameStep(step, other))).map(({ before, code }) => ({ before, code })),
  ];
}

/**
 * What committing would do in a worktree.
 *
 * `coupled` names, for a file of mock data, the changes to it that went with the design and
 * still stand. `done` names those an earlier commit already took: they are not made again,
 * and one that no longer stands is taken back out. `prepared` holds a version to commit that
 * was written for a file whose changes could not be made cleanly, with the changes it was
 * written for.
 *
 * Gives the files that will be committed; for each changed file of mock data, the text to
 * commit in place of what is on disk, or null to leave it out; and the files whose version
 * to commit could not be made, which are left out too.
 */
export async function commitPlan(worktree, coupled, { prepared = {}, done = {} } = {}) {
  const commit = [];
  const files = {};
  const unprepared = [];
  for (const file of await changedFiles(worktree)) {
    if (!isMockData(file)) {
      commit.push(file);
      continue;
    }
    files[file] = null;
    const standing = coupled[file] ?? [];
    const steps = pending(standing, done[file] ?? []);
    if (!steps.length) continue;
    const head = await headText(worktree, file);
    let wanted = await toCommit(head ?? "", steps);
    if (!wanted.clean) {
      const ready = prepared[file];
      if (!ready || !same(ready.steps, standing)) {
        unprepared.push(file);
        continue;
      }
      wanted = { text: ready.text, clean: true };
    }
    if (wanted.text === head) continue;
    files[file] = wanted.text;
    commit.push(file);
  }
  return { commit, files, unprepared };
}
