// The stories of a project's Storybook, as the picker shows them.
//
// A project can have thousands. They are found by typing, and what is shown is
// bounded, so the list is quick whatever the project's size.

import type { StoryNow } from "./protocol";
import { searchPaths } from "./search";

/** One story: a component drawn on its own, in one state, with the data it needs. */
export type Story = {
  id: string;
  /** Where Storybook files it, as a path: "Forms/Search field". */
  title: string;
  /** Which state of the component this is: "Empty", "Loading". */
  name: string;
  /** The story's own file, and the file of the component it is about when Storybook knows it. Paths in the project. */
  file: string;
  component: string | null;
};

const MAX_SHOWN = 200;

/**
 * The stories that fit what was typed, grouped under their titles. With nothing typed,
 * all of them in Storybook's order. Otherwise the best fit first, as files are searched:
 * every word has to be in the title or the name. No more than `max` are given.
 */
export function groupStories(stories: Story[], typed: string, max = MAX_SHOWN): { title: string; stories: Story[] }[] {
  const byKey = new Map(stories.map((story) => [`${story.title}/${story.name}\u0000${story.id}`, story]));
  const keys = [...byKey.keys()];
  const fits = typed.trim()
    ? searchPaths(
        keys.map((key) => key.slice(0, key.indexOf("\u0000"))),
        typed,
      )
    : null;
  // Two stories may read the same: each key is used once, in the order found.
  const left = new Map<string, string[]>();
  for (const key of keys) {
    const shown = key.slice(0, key.indexOf("\u0000"));
    left.set(shown, [...(left.get(shown) ?? []), key]);
  }
  const ordered = fits ? fits.map((shown) => byKey.get(left.get(shown)!.shift()!)!) : stories;
  const groups: { title: string; stories: Story[] }[] = [];
  for (const story of ordered.slice(0, max)) {
    const group = groups.find((entry) => entry.title === story.title);
    if (group) group.stories.push(story);
    else groups.push({ title: story.title, stories: [story] });
  }
  return groups;
}

const MOCK_WORDS = new Set(["mocks", "__mocks__", "fixtures", "__fixtures__"]);

/**
 * Is this file the data a story is shown with, and not the design itself? A story's own
 * file is, and so is a file named or foldered as mocks or fixtures. It goes by the name
 * alone, as the host's rule of the same name does.
 */
export function isMockData(file: string): boolean {
  const parts = file.split("/");
  const name = parts.pop() ?? "";
  if (/\.stories\.[a-z]+$/i.test(name)) return true;
  if (/\.(mock|mocks|fixture|fixtures)\.[a-z]+$/i.test(name)) return true;
  if (MOCK_WORDS.has(name.replace(/\.[a-z]+$/i, ""))) return true;
  return parts.some((part) => MOCK_WORDS.has(part));
}

/**
 * What goes with a message about a file shown through a story: the story's file as it stands,
 * which story of it is open, and where the text pointed at is written. Nothing when no story is
 * open, when the story's file is the open file itself (it is then sent as that, and once), or
 * when it cannot be read: the words still go, and the change is made as on any file.
 */
export async function storyNow(
  main: string,
  story: { path: string; name?: string | null } | null,
  read: (path: string) => Promise<string>,
  find: (text: string) => Promise<{ path: string; line: number }[]>,
  text?: string | null,
): Promise<StoryNow> {
  if (!story || story.path === main) return {};
  try {
    const [code, written] = await Promise.all([read(story.path), text ? find(text) : []]);
    return { story: { path: story.path, ...(story.name ? { name: story.name } : {}), code }, ...(written.length ? { written } : {}) };
  } catch {
    return {};
  }
}

/**
 * A way to send messages that each wait on the story being read: they go out one after another,
 * in the order given, each with the story as it stood when its turn came.
 */
export function outbox<M extends object>(send: (message: M & StoryNow) => void, now: () => Promise<StoryNow>) {
  let last: Promise<void> = Promise.resolve();
  return (message: M): Promise<void> =>
    (last = last.then(async () => {
      const story = await now().catch(() => ({}));
      send({ ...message, ...story });
    }));
}

/**
 * How a session's project is shown: a project with a Storybook a story at a time, and one with
 * none as its own app, a component at a time, as projects were before stories. Until the host
 * has said, the stories.
 */
export function shownThrough(session: { storybook?: boolean } | null | undefined): "stories" | "app" {
  return session?.storybook === false ? "app" : "stories";
}
