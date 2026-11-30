// Turns the design's source text into evaluated React components.
import * as React from "react";
import * as JsxRuntime from "react/jsx-runtime";
import * as Lucide from "lucide-react";
import { transform } from "sucrase";

export type Compiled = {
  run: (
    scope: Record<string, unknown>,
    require: (name: string) => unknown,
    module: { exports: Record<string, unknown> },
    exports: Record<string, unknown>,
    register: (type: unknown, name: string) => void,
  ) => void;
  /** Changes when hook usage changes, which forces components to remount. */
  signature: string;
  /** The source, line by line, for saying where a rendered element was written. */
  lines: string[];
};

/** Rendered elements carry the source line they were written on, so pointing at one finds its code. */
export const SOURCE_LINE = "data-pablo-line";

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

// Some icons share a name with a browser global (Image, Map, History, Lock...).
// Written as `<Image />` without an import, the name resolves to the global.
// Swap those back to the icon the design meant.
const shadowedIcons = new Map<unknown, unknown>();
for (const [name, icon] of Object.entries(Lucide)) {
  if (/^[A-Z]/.test(name) && name in globalThis) {
    shadowedIcons.set((globalThis as Record<string, unknown>)[name], icon);
  }
}

type JsxFactory = (type: unknown, ...rest: unknown[]) => unknown;
const withIcons =
  (factory: JsxFactory): JsxFactory =>
  (type, ...rest) =>
    factory(shadowedIcons.get(type) ?? type, ...rest);

const jsxRuntime = {
  ...JsxRuntime,
  jsx: withIcons(JsxRuntime.jsx as JsxFactory),
  jsxs: withIcons(JsxRuntime.jsxs as JsxFactory),
};

// Icons pass unknown props on to their <svg>, so they can carry a source line too.
const iconTypes = new Set<unknown>(Object.values(Lucide));

/**
 * The compiler says which line each element was written on. Elements that end
 * up in the DOM (tags and icons) keep it as an attribute. The design's own
 * components never see it.
 */
function jsxDEV(
  type: unknown,
  props: Record<string, unknown>,
  key: unknown,
  isStatic: boolean,
  source?: { lineNumber?: number },
) {
  const resolved = shadowedIcons.get(type) ?? type;
  const line = source?.lineNumber;
  const rendered = typeof resolved === "string" || iconTypes.has(resolved);
  const marked = line && rendered ? { ...props, [SOURCE_LINE]: line } : props;
  return ((isStatic ? JsxRuntime.jsxs : JsxRuntime.jsx) as JsxFactory)(resolved, marked, key);
}

/**
 * For `<a {...props} key={k}>` the compiler calls createElement instead, with
 * the line in a `__source` prop. Same treatment, and the bookkeeping props
 * must not reach the DOM.
 */
function createElement(type: unknown, config: Record<string, unknown> | null, ...children: unknown[]) {
  const create = React.createElement as (...args: unknown[]) => unknown;
  if (!config || !("__source" in config || "__self" in config)) return create(type, config, ...children);
  const props = { ...config };
  const line = (props.__source as { lineNumber?: number } | undefined)?.lineNumber;
  delete props.__source;
  delete props.__self;
  const resolved = shadowedIcons.get(type) ?? type;
  if (line && (typeof resolved === "string" || iconTypes.has(resolved))) props[SOURCE_LINE] = line;
  return create(resolved, props, ...children);
}

const reactForDesigns = new Proxy(React, {
  get: (target, key) => (key === "createElement" ? createElement : Reflect.get(target, key)),
});

const modules: Record<string, unknown> = {
  react: reactForDesigns,
  "react/jsx-runtime": jsxRuntime,
  "react/jsx-dev-runtime": { jsxDEV, Fragment: JsxRuntime.Fragment },
  "lucide-react": lucide,
};

// Designs do not need import lines: React and every icon are already in scope.
// Names the file declares or imports itself still win, as do browser globals.
const reactExports = React as unknown as Record<string, unknown>;
const lucideExports = Lucide as Record<string, unknown>;

function ambient(name: string): unknown {
  if (name === "React") return React;
  if (name in globalThis) return undefined;
  if (name in reactExports && (/^use[A-Z]/.test(name) || /^[A-Za-z]+$/.test(name))) {
    return reactExports[name];
  }
  if (/^[A-Z]/.test(name) && name in lucideExports) return lucideExports[name];
  return undefined;
}

const ambientScope = new Proxy(Object.create(null) as Record<string, unknown>, {
  has: (_target, key) => typeof key === "string" && ambient(key) !== undefined,
  get: (_target, key) => (typeof key === "string" ? ambient(key) : undefined),
});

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
      // The development transform passes each element's source line to jsxDEV above.
      production: false,
    }).code;
  } catch (error) {
    throw withSourceLine(error, source);
  }
  const tail = topLevelComponentNames(source)
    .map((name) => `try { __register(${name}, ${JSON.stringify(name)}); } catch (e) {}`)
    .join("\n");
  // The design's code is strict; the `with` around it only supplies the ambient names.
  const body = `with (__scope) { (function () { ${code}\n${tail}\n}).call(undefined); }`;
  const run = new Function("__scope", "require", "module", "exports", "__register", body);
  return { run: run as Compiled["run"], signature: hookSignature(source), lines: source.split("\n") };
}

export function evaluate(compiled: Compiled): Evaluated {
  const mod = { exports: {} as Record<string, unknown> };
  const registry: [string, unknown][] = [];
  compiled.run(ambientScope, requireModule, mod, mod.exports, (type, name) => registry.push([name, type]));
  const App = mod.exports.default;
  const isComponent = typeof App === "function" || (typeof App === "object" && App !== null);
  if (!isComponent) {
    throw new Error("The file must `export default` a React component.");
  }
  return { App: App as React.ComponentType, registry };
}
