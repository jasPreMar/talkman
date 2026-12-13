// Does a file of code still parse? A file that does not is one the app cannot build: its server keeps the last good screen up and shows a build error, and nothing is thrown in the page, so the rig has to look at the file itself.

const KINDS = { ".tsx": "TSX", ".jsx": "JSX", ".ts": "TS", ".mts": "TS", ".cts": "TS", ".js": "JSX", ".mjs": "JS", ".cjs": "JS" };

/**
 * What is wrong with the file, or null when it parses or is not code. `ts` is the app's own TypeScript.
 * @returns {{ line: number, says: string } | null}
 */
export function broken(ts, path, text) {
  const kind = KINDS[/\.[^./\\]+$/.exec(path)?.[0]?.toLowerCase()];
  if (!kind) return null;
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, ts.ScriptKind[kind]);
  const first = file.parseDiagnostics?.[0];
  if (!first) return null;
  return { line: file.getLineAndCharacterOfPosition(first.start ?? 0).line + 1, says: ts.flattenDiagnosticMessageText(first.messageText, " ") };
}
