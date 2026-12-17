// Which file a component is written in.
//
// A component is often not in a file of its own name: one file can hold several,
// and a file can be called anything. When Talkman offers to open a component, the
// file is found by what defines it: a function, a constant or a class of that
// name. This reads the project's own interface files and nothing else.
import fs from "node:fs";
import path from "node:path";

const MAX_FILE_BYTES = 400_000;
const MAX_NAMES = 12;
const NAME = /^[A-Za-z_$][\w$]*$/;

const defines = (name) =>
  new RegExp(
    `^\\s*(?:export\\s+)?(?:default\\s+)?(?:(?:async\\s+)?function\\*?|class|const|let|var)\\s+${name.replace(/\$/g, "\\$")}(?![\\w$])`,
    "m",
  );

/**
 * For each name, the files that define a component of that name, in the order
 * the files were given. `files` are paths inside `root`.
 */
export function findDefinitions(root, files, names) {
  const wanted = [...new Set(names)].filter((name) => NAME.test(name)).slice(0, MAX_NAMES);
  const found = Object.fromEntries(wanted.map((name) => [name, []]));
  if (!wanted.length) return found;
  const patterns = wanted.map((name) => [name, defines(name)]);
  for (const file of files) {
    let text;
    try {
      const full = path.join(root, file);
      if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
      text = fs.readFileSync(full, "utf8");
    } catch {
      continue;
    }
    for (const [name, pattern] of patterns) {
      // The cheap check first: most files do not mention the name at all.
      if (text.includes(name) && pattern.test(text)) found[name].push(file);
    }
  }
  return found;
}
