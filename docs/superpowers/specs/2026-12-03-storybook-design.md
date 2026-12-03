# Pablo on Storybook

Design, 2026-12-03. Branch `storybook`. Approved by Jason on 2026-12-03.

## Why

Jason cannot get to the pages he wants to work on: the app sits behind nginx and a login, and getting a real page to run locally is the hurdle before any design work starts. A story has none of that. Someone already wrote the mock data and the wrapping a component needs, and Storybook serves each story on its own. Pablo works on one component at a time, which is what a story is.

## What he asked for

- Open a story, shown bare: none of Storybook's own interface.
- The picker lists stories, not files.
- Changing something in the component's code is the real change. It is written and ends up in the diff.
- Changing something fed by mock data (a title, a placeholder, rows) always works, with no wall and no error, and lasts for the session only. It leaves nothing in the diff.
- A step that was data only is marked, quietly. Nothing on the canvas or by the pointer.

## Not in this

- Components and pages that have no story.
- Real data and real routing.
- A code panel. Raised and set aside.

## What would make it a failure

- A wall: "that comes from the story, I can't change it."
- A data change turning up in a commit.
- Storybook's sidebar or toolbar showing.
- Setup of its own. If the project has Storybook, opening a story should need nothing more.

## How Pablo opens a project today

Read from the code on 2026-12-03.

- A session has its own branch and its own worktree under `~/.pablo/worktrees/` (`host/server.mjs:157-171`). Nothing Pablo writes touches Jason's checkout.
- The host finds the project's `dev` script, starts it on a port, waits for the port to answer, and puts a proxy in front (`host/apps.mjs`, `host/runner.mjs:222-251`).
- The proxy adds Pablo's layer to every HTML response, whatever the path (`host/proxy.mjs:47-66`). The layer runs when the page is inside a frame (`web/frame/layer.ts:110-114`).
- The picker lists git-tracked source files and leaves out `.stories` files (`host/server.mjs:192-229`).
- When the app is not drawing the picked component, the agent writes a preview page for it (`host/preview.mjs`). This is the part a story replaces.
- A change to a second file is a step with `{path, before, code}`. Going through the history writes that file back and forth (`web/src/lib/usePablo.ts:320-367`).
- Committing is `git add -A` and `git commit` in the session's worktree (`host/git.mjs:134-138`).

## Approaches

**Where the story comes from**

1. Run the project's own Storybook and show a story's bare page. Picked: it is what Storybook is for, and the proxy and layer already work on any HTML page.
2. Read story files and draw them in Pablo's own canvas. Dropped: Pablo would have to redo what Storybook does with decorators, loaders and mocked requests, for every framework.
3. Keep today's preview page, and take only the mock data from the story. Dropped: still a model writing a page, which is the weak part.

**Data changes that last for the session**

1. Storybook's own controls, changing a story's data as it runs. Dropped: it reaches only data the story passes in directly, not fixture files or mocked requests. That is the wall.
2. A private copy of the story outside the repository. Dropped: most machinery, and Storybook has to be pointed at copies.
3. Edit the mock data files in place and keep them out of the commit. Picked by Jason. One way of working, no walls, and it uses what Pablo already does for a second file.

Since a session has its own worktree, "in place" means in that worktree. Jason's checkout is never touched, so nothing has to be put back if Pablo dies.

## The design

### Starting Storybook

- The host looks for Storybook in the session's project: a `storybook` script in `package.json`, or a `.storybook` folder with the package installed. It starts it on the session's port, without opening a browser, and waits for the port as it does for a dev server.
- A project with no Storybook is told so on the start screen, in a sentence. No fallback to the app in this branch.
- On this branch a project session is Storybook only. The file picker, "Create new component", the agent-written preview page and routes are not used. Jason asked for the selection to be of stories in place of files.
- Storybook is started when the session starts, since the list of stories comes from it. Where a project has more than one Storybook, the one nearest the folder Jason added is used; if that does not settle it, the picker asks which first. (My call.)

