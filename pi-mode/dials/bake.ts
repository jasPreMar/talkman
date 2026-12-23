// Dials in one strict shape, checked and baked by reading the text, never by asking a model.
//
// The side agent may add one `const NAME = useDialKit("Title", { ... }, { id: "talkman:..." })` to a component,
// read each value as `NAME.key` or `NAME.folder.key`, import `useDialKit` from Talkman's mount file by the one
// line it is given for the file, and give the file "use client" as its first line. `check` says whether a file kept to that. `bake` puts the dialled values in
// place of the reads and takes the rest away again, so nothing of DialKit is left.
//
// The text is read by one small scanner that knows code, strings, a template's text and what is inside its
// `${}`, comments, regular expressions and JSX. What it cannot read surely it refuses: a refusal only means no
// panel, while a wrong guess would mean a broken file.

export type Value = number | string | boolean | { [key: string]: Value };
/** By panel id, then by path ("key" or "folder.key"). */
export type Values = Record<string, Record<string, Value>>;
/** A panel of dials: its id, the name its values are read by, the title DialKit shows, and its dials' paths. */
export type Dial = { id: string; name: string; title: string; paths: string[] };
/**
 * What check found. A refusal says why in a few words, and `where` says it in full, where there is more: what
 * was found and its line. `line` is the line of the dialled text where it gave up, when it gave up at one.
 */
export type Checked = { ok: true; dials: Dial[]; client: boolean } | { ok: false; why: string; where?: string; line?: number };
/** Where a reading gave up: the place in the text, what was found there, and whether it was the step's text. */
type Stop = { at?: number; cause?: string; inStep?: boolean };

/** One piece of code. JSX names, attributes and text are kept apart from code, so a read is never found in them. */
type Token = { t: "name" | "num" | "str" | "punct" | "regex" | "tmpl" | "jsx"; v: string; s: number; e: number };

const NAME_START = /[A-Za-z_$#\u0080-\uffff]/;
const NAME_PART = /[A-Za-z0-9_$\u0080-\uffff]/;
const JSX_NAME = /[A-Za-z0-9_$.:\-\u0080-\uffff]/;
/** Words after which an expression may start, so a `/` is a regular expression and a `<` an element. */
const BEFORE_EXPR = new Set(["return", "default", "yield", "case", "do", "else", "typeof", "void", "in", "of", "await", "throw", "new", "delete", "instanceof"]);
/** Words whose bracket is the head of a statement: what follows its `)` starts a statement. */
const HEADS = new Set(["if", "while", "for", "with"]);
const PUNCT = [">>>=", "...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??=", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**", "<<", ">>"];
/** What writes to the thing before it. */
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "&&=", "||=", "??=", "++", "--"]);
/** Imports that mark a file for the server, so it may not be made a client component. */
const SERVER_ONLY = new Set(["server-only", "next/headers"]);

type Frame = "brace" | "paren" | "bracket" | "tmpl" | "tmplExpr" | "jsxExpr" | "tag" | "children" | "closeTag";

/**
 * A template in the code: from its opening to past its closing backtick, whether it is tagged, and where each
 * `${}` holds its expression.
 */
type Template = { s: number; e: number; tagged: boolean; exprs: [number, number][] };

/**
 * The code of `text` as tokens, or null when the scanner cannot be sure what it is reading; then `stop`, when
 * given, says where and why. Each template is put in `templates` when given.
 */
