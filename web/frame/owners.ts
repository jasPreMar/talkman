// Which components write an element.
//
// On a page Pablo did not build, an element is known by how it looks. A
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
function reactWriters(element: Element, max: number): Owner[] {
  const out: Owner[] = [];
  let owner: unknown = (fiberOf(element) as DebugFiber | null)?._debugOwner;
  for (let steps = 0; owner && typeof owner === "object" && out.length < max && steps < 64; steps++) {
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
function reactOwners(element: Element, max: number): Owner[] {
  const written = reactWriters(element, max);
  if (written.length) return written;
  const out: Owner[] = [];
  const add = (name: string) => {
    if (name && out[out.length - 1]?.name !== name) out.push({ name });
  };
  for (let fiber: DebugFiber | null | undefined = fiberOf(element); fiber && out.length < max; fiber = fiber.return) {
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
function vueOwners(element: Element, max: number): Owner[] {
  let instance: VueInstance | null | undefined;
  for (let node: Element | null = element; node && !instance; node = node.parentElement) {
    instance = (node as unknown as { __vueParentComponent?: VueInstance }).__vueParentComponent;
  }
  const out: Owner[] = [];
  for (; instance && out.length < max; instance = instance.parent) {
    const { __file: file, __name, name } = instance.type ?? {};
    if (file || __name || name) out.push({ name: __name || name, file });
  }
  return out;
}

/** Svelte and Astro: the file each enclosing element was written in. */
function fileOwners(element: Element, max: number): Owner[] {
  const out: Owner[] = [];
  for (let node: Element | null = element; node && out.length < max; node = node.parentElement) {
    const file =
      (node as unknown as { __svelte_meta?: { loc?: { file?: string } } }).__svelte_meta?.loc?.file ??
      node.getAttribute("data-astro-source-file") ??
      "";
    if (file && out[out.length - 1]?.file !== file) out.push({ file });
  }
  return out;
}

export function ownersOf(element: Element, max = MAX): Owner[] {
  for (const finder of [reactOwners, vueOwners, fileOwners]) {
    try {
      const owners = finder(element, max);
      if (owners.length) return owners.slice(0, max);
    } catch {
      // A framework's internals changed shape. Try the next one.
    }
  }
  return [];
}

/** How far out a screen's writers are followed, and how many of its elements are asked. */
const DEEP = 64;
const LOOKED = 4000;

/**
 * The components that wrote what a page shows, outermost first: the one the
 * whole screen is written from comes before what it uses. Each element's
 * writers are followed all the way out. A component that only holds others,
 * such as a provider around the app, wrote none of them and is not listed.
 * Of two equally far out, the one that wrote more comes first.
 */
export function topWriters(elements: Iterable<Element>, limit = 16): Owner[] {
  const found = new Map<string, { owner: Owner; depth: number; count: number; order: number }>();
  let looked = 0;
  for (const element of elements) {
    if (++looked > LOOKED) break;
    ownersOf(element, DEEP)
      .reverse()
      .forEach((owner, depth) => {
        const key = `${owner.name ?? ""}|${owner.file ?? ""}`;
        const known = found.get(key);
        if (!known) found.set(key, { owner, depth, count: 1, order: found.size });
        else {
          known.depth = Math.min(known.depth, depth);
          known.count++;
        }
      });
  }
  return [...found.values()]
    .sort((a, b) => a.depth - b.depth || b.count - a.count || a.order - b.order)
    .slice(0, limit)
    .map((entry) => entry.owner);
}
