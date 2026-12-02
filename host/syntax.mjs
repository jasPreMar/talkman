// Catching a change that does not read as code, before it is written.
//
// A project's page is built by the project's own dev server from the files on
// disk, so a change shows the moment it is written, broken or not. The most
// common way a change is broken is the plainest: an edit that leaves the file
// unreadable (a tag closed with the wrong name, a stray brace). That can be
// seen without building anything, so such a change never reaches the project.
//
// This reads script files only, with TypeScript's own parser, which also reads
// plain JavaScript and JSX. It only says a change is broken when the file read
// fine before it: whatever the parser cannot follow in a project's code to
// begin with is not the change's doing. Every other kind of file is left to
// the project's dev server.
import { createRequire } from "node:module";

const SCRIPT = /\.(tsx|ts|mts|cts|jsx|js|mjs|cjs)$/i;

let parser;
/** TypeScript, borrowed from the web app's own tools. Null when it is not there: then nothing is checked. */
function typescript() {
  if (parser === undefined) {
    try {
      parser = createRequire(new URL("../web/package.json", import.meta.url))("typescript");
    } catch {
      parser = null;
    }
  }
  return parser;
}

function problemIn(ts, file, code) {
  const { diagnostics = [] } = ts.transpileModule(code, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  });
  const first = diagnostics.find((found) => found.category === ts.DiagnosticCategory.Error);
  if (!first) return null;
  const text = ts.flattenDiagnosticMessageText(first.messageText, " ");
  if (!first.file || first.start === undefined) return text;
  const { line, character } = first.file.getLineAndCharacterOfPosition(first.start);
  return `${text} (${line + 1}:${character + 1})`;
}

/**
 * What is wrong with `after` as code, when `before` was fine. Null when nothing
 * is wrong, or when it cannot be said.
 */
export function syntaxProblem(file, before, after) {
  const ts = typescript();
  if (!ts || !SCRIPT.test(file) || !String(after).trim()) return null;
  try {
    const problem = problemIn(ts, file, String(after));
    if (!problem) return null;
    // Not the change's doing if the file could not be read before it either.
    if (String(before ?? "").trim() && problemIn(ts, file, String(before))) return null;
    return problem;
  } catch {
    return null;
  }
}