function tokenize(text: string, templates?: Template[], stop?: Stop): Token[] | null {
  const out: Token[] = [];
  /** The templates open now, the innermost last. */
  const opened: Template[] = [];
  const stack: Frame[] = [];
  const n = text.length;
  let i = 0;
  /** What came last in code, to tell a division from a regular expression and a comparison from an element. */
  let prev: { t: Token["t"] | "start"; v: string } = { t: "start", v: "" };
  const emit = (t: Token["t"], s: number, e: number, v = text.slice(s, e)) => {
    out.push({ t, v, s, e });
    if (t !== "jsx") prev = { t, v };
  };
  /** For each `(` open now, whether it is the head of an `if`, `while`, `for` or `with`: a statement follows its `)`. */
  const heads: boolean[] = [];
  /** Whether the `)` that came last closed such a head. */
  let afterHead = false;
  /** Whether the `(` at hand opens the head of a statement: the word before it is the keyword, not a property's name. */
  const opensHead = () => {
    let k = out.length - 1;
    if (out[k]?.t === "name" && out[k].v === "await" && out[k - 1]?.t === "name" && out[k - 1].v === "for") k -= 1;
    const word = out[k];
    if (word?.t !== "name" || !HEADS.has(word.v) || prev.t !== "name") return false;
    return !(is(out[k - 1], ".") || is(out[k - 1], "?."));
  };
  /**
   * Whether an expression may start here. After `)` it is known from what the bracket was: `(a) / 2` divides,
   * while `if (a) /x/.test(s)` holds a regular expression, since a statement follows the head of an `if`.
   * After `]`, `++` or `--` a value has ended, so what follows divides or compares. After `}` it cannot be
   * known from what came before: a block or an object may have ended.
   */
  const exprMayStart = (): "yes" | "no" | "unsure" => {
    if (prev.t === "start") return "yes";
    if (prev.t === "name") return BEFORE_EXPR.has(prev.v) ? "yes" : "no";
    if (prev.t !== "punct") return "no";
    if (prev.v === ")") return afterHead ? "yes" : "no";
    if (prev.v === "]" || prev.v === "++" || prev.v === "--") return "no";
    return prev.v === "}" ? "unsure" : "yes";
  };
  /** Leaves JSX once the outermost element is closed: the element is a value. */
  const afterElement = () => {
    const top = stack[stack.length - 1];
    if (top !== "children") prev = { t: "jsx", v: "" };
  };
  /** Passes a quoted string starting at i; JSX attributes may run over lines. Gives its end, or -1. */
  const quoted = (lines: boolean) => {
    const q = text[i];
    let j = i + 1;
    while (j < n && text[j] !== q) {
      if (text[j] === "\\" && !lines) j += 1;
      else if (text[j] === "\n" && !lines) return -1;
      j += 1;
    }
    return j < n ? j + 1 : -1;
  };
  /** Reads an element's name after `<` or `</`. */
  const jsxName = () => {
    const s = i;
    while (i < n && JSX_NAME.test(text[i])) i += 1;
    if (i > s) out.push({ t: "jsx", v: text.slice(s, i), s, e: i });
  };
  const space = () => {
    while (i < n && /\s/.test(text[i])) i += 1;
  };
  /** Gives up at i, saying why. */
  const unsure = (cause: string, at = i): null => {
    if (stop) Object.assign(stop, { at, cause });
    return null;
  };

  while (i < n) {
    const top = stack[stack.length - 1];
    const c = text[i];

    if (top === "tmpl") {
      if (c === "\\") i += 2;
      else if (c === "`") {
        stack.pop();
        i += 1;
        prev = { t: "tmpl", v: "" };
        const done = opened.pop();
        if (done) templates?.push({ ...done, e: i });
      } else if (c === "$" && text[i + 1] === "{") {
        opened[opened.length - 1]?.exprs.push([i + 2, -1]);
        stack.push("tmplExpr");
        i += 2;
        prev = { t: "punct", v: "(" };
      } else i += 1;
      continue;
    }

    if (top === "children") {
      if (c === "{") {
        stack.push("jsxExpr");
        i += 1;
        prev = { t: "punct", v: "(" };
      } else if (c === "<") {
        i += 1;
        if (text[i] === "/") {
          i += 1;
          stack.push("closeTag");
        } else stack.push("tag");
        space();
        jsxName();
      } else i += 1;
      continue;
    }

    if (top === "tag" || top === "closeTag") {
      if (/\s/.test(c)) i += 1;
      else if (c === "/" && text[i + 1] === "/") {
        while (i < n && text[i] !== "\n") i += 1;
      } else if (c === "/" && text[i + 1] === "*") {
        const end = text.indexOf("*/", i + 2);
        if (end < 0) return unsure("a /* comment that is not closed");
        i = end + 2;
      }
      else if (c === ">") {
        stack.pop();
        i += 1;
        if (top === "tag") stack.push("children");
        else {
          if (stack.pop() !== "children") return unsure("a closing tag with no element open");
          afterElement();
        }
      } else if (top === "tag" && c === "/" && text[i + 1] === ">") {
        stack.pop();
        i += 2;
        afterElement();
      } else if (top === "tag" && c === "{") {
        stack.push("jsxExpr");
        i += 1;
        prev = { t: "punct", v: "(" };
      } else if (top === "tag" && (c === '"' || c === "'")) {
        const end = quoted(true);
        if (end < 0) return unsure("a quoted attribute that is not closed");
        out.push({ t: "jsx", v: text.slice(i, end), s: i, e: end });
        i = end;
      } else if (top === "tag" && c === "=") i += 1;
      else if (top === "tag" && JSX_NAME.test(c)) jsxName();
      // Right after a quoted value or a {} in a tag, more code means the value was joined to something.
      else if (/["'}]$/.test(text.slice(0, i).trimEnd())) return unsure("an attribute's value must be one string or one {expression}");
      else return unsure(`a ${c} inside an element's tag`);
      continue;
    }

    // Code.
    if (/\s/.test(c)) {
      i += 1;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") i += 1;
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) return unsure("a /* comment that is not closed");
      i = end + 2;
    } else if (c === '"' || c === "'") {
      const end = quoted(false);
      if (end < 0) return unsure("a string that is not closed on its line");
      emit("str", i, end, text.slice(i + 1, end - 1));
      i = end;
    } else if (c === "`") {
      // After a name or a closing bracket, a template is a tag's: `css\`...\``.
      opened.push({ s: i, e: -1, tagged: exprMayStart() !== "yes", exprs: [] });
      stack.push("tmpl");
      i += 1;
    } else if (c === "/" && exprMayStart() === "unsure" && text.slice(i + 1, (text.indexOf("\n", i) + 1 || n + 1) - 1).includes("/")) {
      // A regular expression ends on its own line, so with no other slash on the line this one divides.
      return unsure("a / that may start a regular expression or divide");
    } else if (c === "/" && exprMayStart() === "yes") {
      const s = i;
      let inClass = false;
      i += 1;
      for (;;) {
        if (i >= n || text[i] === "\n") return unsure("a regular expression that is not closed on its line", s);
        if (text[i] === "\\") i += 2;
        else if (text[i] === "[") (inClass = true), (i += 1);
        else if (text[i] === "]") (inClass = false), (i += 1);
        else if (text[i] === "/" && !inClass) break;
        else i += 1;
      }
      i += 1;
      while (i < n && /[a-z]/.test(text[i])) i += 1;
      emit("regex", s, i);
    } else if (c === "<" && prev.v === "}" && prev.t === "punct" && /[A-Za-z_$>]/.test(text[i + 1] ?? "")) {
      // After a brace an element and a comparison can both be read.
      return unsure("a < after } that may start an element or compare");
    } else if (c === "<" && exprMayStart() === "yes" && /[A-Za-z_$>]/.test(text[i + 1] ?? "")) {
      i += 1;
      if (text[i] === ">") {
        i += 1;
        stack.push("children");
      } else {
        stack.push("tag");
        jsxName();
      }
    } else if (c === "{") {
      stack.push("brace");
      emit("punct", i, i + 1);
      i += 1;
    } else if (c === "}") {
      const was = stack.pop();
      // A template's `${}` goes back to its text; a JSX `{}` is a value; only a brace of code is a token.
      if (was === "brace") emit("punct", i, i + 1);
      else if (was === "jsxExpr") (prev = { t: "punct", v: ")" }), (afterHead = false);
      else if (was !== "tmplExpr") return unsure("a } that closes nothing open");
      else {
        const expr = opened[opened.length - 1]?.exprs.at(-1);
        if (expr) expr[1] = i;
      }
      i += 1;
    } else if (c === "(" || c === "[") {
      stack.push(c === "(" ? "paren" : "bracket");
      if (c === "(") heads.push(opensHead());
      emit("punct", i, i + 1);
      i += 1;
    } else if (c === ")" || c === "]") {
      if (stack.pop() !== (c === ")" ? "paren" : "bracket")) return unsure(`a ${c} that closes nothing open`);
      if (c === ")") afterHead = heads.pop() ?? false;
      emit("punct", i, i + 1);
      i += 1;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(text[i + 1] ?? ""))) {
      const s = i;
      while (i < n && /[0-9A-Za-z_.]/.test(text[i])) {
        if ((text[i] === "e" || text[i] === "E") && (text[i + 1] === "+" || text[i + 1] === "-") && !/^0[xX]/.test(text.slice(s, i))) i += 1;
        i += 1;
      }
      emit("num", s, i);
    } else if (NAME_START.test(c)) {
      const s = i;
      i += 1;
      while (i < n && NAME_PART.test(text[i])) i += 1;
      emit("name", s, i);
    } else {
      const long = PUNCT.find((p) => text.startsWith(p, i) && !(p === "?." && /[0-9]/.test(text[i + 2] ?? "")));
      const p = long ?? c;
      if (!long && !"=+-*/%&|^!~?:;,.<>@".includes(c)) return unsure(`a ${c} it does not know`);
      // A `!` right after a value asserts it is not null, and a value is still what came last.
      const last = out[out.length - 1];
      const asserts = p === "!" && last?.e === i && (last.t === "name" || last.t === "num" || is(last, ")") || is(last, "]"));
      emit("punct", i, i + p.length);
      if (asserts) (prev = { t: "punct", v: ")" }), (afterHead = false);
      i += p.length;
    }
  }
  return stack.length ? unsure("a bracket, string or element left open at the end") : out;
}

