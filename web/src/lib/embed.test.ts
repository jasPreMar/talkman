import { describe, expect, it, vi } from "vitest";
import { embedHost, saveStopped, takeStopped, topFile, type OpenMessage } from "./embed";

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

describe("topFile", () => {
  it("takes the outermost component written in the project", () => {
    // A router from a package wrote the screen's frame; the project's own App is the next one in.
    const owners = [{ name: "Router" }, { name: "App" }, { name: "Home" }];
    const defines = { Router: [], App: ["src/App.tsx"], Home: ["src/Home.tsx"] };
    expect(topFile(owners, ["src/App.tsx", "src/Home.tsx"], "/repo", defines)).toBe("src/App.tsx");
  });

  it("passes over a name that several files define", () => {
    const owners = [{ name: "Page" }, { name: "Home" }];
    const defines = { Page: ["src/a/Page.tsx", "src/b/Page.tsx"], Home: ["src/Home.tsx"] };
    expect(topFile(owners, [], "/repo", defines)).toBe("src/Home.tsx");
  });

  it("takes a component known by its file, inside the session", () => {
    const owners = [{ file: "/x/node_modules/lib/Shell.vue" }, { name: "App", file: "/repo/src/App.vue" }];
    expect(topFile(owners, ["src/App.vue"], "/repo")).toBe("src/App.vue");
  });

  it("is null when no component on the screen is written in the project", () => {
    expect(topFile([{ name: "Router" }, { file: "/x/node_modules/a.tsx" }], ["src/App.tsx"], "/repo", { Router: [] })).toBeNull();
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
