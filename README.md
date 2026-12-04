# Pablo

A design tool that keeps you in the flow. You speak or type, and one live design changes in front of you. Every state is recorded, so you can scrub back through the session like a video.

The design is real code, in one of two places. A design made from nothing is a single React file styled with Tailwind, compiled and updated in place in the browser. Or Pablo opens a project already on your machine, runs it with the project's own dev server, and changes its files, in a copy of the code of its own until you merge.

Picking this up? Read [docs/NEXT.md](docs/NEXT.md) first: it says what matters next and where the code stands.

## Run it

You need Node, pnpm, uv, and the LiveKit CLI linked to a LiveKit Cloud project (`lk cloud auth`).

```bash
./dev.sh
```

That starts the agent and the web app. Open http://localhost:3000 in Chrome and allow the microphone.

To run the two halves separately:

```bash
cd agent && uv run agent.py dev
```

```bash
cd web && pnpm dev
```

Credentials live in `agent/.env.local` and `web/.env.local` (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). To write them from your linked project, run this in each folder:

```bash
lk app env -w -d .env.local
```

## Using it

Pablo's own interface is a small floating toolbar over the design. It follows your system's light or dark setting; the design keeps its own colours.

- **View.** The switcher in the top left chooses how the design is looked at: at its own size, centred on a plain surface (100%); filling the window; or in a tablet or phone viewport. The size beside it opens a panel for any other size. Until you choose, a page fills the window and anything smaller is shown at 100%. A component is written as just the component, with no page around it, so a button is a button.
- **Speak.** Hold Command (⌘) by itself, say what you want, and let go. What you said is sent as one message when you let go, so nothing changes in the middle of a sentence. The button in the middle of the toolbar reads "Hold ⌘" and does the same when held. Pressed with another key, Command is that shortcut as usual and Pablo does not listen. Tapping it twice, or clicking the button, keeps the microphone open instead: Pablo then acts on what it hears as you say it, and may let pass what does not sound like a request. The button says "Connecting…" for the few seconds after a page load before the agent has joined, and shows your voice as a waveform while it listens.
- **Type.** Press T, or the T button, to swap the talk button for a text box. Escape goes back to speaking. A typed message and one said with Command held are the same thing: sent on purpose, asked about once, whole.
- **Send it to the slower model on purpose.** Shift+Return in the text box, or Shift held with Command while you talk, sends the message straight to the slower model. It takes longer, tries its edit out of sight, is shown what the page measured, and puts nothing on screen until it calls a try right. "Building" shows meanwhile. Use it for something that needs thought: a rework, or a change the fast brain keeps getting wrong.
- **Every message gets an outcome.** A change, an answer in words, or a plain statement that nothing was changed, with what can be done about it: "Try again" on Return and "Think harder", which sends the same words straight to the slower model. Escape dismisses it. Pablo never lets a message pass in silence: when the fast brain does nothing about one, the slower model goes over it (`_let_pass` in `agent/pablo/director.py`). A question about the design ("should we keep the totals right aligned?") is answered in a sentence and changes nothing; a request worded as a question ("can you make this bigger?") is still a request. A message still being worked on when you send the next one is not dropped in silence either: Pablo says it stopped on it, and Return tries it again with what you were pointing at.
- List options ("should it say send, submit, create?") and each one appears in turn. Choosing one that was already shown ("send, I guess") goes back to it instantly.
- **Point while you talk or type.** With the pointer on something in the design, "this", "that" and "here" mean that thing: "make this bigger", "can you change this icon?", "remove this". No click is needed, spoken or typed: what the pointer is on goes along with the words. In text mode the text box shows it, in a dashed chip, so you can see what "this" will mean before you send. Your spoken words show in a bubble beside the pointer as you say them.
- **Saying something about nothing in particular.** The pointer only counts while it is showing over the design. Leave it still for four seconds and it is hidden, and from then on it points at nothing until you move it again; words that began while it was still showing keep it. Speaking or typing keeps a showing pointer showing, so it lasts through a long sentence. Over Pablo's own toolbar and controls it points at nothing either (`web/frame/presence.ts`).
- **Pointing is a mode, and it starts on.** The pointing button at the left of the toolbar, or S, switches it. While it is on, what is under the pointer is outlined, and a click selects it: it stays selected, shown beside the talk button, until you press Escape or click it again, and a selection wins over the pointer. Clicks do not reach the design, and neither does hovering: its hover styles do not show under the pointer while pointing is on. Switch pointing off to use the design itself: open its menus, type in its fields, see what happens on hover. The choice is kept for the next visit.
- **Measure.** Pointing also measures. The element under the pointer shows its size, its padding in green, its margin in orange and the gaps between its children in purple, each labelled in pixels. With an element selected, red lines give the distance from it to whatever you hover.
- What you say appears in a bubble beside your pointer. The name of the change it became shows above the toolbar (or "Building" while longer work is under way). The pointer is Pablo's own: an arrow, a fine cross while pointing is on, and a coloured arrow with a glow while the microphone is open (`web/frame/cursors.ts`).
- **History.** The history button opens the scrubber in a popover. Drag it to move through history, or press play to replay the whole session in a few seconds. A dot on the button means you are looking at an earlier state. Saying "how it started", "where it got" or "play it back" does the same by voice. "Start new", in the same popover, clears the session after asking once more.
- Speaking while you are looking at an earlier state continues from that state. Nothing is deleted.
- The speaker button turns spoken replies on. They are off by default.
- The sidebar button in the top left corner of the canvas opens the session log: what you said and every change it caused.
- **Only the design.** Leave the mouse still for four seconds and Pablo's own controls fade away with the pointer: the toolbar, the side panel, the view switcher and the buttons in the corners. Moving the mouse brings them back. Command+Period hides or shows them on purpose, and while they are hidden that way moving the mouse still brings them back. Holding Command to talk does not: you can speak to a bare design. They stay while you are typing in one of Pablo's own fields. What Pablo says back is not part of them and always shows: your words beside the pointer, the name of a change, the sign that longer work is under way, and what it offers when nothing came of a message (`web/src/lib/zen.ts`).
- The design can be anything: a button, a component, a landing page, a dashboard, a small app.

| Key | Does |
| --- | --- |
| Hold Command | Talk. What you say is sent as one message when you let go. |
| Command twice, or M | Continuous listening on or off. |
| T | Type instead of speaking. Escape goes back. |
| S | Pointing on or off. |
| Command+Period | Hide or show Pablo's own controls. |
| Shift+Return, or Shift held with Command | Send the message to the slower model. |
| Return | Take the first thing Pablo offers when nothing came of a message. |
| Escape | Dismiss what Pablo offers, leave text mode, or clear the selection. |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo and redo: one step back or forward in history. |
| Left, Right, Home, End | Step through history, or jump to the start or the latest state. |

These keys work wherever the keyboard focus is, including after a click on the design. They stay with the design only when it is using them: in one of its text fields, on one of its buttons or links, or when its own code handles the key.

## Projects and sessions

Pablo can also open code that is already on your machine.

### Stories

A project that has a Storybook is opened through it, and not through its app. A project with none is opened through its app, as described above. A story needs no sign-in, no real data and no routing: someone already wrote the mock data and the wrapping the component needs. What follows in this section about files, pages, previews and new components describes `main`; on this branch the list is of stories, and a component with no story cannot be opened.

