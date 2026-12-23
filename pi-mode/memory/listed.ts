// The book as a page shows it: every pattern with how it stands, and how many have come since pi started.
//
// Nothing here changes the book. Any Talkman may have written a page, since the memory is one for all of a
// designer's apps, so what is new is found by looking at the book's folder and not by being told.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { type Book, partsOf, type Standing } from "./book.ts";

/** A pattern as a page is given it. `larger` are the names of those it is part of, and `parts` of those that are part of it. `fresh` on one that came since pi started. */
export type Listed = { name: string; title: string; about: string; when: string; problem: string; solution: string; why: string; larger: string[]; parts: string[]; standing: Standing; fresh?: true };

/** The order they are listed in: what is in use first, what is left out last. */
const ORDER: Standing[] = ["used", "listed", "hunch", "faded", "retired", "dropped"];
/** A page that stands so is not a pattern that came. */
const GONE: Standing[] = ["retired", "dropped"];

export class Shelf {
  private readonly book: Book;
  /** The pages there were when last looked, or null before the first look. */
  private known: Set<string> | null = null;
  /** The patterns that came since the first look, in the order they came. */
  readonly added: string[] = [];

  constructor(book: Book) {
    this.book = book;
  }

  private names(): string[] {
    try {
      return readdirSync(join(this.book.dir, "patterns")).filter((file) => file.endsWith(".md")).map((file) => file.slice(0, -3));
    } catch {
      return [];
    }
  }

  /** Looks for patterns that came since the last look, and gives how many have come in all. The first look finds none: what is there is what there was. */
  look(): number {
    const names = this.names();
    const known = this.known;
    this.known = new Set(names);
    if (!known) return 0;
    const came = names.filter((name) => !known.has(name));
    if (!came.length) return this.added.length;
    try {
      const stands = new Map(this.book.standings().map(({ page, standing }) => [page.name, standing]));
      for (const name of came) if (stands.has(name) && !GONE.includes(stands.get(name)!) && !this.added.includes(name)) this.added.push(name);
    } catch {
      // A book that cannot be read now is looked at again the next time.
      for (const name of came) this.known.delete(name);
    }
    return this.added.length;
  }

  /** Every pattern, those in use first. */
  list(): Listed[] {
    const all = this.book.standings();
    const there = new Set(all.map(({ page }) => page.name));
    const parts = partsOf(all.map(({ page }) => page));
    return all
      .sort((a, b) => ORDER.indexOf(a.standing) - ORDER.indexOf(b.standing) || (a.page.title < b.page.title ? -1 : 1))
      .map(({ page, standing }) => ({ name: page.name, title: page.title || page.name, about: page.about, when: page.when, problem: page.problem, solution: page.solution, why: page.why, larger: page.larger.filter((name) => name !== page.name && there.has(name)), parts: parts.get(page.name) ?? [], standing, ...(this.added.includes(page.name) ? { fresh: true as const } : {}) }));
  }
}
