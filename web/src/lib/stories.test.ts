import { describe, expect, it } from "vitest";
import { groupStories, isMockData, outbox, shownThrough, storyNow, type Story } from "./stories";
import { readWhere, writeWhere } from "./trail";

const story = (title: string, name: string): Story => ({
  id: `${title}--${name}`.toLowerCase().replace(/[ /]/g, "-"),
  title,
  name,
  file: `stories/${title}.stories.tsx`,
  component: `src/${title}.tsx`,
});
const ALL = [story("Forms/Search field", "Empty"), story("Forms/Search field", "With text"), story("Card", "Empty"), story("Card", "Loading")];

describe("the stories to choose from", () => {
  it("are grouped under their titles, in the order Storybook gives them", () => {
    expect(groupStories(ALL, "").map((group) => [group.title, group.stories.map((s) => s.name)])).toEqual([
      ["Forms/Search field", ["Empty", "With text"]],
      ["Card", ["Empty", "Loading"]],
    ]);
  });

  it("are narrowed by every word typed, in a title or a name, the best fit first", () => {
    expect(groupStories(ALL, "card load").map((group) => [group.title, group.stories.map((s) => s.name)])).toEqual([["Card", ["Loading"]]]);
    expect(groupStories(ALL, "empty").map((group) => group.title)).toEqual(["Forms/Search field", "Card"]);
    expect(groupStories(ALL, "nothing like it")).toEqual([]);
  });

  it("are none when there are none", () => {
    expect(groupStories([], "")).toEqual([]);
  });

  it("show no more than the limit, however many there are", () => {
    const many = Array.from({ length: 500 }, (_, n) => story("Row", `Number ${n}`));
    expect(groupStories(many, "", 50)[0].stories).toHaveLength(50);
  });
});

describe("the story a tab is on", () => {
  it("is kept in the address with the file being changed, whatever is in its name", () => {
    const url = new URL("http://localhost:3000/");
    const where = { session: "s1", file: "src/Card.tsx", trail: [], story: "forms-search field--a&b" };
    writeWhere(url, where);
    expect(readWhere(url.search)).toEqual(where);
  });

  it("is not there for a tab that is on none", () => {
    const url = new URL("http://localhost:3000/?s=s1&f=a.tsx&y=old");
    writeWhere(url, { session: "s1", file: "a.tsx", trail: [] });
    expect(url.searchParams.has("y")).toBe(false);
    expect(readWhere("?s=s1&f=a.tsx")).toEqual({ session: "s1", file: "a.tsx", trail: [] });
  });
});

describe("isMockData", () => {
  it("takes a story's file, and a file named or foldered as mocks or fixtures, for data", () => {
    for (const file of [
      "stories/Card.stories.tsx",
      "src/Card.stories.mdx",
      "src/mocks/users.ts",
      "src/__mocks__/api.ts",
      "test/fixtures/orders.json",
      "src/__fixtures__/a.ts",
      "src/users.mock.ts",
      "src/users.mocks.ts",
      "src/orders.fixture.json",
      "src/orders.fixtures.ts",
      "src/fixtures.ts",
    ]) {
      expect(isMockData(file), file).toBe(true);
    }
  });

  it("takes everything else for the design itself", () => {
    for (const file of ["src/components/Mockingbird.tsx", "src/components/Button.tsx", "src/storiesList.tsx", "app/fixturesPage/page.tsx"]) {
      expect(isMockData(file), file).toBe(false);
    }
  });
});

describe("storyNow", () => {
  const read = async (path: string) => `text of ${path}`;
  const find = async (text: string) => [{ path: "stories/Card.stories.tsx", line: text.length }];
  const STORY = { path: "stories/Card.stories.tsx", name: "Empty" };

  it("is the story's file as it stands, which story of it is open, and where the text pointed at is written", async () => {
    expect(await storyNow("src/Card.tsx", STORY, read, find, "Hello")).toEqual({
      story: { path: STORY.path, name: "Empty", code: `text of ${STORY.path}` },
      written: [{ path: STORY.path, line: 5 }],
    });
    expect(await storyNow("src/Card.tsx", { path: STORY.path }, read, find)).toEqual({
      story: { path: STORY.path, code: `text of ${STORY.path}` },
    });
  });

  it("is nothing when the story's file is the open file itself: it is then sent as that, once", async () => {
    let reads = 0;
    const counted = async (path: string) => (reads++, read(path));
    expect(await storyNow(STORY.path, STORY, counted, find, "Hello")).toEqual({});
    expect(reads).toBe(0);
  });

  it("is nothing with no story open, or when its file cannot be read: the words still go", async () => {
    expect(await storyNow("src/Card.tsx", null, read, find)).toEqual({});
    const failing = async () => Promise.reject(new Error("gone"));
    expect(await storyNow("src/Card.tsx", STORY, failing, find)).toEqual({});
  });
});

describe("outbox", () => {
  it("sends each message with the story as it stands then, in the order they were given", async () => {
    const sent: unknown[] = [];
    let n = 0;
    const now = async () => {
      const mine = ++n;
      await new Promise((done) => setTimeout(done, mine === 1 ? 20 : 0));
      return { story: { path: "s", code: `v${mine}` } };
    };
    const post = outbox((message) => sent.push(message), now);
    post({ t: "text", text: "first" });
    await post({ t: "text", text: "second" });
    expect(sent).toEqual([
      { t: "text", text: "first", story: { path: "s", code: "v1" } },
      { t: "text", text: "second", story: { path: "s", code: "v2" } },
    ]);
  });

  it("still sends a message when the story could not be had", async () => {
    const sent: unknown[] = [];
    const post = outbox((message) => sent.push(message), async () => Promise.reject(new Error("gone")));
    await post({ t: "text", text: "first" });
    expect(sent).toEqual([{ t: "text", text: "first" }]);
  });
});

describe("shownThrough", () => {
  it("is the project's stories when it has a Storybook, and its app when it has none", () => {
    expect(shownThrough({ storybook: true })).toBe("stories");
    expect(shownThrough({ storybook: false })).toBe("app");
  });

  it("is the stories while the host has not said, as a session is being made", () => {
    expect(shownThrough(null)).toBe("stories");
    expect(shownThrough({})).toBe("stories");
  });
});
