// A new, blank component for the designer to speak into existence.
//
// Talkman only has to decide two things: what the file is called, and where it
// goes. Both are read from the project itself: a new component goes in the
// folder that already holds the most components, as the same kind of file.
import path from "node:path";

const KINDS = /\.(tsx|jsx|vue|svelte|astro)$/;

/** What the designer typed, as a component's name: "price card" is PriceCard. */
export function componentName(typed) {
  const words = String(typed ?? "")
    .trim()
    .replace(/\.[a-z]+$/i, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  // A name cannot begin with a digit, so words that do go after the first that does not.
  const first = words.findIndex((word) => /^[A-Za-z]/.test(word));
  if (first < 0) throw new Error("Give the component a name with at least one letter.");
  return [...words.slice(first), ...words.slice(0, first)].map((word) => word[0].toUpperCase() + word.slice(1)).join("");
}

const mostCommon = (values) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
};

/**
 * The path for a new component, given the interface files the project has
 * (`files`, as paths inside the session) and the folder of its app (`app`).
 */
export function componentFileFor(files, typed, app) {
  const name = componentName(typed);
  const sources = files.filter((file) => KINDS.test(file));
  // Components are the files named like one: with a capital first.
  const components = sources.filter((file) => /^[A-Z]/.test(path.posix.basename(file)));
  let folder = mostCommon(components.map((file) => path.posix.dirname(file)));
  const alike = folder ? components.filter((file) => path.posix.dirname(file) === folder) : sources;
  const kind = mostCommon(alike.map((file) => path.posix.extname(file))) ?? ".tsx";
  if (!folder) {
    const inSrc = sources.some((file) => file.startsWith(path.posix.join(app, "src") + "/"));
    folder = path.posix.join(app, inSrc ? "src" : "", "components");
  }
  const file = path.posix.join(folder, name + kind);
  if (files.some((existing) => existing.toLowerCase() === file.toLowerCase())) {
    throw new Error(`There is already a component called ${name} there.`);
  }
  return file;
}