### The picker lists stories

- Storybook serves a list of its stories (`/index.json`): for each, an id, a title such as `Forms/Search field`, a name such as `Empty`, and the path of the story's file.
- The picker shows them grouped by title, searched by typing as the file picker is now. Picking one opens it. The address keeps the story's id, so a reload comes back to it.
- Stories of the same component are a click apart: the empty one, the loading one, the one with long text.

### Showing it bare

- The canvas frame goes to the story's own page (`/iframe.html?id=<id>&viewMode=story`) through the host's proxy. Pablo's layer is added as on any page.
- The view switcher works as now: its own size, fill, tablet, phone.
- The story is shown as Storybook draws it, with its decorators and whatever else the story renders. Pablo does not pull the component out and centre it, as it does on an app's page. (My call: the wrapping is part of why a story works at all.)
- Entries in the list that are documentation pages and not stories are left out.

### Which files are in play

- For the open story: its story file, and the component it is about. The component's file is the main file, as a picked file is today.
- The model is given both. A change that belongs to a child component goes to that component's file, as it does today.
- A story with no single component (it renders several things itself) still opens. The story's file is then the main file, the model is told what it imports, and a change goes to the file it belongs in.

### Code or data

- A file is **mock data** when it is the story's file, or a file only stories use: named or foldered as mocks or fixtures. Everything else is **code**.
- **Which kind a change is, is decided by the file it was made in, after the fact.** That is what makes it wall-free: whatever file the model edits, the harness knows the kind without asking anyone.
- To help the model edit the right file, the harness searches for the text Jason pointed at in the story's file, the files that file imports directly, and the component's file, and tells the model where it found it. This is a hint. When it finds nothing (a value that is worked out, a mocked request, nothing pointed at, "add three more rows"), the model has both files and chooses. A search of file text is new: the host gets one, limited to those files.
- A change to a mock data file is written like any change to a second file. It is a step, it is undone and redone like one, and Storybook redraws.
- The step is recorded as data only. In the history it carries a small mark. Nowhere else.
- **A change that needs both** (decided by Jason on 2026-12-03). A new prop needs the story to pass it, and a renamed prop breaks the story until it is changed. An edit to a story's file made in the same turn as a code change, to keep the story working with it, is part of the real change and is committed. An edit to a story's file made by a turn that changed no code is data only.
- So Pablo keeps two versions of a story's file: the one to commit, which is the file as it was plus the edits that went with code changes, and the one on disk, which has the data edits as well. Committing puts the first into the commit and leaves the second on disk. Where a data edit and a later code-coupled edit touch the same lines, the code-coupled edit is made on both versions; if it cannot be made cleanly on the version to commit, the slower model is asked to make it there, out of sight.
- Committing leaves every other mock data file out, new ones included. They stay changed in the session's worktree for as long as the session exists; merging does not put them back.
- The count of uncommitted changes, and so the Commit button, does not count them. A session with only data changes has nothing to commit.

### What stays the same

Talking, typing, pointing, the check before showing where the page allows it, measuring what changed, undo and redo, the second look, offers. A story is a project page to all of them.

## What I decided, for Jason to check

- No fallback to the app when there is no Storybook. He said components without a story are out.
- What counts as mock data is decided by the file's name and place, not by following imports. Simple, and wrong for a project that keeps fixtures somewhere unusual; then a data change would show in the diff. Worth a setting later if it happens.
- The mark for a data-only step is in the history popover only.
- A data change is kept for the life of the session, across reloads, and goes with the session.

## Left to the builder

- How the installed Storybook is started and what flags it takes, read from the project's version. Versions differ.
- Finding a story's component from its story file.
- Whether elements in a story can be tied to source lines. In projects today they are not: pointing goes by how an element looks.
- The first check is a spike on a real project of Jason's: start its Storybook under the host, open one story bare, point at something, make one code change and one data change, and commit. If the layer does not survive Storybook's page, this design changes.

## Open

- Which project to try it on. Jason to say.