- **Starting it.** Opening a session finds the project's Storybook (a `.storybook` folder: the nearest one above the folder you opened, else those inside it) and starts the installed one on a port of its own (`host/storybook.mjs`, `commandFor` in `host/runner.mjs`). A project with several is asked which, once. Nothing has to be set up in the project.
- **The picker lists stories.** They come from Storybook's own list, grouped by where Storybook files them and found by typing (`web/src/lib/stories.ts`, `web/src/components/StoryPicker.tsx`). Documentation pages are left out. The address keeps the story, so a reload comes back to it.
- **Shown bare.** The canvas goes to the story's own page, with none of Storybook's interface around it, as Storybook draws it: decorators and all. Pointing, selecting, the view switcher, undo and redo work as on any project page.
- **In the middle.** At 100%, and in the tablet and phone views, what the story draws is moved to the middle without changing its size (`web/frame/centre.ts`). Something with a size of its own (a button, a chip, a card) is centred both ways; something that fills the width is left at its width and centred up and down. Filling the window shows the story where Storybook puts it. A story that asks for Storybook's `fullscreen` or `centered` layout is left as it asks.
- **Code or data.** The file being designed is the story's component. A change to it, or to a component it uses, is the design: it is written and committed like any change. A change to what the story feeds the component (a title, a placeholder, rows of a table) is made in the story's file, or in the mock data it uses, and always works: the model is given the story beside the component, is told where the text you pointed at is written (`host/findtext.mjs`), and asks for such a change with `<data>` (`_STORY` in `agent/pablo/prompts.py`), which the agent carries out in that file as a step of the same history. Which kind a change was is decided afterwards, by the file it was made in: a story's own file, or one named or foldered as mocks or fixtures, is data (`isMockData`).
- **Data is for the session.** A step that changed only data is kept on disk in the session's copy, so the story keeps showing it, and is left out of every commit. In the history its dot is hollow, and that is the only sign. The Commit button does not count it: a session with nothing but data changes has nothing to commit.
- **A change that needs both.** A new prop needs the story to pass it. A change to a story made by the same message as a change to the design is part of the design and is committed, without the data changes around it. So a story's file can have two versions, the one on disk and the one to commit, and the host makes the second from the last commit and the changes that went with the design (`host/held.mjs`): by a merge, by words where a merge by lines will not do it (a title reworded and a line added under it), and by the slower model, out of sight, when the two kinds of change are on the very same words (`agent/pablo/reconcile.py`). If that fails too, the file is left out of the commit and the commit control says so; the rest is committed. The page tells the host which changes went with the design whenever the history changes, so going back from one takes it out again (`web/src/lib/commit.ts`).
- **What the commit will take** is listed in the commit control before you commit.

Not built on this branch: opening a component that has no story; a project that keeps its mock data somewhere not named for it will have a data change taken for code; and a session's copy of a large project still needs its packages installed before Storybook can start there, which the host does the first time and which can take minutes.

- **Workspace.** A project folder you open with "Open folder" in the side panel. It is named after the folder.
- **Session.** A piece of work inside a workspace. Each new session gets a city for a name, its own branch (`pablo/<name>`) and its own git worktree: a second copy of the code in `~/.pablo/worktrees`. Nothing a session does touches your own checkout until you merge, and sessions do not disturb each other, so several can be open in different tabs.
- **The branch a session starts from.** The plus beside a workspace asks which branch to start from, with a field that finds one by typing. The branch that is checked out comes first, then the rest, the most recently worked on first. A branch that only exists on a remote is listed as `origin/name`; choosing it makes its local branch, as checking it out would, without checking anything out. The session merges back into the branch it started from.
- **Running it.** Opening a session runs the project's own dev command in that worktree and shows the page in the canvas. Pablo does not build your code itself, so this works for whatever the project is: a `dev` script in its `package.json` (Next.js, Vite, Vue, anything), or a folder of plain HTML files, which is served as it is and reloads when a file changes.
- **A project with several apps.** In a workspace (pnpm, npm or yarn workspaces, Turborepo, Nx) Pablo runs one app at a time: the one that owns the file you picked (`host/apps.mjs`). That is the nearest folder above the file with a dev server of its own. A file in a shared package is shown in an app that depends on the package: the one you opened if you opened one, else the one already running, else the first. A script at the top that starts every app at once (`turbo dev`, `pnpm -r dev`) is never run, because then nothing says which app the canvas shows. Before a file is picked, a project with several apps runs none. Picking a file of another app stops the one running and starts that one. Under Turborepo the app is started through it (`turbo run dev --filter=./apps/name`), so tasks its dev task depends on in other packages, such as generating code, run first. An Nx project with no `package.json` of its own is started with `nx run name:dev` or `name:serve`.
- **The page a file belongs to.** When the framework gives a page its address by where its file is, Pablo reads the address from the path and opens it (`host/routes.mjs`): Next.js with either router, SvelteKit, Astro, Nuxt, and plain HTML. A page or a layout fills the canvas, as a page does. A component kept beside a page opens that page, so the app is drawing it. An address with a part that changes (`/projects/[projectId]/logs`) cannot be opened without a real value, so the app's first page shows with a note giving the pattern, and you go to one in the app.
- **The side panel.** The back arrow goes up to the list of workspaces and their sessions. A session's name is a button showing its details: project, branch, the branch it started from, the branch it merges into, when it was made, its folder. The branch button beside it shows the same branches and the state of the work, and "Change" there picks another branch to merge into. A session keeps the branch it started from: to work from another, start a new session. The menu renames or archives it. Archiving stops it running and hides it; its branch and files are kept.
- **Commit and merge.** One button, top right, is the next step: Commit while there are uncommitted changes, then Merge into the branch the session started from, then "Up to date". The dot beside a session's name shows the same thing: amber for uncommitted changes, blue for commits not yet merged, green for nothing to do.
- A folder that is not a git repository still opens. Its session works in the folder itself, with no branch and no commit button.
- A session starts from your last commit. Changes you have not committed in your own checkout are not in it, and its details say how many were left behind.

