// Finding one path among many by typing part of it.
//
// A project can hold thousands of files and a repository hundreds of branches.
// Both are paths: names joined by slashes, where the last name matters most.

/** How well one typed word fits a path. Lower is better. Null when it is not there at all. */
function fit(word: string, path: string, name: string, stem: string): number | null {
  if (stem === word || name === word) return 0;
  if (name.startsWith(word)) return 1;
  if (name.includes(word)) return 2;
  return path.includes(word) ? 3 : null;
}

/**
 * The paths that hold every word typed, the best fit first: a name that is the
 * word, then one that starts with it, then one that contains it, then a folder
 * that does. Capitals do not matter. With nothing typed, every path, in the order given.
 */
export function searchPaths(paths: string[], typed: string): string[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return paths;
  const found: { path: string; score: number; at: number }[] = [];
  paths.forEach((path, at) => {
    const lower = path.toLowerCase();
    const name = lower.slice(lower.lastIndexOf("/") + 1);
    const stem = name.replace(/\.[^.]+$/, "");
    let score = 0;
    for (const word of words) {
      const one = fit(word, lower, name, stem);
      if (one === null) return;
      score += one;
    }
    found.push({ path, score, at });
  });
  return found.sort((a, b) => a.score - b.score || a.at - b.at).map((entry) => entry.path);
}

const MAX_NEAR = 6;

/**
 * The one file meant by a path or by part of a name: the file at that path, the only file
 * that fits, or the one file named exactly that. When several fit as well as each other, or
 * none does, there is no one file, and the nearest are given to choose from.
 */
export function pickPath(paths: string[], asked: string): { path: string } | { near: string[] } {
  const wanted = asked.trim();
  if (paths.includes(wanted)) return { path: wanted };
  const fits = searchPaths(paths, wanted);
  const word = wanted.toLowerCase();
  const named = (path: string) => {
    const name = path.toLowerCase().slice(path.lastIndexOf("/") + 1);
    return name === word || name.replace(/\.[^.]+$/, "") === word;
  };
  if (fits.length === 1 || (fits.length > 1 && named(fits[0]) && !named(fits[1]))) return { path: fits[0] };
  return { near: fits.slice(0, MAX_NEAR) };
}
