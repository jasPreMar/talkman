# Pablo on Storybook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Pablo session opens a project's stories, bare, in place of its app pages; code changes are committed and mock data changes last for the session.

**Architecture:** The host starts the project's Storybook where it started a dev server, and serves the story list. The page's picker lists stories and points the canvas at a story's own page through the existing proxy, which already adds Pablo's layer to any HTML. A change is code or data by the file it landed in; at commit the page works out, from its history, the version of each story file that holds only the edits that went with code changes.

**Tech Stack:** Node host (`host/*.mjs`, `node --test`), Next.js page (`web/`, vitest), Python agent (`agent/`, pytest). Storybook as the project has it installed.

**Spec:** `docs/superpowers/specs/2026-12-03-storybook-design.md`

## Global Constraints

- Branch `storybook`. Git identity and pushing as the repository's memory says: personal identity, the `jasPreMar` account, never the work one.
- **Commit only when Jason asks.** Where a task ends with "Stop for review", leave the work uncommitted and say what is ready.
- A project session on this branch is Storybook only: no file picker, no "Create new component", no agent-written preview page, no routes.
- The story is shown as Storybook draws it. Pablo does not pull the component out and centre it.
- No wall: no path may answer "that comes from the story" with a refusal or an error.
- A data-only step is marked in the history popover and nowhere else.
- Nothing in a prompt or in code may name a particular project, design or test case.
- Verify on a private copy on ports away from 3000 and 3210. Do not stop Jason's `./dev.sh`.
- Tests first, watched to fail, for every task after Task 1.

## Review Focus

1. A project whose Storybook takes longer than 180 s to start, or prints nothing: the start screen says it is still starting, then why it failed, and does not hang.
2. A story id with characters that need escaping in a URL: the canvas opens that story and not another.
3. A fixture file kept somewhere unusual (not named or foldered as mocks or fixtures): its change shows in the diff. The commit screen must list what will be committed so this is seen before it happens.
4. Undo across a data step and a code-coupled story step that touch the same lines: the file on disk and the version to commit both come out as the history says.
5. A story file that is new and untracked when the session starts: it is held out like any other, and not deleted.

## Spike findings (Task 1, 2026-12-03)

Done on a private copy of `~/code/web`, app `apps/cloud`: Storybook 10.5.5, framework `@storybook/nextjs-vite`, 2,087 stories and 370 docs entries.

