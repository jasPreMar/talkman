import { describe, expect, it, vi } from "vitest";
import { embedHost, fileFromOwners, saveStopped, takeStopped, type OpenMessage } from "./embed";

describe("embedHost", () => {
  it("is null without window.pabloHost", () => {
    expect(embedHost({} as Window)).toBeNull();
  });

  it("wraps window.pabloHost", () => {
    let listener: ((m: unknown) => void) | null = null;
    const off = vi.fn();
    const raw = {
      ready: vi.fn(),
      done: vi.fn(),
      onOpen: vi.fn((cb: (m: unknown) => void) => {
        listener = cb;
        return off;
      }),
    };
    const host = embedHost({ pabloHost: raw } as unknown as Window)!;
    host.ready();
    host.done();
    expect(raw.ready).toHaveBeenCalledOnce();
    expect(raw.done).toHaveBeenCalledOnce();
    const opened: OpenMessage[] = [];
    const stop = host.onOpen((m) => opened.push(m));
    listener!({ address: "http://localhost:5173/a", size: { width: 390, height: 844 } });
    // Anything that is not an address to open is not passed on.
    listener!({ nothing: true });
    listener!({ address: 7 });
    expect(opened).toEqual([{ address: "http://localhost:5173/a", size: { width: 390, height: 844 } }]);
    stop();
    expect(off).toHaveBeenCalledOnce();
  });
});

describe("fileFromOwners", () => {
  it("takes the first owner inside the session", () => {
    const owners = [{ file: "/x/node_modules/a.tsx" }, { file: "/repo/src/Card.tsx" }];
    expect(fileFromOwners(owners, ["src/Card.tsx"], "/repo")).toBe("src/Card.tsx");
  });

  it("is null when none match", () => {
    expect(fileFromOwners([{ file: "/x/node_modules/a.tsx" }, {}], ["src/Card.tsx"], "/repo")).toBeNull();
  });

  it("finds an owner known only by name in the one file that defines it", () => {
    // A library's component defines nothing in the project: the next owner out is the one written here.
    const owners = [{ name: "Button" }, { name: "PricingCard" }];
    const defines = { Button: [], PricingCard: ["src/PricingCard.tsx"] };
    expect(fileFromOwners(owners, ["src/PricingCard.tsx"], "/repo", defines)).toBe("src/PricingCard.tsx");
  });

  it("is null when the nearest owner's name is defined in several files", () => {
    const owners = [{ name: "Page" }, { name: "RootLayout" }];
    const defines = { Page: ["app/page.tsx", "app/about/page.tsx"], RootLayout: ["app/layout.tsx"] };
    expect(fileFromOwners(owners, [], "/repo", defines)).toBeNull();
  });
});

describe("a change stopped by opening another screen", () => {
  it("takeStopped returns what saveStopped kept, once", () => {
    saveStopped("s1:app/page.tsx", "make the title bigger");
    expect(takeStopped("s1:app/other.tsx")).toBeNull();
    expect(takeStopped("s1:app/page.tsx")).toBe("make the title bigger");
    expect(takeStopped("s1:app/page.tsx")).toBeNull();
  });
});
