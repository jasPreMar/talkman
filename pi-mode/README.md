# Talkman as a mode of pi

A [pi](https://github.com/earendil-works/pi) package. You run the normal pi in a project's folder, with the project's own dev server and your own browser showing it, and type `/talkman`. From then on pi works the way Talkman does: small changes to the running app, one undoable step for each thing asked, and a line that says what changed.

This is stage one of `docs/superpowers/specs/2026-12-07-talkman-as-pi-mode-design.md`: typing only. No voice, no pointing, no page of Talkman's own. It needs no LiveKit project and no `uv`.

## Try it

You need pi installed and signed in to a model: `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`, then start `pi` and type `/login` (pi's own quickstart has the other ways). Then, in the folder of an app whose dev server is running:

```bash
/path/to/talkman/talkman
```

That one command starts pi in the mode, with the page's channel open, the microphone off until you turn it on (the microphone on the page's toolbar, or `/voice`), and drawing each change on the page while it is typed. (Listening needs `sh /path/to/talkman/voice/setup.sh` run once: until then pi says so and works by typing.) It is short for `pi -e /path/to/talkman/pi-mode --talkman`, and anything after it is passed on to pi (`--model ID`, `--continue`). Put the checkout's folder on your `PATH`, or make an alias, and it is just `talkman`.

`-e` loads the package for that one run. To have `/talkman` in every pi session, install it once:

```bash
pi install /path/to/talkman/pi-mode
```

| | |
| --- | --- |
| `/talkman` | Switch the mode on or off. `--talkman` starts with it on. Listening stops with the mode, and does not start with it. |
| `/voice` | Start or stop listening by itself, with the mode as it is. The microphone is off each time the mode starts. |
| `/undo`, or Alt+Z | Take back the last change, whole, without asking the model. |
| `/redo`, or Shift+Alt+Z | Put it back. |
| `/reset` | Put every file back as it was before the session's first change, in one step that one `/undo` takes back. |

Alt+Z needs a terminal that sends Option as Alt. `/undo` always works.

Listening is `voice/`, which the package brings with it (`package.json`). It needs `sh voice/setup.sh` run once. The mode says on pi's shared events when it is switched (`talkman:mode`), and listening stops with it. It does not start with it: the microphone is off at each start until `/voice` or the page's microphone turns it on (`TALKMAN_VOICE_START=on` starts it with the mode, as it once did). The mode knows nothing of it and works the same without it.

## What the mode does

- **The role.** While the mode is on, Talkman's role opens pi's prompt in place of pi's own opening (`rules.ts`): the designer is thinking out loud to themselves and is not speaking to the model; every thought that could be seen is shown on screen; a question is a wish to see something, never something to answer; the model does not reply, sum up or name files. pi's own opening is for a coding assistant and tells the model to reply and to show file paths, so it is left out, with pi's notes on its own documentation. What pi says about using each tool the model has is kept, and so are the project's own notes.
- **Tools.** The model can read, search, edit and write, and nothing else. No shell.
- **A run ends at its edits.** When every edit of a reply was made, the run is over and the model is not asked again. pi would ask once more after every edit, which is a second wait for whatever is said next and a reply in words nobody is to read. A reply that also looks at a file is carried on, and so is one with an edit that could not be made, so the model can put it right. The role tells the model this, so that everything a change needs goes in one reply.
- **An edit shows the file.** pi's edit tool answers only that a block was replaced, so the model never sees the file after its own changes and reads it again before the next one: a whole reply spent looking. In the mode the model is shown the file as it now is after every edit, made or not. Of a file over 300 lines it is shown the 40 lines either side of the change, and told which lines they are.
- **One instruction is one step.** Before pi's first write to a file, what the file held is kept. When the run ends, the files that differ are one step (`steps.ts`). Something you type while a run is still going is a step of its own. Undo and redo move a whole step. A file the step made is removed by undoing it. A file something else changed since is left alone, and you are told; the history still moves on, so the step before can be reached. The model is told at its next turn, so it is where you are. When you ask for a change to be undone in words, the model does it with the same undo, and does not type the old code back in.
- **What happened, from the files.** When a run ends, one line says which files changed, or that nothing did, or that an edit could not be made (`outcome.ts`). It comes from comparing files, not from what the model said. It is always in pi's footer; it is also shown as a notice unless the model only answered in words.
- **Undo during a run** stops the run and takes back what it had written. If it had written nothing yet, it is only stopped, and the change before it stays until you undo again. The mode cannot be switched during a run.
- **Reset takes back every change at once** (`/reset`, the More panel's Reset, or the model's reset tool when you ask to start over). Each file the changes in the files touched goes back to what it held before the first of them; a file made is removed and one removed is made again. The reset is itself one step, so one undo brings every change back and redo resets again, and the history kept with the session needs nothing new for it. A file something else changed since the last change to it is left alone, said, and is not part of the reset. During a run it stops the run first, as undo does, and takes back what that run wrote with the rest. Changes taken back and not put back are not reset, and can no longer be put back after it. The model is told at its next turn.
- **The mode, the history and the tools pi had before are kept with the session**, so a session carried on with `pi --continue` is as you left it and can still undo.

## Editing by line (a trial)

```bash
TALKMAN_EDIT=lines /path/to/talkman/talkman
```

With this, while the mode is on, the model is shown files with each line's number in front (`12│`), and its edit tool says which lines to replace instead of typing the old code back to find its place (`lines.ts`, `linetools.ts`). An edit is made only when the file still holds what the model was last shown; when it does not, nothing is changed and the model is shown the file as it is. The write tool only makes a new file. Without `TALKMAN_EDIT=lines` nothing is different. The design, and what is still to be measured, is in `docs/superpowers/specs/2026-12-12-edit-by-line-design.md`.

## The page

pi is in a terminal and the app is in a browser beside it (any browser; [terminal-browser](https://github.com/zenbu-labs/terminal-browser) keeps both in one terminal). While the mode is on, pi answers on this machine, and a page that brings in one script can listen to it and speak to it. Put the tag in the app's page, for development only. It is the same tag for every app:

```html
<script>(function ask(){var s=document.createElement("script");s.src="http://127.0.0.1:3418/talkman.js";s.onerror=function(){s.remove();setTimeout(ask,2000)};document.head.appendChild(s)})()</script>
```

The tag asks pi for the script and, while pi is not there, asks again every two seconds (`tag()` in `page.ts`). So the page may be opened before pi is started, or drawn again between two sessions, and the layer still comes when pi does. A plain `<script src>` works too, but only on a page loaded while the mode is on. Each time a page joins, and when the last one goes, the session's record says so (`talkman-page`).

- **pi tells the page how things stand** (`page.ts`): whether it is working, the file being edited and the lines the edit is on, and the last line the mode showed. Each change is sent whole, and a page that joins late is told at once.
- **The page can speak** to pi. Each kind of thing it says, and what goes with it, is in `said.ts`, and is checked there as it arrives: a kind nobody knows, or one said wrong, is refused, and the status panel says so. What it says is given to other extensions as the `talkman:page` event. When it says hello, pi's footer names the page.
- **On the page** (`overlay.js`), `window.__talkman` has `state`, `follow(fn)` and `say(type, more)`. Anything to be drawn on the page is built on those, in a shadow root of its own. It draws the toolbar, whose light says what pi is doing, and an outline over what is being edited.
- **What is being edited is outlined** on the page. While the model is still typing an edit, pi finds the lines it will replace (`where.ts`) and the page outlines every element drawn from them: a filled amber box, rounded as the element is, with a label that says "Changing…". Once the edit is written, pi sends the lines that changed, and the box turns green and says "✓ Changed" on what the page then draws, and fades. A page not drawn by React is outlined nowhere yet. An edit to something that is not an element, such as a stylesheet, outlines nothing.
- **Which element comes from which lines** is read on the page itself where it can be. A build for development writes, beside every element in a component's code, the file and line it is on, and the component's code is on the page and is new after every edit. So an element is found among the elements its component's code writes: the one of its kind, and where there are several, the one written as far down the code as React says the element was made. For what the server drew, whose code is not on the page, the app's development server is asked, which Next.js answers; and last, [bippy](https://www.npmjs.com/package/bippy), kept in `vendor/` and served beside the script, reads the source maps. React keeps for an element the place it was first drawn from and does not renew it when the element stays on the page through an edit, so the place is taken from what the element's parent was last given to draw, which is always of the code as it now is. Nothing is added to the app's build. `spikes/lines` checks this on a real development server: every element, after every edit.

Only pages on this machine are answered. With the mode off nothing listens, and without the tag the mode works as before.

### One Talkman for each app

Talkman may be running in several apps at once, each started in its own app's folder. Each belongs to that app: an app's page shows Talkman only while a Talkman is running for that app, and its toolbar reaches that one and no other. Nothing is set for it, and no port is picked.

- **Each pi has a channel of its own** (`page.ts`), on any free port, and keeps a small record of itself in `~/.talkman/running/` while the mode is on: its process, the folder it was started in, and its port (`running.ts`; `TALKMAN_RUNNING` names another folder). The record of a pi that is gone is ignored and cleared away.
- **The port in the tag, 3418, is a front door** (`TALKMAN_PAGE_PORT` names another). Whichever pi in the mode has it serves the script there. The others try for it once a second, so when that pi ends another answers there.
- **A page asks at the front door which pi is its own** (`GET /mine`), and then listens and speaks to that pi's own port. The answer is worked out from folders. The program listening on the page's port is the app's development server, and `lsof` says which folder it was started in. The page's pi is the one started in that folder, or in a folder that holds it, or in one inside it: the nearest, and of two as near, the one started later. Every pi answers this the same way.
- **With no Talkman for its app a page draws nothing** and takes no key, though one may be running for another app. It asks again every two seconds, so a Talkman started later is found without the page being loaded again. When its pi goes away it draws nothing and asks afresh.
- So **start Talkman in the app's folder**, or one inside it, as the development server was. A workspace's tools that start the server in a package's folder are matched to a Talkman started in the package or anywhere above it in the workspace.

What it cannot do: find the folder of a development server that is not a program on this machine listening on the page's own port. One in a container or on another machine, or behind something else that answers on that port, is matched to no Talkman, and its page shows nothing. `lsof` must be there, as it is on macOS and most Linux.

The hearing is shared out the same way, one Talkman at a time: see "More than one Talkman" in `voice/README.md`. A page whose pi is not the one hearing says `{ type: "front" }` to it when the page is brought to the front or clicked.

What it cannot do yet: it knows a change reached the file, not that it drew on screen.

## Any website

Talkman also works on the page of any website, where there is no code of yours to change. You look at a site in Chrome, point and ask as on your own app, and the site changes in front of you. A refresh keeps the changes.

```bash
/path/to/talkman/talkman site
```

That builds Talkman's extension for Chrome into `browser/dist/` and says where it is. Load it once: open `chrome://extensions`, switch Developer mode on, choose "Load unpacked" and pick that folder. Then go to any site: the toolbar is there while `talkman site` runs. Pages of this machine (`localhost`, `127.0.0.1`) are left alone by the extension: they use the tag, as before. Anything after `site` (such as `--model ID`) is passed on to every tab's pi. Ctrl+C ends them all. On a site the toolbar's X puts Talkman away altogether, with no small button left on the page, in that tab alone; the extension's button in Chrome's toolbar brings it back.

**Each tab is a Talkman of its own.** What is asked in one tab changes that tab's page and nothing in another, even another tab on the same site; each tab has its own changes, its own session and its own undo. A reload, or going to another page or site in the same tab, keeps that tab's Talkman. A new tab, or a tab copied from another, starts with the site as it is.

- **The hub** (`site/hub.ts`, which `talkman site` runs) answers at `127.0.0.1:3419` (`TALKMAN_HUB_PORT` names another), to this machine's pages and to the extension only. The extension names each tab (a few random letters, kept by the browser until it ends), and the page asks the hub for its tab's pi (`GET /mine?site=1&tab=…&visible=1`). A tab in view that has none is given one, started for it then, in a second or so; a tab out of view never starts one, and a tab that comes into view asks at once.
- **A tab's pi** is pi in its RPC mode, in `~/.talkman/sites/tabs/<tab>/` (`TALKMAN_SITES` names another sites' folder), in site mode. It has no terminal: the page's toolbar, its status panel and the line typed into it, and the voice, are the way in, and the model is picked in the panel. When it is started again for the same tab it carries on its session (`--continue`), so undo still takes back what was changed before.
- **Ended:** when its tab is closed (`POST /gone`); when no page of its tab has said it is there for 10 minutes (a page in view says so every 30 s, `POST /here`; `TALKMAN_HUB_IDLE` in ms); when a ninth would start (at most 8 at once, `TALKMAN_HUB_MOST`; the one heard from longest ago makes room); and when the hub ends. Its folder stays. A tab whose Talkman was ended has one started again, with its session, when it is next in view.
- **The voice:** each tab's pi listens as any Talkman does, and the one last turned to hears (see "More than one Talkman" in `voice/README.md`): a tab's pi starts with its microphone off, as every Talkman does, and takes the hearing when its microphone is turned on; while it is on, its page takes the hearing when it is brought to the front or clicked. The hub starts each with `TALKMAN_VOICE_HEAR=1`, as a pi with no terminal does not otherwise listen. Every tab's pi hears through the one ear of the machine (see "How" there), so there is one microphone open and one model in memory however many tabs there are, and a tab's pi holds neither.
- `GET /tabs` lists each tab's pi (`{tab, pid, port, folder}`), to programs of this machine only, not to a page.

How each tab's Talkman works on its site:

- **The model still edits files.** Each tab's pi runs in its tab's folder, `~/.talkman/sites/tabs/<tab>/`, and each site has a folder there, named for its host (`www.example.com`, or `site.test_8080` with a port). In it, `tweaks.css` is a stylesheet put over every page of the site, and `changes.json` a list of changes to what is on its pages, each found by a selector: new words, new HTML, attributes, an element taken away or one added (`site.ts`, and the notes for the model in `site/AGENTS.md`, copied into the tab's folder at each start). pi also gives the model the notes of every folder above the one it runs in, so when the hub starts it takes away Talkman's own notes left in `~/.talkman/sites/` by a single pi from before tabs (known by their first line), and leaves any other file there, the old site folders included. Because they are ordinary files, undo, redo, reset, the outcome line and the rules work as they do for an app. The page's `<html>` has `data-talkman-path` set to the page's path, so a rule can be for one page only.
- **The model can see the page.** The extension sends pi the page as the browser draws it, with the tweaks on, one element to a line and without scripts or styles, and pi keeps it as `page.html` in the site's folder for the model to search. It is sent again when the page changes, at most every few seconds.
- **The model is told where the designer is.** Each ask starts with a line such as `Page: https://www.example.com/pricing (its files are in /Users/someone/.talkman/sites/tabs/ab12cd34ef/www.example.com/)`, which names the site's folder by its whole path, so that a folder of the same name elsewhere is never taken for it. An edit or a write anywhere but the sites' folder (where each truly is, through any link or `..`) is refused with where to make it, and the run is carried on for the model to make it there; a refused edit is no change in the outcome line. What is pointed at is told with a selector that finds it and how it looks: `Pointed at: <button> "Choose" (selector: main > section:nth-of-type(2) button.cta; look: 14px/500 #fff on #2563eb, padding 8px 16px, radius 6px)`.
- **The channel** (`page.ts`, with the `site` option) lets the extension in as it lets this machine's pages in, takes `POST /site` (`{url, html}`) from a page, and sends every page `event: tweaks` (`{host, css, changes, dials}`) when a page says where it is and each time a site's files are written. When `changes.json` or `dials.json` cannot be read, the page keeps the last that could, and the status panel says so once. A pi started by hand in site mode (`TALKMAN_SITE=1`) still answers `GET /mine?site=1` with the pi in site mode started last, from any channel at the front door, but the extension asks the hub instead.
- **The extension** (`browser/`, see its README) carries the same `overlay.js`, unchanged but for a few hooks a wrapper may use (`__talkmanDoor`, `__talkmanSite`, `__talkmanTab`, `talkman.on`, `talkman.post`, `talkman.extra`). A site's page may not ask this machine for anything, so what it says to pi goes through the extension's own background part.

Streaming a change while it is typed is off in site mode: a site's files are not code that could be drawn half done. Without `TALKMAN_SITE=1` nothing of this is there and the mode is exactly as before.

A tab's name ends with the browser: after the browser is quit and opened again, its tabs are new ones, and the tweaks made before are kept on disk in the old tabs' folders but are not put on again. The folders of the single Talkman for all tabs that came before (`~/.talkman/sites/<host>/`) are not used either.

**Dials on a site.** With the DialKit switch on (in More), the dial agent may add dials after a change: a third file, `dials.json`, beside the other two, whose groups are folders of the one "Talkman" panel. Each dial drives a CSS variable (`--tm-…`) that `tweaks.css` reads as `var(--tm-…)`; the page sets the variables, so a slider changes the site while it moves. A move is one step (`Size 48 → 56`). DialKit's "+", thumbnails, reset arrow and Copy work as on an app: versions of a site's files, and a handoff that says these are overrides over the live site. The dial agent writes `dials.json` (`site/tool.ts`, `site/dials.ts`); the main agent never does, and a dial it writes a plain value over goes in the same step. Off, the panel goes and the values stay. The extension brings DialKit itself (see `browser/README.md`).

What it cannot do yet: share one tab's tweaks with another; see into frames or shadow roots of the site's own; know where in the site's code anything is. A site that redraws a changed element is changed again, but a change may flash back for a moment. Only Chrome (and Chromium) are tried.

## Pointing

Point at something on the page and say what to do with it. Nothing of it shows until a key is held, or Inspect is chosen on the toolbar (below).

- **Hold a key on the page**: the left Option key (Alt, off a Mac) until others are set. While it is held, what is under the pointer has a thin blue box around it, rounded as it is, and a label: what it is and the component it is in. What else shows is the measure of the part the pointer is on, in the same blue: one shows at a time, so its name and not a colour of its own says which it is. In the middle: its width and height, on lines below and beside it. On its padding: the padding tinted, with its name and that side's size ("padding 24"). On its border: the border tinted, with its thickness ("border 2"). Near a corner: a curve and how round that corner is. Gone out into its margin, it is still what is pointed at, and the margin is tinted with that side's size ("margin 16"). Between two of the things laid out inside it, in a row, a column or a grid, the space between them is tinted with its size: "gap 16" where it is the gap that is set, the name of how the leftover room is shared out where it is ("space-between 110"), and "space 280" for any other, such as one thing pushed away from the rest. What is locked has a filled blue box and a label that ends "locked". No file and no line are shown. Let the key go and pointing is over: the tool is the one it was before, no box stays, nothing stays pointed at, and the page is the app's again. The key pressed together with another key is not pointing. With Inspect already chosen, holding the key and letting it go changes nothing.
- **A click locks.** While pointing, a click on something locks it, with a box that stays, and a click on it again lets it go. Several things can be locked. The clicks do not reach the app. Escape lets go of all that is locked. The up arrow takes what the pointed-at thing lies in, the down arrow goes back, and a click then locks that. All that is locked is let go when the key is. With Inspect chosen and no key held, what is locked stays so until Escape, or until another tool is chosen.
- **`/point` sets the keys.** It opens a recorder on the page, since a terminal is not told of a key such as Option pressed by itself. Press a key, or several together, and it is listed; press more to add more; × takes one out. Save, or Enter, keeps them; Escape, or `/point` again, closes it with nothing changed. Holding any one of the keys listed points. They are kept in `~/.talkman/settings.json` as `pointKeys` (`TALKMAN_SETTINGS` names another file), each by its place on the keyboard: `[["AltLeft"], ["ControlLeft", "KeyD"]]`.
- **What is pointed at goes with what is asked.** The page says to pi what is pointed at each time that changes: every locked thing, and what the pointer is over. Of each: what it is, its words, its component, its file and line, and which one it is of several drawn from the same line. pi puts a line for each ahead of whatever is typed or said while pointing, at the start of a run or within one: `Pointed at: <button> "Choose" in Plan (app/page.tsx:14, 2nd of 3 drawn from this line)` for what is locked, and `Under the pointer: ...` for what the pointer rests on. Words spoken while pointing reach pi a moment after they were said, so for 1.5 s after the key is let go what was pointed at is still told (`LINGER` in `page.ts`). After that, nothing is.
- **Through an edit**, what is locked stays so, and its line is said anew when the edit moves it. When the page draws it anew as another element, the one of the same kind with the same words is taken instead.
- **While a change is drawn a piece at a time** (below), the file holds code the model has not finished, and pi and the model go by what it truly holds. A line read off the page then is a line of neither. So of what is written in that file only the file is told, with no line, until the edit is made or the pieces are taken back; then the line is told again. In a browser, something pointed at on line 9 was told as line 11 partway through a change before this, and as line 19 only when the change was whole. The words told are the page's own at that moment, and may be a piece's.
- **For anything else that wants it**, all of it is plain requests to the channel on this machine, so another harness or tool can use the same:
  - `POST /tool` with `{"tool": "point"}`, `{"tool": "inspect"}` or `{"tool": "pencil"}` chooses the tool, and answers with the one now on. Inspect is pointing switched on, and the other two are it switched off: it is the one switch. A page is told the one tool that is on, as `tool`.
  - `POST /point` with `{"on": true}` or `{"on": false}` switches pointing without a key (with nothing sent, it is switched over); `/point on` and `/point off` in pi do the same. Switched on this way, it is as if the key were held until it is switched off.
  - `GET /pointed` gives `{ pointing, pointed, line }`: the records, as a list, and the same lines, ready to be put ahead of a prompt. A page says them as `{"type": "pointed", "all": [...]}`.
  - `GET /keys` and `POST /keys` with `{"keys": [...]}` read and set the keys; `POST /record` with `{"on": true}` opens the recorder.

pi's footer says `pointing` while the key is held or the switch is on. Switching the mode off switches it off.

What can be changed in one place, at the top of the pointing part of `overlay.js`: whether what the pointer rests on is told while the key is held (`HOVER_COUNTS`), and the measures (`TINTS`).

What it does not do yet: measure between two elements; point at something that is not an element; work in a page inside a frame. The key is seen only while the page is the one being typed into: click the page once if the key does nothing. The component and the line need React while developing; without them the box and label still show, and the model is told the element and its words. Tried in Chromium only. The record (`pointed.ts`) says nothing of how the page is made, so another kind of layer could send the same.

## The toolbar

A small toolbar lies over the page, at the bottom in the middle until it is moved (on a website, through the extension, at the top in the middle). It is there while pi is, and keeps out of the way of work on the page. It shows:

- while the pointer is within 72 pixels of the side of the page it rests at, unless the pointer is held down from somewhere else, which is drawing or dragging and not reaching for a tool;
- for a moment when there is something to see: a page finds pi, a key changes the tool, pi starts on something, and, a little longer, pi is done;
- for as long as something of its own is open (the status panel, a menu).

No tool keeps it up: with the pencil, text or comments on, it goes when the pointer leaves it.

**Where it rests.** The dots at its left are a handle: dragged by them it follows the pointer, and let go it rests at the nearest of eight places, which the page keeps for the app. In the middle of the top or the bottom it lies flat; in the middle of the left or the right it stands upright. Its tips, menus and panel open away from the side it is at. In a corner it is one small button, always there, that opens out flat while the pointer is on it or something of its own is open, and folds again a moment after.

**Put away.** The last button, and Escape, put Talkman away: the mode is switched off, as `/talkman` does, which stops the listening, and the toolbar folds to its one button wherever it rests, always there. A click on it starts Talkman again (the page says `start`), with the microphone off, as at every start. The button's X turns into a T as it folds, and back. Put away, no key is taken from the app. `/talkman` typed in pi starts it again too; `/talkman` typed while Talkman is on leaves the page altogether, as before.

| | |
| --- | --- |
| The light | At the left, beside the dots, with a divider between it and the tools. Grey while pi is ready, whether or not it listens, which is the microphone's to say. Blue while a voice is being heard (what a page is told says `speaking`). Amber and pulsing while pi works. Green for a moment when it is done, and then grey again. Resting on it shows what pi last said of the files ("Changed src/page.jsx."), in a tip of the light's own colour. A click on it opens the status panel (below). Close round it is a ring for how much of the model's limit is used: not there until the model's service has said, a whole ring in grey for what is left, filled from the top as more is used, green until nine tenths are used and red from there, whole when all is. |
| The tools | Five tools, of which one is on at a time, wherever it was changed. The toolbar has those pinned and the one that is on (see More); at first that is Point alone. The one on is light blue, with its icon filled in a dark blue. **Point** (the arrow): nothing of Talkman's is over the page, and clicks are the app's. **Inspect** (the arrow in a frame): pointing, with no key held, as `/point on` does. Holding the key lights Inspect, on the toolbar while it is held even when it is not pinned, and Point again when it is let go. **Pencil**: a drag on the page draws a note (below). |
| Text | The fourth tool. A click on the page starts a note that is typed (see the pencil, below). |
| Comment | The fifth. A click on the page leaves a comment there (see Comments, below). |
| More | Opens a panel while the pointer is on it, its panel or the Theme menu, and closes it a moment (0.2 s) after the pointer has left them all. A click opens it too, and one on a panel opened by the pointer keeps it open when the pointer leaves, until More is clicked again, a click lands elsewhere, or Escape. A touch or a pen opens it only with a tap. While the status panel is open, passing over More leaves it be, and More opens with a click. First Reset, Undo and Redo, in that order. Reset takes back every change at once, as `/reset` does, with no question first since one Undo brings it all back; it can be pressed only while there is a change to reset, and it leaves ink on the page alone. Undo and Redo, drawn as their arrows with their names in their tips, take the last change back and put it back as `/undo` and `/redo` do; Redo can be pressed only while there is a change to put back. The panel stays open after each, to take back more than one. Then every tool with its icon. One chosen there is the tool; the one that is on is lit light blue with a dark blue icon, and chosen again it is off, and the tool is Point. The pin beside each takes it off the toolbar or puts it back, which the page keeps for the app. On a page that has kept nothing, Point is the only tool on the toolbar and the other four are here until pinned. The tool that is on is on the toolbar while it is on, pinned or not, in its own place and drawn as the one on; an unpinned one leaves again when another is chosen. Point follows the same rule: unpinned, it shows while it is the tool, so with nothing pinned the toolbar shows the one tool that is on. Resting on a row shows its keys in a tip out to its left. |
| DialKit | A switch in the More panel, under the tools and a rule, above Theme, made as "Computer audio" is. Switches the dials on and off, as `/dials` does (see Dials, below). It has no key and no button on the toolbar. While a panel of dials is made its knob and More pulse slowly, so that it is seen with the panel shut. Greyed, with why in its tip, where the app cannot have them. On a site too, where the extension draws the panel. |
| The microphone | Stops and starts the listening, as `/voice` does. Off each time Talkman starts: a plain grey outline, there to be clicked, and nothing is heard until it is. Filled, light blue and breathing while pi listens; a plain grey outline while it does not. Not there in a pi with no hearing. It is the one button for everything heard: off, the computer is not heard either. |
| The arrow beside it | As tall as the buttons beside it. Opens a panel with the microphones there are, the one in use ticked, where the hearing can say them: a click listens with another. Under them is a switch, "Computer audio", for whether what the computer plays is heard too, as `/voice computer` sets, so that people on a call can speak. It is a setting: switched with the microphone off, it is kept for when the microphone is on again. The switch is there only when the program for it has been built. |
| Theme | Last in the More panel, under a rule, with a chevron: its choices stand out beside it while the pointer is on it, to the right, or to the left where there is no room. The toolbar's look is chosen there, Graphite (the one a page begins with: the look of DialKit, taken from the values in its stylesheet, quiet dark surfaces with rounded corners, no colour on the toolbar itself, and DialKit's thinner icon lines and check), Humanist (the plain one) or Cyanic (a glossy blue capsule, the tools in one track, pinstriped panels, a dark terminal for the status panel, a red last button), and whether it is light, dark or as the system is. A page that has chosen nothing is Graphite and dark; one that kept a look but no shade, as pages did before Graphite, goes as the system is. Cyanic in the dark is the same gel with the lights off. A choice of either keeps both, the page's own, for the app. |
| Pause | The grey button at the end: it puts Talkman away (see above). While pi works it is a stop button instead, a square: a click stops what pi is doing, as Escape in pi does (the page says `stop`), and Talkman stays on. |

Resting on a tool shows a tip above it, with its name and its keys.

Everything on the toolbar has keys, on the page:

| Keys | |
| --- | --- |
| V | Point |
| I | Inspect. Pressed while the key is held, it stays on when the key is let go, with what was locked. |
| D | Draw |
| T | Text: a click on the page starts a note that is typed, written in a hand's letters, in marker or chalk as a stroke is: by what is under the place clicked while it is typed, and by what most of it lies on once it is kept. Enter keeps it, Escape gives it up. It is ink as a stroke is: sent, cleared, taken back and put back with the rest. Send is there from its first letter, and one still being typed is sent with the rest. A click on a note already written edits it where it stands: Enter keeps what it now says, Escape leaves it as it was. Undo in a note with no letters gives the note up and takes back the one before it. |
| M | The microphone, on and off |
| C | Comment |
| . | The More panel, open and closed |
| H | Hearing the computer, on and off |
| L | The status panel, open. Open, its line is typed on, where L is a letter: Escape, the light or its × closes it. |
| Escape | Stops what pi is doing while it works; while pi waits, puts Talkman away. Both only when there is nothing else for it. Escape first rubs out ink, or lets go of what is locked, or closes a menu or the status panel. |
| Command Z, Shift Command Z | Undo and redo (Control, off a Mac). Not while typing in a field of the app, where they stay the field's own. |

Each is the key by itself, known by its place on the keyboard: no Option, Command, Control or Shift with it. (The key held for pointing may be Option, and a letter pressed while it is held still counts.) They are taken from the app while pi is there, except in something that is typed into: in a field, a text area, a list to choose from or editable text, every key is the app's own. Keys for what this pi does not have, a microphone or the computer's sound, do nothing. When a key changes the tool, the toolbar shows for a moment (1.5 s) wherever the pointer is, so that the pill is seen to slide. It also stays while the status panel is open, and while the pencil is the tool.

A tool shows only what pi says is so. A click or a key asks pi (the page says `undo`, `redo`, `reset`, `voice`, `computer`, `mic` with a microphone's id, `ask` with words typed on the status panel's line, `end` or `start`, and the tool is the channel's own switch), and nothing on the toolbar changes until pi answers: what a page is told now also says whether Talkman is put away (`resting`), whether a change can be put back (`redo`), whether there is a change to reset (`reset`) and whether pi is not listening (`hearing`: `"off"`, or `"none"` where there is no hearing), and whether the computer is heard (`computer`: `"on"` or `"off"`, and not there where it cannot be).

### The status panel

A small terminal over the toolbar, light where the page is light and dark where it is dark, opened with the light or L, and closed with the light, its × or Escape. It is for seeing what Talkman is doing when it seems stuck. It shows a line for each thing pi was given or did, when it happened, the newest at the bottom:

| Line | What it is |
| --- | --- |
| `> words` | What was asked, typed or heard, as pi was given it. A command (`/undo`) is not. |
| `Pointed at: …` | What was put ahead of it for the model. |
| `Reading …`, `Searching for …`, `Editing …`, `Writing …` | A tool of the model's began. It does not say the tool finished, or did what it set out to. |
| `✓ Changed …` in green | A run ended and the files show a change, or a change was taken back or put back. |
| `Nothing changed.` and the like, in amber | A run ended, or an undo, with no change made; and an edit that could not be made. |
| Plain lines | What the mode says in the terminal: a page that joined, the hearing switched, a port that is taken. Amber when it is a warning. |
| `The model said: …` in slanted letters | Words the model wrote, cut short. They are the model's, and are never what says a change was made. |
| Red lines | Trouble: the model's service refused or failed, with its reason; the page failed while a change was drawn; the page shows an error of its development server's. |
| `Working… 4s` | Only while pi says it is working: the seconds since it began, counted on the page. A page that joins partway counts from when the last thing was asked. |
| `>` and a line to type on | The last line. What is typed there is asked of pi on Enter, as if typed in the terminal (the page says `ask` with the words); Shift Enter is a new line. While pi works it is what pi does next. No key typed there is the app's or a shortcut. |

It never says a change is on the page, since pi does not know that. What the hearing itself warns of (no leave to use the microphone, no model built) is still only in the terminal.

The lines are the channel's (`page.ts`): pi keeps the last 200, each cut to 400 letters, and sends each once on the same stream as the state, as an event named `log` with `{ run, n, at, kind, text }` (`ok` on an outcome that made a change, `level` on a notice). A page that joins late, or is loaded afresh, is sent those kept. Whether the panel is open is the page's own, kept through a reload (in the page's `sessionStorage`), and pi is not asked.

### Picking the model

The status panel's footer has a button that shows the model in use. A click opens a menu of the models to pick from, drawn as the toolbar's other menus are, with a tick by the one in use. A click there asks pi for another, as `/model` would, and the button changes when pi says the model changed; the panel then says `Model: …`. A click elsewhere closes the menu, and so does closing the panel.

- **Which models**: whoever plays the `standard`, `deep` and `fast` tiers in the tier settings (`route/tiers.json`, or the file `TALKMAN_TIERS` names; see below), in that order. After them come any the settings offer besides, in their `"also"` list: models to pick that play no tier. As it comes that is Sonnet, Opus and Haiku, and then Fable. Each is shown by its `"label"` there, or else by its name. No model is named in the mode's code, and nothing in the mode asks which is in use.
- **Only what pi can use** is offered: a model pi does not know, or is not signed in to, is left out, and with none left there is no button.
- **A new session started in the mode begins on the standard tier's model** (`./talkman`, `--talkman`), whatever pi's own default is, unless pi was started with `--model`, `--provider` or `--models`. A session carried on (`--continue`) keeps the model it had, and so does a pi whose mode is switched on later with `/talkman`. pi's own default is not changed.
- **A pick lasts for the session.** It is pi's own change of model, which pi keeps with the session.
- **Between runs only.** A run stays with the model it began on: a pick while pi works is refused, and the panel says so.
- A model in use that is none of those offered (`--model talkman/auto`) is offered as one more, by its own name.
- Only the model is changed. How hard it is to think stays as pi has it.

A page is told `model: { now, choices: [{ id, label }] }` and asks with `{"type": "model", "id": "…"}`.

### Picking the effort

Beside the model's button is one for how hard the model thinks. It works the same way. Its menu offers **Auto**, **Low**, **Medium** and **High**, and an effort in use that is none of those as one more. On auto the button says how hard the last thing asked was thought about (`Auto · low`). What auto does is under "Auto effort" below.

- A pick is what `/effort` does, and lasts for the session.
- It may be picked while pi works: the run under way keeps its effort, and the next one has the new one.
- A model that cannot be told how hard to think is offered no efforts, and the button is not there.
- The button follows pi's own changes of effort too (`/thinking`, or a model that cannot think as hard).

A page is told `effort: { now, level, choices }`, where `now` is `"auto"` or an effort and `level` is the effort in use, and asks with `{"type": "effort", "level": "…"}`.

### Draw

Some things are quicker to draw than to say: this one, these three, this moved over there. With Draw on (the third tool, or D; it was called the pencil, and is still `pencil` to `POST /tool`) the pointer is a crosshair, and a drag anywhere on the app draws a stroke. The app is given none of the press.

- **Black on light, white on dark.** Ink is a smooth line, black on what is light and white on what is dark (the code calls them marker and chalk), picked for each stroke from what the page shows under the pen where it begins: the point and four around it. Once it is lifted, a dozen places along the whole stroke are looked at again, and if two thirds of those that can be told say the other, it is the other. What the page shows at a place is found from the element there up through what it lies in, until something solid: a picture, canvas or film is read at that pixel where the page may read it, a gradient is taken as all its colours together, a background picture is read once it has been fetched, and a colour that is not solid lies over what is behind it. At the bottom is the page's own colour, white if it has none. Marker has a thin soft white edge and chalk a thin soft black one, so each is seen on what is busy.
- **The theme tints it.** Chalk and marker are the toolbar's theme's own white and black: Graphite `oklch(0.976 0.003 106.4)` and `oklch(0.227 0.004 286.1)`, Humanist `oklch(0.9715 0.0171 84.59)` and `oklch(0.2727 0.0104 61.03)`, Cyanic `oklch(0.9681 0.0183 232.5)` and `oklch(0.2599 0.0604 251.32)`. Another theme draws the ink there is again in its colours. A stroke has a seed of its own, so it is drawn the same each time: while it is drawn, once it is kept, and in the pictures.

- **Ink stays** through anything said, through pi working, and through another tool and back. It is fixed to the window, so while there is ink the wheel does not scroll the page from under it. Escape rubs all of it out, as does the Clear button beside Send, and so does loading the page afresh. While there is ink, undo takes back the last stroke and redo puts it back, by the keys and by the toolbar; with no stroke left to take back or put back they are pi's again, and take back or put back a change to the app. A press with no drag is no stroke.
- **Send.** While there is ink and the pencil is on, one button, "Send" with a return key on it, in marker with words in chalk beside a light toolbar and the other way round beside a dark one, sits where the toolbar is, and the toolbar and the status panel move up to make room. Enter, or a click on it, sends. Enter in a field of the app's is the field's own.
- **What pi is given**, as one message: the line "Notes are drawn on the page by hand, in white on what is dark and black on what is light. Do what they ask.", a line that says which pictures follow ("Pictures, in order: the page with the notes, the page without them, the notes alone."), where each stroke is, a line for each thing drawn over, and three pictures of the page as the window shows it: with the ink on it, without it, and the ink alone on mid grey, which both show on. Ink is not one colour that stands out from any page, so the page without it and it alone are what pick it out. Where each stroke is comes under "Where each note is, in the picture's pixels:", one line for each, in the order drawn: `1. A ring, white: 120,340 180,320 …`, `2. A line, black: …`, `3. Written "make this bigger", black, from 40,200 to 180,200`. A ring is a stroke that ends near where it began, as below; each is told in no more than 16 places, both ends kept. Sending is itself what is asked. While pi works, the drawing is what it does next. Words written with the text tool are told with what they were written on: `Written "make this bigger" on: <h1> …`.
- **Ink goes with what is asked.** Say or type something while there is ink, with any tool on, and pi asks the page for the drawing: the words go as one message with the line "Notes are drawn on the page by hand, in white on what is dark and black on what is light, and go with what is asked.", the line that says which pictures follow, where each stroke is, what was drawn over, and the pictures. The ink is then rubbed out, so Send need not be pressed. A page that does not answer in 5 s is not waited for, and keeps its ink. Words asked again with more after them, as a voice does when it goes on speaking, carry the drawing the first had.
- **What was drawn over** is worked out from each stroke, and said as inspecting says it, with where it is written: `Drawn around: <h1> "Welcome" (app/page.tsx:4)`. A stroke that ends near where it began is a ring, round the things at least seven tenths inside it, each taken at the outermost that still is: a ring round a card is round the card, not its words. Any other stroke is a line, `Drawn on:` the things under its two ends and whatever a quarter of it or more lies over, but not what one of those lies in: an arrow from one thing to another is about those two. The page itself is never counted. At most twelve things in all.
- **The pictures** are drawn by the page itself, the page once for both that have it, so the browser asks leave for nothing: the document as it stands and its style sheets are put in an SVG and drawn on a canvas, with what the styles fetch, the page's pictures, and what is typed in its fields put in first. That begins when the pencil is picked up. Each is no more than 1568 pixels on its longer side, a JPEG, all three of one size, with nothing of Talkman's own in them. It is not a photograph: a picture or a font from another site that may not be read, what is inside a frame or an element's own shadow root, something scrolled inside the page, and how things look under the pointer may be drawn plain or not at all. The ink, and where things lie, are right.
- **After sending** the ink fades in half a second and Send goes. The pencil stays on. If pi did not take it, the ink stays and Send shakes.
- **With no picture.** The pictures go only when they were made and pi lists the model in use as taking pictures. When the page could not be pictured, the ink alone still goes. With none, the first line reads "Notes were drawn on the page.", where each stroke is and what was drawn over still go, and the panel says which it was: "The picture could not be taken." or "This model takes no pictures." With no picture, no stroke and nothing drawn over, nothing is sent, and the panel says so.
- **The panel** says "Sent a drawing." and each `Drawn around` and `Drawn on` line, and not where each stroke is.

A page sends `POST /draw` with `{"picture": "data:image/jpeg;base64,…", "clean": …, "ink": …, "shapes": [{"kind": "ring" | "line" | "note", "colour": "white" | "black", "points": [[x, y], …], "note": "…"}], "marks": [{"how": "around" | "on", "all": [the same records pointing sends]}]}`, up to 8 MB. At most 40 shapes are taken, of 16 places each, a note's words cut at 200 letters; what is not so is left out. A page from before sends only `picture` and `marks`, and still goes. Any program on this machine may send one.

Not tried: Safari and Firefox, and how well a real model reads the ink.

## Dials

A request gets a design close. The last part is feel: a little more radius, a slower spring. Saying each of those is slow. With the dials on, every request that changes the app is followed by a panel of DialKit dials made for that change, and what was dialled is written into the code as plain values when the next request starts. The design is `docs/superpowers/specs/2026-12-16-dialkit-mode-design.md`; the code is in `dials/`.

**Switching.** `/dials`, or the DialKit switch in the More panel. It is a switch, as "Computer audio" is, not one of the five tools, and it has no key: D is Draw. While dials are made the switch and More pulse, so that it is seen with the panel shut. On or off is kept with the session. `/dials` works only while the mode is on. `/dials model <provider> <id>` names the model that makes the dials; `/dials model` alone goes back to the session's.

**Setting an app up, once.** The first time the dials are switched on, the nearest `package.json` at or above pi's folder that has `react` is read (`dials/setup.ts`). Where there is none, the dials cannot be used, and the DialKit switch is greyed with why: "DialKit needs React, Solid, Svelte or Vue.", "DialKit in Solid, Svelte and Vue apps is not built yet." or "This app's DialKit is older than 3.0.0." Where `dialkit` is missing, pi installs `dialkit@3` with the app's package manager, known from its lock file; the model still has no shell. Then Talkman writes one small file, `talkman-dials.tsx` (or `.jsx`), in `src/` or the app's folder, which draws `<DialRoot />`, hands DialKit's store to the page as `window.__talkmanDials`, and exports Talkman's own `useDialKit`: it works as DialKit's does, but each call is a folder of one DialKit panel, "Talkman". An app that draws its own `DialRoot` gets a file that does not draw it. A mount file older than this one is written again when the dials are switched on, as a step undo takes back. A side agent (below) adds the one line to the app's root that renders it, and the file and that line are one step: undoing it takes both away and switches the dials off. `package.json` and the lock file are not part of the step. An install that fails, or a root that is not found, leaves the dials off and says why. Something asked meanwhile is never held up: the dials stay off.

**After a request.** The run ends as always: the outcome line is shown and pi is free. Then, if the dials are on and files changed, a side agent starts: a second pi in RPC mode, with no session and no other extension, given the designer's words and each changed file before and after (`dials/side.ts`, `dials/agent.ts`, its rules in `dials/rules.ts`). It works in a new folder of its own holding copies of the step's files, laid out as they are around the app, so each is named to it as it is named from the app, in the app's folder or beside it. It can edit only those copies, and reads any other file from the app; nothing of the designer's is touched while it works. The folder is removed when it ends, and a pi that starts removes any left by a pi that was killed. Meanwhile a page is told `dials: "making"` and the button pulses slowly; the light is not changed. When it is done, its copies are read, and the panel is put up (the dialled text written into the real files) only if they are in shape, the step is still the current one, each real file still holds the step's text, and pi is not in a run; in a run, the result waits for the run to settle and is judged then. Something asked meanwhile does not stop it. A new step, an undo, the dials or the mode going off, and pi closing do. One runs at a time. Something asked that joins a run under way makes the step before it a step of its own; when the run settles, the current step gets a side agent if the run made it and none was tried for it. It is ended after three minutes (`TALKMAN_DIALS_LONGEST` in ms says otherwise).

**Why there was no panel.** Each side agent's end is kept with the session as a `talkman-dials-made` entry: the step's files, the model asked, the seconds it took, and how it ended. When there is no panel, the terminal and the status panel say why, worked out from the files and the process: "No panel: no dials were added for this change.", "No panel: " and the shape's own reason, "No panel: making it took longer than 180 seconds.", "No panel: the file changed before the panel was ready.", "No panel: pi could not be started to make it.", "No panel: the pi making it ended before it answered (exit code N).", "No panel: pi refused to make it: " and what pi's process said, or "No panel: the folder for its copies could not be made (...)." When it tried edits and none was made (each failed or was refused) it is "No panel: the dials could not be written." Nothing is said when it was stopped for a new step, which gets its own.

With no panel, the entry also holds what is needed to see why afterwards: `tried`, each tool call the side agent made, in order and up to 40, with the file and, for a call that failed or was refused, pi's own error or the child's refusal; and `wrote`, each copy it changed, up to 20,000 characters and marked where cut. A refusal of the shape is recorded in full, with what the check found and its line, as in "the file could not be read surely at line 9: a / that may start a regular expression or divide"; the designer is told only the short reason, which for a file that cannot be read still gives the line. What the model said is never kept. `/dials why` prints the last entry: how it ended, the seconds, the model, each call, each repair asked, and the first 40 lines of each copy it wrote.

**Repairs.** The side agent is not ended when it first settles. Talkman checks its copies as it would for a panel. If a copy it changed is not in the shape, or it changed nothing and an edit of its failed, the same pi is told so as its next prompt, keeping what it was asked before. It is told which file, that the edit was not accepted and why (the check's full reason with its line, and that line as written), and to correct the file so that it is valid code in the required shape, changing nothing else, or put it back exactly as it was. The complaint is built from the files and the check, never from what the model said. A side agent that changed nothing and tried no edit chose to add nothing, and is not asked again. It is asked at most twice, all within the one time limit. The entry keeps `repairs` and each complaint sent, and its outcome is whatever the last run made.

**The strict shape.** The side agent's edits are kept only if every file it changed is in one shape, checked by reading the code, not by asking a model (`dials/bake.ts`): one `const NAME = useDialKit("Title", { ... }, { id: "talkman:..." })` at the top of a component, on lines of its own, its import, exactly the line the side agent was given for that file (Talkman's `useDialKit` from the mount file, never DialKit's own), each value read as `NAME.key` or `NAME.folder.key` and in no other way, and only slider, toggle, text, colour, select, spring and folder. A file may be given `"use client"` if it is not async and imports nothing marked for the server. A Tailwind class or a constant in a changed file may be rewritten into a value read from a dial; a style sheet is never touched, and nothing else in the file may change. Code outside the shape gets no panel, and its reason is said. Panels of the app's own, without the `talkman:` id, are never touched, and a file that already imports `useDialKit` from `"dialkit"` gets no dials.

**Values.** The panel is DialKit's own, drawn by the app: one panel, "Talkman", with a folder for each change's dials, there only when the side agent added them. pi still knows a panel by id; the page turns each id into the one panel's folder (`<folder>.<key>`) and back. The page follows the store: it tells pi a panel's values when it appears, which is where it starts, and again once for each movement of the hand (`POST /dials` with `{"values": {id: {key: value}}}`): from a press to its letting go, and 80 ms after; with no press held, once nothing has changed for 350 ms; at once when a new press starts; and before anything else the page says, which waits for it. A folder's values may come flat (`"folder.key"`) or nested, and the id with or without `talkman:`; the panel's own config says which object is a spring, kept whole. A panel, or a dial, whose values were never told is baked as its config starts it. pi keeps with the step where the panel's config starts each dial, which never changes, the values last baked into the plain code, and the latest. So a panel that comes back after a bake still has its baked values counted as moved, and a file changed beside its dials is baked, taken off or put back with them, never with the config's starts. A page is told `dialSet` with the values to put back into a panel that came back.

**Baking.** When the next request starts, when the dials are switched off, when the mode is switched off and when pi closes, each file is baked: every read is replaced by the value last told, and the `useDialKit` call and its import are taken out. The result is what the step left, so the next request starts from plain code. If no dial was moved and the file is exactly as Talkman dialled it, the file is put back byte for byte as the request left it (a class rewritten into a dial comes back as the class), and a panel nobody used leaves no trace. That is the one case the step's text is written; it is never written over a file changed by hand, or by anything else, since the panel came up: the dials are taken out of the file as it is now, with the values last told, and the change is kept. Undo does the same with the values the panel started at. A file whose dials cannot be read any more is left as it is, and "Some dial code could not be taken out: its file was changed around it." is said. A request also bakes before what is pointed at is told to the model, and the lines the page gave are moved to where they are in the baked file. Values kept are a change of their own, so after them nothing can be redone.

**A request that changes nothing gives the panel back.** The bake at its start is recorded as final, so a pi killed during the run leaves plain code the session agrees with. When the run settles, stopped or not, with no new step and each file exactly as baked, the panel goes back up: the dialled text written back, the layer on the step again, and the page told `dialSet` with the values last told. Nothing is said. A run that made a step, a file that differs, an undo or redo, or the dials, the mode or pi going off leave the bake as it is. A run started before the give-back was judged carries it to its own end.

**Dials stay.** A panel is still baked before every request, so the model reads and edits plain code. When the request has made its change, the dials that were up are laid over the files as they now are, with no model (`dials/carry.ts`): what the dials added to each file, its import, call and reads, is merged by whole lines with what the request did to it. A file the request did not touch gets its dials back exactly. Where the request changed the very lines the dials are on, or the result is not in the strict shape, that file's dials are not laid. What was laid is the new step's panel, with the values the dials had, and a page is told `dialSet`. Then the side agent starts as after any change, and is given more than the step's files: each file of the panel that is up, as plain code, to edit; and the dials the designer already has, shown in their files, with the rule to write each again in the new panel unless its value is gone or the designer asks. What it makes takes the place of the panel that is up, each carried dial starting at the value the code has. If it adds nothing, the dials that are up stay and nothing is said. If it leaves a panel out that was up, it is told so once, as a repair. If a dial was moved while it worked, what it made is dropped, since it starts each dial at the code's value: "The dials are as they were: a dial was moved while the new ones were being made." Undo takes the change back and puts the panel of the step before on again.

**Talking to the dials.** While the dials are on, the model has one more tool, `dials`, with the rule to call it, and edit nothing, when what the designer says is about the dials themselves: another kind of control, another range, a dial for something more, fewer of them. The tool changes no file. When the run has settled, the side agent is started for the current step with the designer's words, the files as plain code, and the dials that are up, and what it makes takes their place. One at work for the same step is stopped and asked anew. If it changes nothing: "The dials are as they were: nothing was changed in them." Said before any change was made: "No dials: there is no change yet to make them for." The model does not have the tool while the dials are off.

**Undo and redo.** A step keeps its dial layer: each file with dials, and the values last told. Each telling that changes a value is a dial move, and a step of the line, in order with the requests' changes; it writes no file. Its line says its values: `Size 32 → 40`. Undo takes back the latest of either kind. A move first, while its panel is up: the page is told `dialSet` with the values to set, and the line is `Took back: Size 40 → 32`; redo puts it back, `Put back: Size 32 → 40`. A change: the current panel is taken off without baking, the step taken back, and if the step now current has a panel it is put on again with its values. A new step of either kind after an undo drops what could be redone. With the dials off, layers are kept but not put on, and undo passes over their moves; switching on puts the current one back. Reset takes the current panel off without baking, as undo does, then puts every file back as the version started; one undo brings the step back with its panel and the values last moved on it.

**Versions.** They are DialKit's, so they are told and changed only while the dials are on (design: "Versions, and dial moves as steps"). Each version is a line of its own, with the files as it was left; the first, "V1", is the session's, and a session from before versions is that one. A page says `version` (`name`), the "+": once any run under way and any panel being made are over, a new version is selected, starting from the files as they are with an empty line, and a panel that is up goes into it at the same values with nothing written; the version left keeps its line. `select` (`id`) stops a run, as undo does, takes the panel off, moves each file to what that version holds (a file changed since by something else is left alone, and said so), and puts its panel on: "Went to V1: src/page.jsx." `remove` (`id`) never removes the first, and selects the one before when the selected one goes; `rename` (`id`, `name`). Reset goes back to where the selected version started, its dials with it. A page is told `versions` (`[{ id, name }]`) and `version` (the id selected). All of it is kept with the session among the history's entries. `GET /handoff` gives the handoff for DialKit's Copy, as plain text: what was asked along the versions that led to the one selected, each file's diff from the very first state, with the dials that are up baked in, and the dial values in effect by panel.

**What is not kept** is always said, in the terminal and on the status panel: "The dialled values were not kept." It is said when moved values could not be baked into a file, when values on a panel were moved and it was taken off without baking (moving in the session's tree), and when a killed pi left dials behind.

**A pi that is killed.** While a panel is up, a record of its files is kept on disk beside the app (`dials/held.ts`), as `stream/record.ts` does for a change being drawn. The next pi to start in the app takes Talkman's dials out of each file as it is then, keeps any other change made to it since, and says "The dialled values were not kept." if a dial had been moved. A panel being made needs no record: nothing real is written until it is up. A session carried on does not bring a panel back live.

**The store.** DialKit 3's store calls are all behind one adapter, `dialStore` in `overlay.js`, the one place that touches `window.__talkmanDials`. They are tried on the real DialKit 3.0.1 in `spikes/dials`: `getPanels`, `getValues` (flat, by path), `getDefaults`, `updateValues`, `resetValues`, `subscribeGlobal` for panels coming and going, and `subscribe` for each panel's values, since DialKit tells its global listeners nothing when a value changes. DialKit keeps a panel's values under its id after the panel goes, and gives them to the next panel with that id; so a panel that comes back is first put back to its own starting values, and then given what the page kept for it, if anything. A hot update keeps a moved dial. Nothing has been tried with a real model. DialKit's timeline is the second stage, and is not built.

**DialKit's own buttons.** Nothing of Talkman's is drawn in DialKit's panel. Its "+" says `version`, a thumbnail `select`, a thumbnail's x `remove`, a double-click rename `rename`; pi's versions are made DialKit's presets, and pi's values set over them are never told as moves. Its reset arrow says `reset`: a hidden slider (`talkmanChanges`) keeps the arrow alive while pi could reset. Its Copy puts `GET /handoff` on the clipboard in place of DialKit's prompt. Undo and redo stay Talkman's keys. With the grid open, Escape is DialKit's; with focus in DialKit, single letters are DialKit's; Option over DialKit is not pointing. The DialKit classes, attributes and store calls this leans on are listed in the design ("The page side").

## Patterns: a memory of the designer's taste

What a designer decides while they design is written down, and a second agent, the pattern agent, makes a book of patterns from it, in Christopher Alexander's sense: a situation, a problem that comes up in it again and again, and the core of how this designer solves it. What is settled is given to the model with every request, in every app, and what comes of that is the next decisions. So the book is tested by the work itself, and every correction is a sign that something in it is missing, wrong or not clear enough. The code is in `memory/`.

**The record.** Each decision is one line of `decisions.jsonl`, written the moment it is made, from the files and with no model: a change that was asked for (the words, what was pointed at, and what changed), a dial moved, an undo, a redo, a reset, another version, and which patterns the model had when it did the work. Words that changed nothing are not written, since a microphone hears whole meetings. Nothing is said of what a decision means, or of whether it stood: the lines after it say that. The record is never changed. It is the truth, and the book is only a reading of it.

**The pattern agent.** It is a second pi, as the dials' side agent is, and its one job is the book. It starts once five decisions have not been read, beside whatever is going on, and never holds up a change. For each correction it asks what should have prevented it. No page covers it: it writes one, if there is a pattern in it. A page is wrong: it puts it right. A page is right and the model did not have it: the decision is added to it. A page is right and the model had it: its words did not do their work, and are sharpened. Often there is nothing to learn, and it writes nothing. It works on a copy, can read nothing but the book and write nothing but pages, and has no shell. A page is taken only if it has its parts and every decision it names is in the record; otherwise it is sent back, twice at most, and then left out. When it cannot do its work, that is said once, and what it was reading is read the next time. It runs on the model the designer is on, so each reading counts towards their usage.

**What a pattern is.** The agent judges by a skill, `memory/what-is-a-pattern/SKILL.md`, and not by counting. It asks what was pulling against what, why the solution holds, where else the same would happen, and whether a capable designer would have gone another way without it. A pattern may be seen in its first use. A fix, a feature, a choice of form, a recipe for one component and something still being tried are not patterns, however often they are seen. A page the agent is not sure of is marked a hunch by it, and is kept and not used.

**What is used.** Each page opens with its situation ("When"), and the model is told to use one only when its problem is truly there in what was asked, and otherwise to leave them alone. What the designer says now comes first, and a pattern is never a reason to change what was not asked about. A request has little room, so that nothing is lost in the middle: about 6,000 characters of patterns in full, those seen most and latest first, and as much again of others by their situation alone, with the page to read when it is the one at hand. So one that is specialised and seldom met costs a line, and is there when it is needed.

**Going over the book.** After every forty decisions read, the agent is given the whole book and nothing new, to leave it smaller and clearer: pages that say the same become one, pages that disagree are told apart, what has been overtaken is put right, and what is no pattern is retired. None is retired for being old or rare. The pages as they were before are in `before-tidying/`.

- `/patterns`: show them, each with how it stands and what it was seen in, to leave out or, for a hunch, to use at once. One left out is not written again. `/patterns use <name>` and `/patterns drop <name>` do so by its file's name.
- `/patterns now`: read what is new at once. `/patterns tidy`: go over the whole book.
- `/patterns off` and `/patterns on`: off, nothing is written down, read or used. What there is stays.
- `/patterns model <provider> <id>` names the model that writes them; `/patterns model` alone goes back to the one the designer is on.
- `TALKMAN_PATTERNS=0` switches it all off. `TALKMAN_PATTERNS_BATCH` is how many decisions are waited for, `TALKMAN_PATTERNS_WAIT` how long after a decision it is looked whether there are enough, `TALKMAN_PATTERNS_TIDY` after how many the book is gone over, and `TALKMAN_PATTERNS_LONGEST` how long the agent may take. The times are in ms.

**Where it is.** `~/.talkman/memory/` (`TALKMAN_MEMORY` names another folder), one for all apps and on this machine only. The words and the changed lines are in it, and are sent to the model that writes the patterns. The book, `design-taste/`, is an [Agent Skill](https://agentskills.io): its `SKILL.md` holds what is in use, so another agent that reads skills can be given the folder. Each page in `patterns/` is in the Open Knowledge Format, a Markdown file with a head, linked to the pages it is near. A page may be edited or deleted by hand, and the next request goes by that.

**Reading a record again.** `node memory/again.ts <new folder> <provider> <model>` writes a new book in a folder of its own from all the decisions there are, to see what the agent would make of them as it is now. The book in use is only read. Each forty decisions are one pass of the model named, and the going over at the end one more.

Not tried: a real model on what a pattern is, as it is told here.

## Comments

With Comment on, a click on the page leaves a comment where it was clicked, on what was under the pointer, and it is typed at once. They are like a design tool's comments: each is a numbered pin with a card for its thread.

- **Enter leaves it there.** The card closes and the pin stays. A click on a pin opens its thread again, and what is typed then is added to it. Shift Enter is a new line. Escape closes the card and drops what was being typed; a comment with nothing in it is not left. The card has a button to delete it.
- **Command Enter sends that one** (Control Enter off a Mac), and so does the arrow on its card. **Send all**, a blue button over the toolbar with the number there are, sends every one together.
- **They stay until they are sent**: through anything said, a drawing sent, another tool, pi working. Sent, a comment fades away as sent ink does. If pi does not take them they stay.
- **What pi is given**, as one message: "Comments were left on the page. Do what they ask." and a line for each note with what it was left on, as pointing says it: `Comment "make it friendlier" on: <h1> "Welcome" (src/page.jsx:2)`. While pi works, they are what it does next. The page posts them to `/comment`.
- A pin follows what it was left on as the page scrolls or changes. They are not kept when the page is loaded afresh.

## Drawing a change while it is typed

While the mode is on, a change shows on the page as the model types it, a piece at a time, and not all at once when the edit is made. It comes with the mode: `/talkman`, `--talkman` and the `talkman` command all have it, and nothing is asked of whoever starts them. It works with pi's own edit and write tools, and needs nothing from the page but the tag above.

```bash
TALKMAN_STREAM=0 /path/to/talkman/talkman    # off: a change appears when its edit is made, as pi does by itself
TALKMAN_QUIET=0 /path/to/talkman/talkman     # the model is asked for a summary of its reasoning again (below)
```

Where a change cannot be drawn early the mode works as it does with that switched off, and says nothing of it: in an app that has no TypeScript installed, while no page with the tag is open, and together with `TALKMAN_EDIT=lines`. `TALKMAN_STREAM=1` is the same as nothing set, except that the mode then says once why nothing is drawn early when that is so.

- **A guess at the file, from the part typed so far** (`stream/predict.ts`, `stream/scan.ts`). The new text typed so far goes where the old text is, whatever it leaves open is closed (elements, brackets, quotes), and the old lines it has not reached yet are kept, so nothing on the page goes away before its replacement is typed. A new line that declares what the next old line declares (the page's function, now with something given to it) is that line changed, and takes its place.
- **Nothing that is handed on is cut short.** Markup can be shown as far as it is typed: half a list of rows is fewer rows. Something written out to be handed on cannot, since half of it is another thing. So what is written out in braces is shown only whole, a list written out is shown by whole rows (and one written among an element's children not before what draws from it, its `.map`, is typed), and what a call is handed is shown when the call is whole. What a function given to a call draws, the row inside a `.map`, grows as markup does. Of an either-or (`a ? b : c`) the half typed so far is shown, with nothing in place of the other.
- **Checked before it is written** (`stream/gate.ts`), with the app's own TypeScript: it parses, it uses no name that is not there yet, it brings in nothing that does not exist, the file still gives out what it gave out, and by default under the name it had, nothing is declared twice, and nothing that a page has once (`html`, `head`, `body`, `main`) is drawn twice. What stands below a `return`, where the code never gets to, is not held against it: the old line of an empty page, kept below the new `return` that takes its place, is the case met. A guess that does not pass is not written, and the next piece is tried. There is at most one try every 120 ms.
- **Written whole** (`stream/swap.ts`): the text is written beside, in `node_modules/.cache/talkman`, and put under the file's name in one step, so the app's server never reads a file half written.
- **One piece at a time, and the page says when it has drawn it** (`stream/speculate.ts`, `overlay.js`). Each piece has a number. The page says so when it has drawn a piece (the page changed, and 50 ms later nothing has failed), and only then is the next one written. A piece that changes nothing to see is never said to be drawn: the next follows it after 0.4 s, or twice as long as the page has lately taken to draw one, and 3 s at most. Nothing is written early while no page with the tag is listening, since no one could say that a piece failed, nor while the page shows the development server's own error.
- **The page says when it fails** (`overlay.js`). While pieces are being drawn, an error nobody caught, a promise that failed, or the development server's error dialog coming up (Next.js, Vite) is told to pi, which takes the pieces back at once. The edit is then made when it is whole. The failure itself is seen first (below).
- **pi's own edit is still what changes the file** (`stream/speculate.ts`). When the call is whole the tool runs as always, and is given the file as it truly is, not as it is drawn. So a run leaves exactly what it would leave with drawing switched off, the model is shown the same, and undo keeps the same.
- **Taken back** when the run is stopped, when the edit cannot be made, and when the reply also calls a tool that only looks, which would otherwise see the guess. If something else saves the file meanwhile, the file is theirs and nothing more is drawn in that reply.
- **On record while it is in the file** (`stream/record.ts`). Before a piece is written, what the file truly holds is written down beside the app's files, in `node_modules/.cache/talkman`, and taken off again when the file is true. A pi that is closed takes its pieces back. One that is killed outright cannot (`kill -9`, a crash, the power): the next pi started in that folder finds the record, puts the file back and says so, with the mode on or off and with drawing switched off, and so does a running pi when its mode is switched on. A file someone has changed since is theirs: it is left as it is, and that is said. The record of a pi that is still running is left alone.
- **The model is asked for no summary of its reasoning** (`quiet.ts`) while the mode is on. pi asks for one, and the reply is then held back while the summary is written: an edit began half a second to a second later when that was measured (Sonnet 5.5, 13 December 2026), and arrived in a burst, with nothing to draw of it until it was nearly whole. The model reasons as much and is billed the same, and the mode shows no reasoning. Only a request for reasoning as the model sees fit (`thinking: { type: "adaptive" }`) is changed. `TALKMAN_QUIET=0` asks as pi asks.
- **The outline stays where it is** while pieces are drawn, on what the edit is replacing, and moves with it. It turns green on what changed when the edit is made, as before.

What it does not do, and what to know before trusting it:

- It has been run with a real model once, in the rig, when it was still a switch. On 13 December 2026 the first 70 things said in a session of real work were said to Sonnet 5.5 (49 changes, $0.57). Nothing was taken back, the page had no error, no file was left broken, and every edit left what it would have left without. Of the 27 changes that brought something new to see, half was on the page before the edit was made in 16, 0.9 s before it in the middle one and 2.1 s at most. Of the 11 edits made 4 s or more after the words, nine brought something new, and all nine showed half of it before the edit. `spikes/rig/README.md` has the whole of it, and how it is counted.
- Since then it has been checked without a model, by typing again in the rig's browser what a model had typed in live use. The 144 changes of one 40 minute session were typed in order: 264 pieces were written early, the page failed on none, was never loaded afresh, and ended as that session left it. Two whole pages written over an empty one (76 and 171 lines) were drawn in 45 and 55 pieces. Those recordings are not in this repository. `spikes/rig/standin-scratch.json` is a made-up page of that kind that is.
- A small edit shows no sooner: most of its wait passes before the model types any new code, and an edit of some lines is made about 0.65 s after its typing begins, before a piece of it can be on the page. Long changes gain, and most of all a file written out whole: in the run with a model half showed early in 13 of 19 of those, and in 3 of the 30 changes made by an edit alone. Of the recorded edits about half are drawn before they are whole.
- A whole page written over an empty one is drawn from the first line of the page's own function on. What stands above it in the file shows nothing while it is typed: data, and components the page has not used yet. The two pages above stayed blank for the first 4.7 of 14.5 s and 8.9 of 18.5 s, typed at the stand-in's steady pace. A page whose function comes first and uses components typed below it is not drawn until they are typed, since a name that is not there yet is waited for.
- A page whose function is given another name is not drawn while it is typed, and neither is one that gives out its default on a line of its own at the end. The first is on purpose. A development server that redraws a changed component in place knows it by its name, and loads the page afresh when the page's own component comes back under another: on a piece, which nothing has drawn yet. In the rig that happened 0.09 s after the first piece that carried the new name. Now no piece carries one, and such a page appears when its edit is made. Where it keeps state in the browser it is loaded afresh once then, which the edit alone would not have done.
- What is on the page while a change is typed is not always a part of the finished change: old lines the new text has not reached yet stand beside the new ones. In the run with a model a label first stood beside the box it was to end up above, and eight labels stood over the one old box for 0.6 s before each had a box of its own.
- When the last piece drawn is already the whole change, making the edit changes nothing on the page, and the green outline comes 0.7 s after the edit and not with it: it waits that long for the page to change before it looks anyway. That was so for 7 of the 49 changes. A file written out whole has no outline while it is typed: the outline is found from the text an edit replaces.
- A piece that passes the check and still fails when the page draws it is seen before it is taken back. The check reads the code and does not run it: a piece that draws from data a later edit of the same call adds passes, and throws on the page. In the rig's free run, which has one such piece on purpose, the page said so 0.11 to 0.14 s after the piece was written, the app's own error screen was up for 0.14 to 0.2 s, and the app's server (Next.js) then loaded the page afresh, which loses what the page was holding, such as where it was scrolled. When the edit is made within a moment of that load, the page is loaded a second time and that change gets no green outline.
- Why a piece waits for the one before it. After such an error Next.js loads the page afresh at the next change to a file. If that change were another piece the page fails on, the page loaded would be the server's own error page, which has no tag, hears nothing and does not come back by itself. That is how an error once stayed on screen until the page was reloaded by hand. So the write that follows a piece the page fails on is the taking back, and the page loads onto the file as it was. Three things can still get past it: a page that changes by itself all the time can be taken to have drawn a piece it has not, a server that takes longer over a piece than the wait, and an error dialog that was closed by hand, which pi is not told of.
- An old line that says something is never dropped to make a piece fit, and cannot always stand beside what replaces it. Until the new text has passed such a line, nothing more of the change is drawn.
- Text inside quotes is not drawn in part, so a long piece of words appears whole. Data shows nothing by itself: it is seen when what draws from it is typed. A file written out whole again looks taken apart and rebuilt.
- Only code is drawn early (`.tsx`, `.ts`, `.jsx`, `.js` and their kin), and only where the app has TypeScript installed. A stylesheet is written when it is whole, as before.
- Not together with `TALKMAN_EDIT=lines`: nothing is drawn early then. `stream/` does understand edits by line, and the recorded ones are typed again in the test, but the two are not wired together.
- The record of what a file truly holds is kept with the app's files. If `node_modules` is removed while a killed pi's piece is in a file, the record goes with it and the file stays as it is.
- A formatter or a watcher that rewrites the file when it is saved counts as something else saving it: drawing stops for that reply.
- An app that already throws errors as it runs will rarely be drawn early: the first one heard while a piece is drawn takes the change back.
- The app is the folder pi was started in.
- The outline can land on a neighbouring element after an earlier change. This is so with drawing switched off too: React keeps the place an element was first written, and the development server answers with the lines of its newest build, so an element kept on the page while lines above it moved is taken for other lines. Drawing early adds cases, since an element first drawn from a piece is kept when the whole edit is made.

## Auto effort

How hard the model thinks can be left to Talkman: an effort called **auto**, beside the fixed ones. With it on, each thing asked is thought about as hard as it looks to need, on whatever model is chosen. No model is picked or changed by it.

Switch it on with `/effort auto`, or start with `TALKMAN_EFFORT=auto`. `/effort low` (or any other effort pi has) goes back to a fixed one, and `/effort` alone says how it stands. A session carried on is as it was left. While auto is on the footer says `effort · auto`, and pi's own footer shows the effort the last ask was given. It is off unless chosen.

How it decides:

- A judge is asked how much code the ask will take. It is the decision model the tier settings name (`route/tiers.json`, the `judge` entry), shown the whole thought and the change before it. It is waited for, for as long as the settings say and no longer; it answers in about a tenth of a second.
- **Small** (the judge is sure it is a line or three, and the thought is whole) is thought about a little. **Large** (the judge holds it may well be large, or the words ask for a rethink) is thought about hard. Everything else is **middle**.
- It leans upward. When the judge cannot be asked or is late, when only the words are read, or when the thought ends on a word that leads to another ("add a"), the ask is never small. This is said once in a session when it happens.
- A thought heard in pieces is judged whole: the pieces said since the model last answered, across replies that were stopped for more words.
- The effort is chosen once, when a run begins. The run keeps it.

Which effort each size gets is a setting, in the same file as the tiers: `"effort": { "small": "low", "middle": "medium", "large": "high" }` (these unless said). pi keeps an effort within what the model in use can do.

Every decision is kept with the session, as a `talkman-effort` entry: what was asked, in how many pieces, the size, the effort, who said (the judge or the rule), why, and how long the judging took.

The code is in `route/`: `effort.ts` (sizes and efforts, no harness), `auto.ts` (the join to pi). The status panel's effort button switches it ("Picking the effort", above), through what `autoEffort` gives back in `extension.ts`.

What it is not yet: tried with a real model, or with a real judge on live speech. Words that arrive while a run is under way do not change that run's effort.

## Sending each ask to the right size of model (a trial)

Most of what is asked is small, and a small, fast model is the natural one for it. A few asks need a larger model and more thought. With this, each ask goes to a model of the right size, and no model or host is named in the mode's code.

```bash
/path/to/talkman/talkman --model talkman/auto
```

With any other model chosen nothing is different.

There are three tiers, and they are roles, not models: `fast` (one small change), `standard` (something new, several things at once, or a long ask) and `deep` (the whole thing thought over again). A settings file says which model plays each, as pi names it, and how hard it is to think. The one that comes with the mode is `route/tiers.json`, the only place in the mode a model is named:

| Tier | Model | Thinking |
| --- | --- | --- |
| fast | Haiku 5.5 | low |
| standard | Sonnet 5.6 | low |
| deep | Opus 5.6 | medium |

It also names the judge: Jev, a decision model, reached through OpenRouter and waited for 400 ms.

`TALKMAN_TIERS=/path/to/tiers.json` names another file in its place, written the same way (`"label"` is the short name the model picker shows, and may be left out):

```json
{
  "fast": { "provider": "…", "model": "…", "effort": "low", "label": "…" },
  "standard": { "provider": "…", "model": "…" },
  "deep": { "provider": "…", "model": "…", "effort": "high" },
  "judge": { "provider": "…", "model": "…", "within": 400, "race": true }
}
```

A tier left out is played by the nearest one that is set: the next up first. Changing a model or a host is a change to this file and nothing else.

It is in four parts, in `route/`:

- `rule.ts` judges an ask by its words alone: how long it is, and a few words that ask for something new or for a rethink. It takes no time and asks nothing of a model. It knows nothing of pi or of any model, and leans upward: what it cannot tell is small is not sent to the small model.
- `judge.ts` puts the same question to a decision model: a model that does not chat, but says how likely each of a few answers is, quickly. It is shown the words and the change before them, since a thought is often a few words that only make sense beside what was just done. It knows nothing of pi either. When the judge cannot be reached, or has no answer within the time it is given, the rule answers in its place, so no ask is held up or lost for want of a judge.
- `tiers.ts` reads the settings.
- `router.ts` is the only part that knows pi: it makes `talkman/auto` a model that can be chosen (a virtual model, in pi's words), which sends the first request of each run to the model playing its tier, and asks the judge through pi. A run stays with the model it began on.

**The race.** A judge that takes time is not waited for. The fast tier's model is started at once and the judge decides beside it, so a small ask loses no time to being judged. When the judge says an ask is for a larger tier while the fast model has yet to write anything, that run is stopped, having changed nothing, and started again on the larger model: nothing is said of the stop, in pi or on the page. Once the fast model has begun to write its change the run is left alone, since a change half made is worse than a small model making it. `"race": false` on the judge has it waited for instead, and the rule, which takes no time, is never raced.

What it is not yet:

- **Not tried with real models.** The tests run it with the stand-in playing three models, a judge that is not there, and a judge that is a file and takes as long as the test says. Jev has been asked about recorded changes (`spikes/route`), but never while Talkman was running. Whether a small model's changes are good enough, and what the first ask to a model that has been idle costs, are not known.
- **The race has not met the voice, or a real page.** Words heard while a run is being moved up are not tested with it. A change drawn while it is typed is, with a stand-in for the page: a run moved up is drawn as any other is (`stream-mode`). The run it was taken from had written nothing, so there was nothing of it to draw.
- **A run moved up costs the start of a fast one.** The fast model reads the conversation and is stopped. What it had read is thrown away.
- **Size is not the same as hard.** What the judge is asked is how big the change will be. `spikes/route` has what was found about that from recorded sessions.

## Speed

```bash
node speed/run.mjs --standin
```

times each request in `speed/requests.json` on a copy of the small app in `speed/sample`, two ways: plain pi, and pi with the mode on. For each it gives the time from sending to the model's first word, to the first file written, and to the end, with how many times the model was asked and which files changed.

`--standin` answers from a script and costs nothing; its times are the wiring's, not a model's. A real model is `--provider NAME --model ID` (and `--thinking LEVEL`), as pi is signed in to it, and spends money. `--app DIR` and `--requests FILE` point it at another app and other requests; the app is copied, never changed. `--out FILE` keeps the numbers as JSON, and `--only plain` or `--only talkman` runs one way.

The last row is the middle of the requests that wrote a file. If a request fails or takes longer than `--wait` (ten minutes for a model), that way ends there and what was timed before it is still given. It does not time today's Talkman; that has its own tool in `agent/talkman/measure.py`.

## Tests

```bash
node --test
```

from this folder, with Node 24 or later. `steps`, `outcome`, `standin`, `measure`, `where`, `page`, `running` and `picker` are tested by themselves. `overlay` and `apps-page` run the page's script in a real browser, and are skipped where Playwright is not installed. `mode`, `page-mode`, `apps-mode` and `speed` run the real pi (the one named in `PI_BIN`, else a copy in `agent/pi` if this checkout has one, else the `pi` you have installed) in its RPC mode against the scripted stand-in in `test/standin.mjs`. No model is asked and pi's own settings are not touched.

Site mode is tested by itself (`site`, `site-page`) and through pi (`site-mode`); the extension has its own test in a real Chromium, run from the checkout's folder: `cd browser && node --test`.

More than one Talkman at once is in `apps-mode` (two pis in two folders, each with a small program listening on a port as its development server) and `apps-page` (a real page among several channels). Each pi a test starts keeps its record in a folder of its own, so a test never meets a Talkman that is really running.

What draws a change while it is typed has its parts tested by themselves (`scan`, `predict`, `gate`, `swap`, `record`, `speculate`, `quiet`) and through pi (`stream-mode`, `quiet-mode`). The tests of the page's channel (`page-mode`) switch it off, so that what they tell of is the mode without it. The parts that check with TypeScript borrow the one in `spikes/blank-app`, and are skipped where there is none (`test/typescript.mjs`). After a change to `stream/`, also run the recorded edits, which live outside this folder because they are of one app:

```bash
(cd ../spikes/stream && node --test)
```

The dials have their parts tested by themselves (`bake`, `setup`, `held`, and the layer in `steps`), the side agent as a second pi against the stand-in (`side`), and the whole through pi (`dials-mode`), where both pis talk to the stand-in. Installing is a pretend program named in `TALKMAN_DIALS_INSTALL`. The button and the page following the store are in `overlay`, against a pretend store that behaves as DialKit 3's does. The real DialKit is tried in `spikes/dials`, on a copy of the blank app with a development server of its own on port 3417: the mount, a panel in the rules' shape, a dial dragged, values set, the bake, a new panel under a used id, and a hot update. Run it after any change to the dials code in `overlay.js`, to `dials/setup.ts` or `dials/rules.ts`, or to the DialKit version:

```bash
(cd ../spikes/dials && node --test)
```

The design memory has its parts tested by themselves (`memory-record`, `memory-book`, `memory-keeper`) and the whole through pi (`memory-mode`), where the pattern agent is a second pi against the stand-in. Each pi a test starts has a memory of its own, so no test writes to a designer's.

This folder has no `node_modules` on purpose: pi supplies its own packages to an extension, and a second copy here could get in their way.

The types are checked from a folder of their own, which has the packages the check needs. It covers this folder's TypeScript, `voice/`, and `overlay.js` with the extension's page scripts through their JSDoc comments. It must pass before and after a change:

```bash
(cd ../typecheck && npm install && npm run check)
```