/** A value written out in the config: what can be read without running anything. */
type Lit =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "bool"; v: boolean }
  | { k: "null" }
  | { k: "arr"; v: Lit[] }
  | { k: "obj"; v: [string, Lit][] };

const is = (tok: Token | undefined, v: string) => tok?.t === "punct" && tok.v === v;

/** Reads the value written out at token `i`. */
function literal(ts: Token[], i: number): { lit: Lit; next: number } | { why: string } {
  const tok = ts[i];
  const notWritten = { why: "a value in the panel's config is not written out" };
  if (!tok) return notWritten;
  if (tok.t === "num" && Number.isFinite(Number(tok.v))) return { lit: { k: "num", v: Number(tok.v) }, next: i + 1 };
  if (is(tok, "-") && ts[i + 1]?.t === "num" && Number.isFinite(Number(ts[i + 1].v))) return { lit: { k: "num", v: -Number(ts[i + 1].v) }, next: i + 2 };
  if (tok.t === "str") return { lit: { k: "str", v: tok.v }, next: i + 1 };
  if (tok.t === "name" && (tok.v === "true" || tok.v === "false")) return { lit: { k: "bool", v: tok.v === "true" }, next: i + 1 };
  if (tok.t === "name" && tok.v === "null") return { lit: { k: "null" }, next: i + 1 };
  if (is(tok, "[")) {
    const items: Lit[] = [];
    let j = i + 1;
    while (!is(ts[j], "]")) {
      const item = literal(ts, j);
      if ("why" in item) return item;
      items.push(item.lit);
      j = item.next;
      if (is(ts[j], ",")) j += 1;
      else if (!is(ts[j], "]")) return notWritten;
    }
    return { lit: { k: "arr", v: items }, next: j + 1 };
  }
  if (is(tok, "{")) {
    const entries: [string, Lit][] = [];
    let j = i + 1;
    while (!is(ts[j], "}")) {
      const key = ts[j];
      if (!key || !(key.t === "name" || key.t === "str" || key.t === "num") || !is(ts[j + 1], ":")) return notWritten;
      const item = literal(ts, j + 2);
      if ("why" in item) return item;
      entries.push([key.v, item.lit]);
      j = item.next;
      if (is(ts[j], ",")) j += 1;
      else if (!is(ts[j], "}")) return notWritten;
    }
    return { lit: { k: "obj", v: entries }, next: j + 1 };
  }
  return notWritten;
}

/** What a dial gives: a slider a number, a toggle a boolean, text, colour and select a string, a spring an object. */
type Kind = "number" | "boolean" | "string" | "spring";
/** A dial: its path, what it gives, and what its config says it starts at (null when that cannot be read). */
type Leaf = { path: string; kind: Kind; start: Value | null };

/** A literal as a value, or null when it holds something a value cannot (null, an array). */
function valueOf(lit: Lit): Value | null {
  if (lit.k === "num" || lit.k === "str" || lit.k === "bool") return lit.v;
  if (lit.k !== "obj") return null;
  const out: { [key: string]: Value } = {};
  for (const [key, item] of lit.v) {
    const value = valueOf(item);
    if (value === null) return null;
    out[key] = value;
  }
  return out;
}

/** The dials of a config, in its order, with folders opened; or why it is not in shape. */
function leaves(config: [string, Lit][], prefix: string): Leaf[] | string {
  const out: Leaf[] = [];
  for (const [key, lit] of config) {
    const path = prefix + key;
    if (lit.k === "num") out.push({ path, kind: "number", start: lit.v });
    else if (lit.k === "arr") {
      if (lit.v.length < 2 || lit.v.length > 4 || lit.v.some((item) => item.k !== "num")) return `the slider ${path} is not [value, min, max]`;
      out.push({ path, kind: "number", start: valueOf(lit.v[0]) });
    } else if (lit.k === "bool") out.push({ path, kind: "boolean", start: lit.v });
    else if (lit.k === "str") out.push({ path, kind: "string", start: lit.v });
    else if (lit.k === "obj") {
      const type = lit.v.find(([name]) => name === "type")?.[1];
      if (!type) {
        const inner = leaves(lit.v, `${path}.`);
        if (typeof inner === "string") return inner;
        out.push(...inner);
      } else if (type.k !== "str") return `the control ${path} has a type that is not written out`;
      else if (type.v === "action") return `${path} is an action control`;
      else if (type.v === "text" || type.v === "color" || type.v === "select") {
        const given = lit.v.find(([name]) => name === "default")?.[1];
        out.push({ path, kind: "string", start: given?.k === "str" ? given.v : null });
      } else if (type.v === "spring") out.push({ path, kind: "spring", start: valueOf(lit) });
      else return `${path} is a "${type.v}" control, which is not one of slider, toggle, text, colour, select, spring or folder`;
    } else return `${path} has no value`;
  }
  return out;
}

