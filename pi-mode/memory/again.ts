// Writes a new book from a record that was already read, in a folder of its own: what the pattern agent would
// make of the same decisions as it is now. The memory it is given is only read, and nothing there is changed.
//
//   node memory/again.ts <new folder> <provider> <model> [memory folder]
//
// Each forty decisions are one pass of the model named, and the going over at the end one more.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { Keeper } from "./keeper.ts";
import { memoryDir } from "./record.ts";

const [to, provider, id, from = memoryDir()] = process.argv.slice(2);
if (!to || !provider || !id) {
  console.error("node memory/again.ts <new folder> <provider> <model> [memory folder]");
  process.exit(2);
}
if (existsSync(to)) {
  console.error(`${to} is already there. Name a folder that is not.`);
  process.exit(2);
}
mkdirSync(to, { recursive: true });
copyFileSync(join(from, "decisions.jsonl"), join(to, "decisions.jsonl"));
const keeper = new Keeper({ dir: resolve(to), live: () => true, model: () => ({ provider, id }), notice: (text) => console.log(text) });
const stopped = await keeper.readAll((left) => console.log(left ? `${left} decisions left.` : "All read. Going over the book."));
if (stopped) {
  console.error(stopped);
  process.exit(1);
}
for (const { page, standing } of keeper.book.standings()) console.log(`${standing.padEnd(8)} ${page.title}`);
console.log(`The book is in ${keeper.book.dir}.`);
