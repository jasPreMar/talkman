// A forgiving scanner for JavaScript and TypeScript with JSX. It does not judge code. It only keeps track of
// what is open (brackets, elements, expressions inside elements), so that code still being written can be
// cut at a sensible place and closed. Whatever is made from it is checked by a real parser afterwards
// (gate.ts), so a mistake here costs one early write and never the file.
//
// What is open is kept as a linked list, so remembering it at a place costs nothing.

/**
 * One thing that is open, and where it was opened. Only an element or a tag has a name. A brace is a
 * "brace" when it opens a block and an "object" when it opens an object written out: half of a block is
 * fewer statements, but half of an object is not the object. A "cond" is an either-or (`a ? b : c`) whose
 * second half is not typed yet. A parenthesis is a `call` when it takes what a call is handed, and not when
 * it only groups. An "fn" is a function written with an arrow and given to a call (`list.map((x) => ...)`),
 * from its arrow to the comma or the parenthesis that ends it: what stands in it is the function's own,
 * and not something the call is handed.
 */
export type Frame = { t: "brace" | "object" | "paren" | "bracket" | "jsxExpr" | "el" | "tag" | "tmpl" | "tmplExpr" | "cond" | "fn"; name?: string; call?: boolean; at: number };
/** Everything open at a place, the innermost first. */
export type Stack = { frame: Frame; below: Stack; depth: number } | null;
/** The unfinished token a place is inside of, or null. */
export type Lex = "string" | "comment" | "tag" | "closeTag" | "lt" | null;
/**
 * A place where the text could be cut and closed, with what is open there. Its kind says what came just
 * before it: text among an element's children ("text"), an element's opening tag ("opened"), a whole element
 * ("jsx"), a whole expression among children ("expr"), an opening brace or bracket ("open"), a closing brace
 * ("closed"), a comma or semicolon ("sep"), or the end of code ("end").
 */
export type Cut = { pos: number; stack: Stack; kind: "text" | "opened" | "jsx" | "expr" | "open" | "closed" | "sep" | "end" };
export type Scanned = {
  /** The places to cut, in the order of the text. */
  cuts: Cut[];
  /** What was open at a place that was asked for in `marks`. */
  at: (pos: number) => { stack: Stack; lex: Lex } | undefined;
  end: { stack: Stack; lex: Lex };
  /** A closer that matched nothing was seen: the scanner lost track. */
  broken: boolean;
};

const push = (stack: Stack, frame: Frame): Stack => ({ frame, below: stack, depth: (stack?.depth ?? 0) + 1 });

/** What is open, the outermost first. */
export function frames(stack: Stack): Frame[] {
  const out: Frame[] = [];
  for (let s = stack; s; s = s.below) out.push(s.frame);
  return out.reverse();
}

const WORD = /[A-Za-z0-9_$]/;
const NAME_START = /[A-Za-z_$]/;
const NAME = /[A-Za-z0-9_$.:-]/;
/** Words after which an expression (so an element, or a pattern) may start. */
const BEFORE_EXPR = new Set(["return", "default", "yield", "case", "do", "else", "typeof", "void", "in", "of", "await", "throw", "new", "delete"]);
/** Of those, the ones a block follows and never a value. */
const BEFORE_BLOCK = new Set(["do", "else"]);
/** Words after which a parenthesis groups, or holds what a statement asks for, and is no call. */
const BEFORE_GROUP = new Set([...BEFORE_EXPR, "if", "for", "while", "switch", "catch", "with", "function", "async", "instanceof", "extends", "as", "satisfies"]);

/**
 * Scans `text` from its start. `marks` is a sorted list of places whose open things are to be remembered.
 * `from` is where places to cut start being kept: those before it are of no use to the one who asks.
 */
