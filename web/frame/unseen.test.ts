import { describe, expect, it } from "vitest";
import { handlersOf, idleRules } from "./unseen";

describe("what an element does, which is not drawn", () => {
  it("gives each handler React has on it a mark that stays the same while the code does", () => {
    const save = () => "saved";
    const element = { __reactProps$abc: { onClick: save, className: "x", children: "Go" }, __reactFiber$abc: {} };
    const first = handlersOf(element);
    expect(Object.keys(first)).toEqual(["onClick"]);
    expect(handlersOf({ __reactProps$xyz: { onClick: save } })).toEqual(first);
  });

  it("gives another mark when the handler does something else", () => {
    const was = handlersOf({ __reactProps$a: { onClick: () => "saved" } });
    const is = handlersOf({ __reactProps$a: { onClick: () => "sent" } });
    expect(is.onClick).not.toBe(was.onClick);
  });

  it("is empty for an element that does nothing, or that React does not know", () => {
    expect(handlersOf({ __reactProps$a: { className: "x" } })).toEqual({});
    expect(handlersOf({})).toEqual({});
  });
});

/** Style rules as the browser gives them, as far as they are read. */
const rule = (selectorText: string, declarations: string, cssRules: unknown[] = []) => ({
  selectorText,
  cssText: `${selectorText} { ${declarations} }`,
  style: { length: declarations ? 1 : 0 },
  cssRules,
});
const media = (mediaText: string, cssRules: unknown[]) => ({ media: { mediaText }, cssRules, cssText: `@media ${mediaText}` });
const declarations = (text: string) => ({ cssText: text, style: { length: 1 } });
const sheet = (...cssRules: unknown[]) => ({ cssRules });

describe("styles that apply to nothing as the page stands", () => {
  const onPage = new Set([".card", ".btn"]);
  const applies = (selector: string) => onPage.has(selector);
  const wide = (text: string) => text !== "(min-width: 2000px)";

  it("are the ones for another state: a hover, a focus, something that is not there now", () => {
    const rules = idleRules([sheet(rule(".card", "color: red"), rule(".btn:hover", "color: blue"))], applies, wide);
    expect(Object.keys(rules)).toEqual([".btn:hover"]);
  });

  it("are the ones for a window of another size", () => {
    const rules = idleRules([sheet(media("(min-width: 2000px)", [rule(".card", "padding: 40px")]))], applies, wide);
    expect(Object.keys(rules)).toEqual(["@(min-width: 2000px) .card"]);
  });

  it("are found where one rule is written inside another, as Tailwind writes a hover", () => {
    const hover = rule("&:hover", "", [media("(hover: hover)", [declarations("background-color: black")])]);
    const rules = idleRules([sheet(rule(".btn", "", [hover]))], applies, wide);
    expect(Object.keys(rules)).toEqual([".btn:hover"]);
  });

  it("change their mark when what the rule sets changes", () => {
    const was = idleRules([sheet(rule(".btn:hover", "color: blue"))], applies, wide);
    const is = idleRules([sheet(rule(".btn:hover", "color: green"))], applies, wide);
    expect(is[".btn:hover"]).not.toBe(was[".btn:hover"]);
  });

  it("pass over a sheet that may not be read", () => {
    const closed = {
      get cssRules(): unknown[] {
        throw new Error("SecurityError");
      },
    };
    expect(idleRules([closed, sheet(rule(".btn:hover", "color: blue"))], applies, wide)).toHaveProperty([".btn:hover"]);
  });
});