/** The index of the bracket that closes the one at `open`. */
function closing(ts: Token[], open: number): number {
  const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  const want = pairs[ts[open].v];
  let depth = 0;
  for (let j = open; j < ts.length; j += 1) {
    if (is(ts[j], ts[open].v)) depth += 1;
    else if (is(ts[j], want) && --depth === 0) return j;
  }
  return -1;
}

/** The index of the `{` of the block around token `at`, or -1 at the top of the file. */
function blockAround(ts: Token[], at: number): number {
  let depth = 0;
  for (let j = at - 1; j >= 0; j -= 1) {
    if (is(ts[j], "}")) depth += 1;
    else if (is(ts[j], "{") && depth-- === 0) return j;
  }
  return -1;
}


const word = (tok: Token | undefined, v: string) => tok?.t === "name" && tok.v === v;

/** A place in the dialled text to write over. */
type Edit = { s: number; e: number; text: string };
/** A read of a dial, and what is around it, so the value can be written where it lands as a valid expression. */
type Read = { id: string; leaf: Leaf; s: number; e: number; after: Token | undefined; before: Token | undefined };
/** A dial, with the block of its component (from its `{` to its `}` in the dialled text) for the last check. */
type Panel = { dial: Dial; leaves: Leaf[]; block: [number, number] };
type Shape = { panels: Panel[]; reads: Read[]; cuts: Edit[]; client: boolean; templates: Template[] };

/** One name in an import's braces: where it is in the tokens, and whether it is renamed or only a type. */
type Spec = { start: number; end: number; imported: string; local: string; typed: boolean };
type Import = { at: number; end: number; module: string; typeOnly: boolean; defaultAt: number; close: number; specs: Spec[] };

/** Every import statement that can be read surely. One that cannot is left out, and its names are not imports. */
function imports(ts: Token[]): Import[] {
  const out: Import[] = [];
  for (let k = 0; k < ts.length; k += 1) {
    if (!word(ts[k], "import") || is(ts[k - 1], ".") || is(ts[k + 1], "(") || is(ts[k + 1], ".")) continue;
    let j = k + 1;
    let typeOnly = false;
    if (word(ts[j], "type") && !is(ts[j + 1], ",") && !word(ts[j + 1], "from")) (typeOnly = true), (j += 1);
    let defaultAt = -1;
    if (ts[j]?.t === "name" && (is(ts[j + 1], ",") || word(ts[j + 1], "from"))) {
      defaultAt = j;
      j += is(ts[j + 1], ",") ? 2 : 1;
    }
    let close = -1;
    const specs: Spec[] = [];
    if (is(ts[j], "*")) {
      if (!word(ts[j + 1], "as") || ts[j + 2]?.t !== "name") continue;
      j += 3;
    } else if (is(ts[j], "{")) {
      close = closing(ts, j);
      if (close < 0) continue;
      let m = j + 1;
      let broken = false;
      while (m < close) {
        const start = m;
        let typed = false;
        if (word(ts[m], "type") && (ts[m + 1]?.t === "name" || ts[m + 1]?.t === "str") && !word(ts[m + 1], "as")) (typed = true), (m += 1);
        const name = ts[m];
        if (!name || (name.t !== "name" && name.t !== "str")) {
          broken = true;
          break;
        }
        let local = name.v;
        if (word(ts[m + 1], "as") && ts[m + 2]?.t === "name") (local = ts[m + 2].v), (m += 2);
        specs.push({ start, end: m, imported: name.v, local, typed });
        m += 1;
        if (is(ts[m], ",")) m += 1;
        else if (m !== close) {
          broken = true;
          break;
        }
      }
      if (broken) continue;
      j = close + 1;
    } else if (defaultAt < 0) continue;
    if (!word(ts[j], "from") || ts[j + 1]?.t !== "str") continue;
    const end = is(ts[j + 2], ";") ? j + 2 : j + 1;
    out.push({ at: k, end, module: ts[j + 1].v, typeOnly, defaultAt, close, specs });
  }
  return out;
}

const fromDialkit = (imp: Import) => imp.module === "dialkit" || imp.module.startsWith("dialkit/");
/** A relative path to Talkman's mount file, by its name, with or without its ending. */
const toMount = (module: string) => module.startsWith(".") && /(^|\/)talkman-dials(\.[cm]?[jt]sx?)?$/.test(module);
/**
 * Where Talkman's useDialKit may come from. With `from`, only from there: the import the side agent was given
 * for the file. Without, from the mount by any path, or from DialKit itself, as a session before the mount had
 * its own hook wrote it: a file already up is read so, to be baked whatever it was.
 */
const sourceOf = (from: string | undefined) => (imp: Import) => (from === undefined ? fromDialkit(imp) || toMount(imp.module) : imp.module === from);

/** The calls `useDialKit(...)` in code, as the index of the name and of the parenthesis that closes the call. */
function callsOf(ts: Token[]): { k: number; close: number }[] {
  const out: { k: number; close: number }[] = [];
  for (let k = 0; k < ts.length; k += 1) {
    if (word(ts[k], "useDialKit") && is(ts[k + 1], "(") && !is(ts[k - 1], ".") && !is(ts[k - 1], "?.")) out.push({ k, close: closing(ts, k + 1) });
  }
  return out;
}