export function scan(text: string, { marks = [], from = 0 }: { marks?: number[]; from?: number } = {}): Scanned {
  let stack: Stack = null;
  let i = 0;
  const n = text.length;
  const cuts: Cut[] = [];
  const marked = new Map<number, { stack: Stack; lex: Lex }>();
  let nextMark = 0;
  let broken = false;
  /** The last character that was not space or comment ("=>" for an arrow), and the last word, in code. */
  let prevSig = "";
  let prevWord = "";
  /** The unfinished token the scanner is inside of, while it is inside one, and where that began. */
  let lex: Lex = null;
  let lexStart = -1;

  const top = () => stack?.frame;
  const mode = () => {
    const t = top()?.t;
    return t === "el" ? "children" : t === "tag" ? "tag" : t === "tmpl" ? "tmpl" : "js";
  };
  const cut = (pos: number, kind: Cut["kind"]) => {
    if (pos < from) return;
    const last = cuts[cuts.length - 1];
    if (last && last.pos === pos) return;
    cuts.push({ pos, stack, kind });
  };
  const mark = (upTo: number) => {
    while (nextMark < marks.length && marks[nextMark] <= upTo) {
      marked.set(marks[nextMark], { stack, lex: lex && lexStart < marks[nextMark] ? lex : null });
      nextMark += 1;
    }
  };
  const pop = (type: Frame["t"]) => {
    if (stack && stack.frame.t === type) stack = stack.below;
    else broken = true;
  };
  const exprMayStart = () => {
    if (prevSig === "" || prevSig === "=>") return true;
    if (WORD.test(prevSig)) return BEFORE_EXPR.has(prevWord);
    return "(,=?:&|!{}[;>+-*%~^".includes(prevSig);
  };
  /** Whether a brace here, in code, opens an object written out: it stands where a value is expected. */
  const objectStarts = () => {
    // Where a statement starts, after a parenthesis or after an arrow, it opens a block.
    if (prevSig === "" || prevSig === "=>" || prevSig === ")" || prevSig === ";" || prevSig === "}") return false;
    if (prevSig === "{") return top()?.t === "jsxExpr" || top()?.t === "tmplExpr";
    if (WORD.test(prevSig)) return BEFORE_EXPR.has(prevWord) && !BEFORE_BLOCK.has(prevWord);
    return "(,=?:&|![+-*%~^<>".includes(prevSig);
  };
  /**
   * An either-or left open cannot go on past a closer, a comma or a semicolon: it was none, and is dropped.
   * A function given to a call ends at the same places.
   */
  const endOpen = () => {
    while (stack && (stack.frame.t === "cond" || stack.frame.t === "fn")) stack = stack.below;
  };
  /** Passes over a quoted string that starts at i. Gives false when it does not end. */
  const string = (escapes: boolean) => {
    const quote = text[i];
    lex = "string";
    lexStart = i;
    let j = i + 1;
    while (j < n) {
      const c = text[j];
      if (escapes && c === "\\") {
        j += 2;
        continue;
      }
      if (c === quote) {
        mark(j);
        i = j + 1;
        lex = null;
        return true;
      }
      if (escapes && c === "\n") break;
      j += 1;
    }
    mark(n);
    i = n;
    return false;
  };
  /** Reads the name of an opening tag that starts at i, and opens it. Gives false when the name may not be whole yet. */
  const openTag = () => {
    let j = i + 1;
    while (j < n && NAME.test(text[j])) j += 1;
    if (j >= n && text[i + 1] !== ">") {
      lex = "tag";
      lexStart = i;
      return false;
    }
    stack = push(stack, { t: "tag", name: text.slice(i + 1, j), at: i });
    i = j;
    return true;
  };

  while (i < n) {
    mark(i);
    const c = text[i];
    const m = mode();

    if (m === "children") {
      // Just before anything that is not text is a place to cut: the text so far stays when what follows is not ready.
      if (c === "{" || c === "<") cut(i, "text");
      if (c === "{") {
        stack = push(stack, { t: "jsxExpr", at: i });
        prevSig = "{";
        prevWord = "";
        i += 1;
        continue;
      }
      if (c === "<") {
        const d = text[i + 1];
        if (d === undefined) {
          lex = "lt";
          lexStart = i;
          break;
        }
        if (d === "/") {
          const close = text.indexOf(">", i + 2);
          if (close < 0) {
            lex = "closeTag";
            lexStart = i;
            break;
          }
          if (top()?.name !== text.slice(i + 2, close).trim()) broken = true;
          stack = stack!.below;
          i = close + 1;
          prevSig = ">";
          prevWord = "";
          cut(i, "jsx");
          continue;
        }
        if (NAME_START.test(d) || d === ">") {
          if (!openTag()) break;
          continue;
        }
        // A "<" by itself in text is not JSX, but the scan goes on.
        i += 1;
        continue;
      }
      // Text.
      i += 1;
      continue;
    }

    if (m === "tag") {
      if (c === ">") {
        const tag = stack!.frame;
        stack = push(stack!.below, { t: "el", name: tag.name, at: tag.at });
        i += 1;
        cut(i, "opened");
        continue;
      }
      if (c === "/" && text[i + 1] === ">") {
        stack = stack!.below;
        i += 2;
        prevSig = ">";
        prevWord = "";
        cut(i, "jsx");
        continue;
      }
      if (c === '"' || c === "'") {
        if (!string(false)) break;
        continue;
      }
      if (c === "{") {
        stack = push(stack, { t: "jsxExpr", at: i });
        prevSig = "{";
        prevWord = "";
        i += 1;
        continue;
      }
      i += 1;
      continue;
    }

    if (m === "tmpl") {
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === "`") {
        stack = stack!.below;
        prevSig = "`";
        prevWord = "";
        i += 1;
        continue;
      }
      if (c === "$" && text[i + 1] === "{") {
        stack = push(stack, { t: "tmplExpr", at: i });
        prevSig = "{";
        prevWord = "";
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }

    // Code.
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      const end = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      lex = "comment";
      lexStart = i;
      if (end < 0) {
        mark(n);
        i = n;
        break;
      }
      mark(line ? end : end + 1);
      i = line ? end : end + 2;
      lex = null;
      continue;
    }
    if (c === '"' || c === "'") {
      if (!string(true)) break;
      prevSig = '"';
      prevWord = "";
      continue;
    }
    if (c === "`") {
      stack = push(stack, { t: "tmpl", at: i });
      i += 1;
      continue;
    }
    if (c === "/" && exprMayStart()) {
      // A pattern: to the next slash on this line that is not escaped and not inside a class.
      let j = i + 1;
      let inClass = false;
      let ok = false;
      while (j < n && text[j] !== "\n") {
        if (text[j] === "\\") j += 1;
        else if (text[j] === "[") inClass = true;
        else if (text[j] === "]") inClass = false;
        else if (text[j] === "/" && !inClass) {
          ok = true;
          break;
        }
        j += 1;
      }
      if (!ok && j >= n) {
        lex = "string";
        lexStart = i;
        mark(n);
        i = n;
        break;
      }
      i = ok ? j + 1 : i + 1;
      prevSig = "/";
      prevWord = "";
      continue;
    }
    if (c === "<" && exprMayStart()) {
      const d = text[i + 1];
      if (d === undefined) {
        lex = "lt";
        lexStart = i;
        break;
      }
      if (NAME_START.test(d) || d === ">") {
        if (!openTag()) break;
        continue;
      }
    }
    if (c === "{" || c === "[") {
      stack = push(stack, { t: c === "[" ? "bracket" : objectStarts() ? "object" : "brace", at: i });
      prevSig = c;
      prevWord = "";
      i += 1;
      cut(i, "open");
      continue;
    }
    if (c === "(") {
      // After a name, or after something that closed, it takes what a call is handed.
      const call = (WORD.test(prevSig) && !BEFORE_GROUP.has(prevWord)) || prevSig === ")" || prevSig === "]";
      stack = push(stack, call ? { t: "paren", call, at: i } : { t: "paren", at: i });
      prevSig = c;
      prevWord = "";
      i += 1;
      continue;
    }
    if (c === "}") {
      endOpen();
      const t = top()?.t;
      if (t === "jsxExpr" || t === "tmplExpr" || t === "brace" || t === "object") stack = stack!.below;
      else broken = true;
      prevSig = c;
      prevWord = "";
      i += 1;
      // Back among an element's children, in a tag, in a template, or after a block.
      cut(i, t === "jsxExpr" ? "expr" : "closed");
      continue;
    }
    if (c === ")" || c === "]") {
      endOpen();
      pop(c === ")" ? "paren" : "bracket");
      prevSig = c;
      prevWord = "";
      i += 1;
      continue;
    }
    if (c === "," || c === ";") {
      endOpen();
      prevSig = c;
      prevWord = "";
      i += 1;
      cut(i, "sep");
      continue;
    }
    if (WORD.test(c)) {
      let j = i + 1;
      while (j < n && WORD.test(text[j])) j += 1;
      prevWord = text.slice(i, j);
      prevSig = text[j - 1];
      i = j;
      continue;
    }
    if (c === "?") {
      const d = text[i + 1];
      // `?.` asks for something that may not be there, and `??` gives something in its place: neither
      // begins an either-or. (`?:`, which says a thing may be left out, begins one that its own colon ends.)
      if (d === "?" || (d === "." && !/[0-9]/.test(text[i + 2] ?? ""))) {
        prevSig = d;
        prevWord = "";
        i += 2;
        continue;
      }
      stack = push(stack, { t: "cond", at: i });
    } else if (c === ":" && top()?.t === "cond") stack = stack!.below;
    const arrow = c === ">" && prevSig === "=" && text[i - 1] === "=";
    // An arrow straight inside a call's parenthesis: a function is being given to the call.
    if (arrow && top()?.call) stack = push(stack, { t: "fn", at: i - 1 });
    prevSig = arrow ? "=>" : c;
    prevWord = "";
    i += 1;
  }
  mark(n);
  // The end itself is a place to cut when nothing is half written there.
  if (!lex && mode() !== "tag" && mode() !== "tmpl") cut(n, mode() === "children" ? "text" : "end");
  return { cuts, at: (pos) => marked.get(pos), end: { stack, lex }, broken };
}

/** What closes one open thing, or null when it cannot simply be closed. */
export function closer(frame: Frame): string | null {
  switch (frame.t) {
    case "el":
      return `</${frame.name}>`;
    case "jsxExpr":
    case "brace":
    case "object":
      return "}";
    case "cond":
      return " : null";
    case "fn":
      return "";
    case "paren":
      return ")";
    case "bracket":
      return "]";
    default:
      return null;
  }
}

/** Two open things are the same kind of thing. */
export const same = (a: Frame, b: Frame): boolean => a === b || (a.t === b.t && (a.name ?? "") === (b.name ?? ""));

/**
 * What must be written to get from what is open in `have` to what is open in `want`, when `want` is what
 * `have` started from. Null when it is not, or when something open cannot simply be closed.
 */
export function closersTo(have: Stack, want: Stack): string | null {
  const h = frames(have);
  const w = frames(want);
  if (w.length > h.length) return null;
  for (let k = 0; k < w.length; k++) if (!same(h[k], w[k])) return null;
  let out = "";
  for (let k = h.length - 1; k >= w.length; k--) {
    const c = closer(h[k]);
    if (c === null) return null;
    out += c;
  }
  return out;
}
