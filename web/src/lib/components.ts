// Which components a source file defines, read from its text.
//
// React knows a component on the page by the name it was written with, so to
// find what a file draws Talkman needs the names in it. The one named after the
// file comes first, since that is nearly always the one the file is for.

const DECLARED = [
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Z][A-Za-z0-9_]*)/gm,
  /^(?:export\s+)?(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*[=:]/gm,
  /^(?:export\s+)?(?:default\s+)?class\s+([A-Z][A-Za-z0-9_]*)/gm,
];

export function componentNames(code: string, path: string): string[] {
  const names: string[] = [];
  for (const pattern of DECLARED) {
    for (const match of code.matchAll(pattern)) {
      if (!names.includes(match[1])) names.push(match[1]);
    }
  }
  const file = path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "");
  const exported = /^export\s+default\s+(?:async\s+)?(?:function|class)?\s*([A-Z][A-Za-z0-9_]*)/m.exec(code)?.[1];
  const same = (name: string) => name.toLowerCase() === file.replace(/[-_.]/g, "").toLowerCase();
  // Most likely first: named after the file, then the default export, then the rest in order.
  const rank = (name: string) => (same(name) ? 0 : name === exported ? 1 : 2);
  return names.sort((a, b) => rank(a) - rank(b));
}
