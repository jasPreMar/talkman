// Turns the design's source text into evaluated React components.
import * as React from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as Lucide from "lucide-react";
import { transform } from "sucrase";

export type Compiled = {
  run: (
    require: (name: string) => unknown,
    module: { exports: Record<string, unknown> },
    exports: Record<string, unknown>,
    register: (type: unknown, name: string) => void,
  ) => void;
  /** Changes when hook usage changes, which forces components to remount. */
  signature: string;
};

export type Evaluated = {
  App: React.ComponentType;
  registry: [string, unknown][];
};

// An icon name the model invented must not break the design: fall back to a
// neutral square so the designer can simply ask for a different icon.
const lucide = new Proxy(Lucide as Record<string, unknown>, {
  get(target, prop) {
    if (typeof prop !== "string" || prop in target) return target[prop as string];
    if (/^[A-Z]/.test(prop)) {
      console.warn(`[pablo] unknown lucide icon "${prop}", using Square`);
      return target.Square;
    }
    return undefined;
  },
  has(target, prop) {
    return prop in target || (typeof prop === "string" && /^[A-Z]/.test(prop));
  },
});

const modules: Record<string, unknown> = {
  react: React,
  "react/jsx-runtime": JsxRuntime,
  "lucide-react": lucide,
};

function requireModule(name: string): unknown {
  if (name in modules) return modules[name];
  throw new Error(`Cannot import "${name}". Only "react" and "lucide-react" are available.`);
}

const DECLARATION =
  /^(?:export\s+default\s+|export\s+)?(?:async\s+)?(?:function\s+([A-Z][A-Za-z0-9_]*)|(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*=)/gm;

function topLevelComponentNames(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(DECLARATION)) names.add(match[1] ?? match[2]);
  return [...names];
}

/**
 * The order of hook calls in the file, plus the initial values of state hooks.
 * Components keep their state across an edit only while this stays the same,
 * which is what makes it safe to swap their code in place.
 */
function hookSignature(source: string): string {
  const parts: string[] = [];
  for (const match of source.matchAll(/\b(use[A-Z]\w*)\s*\(/g)) {
    const name = match[1];
    if (name === "useState" || name === "useReducer" || name === "useRef") {
      const rest = source.slice(match.index + match[0].length, match.index + match[0].length + 80);
      parts.push(`${name}(${rest.split(/[)\n]/)[0]})`);
    } else {
      parts.push(name);
    }
  }
  return parts.join("|");
}

/** Adds the offending source line to a compiler error such as "... (12:5)". */
function withSourceLine(error: unknown, source: string): Error {
  const err = error instanceof Error ? error : new Error(String(error));
  const where = /\((\d+):(\d+)\)/.exec(err.message);
  if (where) {
    const line = source.split("\n")[Number(where[1]) - 1];
    if (line !== undefined) err.message += `\n  line ${where[1]}: ${line.trim()}`;
  }
  return err;
}

export function compile(source: string): Compiled {
  let code: string;
  try {
    code = transform(source, {
      transforms: ["typescript", "jsx", "imports"],
      jsxRuntime: "automatic",
      production: true,
    }).code;
  } catch (error) {
    throw withSourceLine(error, source);
  }
  const tail = topLevelComponentNames(source)
    .map((name) => `try { __register(${name}, ${JSON.stringify(name)}); } catch (e) {}`)
    .join("\n");
  const run = new Function("require", "module", "exports", "__register", `${code}\n${tail}`);
  return { run: run as Compiled["run"], signature: hookSignature(source) };
}

export function evaluate(compiled: Compiled): Evaluated {
  const mod = { exports: {} as Record<string, unknown> };
  const registry: [string, unknown][] = [];
  compiled.run(requireModule, mod, mod.exports, (type, name) => registry.push([name, type]));
  const App = mod.exports.default;
  const isComponent = typeof App === "function" || (typeof App === "object" && App !== null);
  if (!isComponent) {
    throw new Error("The file must `export default` a React component.");
  }
  return { App: App as React.ComponentType, registry };
}
