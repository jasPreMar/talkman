// The check a half-written file must pass before it is handed to the app's dev server.
//
// 1. It parses, by a real parser: the TypeScript the app itself has installed.
// 2. It uses no name the file did not have before, unless that name is declared in the file or is a
//    well-known global. A component used before its import is written is caught here.
// 3. Every import it adds resolves to something that exists, and a name it newly takes from another file
//    of the app is one that file gives out as it stands on disk now.
// 4. It still gives out everything the file gave out before: a page that loses its default export for a
//    moment is a page that cannot be drawn.
// 5. It declares nothing twice, and draws no element twice that a page has one of.
// 6. What it gives out by default has the name it had. A dev server that redraws a changed component in
//    place knows a component by its name. Under another name it is another component, and where that is
//    what a page gives out, the page is loaded afresh instead: on a piece, which nothing has drawn yet.
//
// What stands where the code can never get to (below a `return`, in the same block) is not held against the
// text under 2 and 5: it draws nothing and asks for no name. A line of the old text kept below the new
// `return` that takes its place is the case met.
//
// It cannot know that the code will run without throwing. That is what the page's own report is for.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";

const BROWSER = ["window", "document", "navigator", "location", "history", "localStorage", "sessionStorage", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "matchMedia", "getComputedStyle", "alert", "confirm", "prompt", "Image", "Audio", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "KeyboardEvent", "MouseEvent", "PointerEvent", "IntersectionObserver", "ResizeObserver", "MutationObserver", "FileReader", "File", "FormData", "DOMParser", "CSS", "screen", "innerWidth", "innerHeight", "scrollTo", "undefined", "NaN", "Infinity", "process", "JSX"];
// "React" is not among them: used without being brought in, it is a name that is not there.
const GLOBALS = new Set([...Object.getOwnPropertyNames(globalThis), ...BROWSER]);

/** "Cannot find name" in its several wordings. */
const MISSING_NAME = new Set([2304, 2552, 2503, 2582, 2580, 2591, 2867, 2868, 2693]);
/** The same thing declared twice: a bundler stops at these. */
const DECLARED_TWICE = new Set([2451, 2300, 2393, 2528, 2323, 2484, 2440, 2395, 2567]);
/** Elements a page has one of: two are an error when drawn, though they parse. */
const ONLY_ONE = new Set(["html", "head", "body", "main"]);
/** How many texts are remembered: the same guess comes up again and again as an edit grows. */
const REMEMBERED = 240;

/** What was found out about one text of a file. */
type Facts = {
  /** Why it does not parse, or "" when it does. */
  broken: string;
  /** Names used that nothing in the text declares. */
  missing: Set<string>;
  /** Names declared twice. */
  twice: Set<string>;
  /** Errors of grammar that TypeScript's checker reports and not its parser, by their number. */
  grammar: Map<number, string>;
  /** The modules it imports. */
  imports: Set<string>;
  /** What it gives out: its exports, and "*" when it passes another file's on. */
  exports: Set<string>;
  /** The name of what it gives out by default: "" when that has no name, null when it gives out nothing by default. */
  byDefault: string | null;
  /** What it takes from each module it imports. */
  wants: Map<string, Set<string>>;
  /** How often it draws each element a page has one of. */
  single: Map<string, number>;
};

const nothing = (broken = ""): Facts => ({ broken, missing: new Set(), twice: new Set(), grammar: new Map(), imports: new Set(), exports: new Set(), byDefault: null, wants: new Map(), single: new Map() });

export type Verdict = { ok: boolean; why: string };

export class Gate {
  private readonly appDir: string;
  /** The app's own TypeScript, or null when it has none. Its types are not known here: it is whichever one the app has. */
  private readonly ts: any;
  private options: any = null;
  /** Each file as it was before anything was written early. */
  private baseline = new Map<string, Facts>();
  /** What each of the app's files was last seen to give out. */
  private gives = new Map<string, { text: string; exports: Set<string> }>();
  private known = new Map<string, Facts>();

