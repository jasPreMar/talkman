// Git, as Pablo uses it: a session is a branch in its own worktree.
import { execFile } from "node:child_process";
import path from "node:path";

/** Run a command and return what it printed. Rejects with its error text when it fails. */
export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { maxBuffer: 16 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error) {
        const failure = new Error((stderr || stdout || error.message).trim());
        failure.code = error.code;
        reject(failure);
      } else resolve(stdout.trim());
    });
  });
}

export const git = (cwd, ...args) => run("git", args, { cwd });

/** The top of the repository `folder` is in, or null when it is not in one. */
export async function repoRoot(folder) {
  try {
    return await git(folder, "rev-parse", "--show-toplevel");
  } catch {
    return null;
  }
}

/** The branch checked out in a folder. A detached checkout gives its commit instead. */
export async function currentBranch(folder) {
  return (await git(folder, "branch", "--show-current")) || (await git(folder, "rev-parse", "--short", "HEAD"));
}

export async function branchExists(repo, branch) {
  try {
    await git(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`);
    return true;
  } catch {
    return false;
  }
}

/** A new branch from `base`, checked out in its own folder beside the repository's history. */
export async function addWorktree(repo, folder, branch, base) {
  await git(repo, "worktree", "add", "-b", branch, folder, base);
}

export async function removeWorktree(repo, folder) {
  await git(repo, "worktree", "remove", "--force", folder);
}

/** What a session has done: files changed and not committed, and commits its target does not have. */
export async function status(worktree, target) {
  const changes = await git(worktree, "status", "--porcelain");
  const changed = changes ? changes.split("\n").length : 0;
  let ahead = 0;
  let behind = 0;
  try {
    const counts = await git(worktree, "rev-list", "--left-right", "--count", `${target}...HEAD`);
    [behind, ahead] = counts.split(/\s+/).map(Number);
  } catch {
    // The target branch is gone. Nothing to compare with.
  }
  return { changed, ahead, behind };
}

/** Commit everything in the worktree. Returns the new commit's short id. */
export async function commitAll(worktree, message) {
  await git(worktree, "add", "-A");
  await git(worktree, "commit", "-m", message);
  return git(worktree, "rev-parse", "--short", "HEAD");
}

/**
 * Bring a session's branch into its target branch.
 *
 * When the target is what the main checkout has checked out, this is an
 * ordinary merge there, and git refuses if it would overwrite uncommitted
 * work. Otherwise the target is moved forward without checking anything out,
 * which only works when the target has not moved on since the session began.
 */
export async function mergeInto(repo, branch, target) {
  const checkedOut = await currentBranch(repo);
  if (checkedOut === target) {
    try {
      await git(repo, "merge", "--no-edit", branch);
    } catch (error) {
      // Leave the checkout as it was. A half-finished merge helps nobody.
      await git(repo, "merge", "--abort").catch(() => {});
      throw error;
    }
  } else {
    await git(repo, "fetch", ".", `${branch}:${target}`);
  }
  return git(repo, "rev-parse", "--short", target);
}

/** Files git does not track that a project needs to run, such as `.env.local`. */
export async function untrackedEnvFiles(repo) {
  const found = await run(
    "find",
    [".", "-maxdepth", "4", "-type", "f", "-name", ".env*", "-not", "-path", "*/node_modules/*", "-not", "-path", "./.git/*"],
    { cwd: repo },
  );
  const files = [];
  for (const file of found.split("\n").filter(Boolean)) {
    const tracked = await git(repo, "ls-files", "--error-unmatch", file).then(
      () => true,
      () => false,
    );
    if (!tracked) files.push(path.normalize(file));
  }
  return files;
}
