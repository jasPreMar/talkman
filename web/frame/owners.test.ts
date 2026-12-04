import { describe, expect, it } from "vitest";
import { topWriters } from "./owners";

/** A component on the page, as React keeps it in a development build: its type, and who wrote it. */
const component = (name: string, writer: object | null = null) => ({ tag: 0, type: { displayName: name }, _debugOwner: writer });
/** An element written by a component. `inside` is what it sits in on the page, which need not be who wrote it. */
const element = (writer: object | null, inside: object | null = null) =>
  ({ __reactFiber$t: { type: "div", _debugOwner: writer, return: inside } }) as unknown as Element;
const names = (owners: { name?: string }[]) => owners.map((owner) => owner.name);

describe("the components that wrote a screen", () => {
  it("puts first the component the whole screen is written from", () => {
    const app = component("App");
    const home = component("Home", app);
    const card = component("Card", home);
    const sidebar = component("Sidebar", app);
    const screen = [element(card), element(sidebar), element(home)];
    expect(names(topWriters(screen))[0]).toBe("App");
    expect(names(topWriters(screen))).toEqual(expect.arrayContaining(["App", "Home", "Card", "Sidebar"]));
  });

  it("leaves out a component that only holds the screen and wrote none of it", () => {
    // A provider around the app is what the app sits inside, but the app was written where the page starts.
    const providers = component("Providers");
    const app = component("App");
    const holder = { tag: 0, type: { displayName: "Providers" }, return: null };
    expect(names(topWriters([element(app, holder), element(app, holder)]))).toEqual(["App"]);
    expect(names(topWriters([element(app, providers)]))).not.toContain("Providers");
  });

  it("puts first, of two written where the page starts, the one that wrote more", () => {
    const banner = component("Banner");
    const app = component("App");
    expect(names(topWriters([element(banner), element(app), element(app)]))[0]).toBe("App");
  });

  it("finds the top of a screen written many components deep", () => {
    let writer = component("App");
    for (let depth = 1; depth <= 12; depth++) writer = component(`Level${depth}`, writer);
    expect(names(topWriters([element(writer)]))[0]).toBe("App");
  });

  it("is empty for a page no framework says anything about", () => {
    expect(topWriters([{} as Element])).toEqual([]);
  });
});
