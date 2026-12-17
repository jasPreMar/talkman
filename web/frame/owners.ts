// Which components write an element.
//
// On a page Talkman did not build, an element is known by how it looks. A
// framework's development build also remembers which component made it,
// which says whether the file being worked on writes that element or only uses
// the component that does. The list goes outward: the component the element
// is written in, then the one that uses that component, and so on. Each framework remembers it in its own way, so each
// has a small finder, as in solo.ts. With none that matches, nothing is said.

import { fiberOf, reactName, type Fiber } from "./solo";

export type Owner = { name?: string; file?: string };

const MAX = 8;

type DebugFiber = Fiber & { _debugInfo?: unknown; _debugOwner?: unknown };
/** What React keeps about a component that was rendered on the server. */
type ServerComponent = { name?: unknown; owner?: unknown };

/**
 * React: who wrote an element. Its owner is the component whose own code made
 * it, which is the file it is written in. That component's owner wrote the use
 * of it, and so on outward. This is not the same as what the element sits
 * inside on the page: a layout holds what a page hands it, and wrote none of it.
 */
function reactWriters(element: Element): Owner[] {
  const out: Owner[] = [];
  let owner: unknown = (fiberOf(element) as DebugFiber | null)?._debugOwner;
  for (let steps = 0; owner && typeof owner === "object" && out.length < MAX && steps < 64; steps++) {
    let name = "";
    if ("tag" in owner) {
      // A component on the page.
      name = reactName((owner as DebugFiber).type);
      owner = (owner as DebugFiber)._debugOwner;
    } else {
      // A component rendered on the server leaves only its name and who used it.
      const server = owner as ServerComponent;
      name = typeof server.name === "string" ? server.name : "";
      owner = server.owner;
    }
    if (name && out[out.length - 1]?.name !== name) out.push({ name });
  }
  return out;
}

/** React, when it does not say who wrote what: the components an element sits inside, nearest first. */
function reactOwners(element: Element): Owner[] {
  const written = reactWriters(element);
  if (written.length) return written;
  const out: Owner[] = [];
  const add = (name: string) => {
    if (name && out[out.length - 1]?.name !== name) out.push({ name });
  };
  for (let fiber: DebugFiber | null | undefined = fiberOf(element); fiber && out.length < MAX; fiber = fiber.return) {
    if (typeof fiber.type !== "string") add(reactName(fiber.type));
    // Components rendered on the server leave no fiber of their own, only their names
    // on what they rendered, outermost first.
    const info = Array.isArray(fiber._debugInfo) ? fiber._debugInfo : [];
    for (let i = info.length - 1; i >= 0; i--) {
      const name = (info[i] as { name?: unknown } | null)?.name;
      if (typeof name === "string") add(name);
    }
  }
  return out;
}

type VueInstance = { type?: { __file?: string; __name?: string; name?: string }; parent?: VueInstance | null };

/** Vue: the components above an element, by the file each was written in. */
function vueOwners(element: Element): Owner[] {
  let instance: VueInstance | null | undefined;
  for (let node: Element | null = element; node && !instance; node = node.parentElement) {
    instance = (node as unknown as { __vueParentComponent?: VueInstance }).__vueParentComponent;
  }
  const out: Owner[] = [];
  for (; instance && out.length < MAX; instance = instance.parent) {
    const { __file: file, __name, name } = instance.type ?? {};
    if (file || __name || name) out.push({ name: __name || name, file });
  }
  return out;
}

/** Svelte and Astro: the file each enclosing element was written in. */
function fileOwners(element: Element): Owner[] {
  const out: Owner[] = [];
  for (let node: Element | null = element; node && out.length < MAX; node = node.parentElement) {
    const file =
      (node as unknown as { __svelte_meta?: { loc?: { file?: string } } }).__svelte_meta?.loc?.file ??
      node.getAttribute("data-astro-source-file") ??
      "";
    if (file && out[out.length - 1]?.file !== file) out.push({ file });
  }
  return out;
}

export function ownersOf(element: Element): Owner[] {
  for (const finder of [reactOwners, vueOwners, fileOwners]) {
    try {
      const owners = finder(element);
      if (owners.length) return owners.slice(0, MAX);
    } catch {
      // A framework's internals changed shape. Try the next one.
    }
  }
  return [];
}