/** The first statement, when it is the "use client" directive: the tokens from its string to its end. */
function directive(ts: Token[], text: string): [number, number] | null {
  const first = ts[0];
  if (first?.t !== "str" || first.v !== "use client") return null;
  if (is(ts[1], ";")) return [0, 1];
  if (!ts[1] || text.slice(first.e, ts[1].s).includes("\n")) return [0, 0];
  return null;
}

/**
 * Reads the dialled file against the strict shape. The cuts are what baking takes away whatever the values.
 * A refusal puts in `stop` where in the dialled text it gave up, and the cause when that is not the refusal.
 */
function shape(plain: string, dialled: string, stop: Stop = {}, from?: string): Shape | string {
  const templates: Template[] = [];
  // A file that cannot be read says where reading stopped even in the few words: what was found is in `stop`.
  const ts = tokenize(dialled, templates, stop);
  if (!ts) return `the file could not be read surely at line ${lineAt(dialled, stop.at ?? 0)}`;
  const pts = tokenize(plain, undefined, stop);
  if (!pts) {
    stop.inStep = true;
    return `the step's file could not be read surely at line ${lineAt(plain, stop.at ?? 0)} of it`;
  }
  /** Gives up at a token, or at no one place. */
  const no = (why: string, tok?: Token) => {
    stop.at = tok?.s;
    return why;
  };
  const panels: Panel[] = [];
  const reads: Read[] = [];
  const cuts: Edit[] = [];
  const ids = new Set<string>();

  const names = (tokens: Token[], v: string) => tokens.filter((tok) => word(tok, v)).length;
  if (names(ts, "useDialKitController") > names(pts, "useDialKitController")) return no("useDialKitController was used", ts.find((tok) => word(tok, "useDialKitController")));

  // The import of useDialKit, and that every other useDialKit in the code is a call.
  const ours = sourceOf(from);
  const named = (imp: Import) => imp.specs.some((spec) => spec.imported === "useDialKit" || spec.local === "useDialKit");
  // Talkman's useDialKit and DialKit's own cannot both be in one file under the one name.
  if (from !== undefined && imports(pts).some((imp) => fromDialkit(imp) && named(imp))) return no("the file already uses DialKit's own useDialKit");
  const dialImports = imports(ts).filter(named);
  const specAt = new Map<number, { imp: Import; spec: Spec }>();
  for (const imp of dialImports) for (const spec of imp.specs) if (spec.imported === "useDialKit" || spec.local === "useDialKit") specAt.set(spec.end, { imp, spec });
  const calls = callsOf(ts);
  const callAt = new Set(calls.map((call) => call.k));
  for (let k = 0; k < ts.length; k += 1) {
    if (!word(ts[k], "useDialKit") || callAt.has(k)) continue;
    const named = [...specAt.values()].some(({ spec }) => k >= spec.start && k <= spec.end);
    if (!named) return no("useDialKit is used other than as useDialKit(...)", ts[k]);
  }
  const own = [...specAt.values()];
  const where = from === undefined ? "Talkman's file" : `"${from}"`;
  if (own.length !== 1) return own.length ? no("useDialKit is imported more than once", ts[own[1].imp.at]) : no(`useDialKit is not imported from ${where}`, ts[calls[0]?.k ?? -1]);
  const [{ imp, spec }] = own;
  if (!ours(imp)) return no(`useDialKit is imported from "${imp.module}", not from ${where}`, ts[imp.at]);
  if (spec.imported !== "useDialKit" || spec.local !== "useDialKit" || spec.typed || imp.typeOnly) return no(`useDialKit is not imported from ${where} under its own name`, ts[imp.at]);

  // The calls written by hand are the ones the step's file already had, read as code.
  const handwritten = new Map<string, number>();
  for (const call of callsOf(pts)) {
    const text = plain.slice(pts[call.k].s, pts[call.close].e);
    handwritten.set(text, (handwritten.get(text) ?? 0) + 1);
  }
  const added: typeof calls = [];
  for (const call of calls) {
    const text = dialled.slice(ts[call.k].s, ts[call.close].e);
    const left = handwritten.get(text) ?? 0;
    if (left > 0) handwritten.set(text, left - 1);
    else added.push(call);
  }
  if (!added.length) return no("no useDialKit with a talkman: id was added");

  for (const { k, close } of added) {
    if (is(ts[k - 2], "}") || is(ts[k - 2], "]")) return no("the values of useDialKit are destructured", ts[k]);
    const nameTok = ts[k - 2];
    if (!is(ts[k - 1], "=") || nameTok?.t !== "name" || !word(ts[k - 3], "const")) return no("useDialKit is not kept as const NAME = useDialKit(...)", ts[k]);
    const name = nameTok.v;

    // The statement stands on lines of its own, and nothing after it carries on from it.
    const last = is(ts[close + 1], ";") ? close + 1 : close;
    const cut = wholeLines(dialled, ts[k - 3].s, ts[last].e);
    if (cut.s === ts[k - 3].s && cut.e === ts[last].e) return no("the useDialKit statement shares its line with other code", ts[k]);
    if (last === close && /^\s*[([`+\-*/%,.!?<>=&|^]/.test(dialled.slice(ts[close].e))) return no("the useDialKit statement runs on into the next line", ts[close]);

    // The arguments: a title, the config, and options holding only the id.
    const title = ts[k + 2];
    if (title?.t !== "str" || !is(ts[k + 3], ",")) return no("the title of useDialKit is not written out", ts[k]);
    const config = literal(ts, k + 4);
    if ("why" in config) return no(config.why, ts[k]);
    if (config.lit.k !== "obj") return no("the config of useDialKit is not an object", ts[k]);
    let j = config.next;
    let options: [string, Lit][] = [];
    if (is(ts[j], ",") && !is(ts[j + 1], ")")) {
      const read = literal(ts, j + 1);
      if ("why" in read) return no(read.why, ts[k]);
      if (read.lit.k !== "obj") return no("the options of useDialKit are not an object", ts[k]);
      options = read.lit.v;
      j = read.next;
    }
    if (is(ts[j], ",")) j += 1;
    if (j !== close) return no("useDialKit is given more than a title, a config and an id", ts[k]);
    const idLit = options.find(([key]) => key === "id")?.[1];
    if (!idLit) return no(`useDialKit("${title.v}") has no id`, ts[k]);
    if (idLit.k !== "str") return no(`the id of useDialKit("${title.v}") is not written out`, ts[k]);
    if (!idLit.v.startsWith("talkman:")) return no(`the id "${idLit.v}" does not start with talkman:`, ts[k]);
    if (options.length > 1) return no(`useDialKit("${title.v}") has options other than its id`, ts[k]);
    const id = idLit.v;
    if (ids.has(id)) return no(`the id "${id}" is used twice`, ts[k]);
    ids.add(id);
    const dials = leaves(config.lit.v, "");
    if (typeof dials === "string") return no(dials, ts[k]);

    // The component: the block the call stands in. No other call may be in it, or around it.
    const open = blockAround(ts, k - 3);
    if (open < 0) return no(`useDialKit("${title.v}") is not inside a component`, ts[k]);
    const end = closing(ts, open);
    for (const other of calls) {
      if (other.k === k) continue;
      const around = blockAround(ts, other.k);
      const aroundEnd = around < 0 ? -1 : closing(ts, around);
      if ((other.k > open && other.k < end) || (k > around && k < aroundEnd)) return no("there are two useDialKit calls in one component", ts[other.k]);
    }

    // Each use of the name must be a read of one of its dials, as a value.
    const folders = new Set(dials.flatMap((leaf) => leaf.path.split(".").slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join("."))));
    for (let r = open + 1; r < end; r += 1) {
      const tok = ts[r];
      if (r === k - 2 || !word(tok, name) || is(ts[r - 1], ".") || is(ts[r - 1], "?.")) continue;
      let m = r;
      const path: string[] = [];
      let leaf: Leaf | undefined;
      while (!leaf && is(ts[m + 1], ".") && ts[m + 2]?.t === "name") {
        path.push(ts[m + 2].v);
        m += 2;
        const joined = path.join(".");
        leaf = dials.find((one) => one.path === joined);
        if (!leaf && !folders.has(joined)) return no(`${name}.${joined} is not one of the panel's dials`, tok);
      }
      if (!path.length) return no(`${name} is used whole, not as ${name}.key`, tok);
      if (!leaf) return no(`${name}.${path.join(".")} is a folder, not a dial`, tok);
      if (word(ts[r - 1], "typeof")) return no(`${name}.${leaf.path} is read with typeof, which may be a type`, tok);
      if ((ts[m + 1]?.t === "punct" && ASSIGN.has(ts[m + 1].v)) || is(ts[r - 1], "++") || is(ts[r - 1], "--")) return no(`${name}.${leaf.path} is written to`, tok);
      reads.push({ id, leaf, s: tok.s, e: ts[m].e, after: ts[m + 1], before: ts[r - 1] });
    }

    cuts.push(cut);
    panels.push({ dial: { id, name, title: title.v, paths: dials.map((leaf) => leaf.path) }, leaves: dials, block: [ts[open].s, ts[end].e] });
  }

  // The import goes when no call is left to use it; only useDialKit is taken out of it.
  if (calls.length === added.length) {
    const at = imp.specs.indexOf(spec);
    if (imp.specs.length === 1 && imp.defaultAt >= 0) cuts.push({ s: ts[imp.defaultAt].e, e: ts[imp.close].e, text: "" });
    else if (imp.specs.length === 1) cuts.push(wholeLines(dialled, ts[imp.at].s, ts[imp.end].e));
    else if (at < imp.specs.length - 1) cuts.push({ s: ts[spec.start].s, e: ts[imp.specs[at + 1].start].s, text: "" });
    else cuts.push({ s: ts[imp.specs[at - 1].end].e, e: ts[spec.end].e, text: "" });
  }

  // "use client" may be added only as the first statement, and only to a file the server does not need.
  const said = (tokens: Token[]) => tokens.filter((tok) => tok.t === "str" && tok.v === "use client").length;
  const saidMore = said(ts) - said(pts);
  const first = directive(ts, dialled);
  const client = saidMore > 0;
  if (client) {
    const saying = ts.filter((tok) => tok.t === "str" && tok.v === "use client").at(-1);
    if (saidMore > 1 || !first || directive(pts, plain)) return no(`"use client" was added somewhere other than the first statement`, saying);
    const server = ts.find((tok, k) => tok.t === "str" && SERVER_ONLY.has(tok.v) && (word(ts[k - 1], "from") || word(ts[k - 1], "import")));
    if (server) return no(`"use client" was added to a file that imports ${server.v}`, server);
    if (asyncDefault(ts)) return no(`"use client" was added to a file whose default export is async`, saying);
    const serverSaid = ts.find((tok) => tok.t === "str" && tok.v === "use server");
    if (serverSaid) return no(`"use client" was added to a file that says "use server"`, serverSaid);
    cuts.push(wholeLines(dialled, ts[first[0]].s, ts[first[1]].e));
  }

  return { panels, reads, cuts, client, templates };
}

/** Whether the default export is an async function. */
function asyncDefault(ts: Token[]): boolean {
  for (let k = 0; k < ts.length; k += 1) {
    if (!word(ts[k], "export") || !word(ts[k + 1], "default")) continue;
    if (word(ts[k + 2], "async")) return true;
    const named = ts[k + 2];
    if (named?.t === "name" && ts.some((_, j) => word(ts[j], "async") && word(ts[j + 1], "function") && word(ts[j + 2], named.v))) return true;
  }
  return false;
}

/**
 * A span to take away, widened to its whole lines (with their CRLF or LF) when nothing else stands on them.
 * A byte order mark at the start of the file stays.
 */
function wholeLines(text: string, s: number, e: number): Edit {
  let lineStart = text.lastIndexOf("\n", s - 1) + 1;
  const lineEnd = text.indexOf("\n", e);
  const after = text.slice(e, lineEnd < 0 ? text.length : lineEnd);
  if (!/^[ \t﻿]*$/.test(text.slice(lineStart, s)) || !/^[ \t\r]*$/.test(after)) return { s, e, text: "" };
  if (text[lineStart] === "﻿") lineStart += 1;
  return { s: lineStart, e: lineEnd < 0 ? text.length : lineEnd + 1, text: "" };
}

/** Whether a value is what its dial gives. */
function fits(kind: Kind, value: unknown): value is Value {
  if (kind === "number") return typeof value === "number" && Number.isFinite(value);
  if (kind === "boolean") return typeof value === "boolean";
  if (kind === "string") return typeof value === "string";
  return plainObject(value);
}

function plainObject(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((item) => (typeof item === "number" && Number.isFinite(item)) || typeof item === "string" || typeof item === "boolean" || plainObject(item));
}

/** A value as code: JSON, with plain keys left unquoted. */
function written(value: Value): string {
  if (typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value);
  if (!entries.length) return "{}";
  return `{ ${entries.map(([key, item]) => `${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key)}: ${written(item)}`).join(", ")} }`;
}

/** Where an object written out is surely a value; anywhere else it could open a block, so it is put in parentheses. */
const surelyValue = (before: Token | undefined) =>
  before?.t === "jsx" || (before?.t === "punct" && ["(", "[", ",", "=", "?"].includes(before.v)) || word(before, "return");

/**
 * The last check on a baked file: it must read, hold no dialled call, call useDialKit only with an import
 * for it, and use no removed panel's name inside that panel's component.
 */
function clean(out: string, panels: Panel[], edits: Edit[]): boolean {
  const ts = tokenize(out);
  if (!ts) return false;
  const calls = callsOf(ts);
  if (calls.some(({ k, close }) => ts.slice(k, close).some((tok) => tok.t === "str" && tok.v.startsWith("talkman:")))) return false;
  const imported = imports(ts).some((imp) => (fromDialkit(imp) || toMount(imp.module)) && imp.specs.some((spec) => spec.local === "useDialKit" && !spec.typed));
  if (!imported && ts.some((tok) => word(tok, "useDialKit"))) return false;
  const moved = (pos: number) => pos + edits.filter((edit) => edit.e <= pos).reduce((sum, edit) => sum + edit.text.length - (edit.e - edit.s), 0);
  for (const { dial, block } of panels) {
    const [from, to] = [moved(block[0]), moved(block[1])];
    if (ts.some((tok, k) => tok.s >= from && tok.e <= to && word(tok, dial.name) && !is(ts[k - 1], ".") && !is(ts[k - 1], "?."))) return false;
  }
  return true;
}

/** The line of the place `at` in `text`, counted from 1. */
function lineAt(text: string, at: number): number {
  return text.slice(0, at).split("\n").length;
}

/**
 * Whether a file the side agent dialled keeps to the strict shape. `from` is where its useDialKit must be
 * imported from: the line it was given for the file. Without it, a file already up is read as `bake` reads it.
 */
export function check(plain: string, dialled: string, from?: string): Checked {
  try {
    const stop: Stop = {};
    const got = shape(plain, dialled, stop, from);
    if (typeof got === "string") {
      // Reading stopped: its line is in the reason already, and what was found is added. Otherwise the line is.
      const line = stop.at === undefined || stop.inStep ? undefined : lineAt(dialled, stop.at);
      const where = stop.cause ? `${got}: ${stop.cause}` : line === undefined ? undefined : `${got}, line ${line}`;
      return { ok: false, why: got, ...(where ? { where } : {}), ...(line === undefined ? {} : { line }) };
    }
    return { ok: true, dials: got.panels.map((panel) => panel.dial), client: got.client };
  } catch (error) {
    return { ok: false, why: `the file could not be read surely (${(error as Error).message})` };
  }
}

/**
 * The file as it is now, `dialled`, with Talkman's dials taken out and each read written as its value. `plain`
 * is the step's text, used only to tell Talkman's calls from ones written by hand: a change made beside the
 * dials is kept. A dial with no value told is written as its config starts it. Null when a value is of the
 * wrong kind, a start cannot be read, or the file is not in shape.
 */
export function bake(plain: string, dialled: string, values: Values): string | null {
  try {
    const got = shape(plain, dialled);
    if (typeof got === "string") return null;
    const chosen = new Map<string, Value>();
    for (const { dial, leaves: own } of got.panels) {
      const given = values[dial.id] ?? {};
      for (const leaf of own) {
        const value = Object.hasOwn(given, leaf.path) ? given[leaf.path] : leaf.start;
        if (value === null || !fits(leaf.kind, value)) return null;
        chosen.set(`${dial.id}\n${leaf.path}`, value);
      }
    }
    const edits: Edit[] = [...got.cuts];
    for (const read of got.reads) {
      const value = chosen.get(`${read.id}\n${read.leaf.path}`)!;
      let text = written(value);
      // Written where the read stood, a value must stay one expression: `-5 ** 2`, `20.toFixed()` and an object
      // at the start of a statement would not.
      const negative = typeof value === "number" && value < 0;
      const member = is(read.after, ".") || is(read.after, "?.") || is(read.after, "**");
      if (typeof value === "number" ? negative || member : typeof value === "object" && !surelyValue(read.before)) text = `(${text})`;
      edits.push({ s: read.s, e: read.e, text });
    }
    folds(dialled, got.templates, got.reads, chosen, edits);
    edits.sort((a, b) => a.s - b.s);
    let out = "";
    let at = 0;
    for (const edit of edits) {
      if (edit.s < at) return null;
      out += dialled.slice(at, edit.s) + edit.text;
      at = edit.e;
    }
    out += dialled.slice(at);
    // What was cut from the very top of a file that did not start with a blank line leaves none there.
    if (edits[0]?.s === 0 && !/^\r?\n/.test(dialled)) out = out.replace(/^\r?\n/, "");
    return clean(out, got.panels, edits) ? out : null;
  } catch {
    return null;
  }
}

/**
 * A template whose every `${}` holds only a read the bake writes as a number or a string, and whose text has
 * no line break, is written as an ordinary double-quoted string: `${12}px ${18}px` becomes "12px 18px". The
 * edits of its reads give way to one edit of the whole template. A tagged template is left.
 */
function folds(dialled: string, templates: Template[], reads: Read[], chosen: Map<string, Value>, edits: Edit[]): void {
  for (const template of templates) {
    if (template.tagged || !template.exprs.length || template.exprs.some(([, e]) => e < 0)) continue;
    const parts: (string | null)[] = [];
    const inner: Read[] = [];
    let at = template.s + 1;
    let fits = true;
    for (const [s, e] of template.exprs) {
      const read = reads.find((one) => one.s >= s && one.e <= e && !dialled.slice(s, one.s).trim() && !dialled.slice(one.e, e).trim());
      const value = read ? chosen.get(`${read.id}\n${read.leaf.path}`) : undefined;
      if (!read || (typeof value !== "number" && typeof value !== "string")) {
        fits = false;
        break;
      }
      parts.push(text(dialled.slice(at, s - 2)), JSON.stringify(value).replace(/^"|"$/g, ""));
      inner.push(read);
      at = e + 1;
    }
    const tail = dialled.slice(at, template.e - 1);
    if (!fits || parts.some((part, k) => k % 2 === 0 && part === null) || text(tail) === null) continue;
    for (const read of inner) edits.splice(edits.findIndex((edit) => edit.s === read.s && edit.e === read.e), 1);
    edits.push({ s: template.s, e: template.e, text: `"${parts.join("")}${text(tail)}"` });
  }

  /** A template's text as the text of a double-quoted string, or null when it has a line break. */
  function text(raw: string): string | null {
    if (/[\r\n\u2028\u2029]/.test(raw)) return null;
    let out = "";
    for (let k = 0; k < raw.length; k++) {
      const c = raw[k];
      if (c === "\\") {
        const next = raw[k + 1] ?? "";
        out += next === "`" || next === "$" || next === "{" ? next : `\\${next}`;
        k += 1;
      } else out += c === '"' ? '\\"' : c;
    }
    return out;
  }
}

/**
 * Values a page tells, read for these panels. A panel may be named with or without `talkman:`, and its values
 * given with folder paths flat ("shadow.blur") or as nested objects; nested ones are laid flat down to each
 * dial's own path, so a spring stays whole. What is not a panel or a dial here is left out.
 */
export function heard(told: unknown, dials: Dial[]): Values {
  const out: Values = {};
  if (!told || typeof told !== "object") return out;
  for (const [key, given] of Object.entries(told as Record<string, unknown>)) {
    const id = key.startsWith("talkman:") ? key : `talkman:${key}`;
    const dial = dials.find((one) => one.id === id);
    if (!dial || !given || typeof given !== "object" || Array.isArray(given)) continue;
    const paths = new Set(dial.paths);
    const flat: Record<string, Value> = {};
    const lay = (value: unknown, path: string) => {
      if (paths.has(path)) flat[path] = value as Value;
      else if (value && typeof value === "object" && !Array.isArray(value)) for (const [name, inner] of Object.entries(value)) lay(inner, path ? `${path}.${name}` : name);
    };
    lay(given, "");
    out[id] = { ...out[id], ...flat };
  }
  return out;
}

/** The most pairs of lines compared to find which lines a bake kept; past it only the ends that agree are used. */
const MOST_COMPARED = 4_000_000;

/**
 * Where line `n` (counted from 1) of `before` is in `after`, the same file once its dials were taken out. A
 * line kept is where it went; a line changed in place, such as one whose reads became values, is as far past
 * the kept line above it as it was; a line taken out stands for the next line kept.
 */
export function lineIn(before: string, after: string, n: number): number {
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  const i = Math.min(Math.max(n - 1, 0), a.length - 1);
  // Lines that agree at the start and at the end, then the longest run of kept lines between them.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const pairs: [number, number][] = [];
  for (let k = 0; k < head; k++) pairs.push([k, k]);
  const am = a.length - head - tail;
  const bm = b.length - head - tail;
  if (am > 0 && bm > 0 && am * bm <= MOST_COMPARED) {
    const longest = Array.from({ length: am + 1 }, () => new Uint32Array(bm + 1));
    for (let x = am - 1; x >= 0; x--) {
      for (let y = bm - 1; y >= 0; y--) {
        longest[x][y] = a[head + x] === b[head + y] ? longest[x + 1][y + 1] + 1 : Math.max(longest[x + 1][y], longest[x][y + 1]);
      }
    }
    for (let x = 0, y = 0; x < am && y < bm; ) {
      if (a[head + x] === b[head + y]) pairs.push([head + x++, head + y++]);
      else if (longest[x + 1][y] >= longest[x][y + 1]) x++;
      else y++;
    }
  }
  for (let k = tail; k > 0; k--) pairs.push([a.length - k, b.length - k]);
  let above: [number, number] = [-1, -1];
  let below: [number, number] = [a.length, b.length];
  for (const pair of pairs) {
    if (pair[0] === i) return pair[1] + 1;
    if (pair[0] < i) above = pair;
    else {
      below = pair;
      break;
    }
  }
  // Between two kept lines: a line changed in place is the one most like it there, in order; a line taken out
  // stands for the next line that is there.
  let from = above[1] + 1;
  for (let x = above[0] + 1; x < below[0]; x++) {
    for (let y = from; y < below[1]; y++) {
      if (!alike(a[x], b[y])) continue;
      if (x === i) return y + 1;
      from = y + 1;
      break;
    }
    if (x === i) break;
  }
  return Math.min(from, below[1], b.length - 1) + 1;
}

/** Whether a line could be another changed in place: what they share at both ends is most of the shorter. */
function alike(one: string, other: string): boolean {
  const most = Math.min(one.length, other.length);
  let start = 0;
  while (start < most && one[start] === other[start]) start++;
  let end = 0;
  while (end < most - start && one[one.length - 1 - end] === other[other.length - 1 - end]) end++;
  return (start + end) * 2 >= most && start + end > 0;
}
