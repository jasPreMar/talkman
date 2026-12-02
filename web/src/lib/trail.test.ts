import { describe, expect, it } from "vitest";
import { back, dive, pick, readWhere, writeWhere } from "./trail";

describe("where this tab is, and how it got there", () => {
  const start = { session: "oslo", file: "src/Pricing.tsx", trail: [] as string[] };

  it("remembers the component a designer dived in from", () => {
    const next = dive(start, "src/PriceCard.tsx");
    expect(next).toEqual({ session: "oslo", file: "src/PriceCard.tsx", trail: ["src/Pricing.tsx"] });
  });

  it("goes back one step at a time after several in a row", () => {
    let where = dive(dive(start, "src/PriceCard.tsx"), "src/ui/button.tsx");
    expect(where.trail).toEqual(["src/Pricing.tsx", "src/PriceCard.tsx"]);
    where = back(where);
    expect(where).toEqual({ session: "oslo", file: "src/PriceCard.tsx", trail: ["src/Pricing.tsx"] });
    where = back(where);
    expect(where).toEqual(start);
    expect(back(where)).toEqual(start); // nowhere further back
  });

  it("starts afresh when a component is picked from the list, or left", () => {
    const deep = dive(start, "src/PriceCard.tsx");
    expect(pick(deep, "src/Hero.tsx")).toEqual({ session: "oslo", file: "src/Hero.tsx", trail: [] });
    expect(pick(deep, null)).toEqual({ session: "oslo", file: null, trail: [] });
  });

  it("is kept in the address, so a reload keeps the way back", () => {
    const where = dive(dive(start, "src/PriceCard.tsx"), "src/ui/button.tsx");
    const url = new URL("http://localhost:3000/?x=1");
    writeWhere(url, where);
    expect(readWhere(url.search)).toEqual(where);
    writeWhere(url, { session: null, file: "ignored", trail: ["ignored"] });
    expect(url.search).toBe("?x=1");
    expect(readWhere(url.search)).toEqual({ session: null, file: null, trail: [] });
  });
});