- **The design stands.** Through Pablo's proxy a story's own page drew with no Storybook interface, the layer answered, pointing outlined a button and named its components (`Button`, `CookieBanner`), and an edit to the component's file redrew and was read back (`"Accept all" (was "Accept")`, width 65 to 82.5). An edit to a story's file was not tried.
- **There is no `storybook` script.** The project's is `dev:storybook`, with steps before it and a fixed port. Start the installed binary directly: `node_modules/.bin/storybook dev -p <port> --no-open --ci` in the folder that has `.storybook`. It answered in under a minute.
- **The story list is `/index.json`, version 5:** `entries` is a map; a story entry has `type: "story"`, `id`, `title`, `name`, `importPath` (the story's file, relative to the Storybook folder) and usually `componentPath`. Use `componentPath` for the component; read the story's file for it only when it is missing.
- **Stories are in their own tree** (`stories/`), not beside the components.
- **Thousands of stories.** The picker must search first and show a bounded list.
- **Four Storybooks in one repository** (`apps/cloud`, `apps/www`, `apps/docs`, `packages/bytes-react`). Added at its root, none is nearest. So the design's rule comes back: when more than one is equally near, the start screen asks which.
- **A session's worktree needs the project's installed packages.** Check in Task 3 how a session gets them today, since Storybook will not start without them.
- Elements have no source lines, as on any project page.

---

### Task 1: Spike on a real project (throwaway)

No tests, nothing kept. It decides whether the design stands. Needs the path to a project of Jason's with Storybook.

- [ ] Add the project to a private host and start a session.
- [ ] By hand in the session's worktree, find how its Storybook starts (script name, flags for port and for not opening a browser) and start it on a free port.
- [ ] Fetch `/index.json` and write down the shape of one story entry and one docs entry, and the Storybook version.
- [ ] Put the host's proxy in front and open `/iframe.html?id=<id>&viewMode=story` in the canvas frame. Check: the story draws with no Storybook interface; Pablo's layer answers `ping`; pointing outlines an element; an edit to the component's file redraws and is read back as a change; an edit to the story's file redraws.
- [ ] Write what was found at the top of this plan under "Spike findings", and correct any task below that it contradicts. If the layer does not survive Storybook's page, stop and take it back to Jason.

**Stop for review.**

### Task 2: Find and describe a project's Storybook

**Files:** Create `host/storybook.mjs`, `host/storybook.test.mjs`.

**Interfaces — Produces:**
- `findStorybooks(dir, root): Promise<{ dir, command, args }[]>` gives every one, nearest first. Where more than one is equally near, the start screen asks which (the design's rule; the spike's project has four).
- `findStorybook(dir: string, root: string): Promise<{ dir: string, command: string, args: string[] } | null>` — the nearest folder from `dir` up to `root` with a `storybook` script or a `.storybook` folder and the package installed; the command to start it on a port given later, without opening a browser.
- `storyList(index: unknown): Story[]` where `Story = { id: string, title: string, name: string, file: string }` — stories only, docs entries left out, in the index's order.
- `storyPath(id: string): string` — `/iframe.html?id=<encoded id>&viewMode=story`.
- `componentOf(storyText: string, storyFile: string): string | null` — the file the story's default export names as `component`, resolved against the story's folder, without its extension when the import has none.
- `isMockData(path: string): boolean` — true for `*.stories.*`, and for any path with a segment or file stem among `mocks`, `__mocks__`, `fixtures`, `__fixtures__`, or ending `.mock.*`, `.mocks.*`, `.fixture.*`, `.fixtures.*`.

- [ ] Tests: `findStorybook` on temp folders (script present; `.storybook` only; nested app with Storybook at the root; none → null). `storyList` on a recorded index (the one from Task 1) and on junk (`null`, `{}` → `[]`). `storyPath("forms-search field--empty")` encodes the space. `componentOf` for a named import, a default import, a story with no `component` → null. `isMockData` for each pattern and for `src/components/Mockingbird.tsx` → false.
- [ ] Run, see them fail. Implement. Run, see them pass.

### Task 3: The host starts Storybook and serves the list

**Files:** Modify `host/runner.mjs`, `host/server.mjs`, `host/server.test.mjs`.

**Interfaces — Consumes** Task 2. **Produces:**
- A session's preview is Storybook: `preview.kind === "storybook"`, started when the session starts, `status` as today (`starting`, `ready`, `failed` with `error`).
- `GET /sessions/:id/stories` → `{ stories: Story[] }`, read from the running Storybook's `/index.json`; `{ stories: [], error }` when there is none.
- `POST /sessions/:id/start { story: string }` → sets `preview.story` and `preview.path = storyPath(story)`, and `preview.files = { story: string, component: string | null }`.
- A project with no Storybook: `preview.status === "unsupported"`, `error: "This project has no Storybook."`

- [ ] Tests in `server.test.mjs` with a stub Storybook (a small HTTP server serving a recorded `/index.json` and an HTML `iframe.html`): the list route; start with a story; no Storybook; Storybook that never answers → `failed` with a reason (Review Focus 1, with the timeout made short for the test).
- [ ] Fail, implement, pass.

### Task 4: Finding where a pointed text is written

**Files:** Create `host/findtext.mjs`, `host/findtext.test.mjs`. Modify `host/server.mjs`.

**Interfaces — Produces:**
- `findText(files: { path: string, text: string }[], needle: string): { path: string, line: number }[]` — exact matches of the trimmed needle, at most 5, shortest file first; `[]` for a needle under 2 characters.
- `GET /sessions/:id/find?text=` → `{ found: { path, line }[] }`, searching the open story's file, the files it imports by relative path, and its component's file.

- [ ] Tests: a title found in the story file; found in both, story first when shorter; not found; a needle of one character; a needle with regex characters.
- [ ] Fail, implement, pass.

### Task 5: The picker lists stories

**Files:** Create `web/src/lib/stories.ts`, `web/src/lib/stories.test.ts`, `web/src/components/StoryPicker.tsx`. Modify `web/src/lib/host.ts`, `web/src/app/page.tsx`.

**Interfaces — Consumes** Task 3 routes. **Produces:**
- `groupStories(stories: Story[], typed: string): { title: string, stories: Story[] }[]` — grouped by title in first-seen order; with `typed`, only stories whose title or name holds every word, best fit first (reuse `searchPaths` on `title + "/" + name`).
- `host.stories(id)`, `host.find(id, text)`, `setStory(id: string | null)`; the address holds `?s=<session>&y=<story id>`.
- `StoryPicker` in place of `FilePicker` and `ComponentStart`; the canvas frame's address is `preview.url + preview.path`. The solo and component-preview paths are not run for a Storybook session.

- [ ] Tests for `groupStories`: grouping and order; a search of two words; no stories; a story id needing escaping survives a round trip through the address (Review Focus 2).
- [ ] Fail, implement, pass. Then in a browser on a private copy with the stub Storybook from Task 3: the list shows, a story opens bare, a reload comes back to it.

**Stop for review.**

### Task 6: The model is given the story and told where the text is

**Files:** Modify `web/src/lib/protocol.ts`, `web/src/lib/usePablo.ts`, `agent/pablo/main.py`, `agent/pablo/director.py`, `agent/pablo/prompts.py`. Tests in `agent/tests/test_story.py`.

**Interfaces — Produces:**
- `hello` carries `story: { path: string, code: string } | null` with the project file as today (the component, or the story's file when it has no single component).
- `text` and `talk` messages carry `written: { path: string, line: number }[]`, from `host.find` on the text of what is pointed at or selected. Empty when nothing was found or nothing was pointed at.
- `BrainContext.story: tuple[str, str] | None` and `BrainContext.written: tuple[tuple[str, int], ...]`; `render_context` adds `<story path="...">` with the file numbered, and `<written>` listing `path line N`.
- A change to the story's file is made as a change to another file already is (`<elsewhere>` to that path), with no fetch: the agent has the text.

- [ ] Tests: the fast brain's question holds the story and the `written` lines; with nothing pointed at there is no `<written>`; an edit aimed at the story's path becomes a side state with that path; an edit aimed at a path the agent was not given is refused and asked for again, never dropped silently.
- [ ] Add to the fast, slow and rethink prompts, in general words: the design is a story; `<story>` is the data and wrapping it is shown with; a value that comes from `<story>` is changed there, and `<written>` says where the thing pointed at is written. Nothing is off limits.
- [ ] Fail, implement, pass.

### Task 7: Code or data, and the quiet mark

**Files:** Modify `agent/pablo/director.py`, `agent/pablo/doc.py`, `web/src/lib/protocol.ts`, `web/src/lib/timeline.ts` (+test), the history popover in `web/src/app/page.tsx`. Tests in `agent/tests/test_story.py`.

**Interfaces — Produces:**
- Whether a path is mock data is decided on the page: port `isMockData` to `web/src/lib/stories.ts` with the same tests as Task 2. Each side state gets `data: boolean` from it when it arrives.
- A state is **data only** when it is a side state on a mock data path **and** its turn made no state on a code path. `StateFields.dataOnly?: boolean`, set by the page when the turn's `handled` arrives; `timeline.ts` exports `dataOnly(states, id): boolean`.
- The history popover shows a 6px hollow dot beside a data-only step's name, `title="Data only: kept for this session, not committed"`. Nothing on the canvas.

- [ ] Tests: a turn that changed only the story is data only; a turn that changed the component and the story is not; undoing the code state of such a turn does not turn the story state into data only (it was made with code).
- [ ] Fail, implement, pass.

### Task 8: What gets committed

**Files:** Create `web/src/lib/commit.ts`, `web/src/lib/commit.test.ts`. Modify `host/git.mjs`, `host/git.test.mjs`, `host/server.mjs`, the commit control in `web/src/components/SidePanel.tsx`.

**Interfaces — Produces:**
- `POST /sessions/:id/merge3 { base, ours, theirs }` → `{ text: string, clean: boolean }` (`git merge-file -p`).
- `toCommit(original: string, steps: { before: string, code: string, dataOnly: boolean }[], merge3): Promise<{ text: string, clean: boolean }>` — the file as it was, with each step that is not data only applied in order by three-way merge (`base = step.before`, `ours = text so far`, `theirs = step.code`). Steps are those standing in the history, oldest first.
- `commitHeld(worktree, message, files: Record<string, string | null>): Promise<void>` in `git.mjs` — stages everything except the paths in `files`; for a path with text, stages that text (`git hash-object -w --stdin`, `git update-index --add --cacheinfo`) and leaves the file on disk alone; for `null`, stages nothing for it.
- `status` counts changed paths that would be committed: not mock data files whose version to commit equals `HEAD`.
- The commit control lists the files that will be committed before committing (Review Focus 3).

- [ ] Tests for `toCommit` with a fake `merge3`: only data steps → the original; one code-coupled step → that edit alone; data then code-coupled on other lines → the code-coupled edit without the data; same lines → `clean: false`. Undo case (Review Focus 4): the standing steps exclude undone ones.
- [ ] Tests for `commitHeld` on a temp repository: a held file stays changed on disk and is absent from the commit; a file with text is committed with that text while disk keeps the other; a new untracked mock file is neither committed nor deleted (Review Focus 5).
- [ ] Fail, implement, pass.

### Task 9: When the version to commit cannot be made cleanly

**Files:** Modify `agent/pablo/director.py`, `agent/pablo/brains.py`, `agent/pablo/prompts.py`, `web/src/lib/usePablo.ts`. Tests in `agent/tests/test_story.py`.

**Interfaces — Produces:**
- Page → agent `{ t: "reconcile", n, path, original, steps: [{ before, code }] }` when `toCommit` is not clean; agent → page `{ t: "reconciled", n, text | null }`.
- The slower model is given the original file and the code-coupled edits as before-and-after pairs, and returns the whole file with those edits and no others. The answer is accepted only if it leaves no edit-format marker (`leftover`) and differs from the original.
- With no answer, the commit control says which story file could not be prepared and commits the rest. It does not block.

- [ ] Tests: a clean answer is passed back; an answer that is the original, or holds a marker, gives `null`; a model that fails gives `null`.
- [ ] Fail, implement, pass.

### Task 10: On a real project, end to end

- [ ] On the project from Task 1, in a private copy: open a story from the picker; point at a title that comes from the story and change it; point at something in the component and change it; ask for a new prop that the story must pass; undo and redo across all three; commit.
- [ ] Check the commit holds the component changes and the story edit that went with the new prop, and not the title. Check the history shows the quiet mark on the title step only.
- [ ] Run every suite: `cd host && node --test`, `cd web && pnpm exec vitest run && pnpm exec tsc --noEmit && pnpm exec eslint .`, `cd agent && uv run pytest -q`.
- [ ] Update `README.md` (a "Stories" section under Projects and sessions, the settings, what is not built) and `docs/NEXT.md`.

**Stop for review.**
