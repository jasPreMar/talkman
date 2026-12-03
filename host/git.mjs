// Git, as Pablo uses it: a session is a branch in its own worktree.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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

/**
 * The branches a session can start from or merge into, the most recently
 * worked on first. A branch that only exists on a remote is listed under the
 * remote's name (`origin/feature`), unless there is a local branch for it.
 */
export async function branches(repo) {
  const refs = await git(repo, "for-each-ref", "--sort=-committerdate", "--format=%(refname)", "refs/heads", "refs/remotes");
  const remotes = (await git(repo, "remote")).split("\n").filter(Boolean);
  const local = [];
  const remote = [];
  for (const ref of refs.split("\n").filter(Boolean)) {
    if (ref.startsWith("refs/heads/")) local.push(ref.slice("refs/heads/".length));
    else if (!ref.endsWith("/HEAD")) remote.push(ref.slice("refs/remotes/".length));
  }
  const have = new Set(local);
  const short = (name) => {
    const owner = remotes.find((candidate) => name.startsWith(candidate + "/"));
    return owner ? name.slice(owner.length + 1) : name;
  };
  return {
    current: await currentBranch(repo),
    branches: [
      ...local.map((name) => ({ name, remote: false })),
      ...remote.filter((name) => !have.has(short(name))).map((name) => ({ name, remote: true })),
    ],
  };
}

const refExists = (repo, ref) =>
  git(repo, "rev-parse", "--verify", "--quiet", ref).then(
    () => true,
    () => false,
  );

/**
 * Where a session that starts from `name` begins (`from`) and the branch its
 * work merges back into (`target`). No name means whatever is checked out. A
 * branch that only exists on a remote gets its local branch first, the way
 * checking it out would make one, since work can only be merged into a local branch.
 */
export async function startingPoint(repo, name) {
  if (!name) return { from: "HEAD", target: await currentBranch(repo) };
  if (await refExists(repo, `refs/heads/${name}`)) return { from: name, target: name };
  if (await refExists(repo, `refs/remotes/${name}`)) {
    const remotes = (await git(repo, "remote")).split("\n").filter(Boolean);
    const owner = remotes.find((candidate) => name.startsWith(candidate + "/"));
    const local = owner ? name.slice(owner.length + 1) : name;
    if (!(await refExists(repo, `refs/heads/${local}`))) await git(repo, "branch", "--track", "--", local, `refs/remotes/${name}`);
    return { from: local, target: local };
  }
  throw new Error(`There is no branch called ${name}.`);
}

/**
 * Every file in a folder that git tracks or would track: ignored files are
 * left out, at any depth. Null when the folder is not in a git repository.
 */
export async function trackedFiles(folder) {
  try {
    const listed = await git(folder, "ls-files", "--cached", "--others", "--exclude-standard", "-z");
    return listed.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

/** A new branch from `base`, checked out in its own folder beside the repository's history. */
export async function addWorktree(repo, folder, branch, base) {
  await git(repo, "worktree", "add", "-b", branch, folder, base);
}

export async function removeWorktree(repo, folder) {
  await git(repo, "worktree", "remove", "--force", folder);
}

/**
 * What a session has done: files changed and not committed, and commits its target does not have.
 * `toCommit` names the changed files that committing would take, when not all of them would be.
 */
export async function status(worktree, target, toCommit = null) {
  const changed = toCommit ? toCommit.length : (await changedFiles(worktree)).length;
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

/** Run git and give what it printed exactly, with how it ended: for a file's text, where the last line matters. */
function gitRaw(cwd, args, input = null) {
  return new Promise((resolve, reject) => {
    const child = execFile("git", args, { cwd, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") reject(new Error((stderr || error.message).trim()));
      else resolve({ out: stdout, code: error ? error.code : 0, err: stderr });
    });
    if (input !== null) child.stdin.end(input);
  });
}

/** Every file that differs from the last commit, new ones included, one by one. */
export async function changedFiles(worktree) {
  const { out } = await gitRaw(worktree, ["status", "--porcelain", "-z", "-uall"]);
  const entries = out.split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < entries.length; i++) {
    files.push(entries[i].slice(3));
    // A rename or a copy is followed by the path it came from.
    if (/[RC]/.test(entries[i].slice(0, 2))) i++;
  }
  return files;
}

/** A file as the last commit has it, or null when it is not in it. */
export async function headText(worktree, file) {
  const { out, code } = await gitRaw(worktree, ["show", `HEAD:./${file}`]);
  return code === 0 ? out : null;
}

async function mergeFiles(base, ours, theirs) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pablo-merge-"));
  try {
    for (const [name, text] of [["ours", ours], ["base", base], ["theirs", theirs]]) fs.writeFileSync(path.join(folder, name), text);
    const { out, code } = await gitRaw(folder, ["merge-file", "-p", "ours", "base", "theirs"]);
    return code === 0 ? out : null;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** A text as its words, marks, spaces and line ends, one to a line, so that a merge can go by them. */
const inPieces = (text) => (text.match(/\n|[^\S\n]+|\w+|[^\w\s]/g) ?? []).map((piece) => JSON.stringify(piece) + "\n").join("");
const fromPieces = (text) => text.split("\n").filter(Boolean).map((piece) => JSON.parse(piece)).join("");

/**
 * The change from `base` to `theirs`, made on `ours`. `clean` is false when it could not be,
 * and the text is then `ours`.
 *
 * Git merges by lines, and will not make two changes on neighbouring lines: a title reworded
 * and a line added under it, say. Those are merged by their words instead, where only a
 * change to the very same words stands in the way.
 */
export async function merge3(base, ours, theirs) {
  let text = await mergeFiles(base, ours, theirs);
  if (text === null) {
    const pieces = await mergeFiles(inPieces(base), inPieces(ours), inPieces(theirs));
    text = pieces === null ? null : fromPieces(pieces);
  }
  return text === null ? { text: ours, clean: false } : { text, clean: true };
}

/** Commit everything in the worktree. Returns the new commit's short id. */
export async function commitAll(worktree, message) {
  await git(worktree, "add", "-A");
  await git(worktree, "commit", "-m", message);
  return git(worktree, "rev-parse", "--short", "HEAD");
}

/**
 * Commit everything in the worktree but the files named in `held`. A file named with a text
 * is committed as that text; a file named with null is left out. Either way the file on disk
 * is not touched: it keeps what the session made of it.
 */
export async function commitHeld(worktree, message, held) {
  await git(worktree, "add", "-A");
  for (const [file, text] of Object.entries(held)) {
    const tracked = (await gitRaw(worktree, ["ls-tree", "HEAD", "--", file])).out.trim();
    // Back to what the last commit has, which for a new file is nothing at all.
    if (tracked) await git(worktree, "reset", "-q", "HEAD", "--", file);
    else await git(worktree, "rm", "-q", "--cached", "--ignore-unmatch", "--", file);
    if (text === null) continue;
    const { out } = await gitRaw(worktree, ["hash-object", "-w", "--stdin"], text);
    const mode = tracked ? tracked.split(/\s+/)[0] : "100644";
    await git(worktree, "update-index", "--add", "--cacheinfo", `${mode},${out.trim()},${file}`);
  }
  const staged = await gitRaw(worktree, ["diff", "--cached", "--quiet"]);
  if (staged.code === 0) throw new Error("There is nothing to commit: the only changes are to the data the stories are shown with.");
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