- **Starting a session.** A session opens on its components in the middle of the stage, in a list that scrolls, with a search field above it and "Create new component" under it. Typing finds a file by its name or its folders (`web/src/lib/search.ts`): several words must each be somewhere in the path, a file named what was typed comes first, and Enter picks the first. The list is every interface file git tracks or would track, at any depth, so nothing the project ignores is in it. The toolbar and the component menu at the top right appear once one is picked.
- **A new component.** "Create new component", on the start screen and at the foot of the component menu, asks for a name and makes a blank file where the project keeps most of its components, as the same kind of file (`host/components.mjs`). It is then built by speaking or typing, like a design made from nothing; an empty project file has its own instructions (`systems` in `agent/pablo/prompts.py`).
- **Diving into a component.** Picking a component is diving in: the toolbar, the history and the record are then about that file. The component is pulled out on its own: everything else on the page is hidden and it sits in the middle, at the size the app gives it. The surface around it is the colour the app itself puts behind it (the nearest thing behind it with a colour of its own, down to the page's background), so light words made for a dark page stay on dark. When that cannot be read from colours, as with a picture or a gradient behind it, and the words would not show, a plain surface they do show on is used (`web/frame/surface.ts`). It follows the page when an edit changes its colours. It is still the real, live component with the app's own props and styles. It is put in the middle at once, with whatever animation it has of its own left out of the move, so a component that animates all its properties does not glide or bounce on its way there. When the app is not drawing it at that moment, a preview of it shows instead (see below). What you say or type changes its file in the session's worktree, and the project's own dev server rebuilds it in place. The view switcher's Fill, tablet and phone show it where the app uses it instead. Undo, redo and the scrubber rewrite the file. The cross beside the name leaves the component.
- **Pointing in a project.** Pointing, selecting and measuring work on a project's page too. Pablo did not build that page, so it knows an element by its tag, text and class names. The agent matches those to a line of the file when one line plainly fits (`find_line` in `agent/pablo/pointing.py`), and otherwise leaves the model to find it by eye. Where the framework's development build remembers which component made an element (React by name, including components rendered on the server; Vue, Svelte and Astro by file), the page reports that too (`web/frame/owners.ts`): the component the element is written in, then the component that uses that one, and so on outward. In React this is who wrote each thing, not what it sits inside on the page, so a layout that only holds what a page hands it is not counted. The agent can then tell an element the file writes from one written in a component the file only uses.
- **A change that belongs to another component.** When what you ask for is written in a component the file only uses, Pablo makes the change there, in that component's own file, and you stay where you are. The agent asks the page for that file, puts the same words to it with what you were pointing at, and the result is one step of this history: undo and the scrubber put the other file back, in words too ("undo that"). A file changed this way is only ever put back while it still holds what this history left in it, so work done after diving into it is never overwritten. Above the toolbar it then says where the change was made, with a button labelled Open and a return-key sign: the button or Enter dives into that component, the same as picking it from the list. Enter takes the offer only while it is the last thing that happened (nothing said, typed or changed since, and not gone back past) and Enter means nothing else where the keyboard focus is: from the text box only while it is empty, and never from another field, button or link. Escape turns the offer down. A back arrow then shows beside the component's name, top right, and returns to the component you came from; after several in a row it goes back one at a time. The way back is kept in the address, so a reload keeps it; picking a component from the list or leaving it clears it. When the change cannot be made from here (the component has no file in the project, or the file it named passes the change on more than once), Pablo says where it belongs and the same offer opens that component with your words carried along, to be made there. Which component that is depends on the change: a change to one thing itself belongs to the component it is written in, and a change to how things are arranged (their order, the room between them, adding or removing one) belongs to the component that uses them, which may be further out than the file you are in. The agent names the component and where the file imports it from (`<elsewhere>` in `agent/pablo/prompts.py`), and the page finds its file among the project's files without reading any configuration (`web/src/lib/elsewhere.ts`): a relative import from the file that has it, any other import by the end of its path, then the file that defines a component of that name, which the host looks up since a file is often not named after what is in it (`host/defines.mjs`), then a file named after it. Of several, the one nearest the file you are in. A component that comes from a package has no file to open, so the change then goes to the component that uses it, never to a piece it is made of.
- **When an edit breaks the project.** A change that would leave a script file unreadable as code (a tag closed with the wrong name, a stray brace) is never written: the host reads it with TypeScript's parser first (`host/syntax.mjs`), so the project never shows it, and the change is made again. It only says so when the file read fine before the change, and it leaves every other kind of file to the project's dev server. After a change is written, Pablo asks the page whether it is showing an error, such as the dev server's build error. If it is, the previous content of the file goes back and the change is tried again, or, for a change made in another component's file, taken back with a message saying so. Only an error that is new since the change counts (`web/frame/errors.ts`): something the page's error display shows now and did not show before, and that is actually on screen, or an error thrown since that the page had never thrown before. A dev tool's own panel that was there all along, or a request the app fails every few seconds, undoes nothing. A change that builds but breaks when it runs can still be visible for a moment before it is taken back, unlike in a scratch design, which is checked out of sight first.

- **A component the app is not drawing gets a preview.** Pablo finds what a file draws from the framework's development build: by component name in React, by file in Vue and Svelte. When the component is not on the screen the app is showing (a closed popover, another route, something no screen uses yet), Pablo shows a page that draws just that component with example content. The agent writes that page the first time, from the component's source and the places the app uses it, which takes a few seconds. After that it is kept and opens at once. A preview that breaks, on the first attempt or later when the component's inputs change, is written again with what went wrong, up to three times. Fill, tablet and phone still show the app itself.
- **Where previews live.** In folders named `pablo-preview` inside the session's copy of the project, served by the project's own dev server, so the component has the project's real styles and fonts. Pablo writes the page around the preview and the agent writes only what is drawn. Git is told to ignore those folders through the repository's own `.git/info/exclude`, which no project file tracks, so previews are never committed or merged.
- **Which projects get previews.** Adding a page is the one step that depends on the framework, so each kind of project has a small recipe in `host/preview.mjs`. Next.js is built, with either of its routers. In a project with several apps the preview goes into the app that owns the file, which is the app running. In any other project the whole app shows with a note saying so, and the component is pulled out when the app comes to draw it. A plain HTML file is its own page, so it shows whole.

Not built yet: building a project's change out of sight and showing it only once it works (it would take a second copy of the project with a dev server of its own, or holding back hot reload for the page on screen while a hidden one takes the change first), previews in projects that are not Next.js, changing a preview's example content by voice, and pull requests. An app that needs signing in shows its sign-in page in the canvas, and signing in there has not been made to work. Nx projects whose targets are worked out by plugins, with none written in `project.json`, are not recognised as apps.

`host/server.mjs` does all of this, with `host/apps.mjs` choosing the app, `host/routes.mjs` the page, `host/runner.mjs` running it and `host/git.mjs` the branches. It is a small server on this machine only, started by `./dev.sh`. It keeps its list in `~/.pablo/state.json`, answers only requests from Pablo's own page that carry a secret kept in `~/.pablo/token`, and stops every dev server it started when it stops. `host/proxy.mjs` sits in front of each project's dev server so the page can be shown in the canvas and given Pablo's layer; hot reload passes straight through. That layer is `web/frame/layer.ts`, built by `pnpm frame` along with the canvas. On the agent's side a project file gets its own instructions (`_PROJECT_RULES` in `agent/pablo/prompts.py`): keep the file's imports, exports and conventions, and never replace it whole. Previews are written by the slower model from `agent/pablo/preview.py`, and `web/src/lib/preview.ts` is the order they are opened, written and checked in.

## How it works

```
browser                                   agent (Python, LiveKit Agents)
  microphone  ── audio ───────────────▶   speech-to-text (streaming, interim words)
                                           │
                                           ▼
                                          Director: decides when a clause has settled
                                           │
                                           ├─ fast brain: small edits, going back, replay
                                           └─ slow brain: larger structural changes, in steps
                                           │
  canvas frame ◀── states (text stream) ──┘
    renders each new state off-screen first;
    shows it only if it works, in place
  timeline: every state, saved in the browser
```

- `agent/pablo/director.py` is the edit loop. It reads the transcript as it streams and does not wait for the end of a turn. Calls to the fast brain race: each question is asked twice, a newer question never waits for an older one, and the first answer wins.
- The fast brain edits by line number (`<sub line="12">Send ==> Submit</sub>`), which keeps its replies to a few tokens. The slow brain uses search-and-replace blocks and whole-file rewrites.
- A garbled edit, or one that names a line one off, is not dropped: the edit lands on the neighbouring line when that is unambiguous, and otherwise the fast brain is asked to issue it again.
- Designs need no import lines: React and every lucide-react icon are already in scope in the canvas.
- Pointing works through source lines. The canvas compiles each design so that every rendered element carries the line it was written on (`web/frame/compile.ts`), and `web/frame/pointer.ts` reports the element under the pointer and draws the outline. `agent/pablo/pointing.py` remembers where the pointer rested and hands the brains what was pointed at while the words were being said, with the line to edit: what was pointed at then, not where the pointer has got to by the time the model is asked. Typed words have no moment they were said, so the page sends what the pointer is on along with them. When a loop draws the element several times, it says so, and which copy was meant.
- `agent/pablo/brains.py` calls the models through LiveKit Inference. `agent/pablo/prompts.py` holds the prompts.
- `agent/pablo/budget.py` counts what was sent to each model in the last minute, so the edit loop slows down before the service's per-minute limit instead of being refused. See [Cost and credits](#cost-and-credits).
- `agent/pablo/models.py` holds the models that can be chosen for each kind of work and what the designer chose. `agent/pablo/usage.py` works out how close Pablo is to each of the service's limits and tells the page when that changes. `web/src/components/ModelPicker.tsx` (on the menus in `Menu.tsx`) and `UsageMenu.tsx` are the two toolbar buttons that show them. See [Models and usage](#models-and-usage).
- `web/frame/` runs inside the canvas frame. It compiles the design with Sucrase, checks each new state off-screen, and swaps it in with react-refresh so the DOM and component state survive.
- `web/src/lib/usePablo.ts` connects the room, the frame and the timeline.

The fast and slow brains are a stand-in for LiveKit's own fast-brain and slow-brain support, which is not released yet.

### What Pablo sees

Code is not what the designer looks at, so after every state the canvas reads back what it actually drew and sends it to the agent (`web/frame/look.ts` reads the page, `web/frame/seen.ts` compares two readings):

- For each element: its size and place, what it shows (its own words, what a field holds, which picture or icon), whether it can be seen and if not why (not displayed, fully transparent, no size, covered by something, facing away or clipped), and every style the browser computed for it. Nothing is picked out as mattering: all computed styles are compared, with colours turned to hex.
- What differs from the state before, element by element. A style an element hands down to what is inside it is reported once, where it starts. A change to an attribute that is not drawn (a tooltip, a link's address) is kept apart from what can be seen.
- Which element is which. An element is told by how it looks (its tag, classes, attributes and words) before by which node it is, because a framework reuses nodes as it suits it: put a button in before another and the old button's node becomes the new button. To the designer a button was added and the other moved, and that is what is reported. One written out again a little differently is still the same thing when it has the same tag and shows the same words, and one given another tag where it stands is said to have been that ("was a `<div>`"), with what it holds not gone. An element that shows only icons is known by their names.
- Something new is reported once, by its outermost element, with what it holds: the things inside it that say or show something, by name, and a count of the parts without words (a bar, a line, a shape).
- Which element a change was about. The agent knows which lines of the file an edit changed, and the page knows the line each element is written on, so the element the edit was made to is described first. Without that, a change that only resizes its target ("make the dot bigger") cannot be told from the things it pushed aside.
- Whether the change stayed with what was pointed at. The page says where in itself the thing pointed at or selected is, and its size, and where each change happened. What changed in itself somewhere else is then said apart ("Outside what was pointed at: ..."), and so is the element the edit was written on when that is somewhere else, though all that shows of it is another size. When nothing about the thing pointed at changed, that is said first. Things that only moved or resized because of the change are not counted as outside. This is evidence for whoever judges the change, not a rule: "add a label beside this" is meant to change something outside it. A place in the page holds only for the page it was pointed at on, so a later step of the same answer is not held to it.
- What changed without being drawn as the page stands. Three kinds can be told, and each is reported apart from what can be seen ("Changed without showing: ..."): an attribute that is not drawn (a tooltip, a link's address); what an element does when it is clicked or typed in, told by a mark of each handler's code that differs when the code does; and how things look in a state the page is not in (hovered, focused, in a window of another size), told by the style rules that apply to nothing at the moment (`web/frame/unseen.ts`). The page cannot say what these now do, only that they changed. Handlers are read from React, which is what a design made from nothing is written in.
- A change that draws nothing may still have changed what the design does: what a click opens, what a field accepts. The page cannot measure that. The agent then gives the lines of the file that were taken out and put in, as the only evidence there is, and tells the designer that the code changed and it may behave differently.

The agent turns that into a sentence (`agent/pablo/seen.py`): what changed and by how much, or "Nothing in view changed." It shows under the change's name as the change lands and stays with the step in the session panel. A step's name is what the model meant to do; this is what happened. When nothing in view changed, the caption says so in place of the name.

Three things are kept out of a reading because they are not the design's doing:

- **The window.** The same page is drawn differently in a window of another size, or sitting another way in it (centred or filling it, a component on its own or in its app). Two readings are compared only when they were taken the same way. After the window changes, the page is read again without calling anything a change, so the next change is measured from there. A page that is not showing is told nothing about its size, so a timer looks too. Before 2026-12-02 the first change after a resize was reported as everything having moved, and style changes on what had been out of view were missed.
- **Pablo's own pointer.** It changes the cursor over every element while it selects, is talked to or rests. The page is read with those taken off for the moment of reading (`web/frame/modes.ts`), so a cursor is only reported when the design's own cursor changed. And while pointing is on, the design does not see the pointer at all: a clear sheet lies over it and takes the pointer, and what is under it is looked up (`shield` in `web/frame/pointer.ts`). Without that, whatever the pointer rested on was read with its hover colours, and those were reported as changes an edit had made. In the first two measuring runs that was five of the nine turns marked wrong in one, and four of ten in the other: a button's background "changed" because the pointer was on it. With pointing switched off the design has the pointer again, hover included, and a reading taken then can still show it.
- **A state the designer went to by hand**, which is read so that Pablo knows what is on screen, and never reported as what that state did.

The same reading runs on a project's own page, through Pablo's layer (`web/frame/layer.ts`): the page is read before a file is written and again once the dev server has rebuilt it. Seen working on 2026-12-02 on a small Next.js project: a change to a component's file was measured after the dev server rebuilt it. When the page reloads whole between the two readings there is nothing to compare, and that change goes unmeasured.

The reading goes to the models with every question (see [What Pablo remembers](#what-pablo-remembers)), and a change that it shows went wrong is gone over again (see [Looking again](#looking-again)).

What it cannot tell: a change inside a picture, a canvas or a video; a change that is only visible on hover or focus; and anything outside the part of the page in view (on a very large page only the first 1,500 elements are read, and styles only for up to 400 in view).

A design made from nothing sits on the canvas at its own size, in the middle. Its container is as wide as the canvas, so a width given as a share of what holds it (`w-full`, with or without a maximum) is what it would be on a page.

### What Pablo remembers

Every question to a model carries the conversation so far and what is on screen now, so a question is not the first one each time.

- **The turns** (`agent/pablo/turns.py`). The edit loop keeps the conversation as turns: what the designer said, what Pablo did about it, what the page then measured on screen, and what Pablo said back. What a change did is taken from the page's measurement and never from the name the model gave it, so a change that showed nothing is on record as that. A model is given the latest of them like this:

  ```
  designer: make the name bigger
  pablo: made s8 "Bigger name". On screen: <h2> "Alex Rivera": font-size 17px → 22px, line-height 25.5px → 33px, height 25.5 → 33 and 1 more; 3 other elements moved or resized.
  designer: give the button a tooltip
  pablo: made s9 "Tooltip added". On screen: Nothing in view changed. Changed without showing: title on <button> "Follow".
  designer: what does the button say
  pablo: said "It says Follow."
  designer: make the card wider
  pablo: tried "Wider card" and could not apply it: line 3 does not contain 'w-72'.
  designer: hmm let me think
  pablo: did nothing: judged there was nothing to do yet
  ```

  Also on record: a state that did not draw and was taken away, with its repair; going back to an earlier state; an edit that left the file as it was; words let go unasked. The rest of a sentence whose beginning was already acted on is marked as going on. A question gets at most the latest 12 turns and 2,400 characters of them, whole turns only.
- **The screen** (`screen` in `agent/pablo/seen.py`). The page's latest reading of the state on screen: the size of the view, and each element in view with the line it is written on, its words, its size and where it sits, and why it cannot be seen when it cannot. Up to 40 elements are listed and the rest counted. It is left out when the page has not yet reported on the state that is on screen. A state the designer goes to through the history is measured too, and nothing is said of it: what differs from the screen before says nothing about what that state did.
- **Picking a session up again.** The page saves what each state was measured to do, and sends it when an agent joins a session under way. The turns that changed something come back; words nothing was done about, and what Pablo said, were not saved and do not.

The prompts no longer tell the model that the file is exactly what is on screen, and they ask it to go by what was measured when the designer says something did not work or asks again.

Seen working in a browser on 2026-12-02 with a scripted stand-in for the model, because the LiveKit credits were used up: the turns, the screen and the picked-up session all reached the model as above. Whether real models follow the conversation better with them has not been tested. On a project's own page a state reached through the history is not measured.

### Undo and redo

Going back never deleted anything: the file and the screen go back, and every state stays in the history. What was missing is that the models were still told the undone changes as done, so a model believed something was on screen that the designer had just taken off it.

Now every question is asked from where the designer is (`standing` in `agent/pablo/doc.py`, `_record` in `agent/pablo/director.py`). The states that are part of the design are the one on screen and every state it was built on. A change that is not among them is told as undone, with what it did then, and a last line says where the designer has gone back to:

```
designer: make the name bigger
pablo: made s44 "Bigger name", which the designer has since undone: it is not in the file or on screen now. On screen then: <h2> "Alex Rivera": font-size 17px → 22px, ...
now: the designer has gone back to s43 "Profile card". That is what is in <file> and on screen. What was made after it is undone, and comes back if they go forward again.
```

The list of states marks it "(undone)" too. Redo puts all of that back as it was, with nothing to remember: it is worked out each time from where the designer is. Going on from an earlier state leaves what was gone back from marked undone for good, and so does going back by asking ("go back to before it got wider").

A change the designer went back from is not gone over again. They have judged it, and a fix from the judge or a second look landing on what they went back to would undo their undo.

Seen working in a browser on 2026-12-02 with a scripted stand-in: two changes, Command+Z, a question (the model was given the earlier file, the change marked undone and the `now:` line), Shift+Command+Z, another question (the later file, and no marks). Not tried with a real model, so how well a model uses this is not known.

### Checking before showing

On a design made from nothing, no edit reaches the screen before the page has drawn it out of sight (`_draw_first` in `agent/pablo/director.py`, on the hidden canvas described under [Looking again](#looking-again)). Two things are certain enough to hold an edit back, and neither takes judging:

- **It does not draw.** The slower model repairs it, up to twice, each repair drawn out of sight too. What goes on screen is the repaired file under the edit's own name, and the designer never sees the broken one or a step for it in the history. The caption reads "Fixing" meanwhile.
- **It would draw the same as what is on screen.** Showing it would put a named change in front of the designer that changed nothing they can see.

"Draws the same" means the page can find nothing the edit changed. An edit that changes something that is not drawn as the page stands is shown at once, because the page can tell that it changed: a tooltip or a link's address, what a click does, how something looks when hovered or focused or in a narrower window (see [What Pablo sees](#what-pablo-sees)).

An edit that is held back is not lost. It is kept with the turn, the record says it was not shown and why, and the second look starts from it as its first try: the slower model is told what it measured and may call it right, try something else, or say why it cannot be done. When it finds nothing better, the held edit is shown after all, with what was measured, which says that nothing in view changed. That an edit draws the same is not proof that it is wrong (a handler that calls a function whose code changed looks the same to the page), so the designer gets it and judges it, and is not told it could not be done. An edit that did not draw is never shown that way.

What is not decided here is whether an edit that draws is the right one. And what the hidden canvas cannot tell is never held back: when it does not answer within a second, or fails for a reason of its own, the edit is shown as before.

What it costs, measured on 2026-12-02 in a Chrome showing the page, with a scripted stand-in for the model, over 18 edits (before handlers and the styles for other states were read, which added nothing that showed in the three edits timed after): the page spends 0.10 to 0.14 seconds drawing and measuring an edit (0.04 when it does not draw), and the designer waits 0.15 to 0.36 seconds longer for a change to show, the rest being the trip from the agent to the page and back. The hidden canvas keeps showing the last edit it drew, so the next one is not preceded by drawing what is on screen again. Each `checked` line in the session record says how long the designer waited and how much of it the page took. In earlier runs that day, before the timing was recorded, about one check in ten took over half a second and one got no answer in time; the cause was not found, and those edits were shown unchecked.

`PABLO_CHECK_FIRST=0` switches it off. A project's own page cannot do this, because its dev server builds the real file: there an edit is shown and measured afterwards, as below.

Not done: the wait could be about halved by having the page do the check as part of putting a state on screen, which would save the trip back to the agent.

### Looking again

Once the page has measured a change that is on screen, the edit loop checks whether the turn went wrong, and if it did, the slower model goes over it out of sight. An edit that was held back before it was shown comes here too.

- **What counts as wrong for certain** (`trouble` in `agent/pablo/turns.py`) is that the words came to nothing on screen: an edit could not be applied or left the file as it was, a state did not draw and was not repaired, or an answer came to nothing, and nothing of the turn is left standing. A turn that left something on screen is never wrong for certain, whatever else it tried along the way, and neither is a change that drew nothing: it may be a tooltip, or what a click does. Whether what is on screen is what was asked takes judging: see [Contained changes](#contained-changes). A turn where the model judged there was nothing to do is not gone over: no measurement can say whether that was right. Only the latest turn is checked, and each turn once.
- **The designer saying so.** The fast brain can hand a change over with `<rethink>`, when the designer says it did not work or asks again and the turns show the attempt already failed.
- **The second look** (`_look_again` in `agent/pablo/director.py`). The slower model is given the conversation, the screen and what went wrong. It replies with one thing at a time: an edit to try, `<done/>`, `<fine/>` (what is on screen already does what was asked, as when something that is not drawn was asked for), or a sentence saying why it cannot be done. An edit is not shown. The page draws it out of sight and measures what it would change, and the model is asked again with that measurement. Only `<done/>` puts the edit on screen, as one more step of the history. It may try three edits, and one it has already tried is not drawn again; after that the designer is told it could not be done.
- **Out of sight** (`web/src/lib/tryout.ts`), for a design made from nothing. A second canvas, the same as the one on screen and the same size, sits behind the stage. It draws what is on screen now, then the edit, and reads back the difference with the same code that measures every state. The edit loop goes on taking words meanwhile, and if the design has changed by the time there is a fix, the fix is let go.
- **On a project's own page** nothing can be drawn out of sight, because the project's dev server builds the real file. There each try is a step on screen. A second try takes the place of the first, and each is measured from the state before any of them (the page keeps the readings of the last few states, `Readings` in `web/frame/seen.ts`). A try that is not called done is taken back, which shows in the history as going back. Words that arrive meanwhile wait, as they do for the builder: a try takes about a second, the time the dev server needs to rebuild.

While it runs the caption reads "Looking again" with what went wrong.

Seen working in a browser on 2026-12-02 with a scripted stand-in for the model. On a design made from nothing: a change that showed nothing was noticed, an edit was tried out of sight and measured (the hidden canvas measured exactly what the visible one then showed), and it landed 0.4 seconds after the trouble was noticed. On a small Next.js project: a first try that showed nothing was replaced by a second that was measured from the state before both and kept; and three tries that did nothing ended with Pablo saying so and the file put back. With real models, later that day, on a design made from nothing: a tooltip the fast brain twice failed to write was tried out of sight by the slower model, measured as changed without showing, called done and put on screen, 2.6 seconds after the failure. The other cases have not been seen with real models.

Not built: asking the page to measure a chosen element in full, so the model works from the screen reading and from what its tries measured. A fix starts from the file as the failed change left it, and a try that is taken back leaves that failed change in place. The hidden canvas shows the design in its starting state: a menu the designer has opened on screen is closed there. A change made in another component's file is not gone over.

### The slower model, sent to on purpose

A message sent with Shift (`_to_slower` in `agent/pablo/director.py`) is not asked of the fast brain. It goes to the same loop as a second look: one operation at a time, each edit drawn out of sight and measured before the model may call it done, at most three tries. What was pointed at goes with it, as it now does on every second look.

- **What it offers.** When something cannot be done as asked, or it is not clear which of several things is meant, the slower model can reply with `<ask>`: one sentence saying why, and up to two things it could do instead, in the designer's own kind of words. They go on the card in place of "Try again" and "Think harder". The first is taken with Return. Taking one sends it back to the slower model, with what was pointed at.
- **When it stops.** After three tries, when it says a try is right, when it says why it cannot be done, or after 60 seconds in all (`LOOK_BUDGET_S`), whichever comes first. Out of time, the designer is told it stopped and that nothing was changed.

Seen working in a browser on 2026-12-02 with a scripted stand-in: a message sent with Shift+Return, the card with two offers, Return, and the offer carried out. Not tried: Shift held with Command and a real voice, and a real model, so whether models make good offers is not known.

- **What it may look up**, three things at most, before or between its tries (`_look_up`). Looking up is not trying, and does not use up a try.
  - `<measure line="N"/>`: what the page drew for the element written on that line: its size, its place, and the styles that make it look as it does, which are the ones a bare element of the same kind on the same page does not have (`measureLine` in `web/frame/look.ts`). For the button of a small card that is about 470 characters: its background, corner radius, text colour, font size, line height, margin and padding. It works on a project's page too, wherever the page knows the line an element is written on.
  - `<read file="path or name"/>`, on a project: another file, by its path or by part of its name (`pickPath` in `web/src/lib/search.ts`). When several files fit as well as each other, or none does, it is given the nearest names in place of a file. At most 6,000 characters of a file are given.

Seen working in a browser on 2026-12-02 with a scripted stand-in: the measurement of a button, asked for by the model and given back to it. Reading a file has only been tested in its parts: the question from the agent, choosing the file, and what the model is then given. It has not been seen on a real project.

Not built: searching inside files for a piece of text. A file is found by its name. Where Pablo sits on top of a coding agent, work across a repository is that agent's.

### Contained changes

A change should do what was asked and nothing else, and taking one thing back should not lose the rest.

- **Taking back one change** (`agent/pablo/undo.py`). History is whole files, so going back to a state used to undo everything done after it. The fast brain now has `<undo id="s12"/>` beside `<show id="s12"/>`. An undo puts only that state's change into reverse, on the file as it is now, and leaves every line the change did not touch. It lands as a step named "Undid: …". `<show>` is for the design as it was at an earlier point, or for choosing among options that were just on screen. When the lines a change touched have been changed again since, it cannot be told apart by lines, and the fast brain is asked to take it out by hand instead.
- **The judge** (`_judge` in `agent/pablo/director.py`). Whether a change is what was meant is the designer's to say: they are looking at it. So the judge is not asked about every change. It is asked only where something measured speaks against one (`reason_to_judge` in `agent/pablo/turns.py`): part of the edit left the file as it was; the page measured a change, in itself, outside what was pointed at; or the change drew nothing and nothing that is not drawn was set either. Then the slower model is given the conversation, what was asked and what was measured, and replies `<ok/>` or says what is wrong: something asked for that did not happen, or something changed that was not asked for. It is not given the file: it goes by what was drawn. It is told to pass anything it cannot tell, since a wrong alarm costs more than a missed one. What it finds wrong goes to a second look and is kept with the state. It runs after the change is on screen and holds nothing up; a verdict on a turn the designer has already moved on from is let go. It is the slower model so that the model that made a change is not the one to vouch for it.
- **Names that are not what happened.** A state's name is what the model meant to do, and the list of states the models are given shows names. Where it is known that a state did something else, the list says so beside the name: "showed nothing", "changed only what is not drawn", "in doubt" with the reason, or "taken back".

A change that drew nothing goes to the judge with the lines of the file that changed. One where the page could tell that something not drawn was set, a tooltip or what a click does, does not: nothing is measured against it.

Until 2026-12-03 the judge was asked about every turn that changed something. In the measuring run made after the page stopped reading hovers as changes, that was 30 questions to the slower model over 36 turns. On the 25 of them with nothing measured against the change it caught nothing, and raised one false alarm, which sets off a second look at a design that was right. On the 5 with a reason it caught one and raised none. The two earlier runs looked better for it (8 caught), but most of what it caught there were the hover changes that had not happened. When a second look that the judge set off comes to nothing, the designer is not told the change "could not be made": it is on screen, they have not complained of it, and the judge can be mistaken.

Seen with real models on 2026-12-02, on a design made from nothing: asked to "lose the grey on the price", the fast brain replied with an undo of the state that made it, in 0.3 seconds, and the two changes made after it stayed. Asked to lose a tooltip whose line had since moved, the undo could not be done by lines and the fast brain took it out by hand. In the first measured comparison (see [docs/NEXT.md](docs/NEXT.md)) the judge agreed with the referee on all 27 turns it saw. Two of those were wrong: a search bar built without the dropdown that was asked for, and a "Command K hint" that was only room made for one. The judge said so both times, and the second look put each right at its first try.

Not built: an undo of a change made in another component's file; an undo that works on what a change did to one element when the same lines were changed again; showing the designer the judge's verdict.

## Settings

Set these in `agent/.env.local` to change models. A model chosen from the toolbar (see [Models and usage](#models-and-usage)) comes before the `…_MODEL` setting of its kind:

| Variable | Default | Role |
| --- | --- | --- |
| `PABLO_FAST_MODEL` | `deepseek-ai/deepseek-v4.1-flash` | Small edits. Chosen for the lowest and steadiest time to first edit. |
| `PABLO_SLOW_MODEL` | `google/gemma-4-31b-it` | Structural changes and repairs. Chosen because it reliably finishes multi-step builds. `google/gemini-4-hydrogen` builds richer results and takes two to three times as long. |
| `PABLO_CHECK_FIRST` | `1` | Draw every edit to a design made from nothing out of sight before it is shown, and hold back one that does not draw or draws the same. `0` shows edits as they come. |
| `PABLO_FANOUT` | `2` | Identical fast calls raced per set of words. A single call is slow about one time in eight; the best of two almost never is. Set to `1` to halve the fast brain's cost. |
| `PABLO_TPM_LIMIT` | `600000` | The limit on tokens a minute that each LLM has. The default is what LiveKit documents for its free plan. Pablo slows down as the fast brain's model nears it. Used until LiveKit states a model's limit itself, which it does with a refusal. Your project's figures are in LiveKit Cloud under Settings, Usage and limits. |
| `PABLO_RPM_LIMIT` | `100` | The limit on requests a minute that each LLM has. |
| `PABLO_STT_LIMIT`, `PABLO_TTS_LIMIT` | `5` | Connections a speech-to-text or text-to-speech model allows at once. LiveKit does not report these, so they are only ever settings. |
| `PABLO_STT_MODELS`, `PABLO_TTS_MODELS`, `PABLO_FAST_MODELS`, `PABLO_SLOW_MODELS` | none | More model ids, separated by commas, to offer under More models for that kind. A `local:<name>` id is a model on this machine. |
| `PABLO_USAGE_URL` | LiveKit Cloud's Usage and limits page | Where the usage panel's See all link goes. |
| `PABLO_AGENT_NAME` | `pablo` | The name the agent registers under and the page asks for. Set it in both `agent/` and `web/` to run a second copy of Pablo beside the first, for trying changes out, without either taking the other's rooms. |
| `PABLO_STT_MODEL` | `deepgram/nova-3` | Speech-to-text. |
| `PABLO_TTS_MODEL` | `cartesia/sonic-3` | Spoken replies. |

### Running the brains on your own machine

Either brain can run locally instead of through LiveKit Inference, which costs no credits. Start any server that speaks the OpenAI chat API (LM Studio, llama.cpp's `llama-server`, Ollama, an MLX server) and name the model with a `local:` prefix:

```
PABLO_LOCAL_URL=http://localhost:1234/v1
PABLO_FAST_MODEL=local:inkling-2-mini
PABLO_SLOW_MODEL=local:inkling-2-mini
```

`PABLO_LOCAL_URL` defaults to `http://localhost:1234/v1`, which is LM Studio's. The two brains are set separately, so one can be local and the other not. Speech-to-text, spoken replies and the room itself still go through LiveKit. Measure a local fast brain with `tools/voice_probe.py --standard` before relying on it: the default answers in about 0.3s.

## Latency

Measured with `tools/voice_probe.py --standard` on 2026-11-29, from the end of a spoken phrase to the change on screen:

| | First build | After the latency work |
| --- | --- | --- |
| Typical (median) | 1.06s | 0.71s |
| 90th percentile | 1.79s | 0.97s |
| Worst of 30 phrases | 3.6s | 2.0s |

About 0.5s of the typical delay is audio transit and speech-to-text, and about 0.3s is the fast brain. Going back to a state already shown usually lands before the phrase has finished.

Measured again on 2026-11-30 with pointing in place: every phrase of the standard script still changed the design, and the fast brain's share was 0.36s (median). That run's speech-to-text was slower than usual, so its totals (median 0.93s) are not comparable with the table.

Acting this early means acting on words speech-to-text may still change. When it corrects words that already caused a change, Pablo undoes that change and puts the corrected words to the fast brain again.

## Cost and credits

Every model call is billed to the LiveKit Cloud project as LiveKit Inference usage. The free Build plan includes $2.50 of Inference credits, which is roughly an hour of designing. When the credits run out, every model call is refused and Pablo says so on screen. The benchmark tools below call many models and can use the credits up quickly, especially `bench lab` with the larger models.

### Models and usage

Two buttons at the right end of the toolbar.

**The model button** names the fast brain's model, since that is the one asked on every few words and so the one that most shapes how quick Pablo feels and how well it follows. It opens a menu of the four kinds of model (speech to text, spoken replies, the fast brain, the slow brain), each with the model it uses. Each kind opens a menu of its own:

- A few models to choose from, with the one in use ticked. The number keys pick them while the menu has the focus.
- **Effort**, where the model has a reasoning control: how hard it is asked to think, or Default to leave that to the model. The SDK knows which models have the control and the least each takes.
- **More models**: the rest of what LiveKit Inference serves for that kind, plus any ids in `PABLO_<KIND>_MODELS`.
- **Fast mode**, on the fast brain only: ask twice over and take whichever answers first. It is quicker and uses twice the requests. It is `PABLO_FANOUT` by another name: on is 2 (or the setting, if higher), off is 1.
- **Reset to default**: forget what was chosen for that kind, so it goes by its settings again.

A change applies to the next request, in every open room, and new rooms start with it. What was chosen is kept in `~/.pablo/models.json`. The models on offer are taken from LiveKit's [models page](https://docs.livekit.io/agents/models/inference/) as read on 2026-12-01, in `agent/pablo/models.py`; the service has no list to ask for. Only Deepgram Nova is known to hear the way Pablo needs, word by word; the other speech-to-text models are offered untried.

**The usage ring** fills as Pablo nears the nearest of LiveKit's limits, with the share in use written inside it: green, orange from 60, red from 85. It opens a panel with a bar for each of the three fullest limits and a link to LiveKit's Usage and limits page for everything else (`PABLO_USAGE_URL` points the link somewhere else).

What LiveKit Inference limits, from its [quotas page](https://docs.livekit.io/deploy/admin/quotas-and-limits/) as read on 2026-12-01, and what the bars are:

| Kind | The limit | Counted | The bars |
| --- | --- | --- | --- |
| Fast and slow brain | Tokens a minute and requests a minute, over a sliding 60 seconds | For each model by itself | One bar for requests and one for tokens, for each brain: Pablo's own count of what it sent that model in the last minute. LiveKit's figures replace it whenever LiveKit gives them. Asking on every word can run out of requests before tokens, and the edit loop slows down by whichever is nearer. Two brains on one model share its minute, and its bars. |
| Speech to text, spoken replies | Connections open at once | For each model by itself | The rooms open on this computer that hold a connection to that model, out of the number allowed. A refused connection shows as full for a minute. |
| All of them | The project's monthly Inference credits | One sum for the whole project | Known only when a request is refused for it. The ring then shows full and the panel says so: another LiveKit model does not help, since they all draw on the same credits. |

So moving a brain to another model does buy a fresh minute, and moving speech to another model does buy fresh connections, but nothing gets round used-up credits except a model on your own machine.

LiveKit has no API for reading a project's usage: the figures are on the Usage and limits page of the project's settings, which is why the panel links there. The SDK's source says the service stamps a model's limits and counts on every chat reply, and Pablo reads them from there (`listen` in `agent/pablo/brains.py`). That has not been seen working: when it was written the project was out of credits, and a refusal for credits carries none of those figures. Until it is seen, treat every figure as Pablo's own count. The count only knows about requests made from this machine by the agent. The dashboard's usage column is the peak over the past days, not what is in use now, so it does not match the bars, which are the last minute.

**Two more models run without being chosen.** A LiveKit session starts with LiveKit's turn detector and its adaptive interruption model switched on, and Pablo's session has not switched them off. Each holds one connection for each open room (5 at once on the free plan), has its own requests-a-minute limit, and has a monthly allowance of requests that is separate from credits (7,500 and 40,000 on the free plan). Pablo makes no use of either: the turn detector decides when a speaker has finished so a model can reply, and the Director decides that itself from the words as they arrive; adaptive interruption decides whether speech over a spoken reply is a real interruption. When either is refused the session carries on without it (a smaller turn detector on this machine; any speech interrupts a spoken reply), so they do not stop Pablo and the ring does not count them. Their monthly allowances can be read only on the dashboard. They can be switched off with `turn_handling` on the `AgentSession` in `agent/pablo/main.py`; that has not been done or tried.

### The per-minute limit

Separately from credits, LiveKit Inference refuses requests to a model once a project has sent it a set number of LLM tokens, or made it a set number of LLM requests, in any 60 seconds. Asking on every word reaches that quickly: each request carries the instructions and the whole file, and the service counts it in full even when Pablo cancels it a moment later. On a 260-line project file one request is about 5,500 tokens, so the 100 requests a minute of the free plan come to about 550,000 tokens: with its 600,000 tokens a minute, the requests run out first. A project whose token limit is lower runs out of tokens first (200,000 allows roughly 36 such requests a minute).

Pablo keeps the same count the service keeps and slows down as the minute fills:

| Share of the limit used | What changes |
| --- | --- |
| Under half | Nothing. Every new word is asked about, twice over. |
| Half | Each question is asked once instead of being raced. |
| Three quarters | Only the end of a phrase is acted on, not each word. Typed instructions always count as the end of a phrase. |
| Another request would pass nine tenths | Pablo waits, says how long on screen, and asks about the same words once there is room. |

If the service refuses a request anyway, Pablo takes the limit and the count the refusal reports, waits, and asks again, so the words are not lost. A refused request is not sent again at once: left to itself the SDK would send it up to four times, which only adds to a full minute. Other failures are still tried again, and every try is counted. The level changes are logged by `pablo.director` as `budget eased: …`.

Each model has its own limit, and the edit loop goes by the fast brain's. The limit is the project's, and every room runs in its own agent process, so the count is shared: each process appends to `~/.pablo/tokens.log` (under `PABLO_HOME` if that is set), with the model each request went to. It only knows about requests made from this machine by the agent; the benchmark tools do not add to it yet. Set `PABLO_TPM_LIMIT` and `PABLO_RPM_LIMIT` to your project's figures. A limit LiveKit states is kept in `~/.pablo/limits.json` and used in place of the setting for a day, after which it has to be stated again: a limit that was raised since brings no refusal to say so.

With a large file, sustained speaking spends most of its time at the "end of a phrase" level. The limit itself is what makes that so; the ways past it are sending less of the file with each request, not asking about fragments that cannot be an instruction yet, or a plan with a higher limit.

## Tests and measurements

```bash
cd agent && uv run pytest
```

```bash
cd web && pnpm test
```

```bash
cd host && node --test
```

Measurement tools, all run from `agent/`:

- `uv run python -m pablo.measure --fast A,B --slow X` measures how well pairs of models follow a designer (`agent/pablo/measure.py`). It starts a copy of Pablo of its own on ports 3310 to 3312, opens the page in a headless Chrome, and types requests into it. The requests are not a fixed list: a model plays the designer, is shown the design as it is by then, and is told only what kind of thing to ask for (change one property, add something, take back an earlier change, follow on from the last request, ask for something that is not drawn, and so on), about a subject drawn at random. `--seed` repeats the subjects and kinds; the wording still varies. Each turn is then read from the session's own record and marked by a referee, a model that is neither of the two being measured, asked the same question as Pablo's judge. It reports, for each pair: turns right first time, put right by a second look, wrong, and not done; the time to the first change; how often Pablo's own judge agreed with the referee, missed, or raised a false alarm; and model calls for each turn. Every turn is kept in `results.json` with what was measured and what the referee said, and `--remark <folder>` marks a finished run again from the records it kept, without running anything. It spends credits and counts against the same per-minute limits as a Pablo in use, so do not run it while designing. Built on 2026-12-02; the sessions, the typing and the scoring have run, and a full measured run has not: see [docs/NEXT.md](docs/NEXT.md).
  It is for testing the harness, not for choosing a model: give `--fast` a weaker and a stronger model, change the harness, run it again with `--against <the earlier run's folder>`, and keep the change when it is better for both. Three things are there for that:
  - **Requests that point.** About half the requests after the first are made with the pointer on something (`--point 0.5`). The stand-in designer is shown what is in view, picks one thing, and says "this" for it; the tool puts the pointer there before it types. The referee is told what was pointed at.
  - **What the harness did**, counted apart from whether the result was right: edits drawn out of sight and shown, with how long the designer waited; repairs made unseen; edits held back; edits shown unchecked; messages answered with "could not"; messages left with no outcome at all, which should be none; requests where the page did not have the pointer the tool placed; and changes measured outside what was pointed at.
  - **A comparison with an earlier run**, pair by pair: how many turns came out right then and now, and whether that is better for every pair, or better for one and worse for another.

  Seen working end to end on 2026-12-02 with a scripted stand-in playing every model: the pointer placed on a button, the page having it, and a change outside it counted. Not run with real models since pointing was added.
- `uv run python -m pablo.bench fast` checks the fast brain's behavior and speed across models. `latency` shows the spread over repeated runs. `lab` writes each slow model's result to `web/public/lab/` for comparing by eye.
- `uv run python tools/stt_probe.py` measures how quickly each speech-to-text model surfaces a spoken word.
- `uv run python tools/voice_probe.py --standard --runs 3` speaks a fixed script of synthesized audio into a real room and reports, per phrase, the time from the end of the phrase to the change on screen. This is the latency benchmark. Add `--verbose` for the full timeline, or pass your own script: `--seed "a text box with a send button" "!make it blue |0.5| !now make it red"`. Add `--point Save` to rest the pointer on the element showing "Save" while it speaks; it then prints the lines that changed.
- `uv run python -m pablo.point_eval` checks that the fast brain changes the right element when the designer points: a plain "make this red", a request worded as a question, an element drawn by a loop, two things pointed at in one sentence, and words that name their own target while the pointer rests elsewhere. Each case runs several times and is scored as a pass rate.

### The session record

Every room writes a record of itself as it runs, in `~/.pablo/traces/` (under `PABLO_HOME` if that is set), one file for each room. It is for finding out why Pablo did the wrong thing, or nothing: what the designer saw does not say.

```bash
cd agent && uv run python -m pablo.trace
```

prints the latest session as a timeline. `--list` shows the sessions that are kept, and a path prints that one. The timeline has:

- `heard`: every word as speech-to-text gave it, interim and final, and typed words.
- `ask` and `reply`: each question to a model (which brain, which model, the words, what was pointed at, the turns it was given and the reading of the screen it was given) and the answer exactly as it came back, with how long it took and whether anyone was still waiting for it.
- `state` and `sent`: what went to the page.
- `handled`: when words stopped being new, and why: `acted`, `nothing to do` (the model had nothing to do for a finished phrase), `answered, nothing done` (it answered, and the answer came to nothing), or `not asked again` (asked while the words were still arriving, nothing came of it, and the finished phrase was the same words).
- `skip`, `failed`, `cut`, `revert`: an operation that changed nothing or named a state that is not there, an edit that did not fit the file, words let go unasked because more than 90 were waiting, and states undone because speech-to-text corrected the words behind them.
- `found`: something the slower model looked up, a measurement or a file, and what came back.
- `again`: an offer on the card that the designer took, and which one. A `heard` line with `to: slower` is a message sent to the slower model on purpose, typed, said, or taken from an offer.
- `undone`: the turns whose changes the designer went back from, which are then not gone over again.
- `result`, `view`, `pace`: the page saying whether a state drew, the designer scrubbing, and the edit loop slowing down for the per-minute limit.
- `checked`, `held`, `unchecked`: an edit drawn out of sight before it was shown. `checked` went on screen, with what the hidden canvas measured, how many repairs it took, how long the designer waited (`waited_ms`) and how much of that the page spent (`page_ms`). `held` was not shown, and why. `unchecked` was shown without an answer from the hidden canvas, and why there was none. A `failed` line with `unseen` is an edit that did not draw there.
- `judging`, `judged`: what was measured that gave a reason to ask the judge about a turn; then its verdict, and what it found wrong when it found something.
- `trouble`, `tried`, `looked`: a turn that went wrong and why, each edit tried out of sight on the second look with what the page measured, and how the second look ended (`fixed`, `fine as it is`, `said`, `gave up`, `the design moved on`, `the page could not try it`, `overtaken`).
- `seen`: what the page drew for a state, read back once it had come to rest: every measured difference from the state before, what is in view, and the sentence the designer was shown. A state the designer went to through the history says "shown by hand".

The file is one JSON object on each line (`agent/pablo/trace.py` says what is in it). Each file's text is written once and named by its hash after that. The record holds the designer's words and code and stays on this machine; the newest 40 sessions are kept. `PABLO_TRACE=0` keeps none. What the page drew is in the `seen` events, as measurements, not as a picture.

## Not built yet

Connecting a repository on GitHub, with pull requests and CI; changes that need several files edited together (a change can go to another component's file, but each change is made in one file); a properties panel; accounts and sharing. Smaller gaps are listed where each feature is described above, and [docs/NEXT.md](docs/NEXT.md) has what matters next.
