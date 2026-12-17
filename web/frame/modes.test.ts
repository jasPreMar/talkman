import { describe, expect, it } from "vitest";
import { MODES, withoutModes } from "./modes";

/** As much of an element as the modes need. */
function page(attributes: Record<string, string>) {
  const set = new Map(Object.entries(attributes));
  return {
    set,
    hasAttribute: (name: string) => set.has(name),
    getAttribute: (name: string) => set.get(name) ?? null,
    setAttribute: (name: string, value: string) => void set.set(name, value),
    removeAttribute: (name: string) => void set.delete(name),
  };
}

describe("reading the design without Talkman's own modes on it", () => {
  it("takes the modes off while the page is read, and puts them back as they were", () => {
    const root = page({ [MODES.selecting]: "", [MODES.idle]: "yes", class: "dark" });
    const during = withoutModes(root, () => [...root.set.keys()]);
    expect(during).toEqual(["class"]);
    expect(Object.fromEntries(root.set)).toEqual({ class: "dark", [MODES.selecting]: "", [MODES.idle]: "yes" });
  });

  it("puts them back when the reading throws", () => {
    const root = page({ [MODES.talking]: "" });
    expect(() =>
      withoutModes(root, () => {
        throw new Error("no");
      }),
    ).toThrow("no");
    expect(root.set.has(MODES.talking)).toBe(true);
  });

  it("touches nothing when no mode is on", () => {
    const root = page({ class: "dark" });
    let touched = 0;
    root.removeAttribute = () => void touched++;
    root.setAttribute = () => void touched++;
    expect(withoutModes(root, () => 7)).toBe(7);
    expect(touched).toBe(0);
  });
});
