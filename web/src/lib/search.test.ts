import { describe, expect, it } from "vitest";
import { pickPath, searchPaths } from "./search";

const FILES = [
  "apps/cloud/app/accept-terms/layout.tsx",
  "apps/cloud/app/accept-terms/page.tsx",
  "apps/cloud/app/projects/[projectId]/logs/LogsTable.tsx",
  "apps/www/app/products/agent-builder/try/_components/GuidedTryAgentBuilder.tsx",
  "apps/www/app/products/agent-builder/try/_components/TryAgentBuilder.tsx",
  "apps/www/app/products/agent-builder/try/page.tsx",
  "packages/ui/src/Table.tsx",
];

describe("searchPaths", () => {
  it("gives everything, in its own order, until something is typed", () => {
    expect(searchPaths(FILES, "")).toEqual(FILES);
    expect(searchPaths(FILES, "   ")).toEqual(FILES);
  });

  it("finds a file by part of its name, whatever the capitals", () => {
    expect(searchPaths(FILES, "logstable")).toEqual(["apps/cloud/app/projects/[projectId]/logs/LogsTable.tsx"]);
  });

  it("puts the file named what was typed before ones that only contain it", () => {
    expect(searchPaths(FILES, "TryAgentBuilder")).toEqual([
      "apps/www/app/products/agent-builder/try/_components/TryAgentBuilder.tsx",
      "apps/www/app/products/agent-builder/try/_components/GuidedTryAgentBuilder.tsx",
    ]);
    // A name that starts with it comes before one that has it in the middle, and both before a folder.
    expect(searchPaths(FILES, "table")).toEqual([
      "packages/ui/src/Table.tsx",
      "apps/cloud/app/projects/[projectId]/logs/LogsTable.tsx",
    ]);
  });

  it("finds a file by its folders too", () => {
    expect(searchPaths(FILES, "accept-terms")).toEqual([
      "apps/cloud/app/accept-terms/layout.tsx",
      "apps/cloud/app/accept-terms/page.tsx",
    ]);
  });

  it("takes several words, each of which must be somewhere in the path", () => {
    expect(searchPaths(FILES, "www page")).toEqual(["apps/www/app/products/agent-builder/try/page.tsx"]);
    expect(searchPaths(FILES, "cloud page")).toEqual(["apps/cloud/app/accept-terms/page.tsx"]);
    expect(searchPaths(FILES, "cloud nothing")).toEqual([]);
  });

  it("works for branch names, which are paths as well", () => {
    const branches = ["main", "origin/try-builder/4-hero", "origin/try-builder/1-fix", "hero-redesign"];
    expect(searchPaths(branches, "hero")).toEqual(["hero-redesign", "origin/try-builder/4-hero"]);
    expect(searchPaths(branches, "try-builder 4")).toEqual(["origin/try-builder/4-hero"]);
  });
});

describe("the one file that was asked for by path or by name", () => {
  const files = ["app/page.jsx", "components/Button.jsx", "components/ButtonGroup.jsx", "components/PriceCard.jsx", "lib/button.css"];

  it("is the file at that path", () => {
    expect(pickPath(files, "components/Button.jsx")).toEqual({ path: "components/Button.jsx" });
  });

  it("is the only file whose name holds what was asked for", () => {
    expect(pickPath(files, "PriceCard")).toEqual({ path: "components/PriceCard.jsx" });
  });

  it("is the file named exactly that when others only contain it", () => {
    expect(pickPath(["components/ButtonGroup.jsx", "components/Button.jsx"], "Button")).toEqual({ path: "components/Button.jsx" });
  });

  it("is none of them when several fit as well, and they are given to choose from", () => {
    expect(pickPath(files, "button")).toEqual({ near: ["components/Button.jsx", "lib/button.css", "components/ButtonGroup.jsx"] });
  });

  it("is none when nothing fits", () => {
    expect(pickPath(files, "Sidebar")).toEqual({ near: [] });
  });
});
