import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardKeys } from "./keys";

type Handler = (event: Record<string, unknown>) => void;

/** As much of a window as the keys need: its listeners, to call by hand. */
function fakeWindow() {
  const handlers = new Map<string, Handler[]>();
  vi.stubGlobal("window", {
    addEventListener: (type: string, handler: Handler) => handlers.set(type, [...(handlers.get(type) ?? []), handler]),
  });
  return (type: string, event: Record<string, unknown>) => handlers.get(type)?.forEach((handler) => handler(event));
}

/** An element of the design: inside a field, or not. */
const inField = (field: boolean) => ({ closest: (selector: string) => (field && selector.includes("input") ? {} : null) });

const key = (name: string, field: boolean) => ({
  key: name,
  target: inField(field),
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  preventDefault: () => {},
});

afterEach(() => vi.unstubAllGlobals());

describe("Escape pressed inside the design", () => {
  it("in a text field of the design is not posted", () => {
    const fire = fakeWindow();
    const post = vi.fn();
    forwardKeys(post);
    fire("keydown", key("Escape", true));
    expect(post).not.toHaveBeenCalled();
  });

  it("elsewhere is posted as a shortcut", () => {
    const fire = fakeWindow();
    const post = vi.fn();
    forwardKeys(post);
    fire("keydown", key("Escape", false));
    expect(post).toHaveBeenCalledWith({ type: "shortcut", phase: "keydown", key: "Escape", repeat: false });
  });
});