  /** `appDir` is the app's folder: its own TypeScript is used, and imports are resolved as the app does. */
  constructor(appDir: string) {
    this.appDir = appDir;
    let ts: any = null;
    try {
      ts = createRequire(join(appDir, "package.json"))("typescript");
    } catch {
      // The app has no TypeScript: nothing can be checked, so nothing is written early.
    }
    this.ts = ts;
  }

  /** Whether there is a parser to check with. */
  get available(): boolean {
    return this.ts !== null;
  }

  private kind(path: string) {
    const kinds = this.ts.ScriptKind;
    const ext = extname(path).toLowerCase();
    if (ext === ".tsx") return kinds.TSX;
    if (ext === ".ts" || ext === ".mts" || ext === ".cts") return kinds.TS;
    if (ext === ".jsx" || ext === ".js" || ext === ".mjs" || ext === ".cjs") return kinds.JSX;
    return null;
  }

  /** Whether this is a kind of file that can be checked. Others are never written early. */
  judges(path: string): boolean {
    return this.available && this.kind(path) !== null;
  }

  private compilerOptions() {
    if (this.options) return this.options;
    const ts = this.ts;
    const config = ts.findConfigFile(this.appDir, ts.sys.fileExists, "tsconfig.json") ?? ts.findConfigFile(this.appDir, ts.sys.fileExists, "jsconfig.json");
    let options = {};
    if (config) {
      const read = ts.readConfigFile(config, ts.sys.readFile);
      if (!read.error) options = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(config)).options;
    }
    this.options = options;
    return options;
  }

  private parse(path: string, text: string) {
    return this.ts.createSourceFile(path, text, this.ts.ScriptTarget.Latest, true, this.kind(path));
  }

  /** What is known of a text. Kept, so asking again costs nothing. */
  private facts(path: string, text: string): Facts {
    const key = `${path}\0${text}`;
    const had = this.known.get(key);
    if (had) {
      // Moved to the end: the ones asked for longest ago are the ones forgotten.
      this.known.delete(key);
      this.known.set(key, had);
      return had;
    }
    const found = this.look(path, text);
    this.known.set(key, found);
    if (this.known.size > REMEMBERED) this.known.delete(this.known.keys().next().value!);
    return found;
  }

  private look(path: string, text: string): Facts {
    const ts = this.ts;
    const source = this.parse(path, text);
    // A text that does not parse is not looked at further: the costly part is what follows.
    if (source.parseDiagnostics.length) return nothing(ts.flattenDiagnosticMessageText(source.parseDiagnostics[0].messageText, " "));
    // The file is looked at alone: nothing is read from disk, and no library is loaded.
    const host = {
      getSourceFile: (name: string) => (name === path ? source : undefined),
      getDefaultLibFileName: () => "lib.d.ts",
      writeFile: () => {},
      getCurrentDirectory: () => this.appDir,
      getCanonicalFileName: (name: string) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => "\n",
      fileExists: (name: string) => name === path,
      readFile: () => undefined,
    };
    const program = ts.createProgram([path], { noLib: true, noResolve: true, allowJs: true, checkJs: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.Latest, noEmit: true, types: [], skipLibCheck: true }, host);
    const found = nothing();
    // One walk over the file: where its names stand in for types, and the elements a page has one of.
    // A name that is only a type cannot break what is drawn, since types are taken out before the code runs.
    // So one that is not there is let through: `useRef<HTMLInputElement>` is the case met, as the file is
    // looked at without the browser's own types.
    // Two of an element a page has one of parse, and are an error when drawn: an old <head> kept beside the
    // new one being typed is the case met.
    // What stands below a `return` or a `throw`, in the same block, is never got to: it draws nothing, and a
    // name it uses is never asked for. A function there is the exception, since it can be called from above.
    const typeSpots = new Set<number>();
    const never: [number, number][] = [];
    const leaves = (statement: any) => ts.isReturnStatement(statement) || ts.isThrowStatement(statement);
    const walk = (node: any, inType: boolean, dead: boolean) => {
      const typed = inType || (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node);
      if (typed && ts.isIdentifier(node)) typeSpots.add(node.getStart(source));
      if (!dead && (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node))) {
        const name = node.tagName.getText(source);
        if (ONLY_ONE.has(name)) found.single.set(name, (found.single.get(name) ?? 0) + 1);
      }
      const unreached = new Set<any>();
      if (!dead && Array.isArray(node.statements)) {
        let left = false;
        for (const statement of node.statements) {
          if (left && !ts.isFunctionDeclaration(statement)) {
            unreached.add(statement);
            never.push([statement.getStart(source), statement.getEnd()]);
          } else if (leaves(statement)) left = true;
        }
      }
      ts.forEachChild(node, (child: any) => walk(child, typed, dead || unreached.has(child)));
    };
    walk(source, false, false);
    const reached = (at: number) => !never.some(([from, to]) => at >= from && at < to);
    for (const d of program.getSemanticDiagnostics(source)) {
      if (d.start === undefined) continue;
      if (MISSING_NAME.has(d.code)) {
        if (!typeSpots.has(d.start) && reached(d.start)) found.missing.add(text.slice(d.start, d.start + d.length));
      } else if (DECLARED_TWICE.has(d.code)) found.twice.add(text.slice(d.start, d.start + d.length));
      // Errors of grammar the checker reports ("a const must be given a value") have numbers below 2000.
      else if (d.code < 2000) found.grammar.set(d.code, ts.flattenDiagnosticMessageText(d.messageText, " "));
    }
    for (const s of source.statements) {
      if ((ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier)) found.imports.add(s.moduleSpecifier.text);
    }
    const { exports, byDefault, wants } = this.surface(source);
    found.exports = exports;
    found.byDefault = byDefault;
    found.wants = wants;
    return found;
  }

  /** What a file gives out, and what it takes from each file it imports. */
  private surface(source: any): { exports: Set<string>; byDefault: string | null; wants: Map<string, Set<string>> } {
    const ts = this.ts;
    const exports = new Set<string>();
    let byDefault: string | null = null;
    const wants = new Map<string, Set<string>>();
    const has = (node: any, kind: number) => node.modifiers?.some((m: any) => m.kind === kind) ?? false;
    const named = (name: any) => {
      if (ts.isIdentifier(name)) exports.add(name.text);
      else for (const part of name.elements) if (!ts.isOmittedExpression(part)) named(part.name);
    };
    for (const s of source.statements) {
      if (ts.isExportAssignment(s)) {
        if (s.isExportEquals) continue;
        exports.add("default");
        byDefault = ts.isIdentifier(s.expression) ? s.expression.text : "";
      } else if (ts.isExportDeclaration(s)) {
        if (!s.exportClause) exports.add("*");
        else if (ts.isNamedExports(s.exportClause)) {
          for (const e of s.exportClause.elements) {
            exports.add(e.name.text);
            if (e.name.text === "default") byDefault = (e.propertyName ?? e.name).text;
          }
        } else exports.add(s.exportClause.name.text);
      } else if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier)) {
        const names = wants.get(s.moduleSpecifier.text) ?? new Set<string>();
        const clause = s.importClause;
        if (clause && !clause.isTypeOnly) {
          if (clause.name) names.add("default");
          const bound = clause.namedBindings;
          if (bound && ts.isNamedImports(bound)) for (const e of bound.elements) if (!e.isTypeOnly) names.add((e.propertyName ?? e.name).text);
        }
        wants.set(s.moduleSpecifier.text, names);
      } else if (has(s, ts.SyntaxKind.ExportKeyword)) {
        if (has(s, ts.SyntaxKind.DefaultKeyword)) {
          exports.add("default");
          byDefault = s.name?.text ?? "";
        } else if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) named(d.name);
        else if (s.name) exports.add(s.name.text);
      }
    }
    return { exports, byDefault, wants };
  }

  /** The first of `names` that the app's own file behind `specifier` does not give out, as it stands on disk. Null: none, or not ours to judge. */
  private lacks(path: string, specifier: string, names: string[]): string | null {
    const ts = this.ts;
    const found = ts.resolveModuleName(specifier, path, this.compilerOptions(), ts.sys).resolvedModule;
    if (!found || found.isExternalLibraryImport || /\.d\.[cm]?ts$/.test(found.resolvedFileName) || this.kind(found.resolvedFileName) === null) return null;
    const text = ts.sys.readFile(found.resolvedFileName);
    if (text === undefined) return null;
    let known = this.gives.get(found.resolvedFileName);
    if (!known || known.text !== text) {
      known = { text, exports: this.surface(this.parse(found.resolvedFileName, text)).exports };
      this.gives.set(found.resolvedFileName, known);
    }
    if (known.exports.has("*")) return null;
    return names.find((name) => !known.exports.has(name)) ?? null;
  }

  private resolves(path: string, specifier: string): boolean {
    const ts = this.ts;
    if (ts.resolveModuleName(specifier, path, this.compilerOptions(), ts.sys).resolvedModule) return true;
    // Things TypeScript does not resolve but a bundler does: styles, pictures and the like.
    return specifier.startsWith(".") && existsSync(join(dirname(path), specifier));
  }

  /** Remembers the file as it was before anything was written early: what it already lacked is not held against it. `null` is "no such file". */
  remember(path: string, text: string | null) {
    if (!this.judges(path)) return;
    this.baseline.set(path, text === null ? nothing() : this.facts(path, text));
  }

  /** Whether `text` may be written to `path` now. */
  check(path: string, text: string): Verdict {
    if (!this.judges(path)) return { ok: false, why: "not a kind of file that can be checked" };
    const now = this.facts(path, text);
    if (now.broken) return { ok: false, why: `does not parse: ${now.broken}` };
    const base = this.baseline.get(path) ?? nothing();
    for (const [code, message] of now.grammar) {
      if (!base.grammar.has(code)) return { ok: false, why: `does not parse: ${message}` };
    }
    for (const name of now.missing) {
      if (!base.missing.has(name) && !GLOBALS.has(name)) return { ok: false, why: `uses "${name}", which is not there yet` };
    }
    for (const name of now.twice) {
      if (!base.twice.has(name)) return { ok: false, why: `declares "${name}" twice` };
    }
    for (const [name, times] of now.single) {
      if (times > 1 && times > (base.single.get(name) ?? 0)) return { ok: false, why: `would draw <${name}> twice` };
    }
    for (const specifier of now.imports) {
      if (!base.imports.has(specifier) && !this.resolves(path, specifier)) return { ok: false, why: `imports "${specifier}", which is not there yet` };
    }
    for (const name of base.exports) {
      // What another file gives out is passed on by its names: its default is never among them.
      if (!now.exports.has(name) && (name === "default" || !now.exports.has("*"))) return { ok: false, why: `no longer gives out "${name}"` };
    }
    if (base.byDefault !== null && now.byDefault !== base.byDefault) {
      const called = (name: string) => (name ? `"${name}"` : "something with no name");
      return { ok: false, why: `gives out by default ${called(now.byDefault!)} in place of ${called(base.byDefault)}` };
    }
    for (const [specifier, names] of now.wants) {
      const had = base.wants.get(specifier);
      const fresh = [...names].filter((name) => !had?.has(name));
      const lack = fresh.length ? this.lacks(path, specifier, fresh) : null;
      if (lack) return { ok: false, why: `takes "${lack}" from "${specifier}", which does not give it out yet` };
    }
    return { ok: true, why: "" };
  }
}
