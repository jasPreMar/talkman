import { describe, expect, it } from "vitest";
import { createErrorWatch } from "./errors";

describe("whether a change broke the page", () => {
  it("is not blamed for something the page was showing before the change", () => {
    // A dev tool's own panel, there all along: a notice about the framework, an earlier warning.
    const watch = createErrorWatch();
    watch.mark("Security Insight Upgrade to a safe version.");
    expect(watch.check("Security Insight Upgrade to a safe version.")).toBeNull();
  });

  it("is blamed for an error that shows up after it", () => {
    const watch = createErrorWatch();
    watch.mark(null);
    expect(watch.check("Build Error: Expected '</', got 'div'")).toBe("Build Error: Expected '</', got 'div'");
  });

  it("is blamed when what the page shows turns into something else", () => {
    const watch = createErrorWatch();
    watch.mark("Security Insight Upgrade to a safe version.");
    expect(watch.check("Build Error: Module not found")).toBe("Build Error: Module not found");
  });

  it("is not blamed for an error the page throws all the time", () => {
    // A request that fails every few seconds, signed out or offline, with or without the change.
    const watch = createErrorWatch();
    watch.saw("Failed to fetch");
    watch.mark(null);
    watch.saw("Failed to fetch");
    expect(watch.check(null)).toBeNull();
  });

  it("is blamed for an error that was never seen before it", () => {
    const watch = createErrorWatch();
    watch.saw("Failed to fetch");
    watch.mark(null);
    watch.saw("Failed to fetch");
    watch.saw("Cannot read properties of undefined (reading 'map')");
    expect(watch.check(null)).toBe("Cannot read properties of undefined (reading 'map')");
  });

  it("starts afresh with each change", () => {
    const watch = createErrorWatch();
    watch.mark(null);
    watch.saw("x is not defined");
    expect(watch.check(null)).toBe("x is not defined");
    // That change was taken back. The next one is not blamed for it again.
    watch.mark(null);
    expect(watch.check(null)).toBeNull();
  });

  it("keeps a long error to a length worth sending", () => {
    const watch = createErrorWatch();
    watch.mark(null);
    expect(watch.check("e".repeat(5000))?.length).toBe(700);
  });
});

describe("a second attempt at a change that broke the page", () => {
  it("is blamed for the same error again", () => {
    const watch = createErrorWatch();
    watch.mark(null);
    watch.saw("x is not defined");
    expect(watch.check(null)).toBe("x is not defined");
    watch.mark(null);
    watch.saw("x is not defined");
    expect(watch.check(null)).toBe("x is not defined");
  });
});
