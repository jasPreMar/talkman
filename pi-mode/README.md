# Pablo as a mode of pi

A [pi](https://github.com/earendil-works/pi) package. You run the normal pi in a project's folder, with the project's own dev server and your own browser showing it, and type `/pablo`. From then on pi works the way Pablo does: small changes to the running app, one undoable step for each thing asked, and a line that says what changed.

This is stage one of `docs/superpowers/specs/2026-12-07-pablo-as-pi-mode-design.md`: typing only. No voice, no pointing, no page of Pablo's own. It needs no LiveKit project and no `uv`.

## Try it

You need pi installed and signed in to a model: `npm install -g --ignore-scripts @earendil-works/pi-coding-agent`, then start `pi` and type `/login` (pi's own quickstart has the other ways). Then, in the folder of an app whose dev server is running:

```bash
/path/to/pablo/pablo
```

That one command starts pi in the mode, with the page's channel open, listening for your voice, and drawing each change on the page while it is typed. (Listening needs `sh /path/to/pablo/voice/setup.sh` run once: until then pi says so and works by typing.) It is short for `pi -e /path/to/pablo/pi-mode --pablo`, and anything after it is passed on to pi (`--model ID`, `--continue`). Put the checkout's folder on your `PATH`, or make an alias, and it is just `pablo`.

`-e` loads the package for that one run. To have `/pablo` in every pi session, install it once:

```bash
pi install /path/to/pablo/pi-mode
```

| | |
| --- | --- |
| `/pablo` | Switch the mode on or off, and listening with it. `--pablo` starts with it on. |
| `/voice` | Stop or start listening by itself, with the mode as it is. |
| `/undo`, or Alt+Z | Take back the last change, whole, without asking the model. |
| `/redo`, or Shift+Alt+Z | Put it back. |

Alt+Z needs a terminal that sends Option as Alt. `/undo` always works.

Listening is `voice/`, which the package brings with it (`package.json`). It needs `sh voice/setup.sh` run once. The mode says on pi's shared events when it is switched (`pablo:mode`), and listening starts and stops with it. The mode knows nothing of it and works the same without it.

## What the mode does

- **The role.** While the mode is on, Pablo's role opens pi's prompt in place of pi's own opening (`rules.ts`): the designer is thinking out loud to themselves and is not speaking to the model; every thought that could be seen is shown on screen; a question is a wish to see something, never something to answer; the model does not reply, sum up or name files. pi's own opening is for a coding assistant and tells the model to reply and to show file paths, so it is left out, with pi's notes on its own documentation. What pi says about using each tool the model has is kept, and so are the project's own notes.
- **Tools.** The model can read, search, edit and write, and nothing else. No shell.
- **A run ends at its edits.** When every edit of a reply was made, the run is over and the model is not asked again. pi would ask once more after every edit, which is a second wait for whatever is said next and a reply in words nobody is to read. A reply that also looks at a file is carried on, and so is one with an edit that could not be made, so the model can put it right. The role tells the model this, so that everything a change needs goes in one reply.
- **An edit shows the file.** pi's edit tool answers only that a block was replaced, so the model never sees the file after its own changes and reads it again before the next one: a whole reply spent looking. In the mode the model is shown the file as it now is after every edit, made or not. Of a file over 300 lines it is shown the 40 lines either side of the change, and told which lines they are.
- **One instruction is one step.** Before pi's first write to a file, what the file held is kept. When the run ends, the files that differ are one step (`steps.ts`). Something you type while a run is still going is a step of its own. Undo and redo move a whole step. A file the step made is removed by undoing it. A file something else changed since is left alone, and you are told; the history still moves on, so the step before can be reached. The model is told at its next turn, so it is where you are. When you ask for a change to be undone in words, the model does it with the same undo, and does not type the old code back in.
- **What happened, from the files.** When a run ends, one line says which files changed, or that nothing did, or that an edit could not be made (`outcome.ts`). It comes from comparing files, not from what the model said. It is always in pi's footer; it is also shown as a notice unless the model only answered in words.
- **Undo during a run** stops the run and takes back what it had written. If it had written nothing yet, it is only stopped, and the change before it stays until you undo again. The mode cannot be switched during a run.
- **The mode, the history and the tools pi had before are kept with the session**, so a session carried on with `pi --continue` is as you left it and can still undo.

## Editing by line (a trial)

```bash
PABLO_EDIT=lines /path/to/pablo/pablo
```

With this, while the mode is on, the model is shown files with each line's number in front (`12│`), and its edit tool says which lines to replace instead of typing the old code back to find its place (`lines.ts`, `linetools.ts`). An edit is made only when the file still holds what the model was last shown; when it does not, nothing is changed and the model is shown the file as it is. The write tool only makes a new file. Without `PABLO_EDIT=lines` nothing is different. The design, and what is still to be measured, is in `docs/superpowers/specs/2026-12-12-edit-by-line-design.md`.

## The page

pi is in a terminal and the app is in a browser beside it (any browser; [terminal-browser](https://github.com/zenbu-labs/terminal-browser) keeps both in one terminal). While the mode is on, pi answers on this machine, and a page that brings in one script can listen to it and speak to it. Put the tag in the app's page, for development only. It is the same tag for every app:

```html
<script src="http://127.0.0.1:3418/pablo.js" async></script>
```

- **pi tells the page how things stand** (`page.ts`): whether it is working, the file being edited and the lines the edit is on, and the last line the mode showed. Each change is sent whole, and a page that joins late is told at once.
- **The page can speak** to pi. What it says is given to other extensions as the `pablo:page` event. When it says hello, pi's footer names the page.
- **On the page** (`overlay.js`), `window.__pablo` has `state`, `follow(fn)` and `say(type, more)`. Anything to be drawn on the page is built on those, in a shadow root of its own. It draws the toolbar, whose light says what pi is doing, and an outline over what is being edited.
- **What is being edited is outlined** on the page. While the model is still typing an edit, pi finds the lines it will replace (`where.ts`) and the page outlines every element drawn from them: a filled amber box, rounded as the element is, with a label that says "Changing…". Once the edit is written, pi sends the lines that changed, and the box turns green and says "✓ Changed" on what the page then draws, and fades. A page not drawn by React is outlined nowhere yet. An edit to something that is not an element, such as a stylesheet, outlines nothing.
- **Which element comes from which lines** is read on the page itself where it can be. A build for development writes, beside every element in a component's code, the file and line it is on, and the component's code is on the page and is new after every edit. So an element is found among the elements its component's code writes: the one of its kind, and where there are several, the one written as far down the code as React says the element was made. For what the server drew, whose code is not on the page, the app's development server is asked, which Next.js answers; and last, [bippy](https://www.npmjs.com/package/bippy), kept in `vendor/` and served beside the script, reads the source maps. React keeps for an element the place it was first drawn from and does not renew it when the element stays on the page through an edit, so the place is taken from what the element's parent was last given to draw, which is always of the code as it now is. Nothing is added to the app's build. `spikes/lines` checks this on a real development server: every element, after every edit.

Only pages on this machine are answered. With the mode off nothing listens, and without the tag the mode works as before.

### One Pablo for each app

Pablo may be running in several apps at once, each started in its own app's folder. Each belongs to that app: an app's page shows Pablo only while a Pablo is running for that app, and its toolbar reaches that one and no other. Nothing is set for it, and no port is picked.

- **Each pi has a channel of its own** (`page.ts`), on any free port, and keeps a small record of itself in `~/.pablo/running/` while the mode is on: its process, the folder it was started in, and its port (`running.ts`; `PABLO_RUNNING` names another folder). The record of a pi that is gone is ignored and cleared away.
- **The port in the tag, 3418, is a front door** (`PABLO_PAGE_PORT` names another). Whichever pi in the mode has it serves the script there. The others try for it once a second, so when that pi ends another answers there.
- **A page asks at the front door which pi is its own** (`GET /mine`), and then listens and speaks to that pi's own port. The answer is worked out from folders. The program listening on the page's port is the app's development server, and `lsof` says which folder it was started in. The page's pi is the one started in that folder, or in a folder that holds it, or in one inside it: the nearest, and of two as near, the one started later. Every pi answers this the same way.
- **With no Pablo for its app a page draws nothing** and takes no key, though one may be running for another app. It asks again every two seconds, so a Pablo started later is found without the page being loaded again. When its pi goes away it draws nothing and asks afresh.
- So **start Pablo in the app's folder**, or one inside it, as the development server was. A workspace's tools that start the server in a package's folder are matched to a Pablo started in the package or anywhere above it in the workspace.

What it cannot do: find the folder of a development server that is not a program on this machine listening on the page's own port. One in a container or on another machine, or behind something else that answers on that port, is matched to no Pablo, and its page shows nothing. `lsof` must be there, as it is on macOS and most Linux.

The hearing is shared out the same way, one Pablo at a time: see "More than one Pablo" in `voice/README.md`. A page whose pi is not the one hearing says `{ type: "front" }` to it when the page is brought to the front or clicked.

What it cannot do yet: it knows a change reached the file, not that it drew on screen.

## Pointing

Point at something on the page and say what to do with it. Nothing of it shows until a key is held, or Inspect is chosen on the toolbar (below).

- **Hold a key on the page**: the left Option key (Alt, off a Mac) until others are set. While it is held, what is under the pointer has a thin blue box around it, rounded as it is, and a label: what it is and the component it is in. What else shows is the measure of the part the pointer is on. In the middle: its width and height, on red lines below and beside it. On its padding: the padding tinted green, with that side's size. On its border: the border tinted yellow, with its thickness. Near a corner: a red curve and how round that corner is. Gone out into its margin, it is still what is pointed at, and the margin is tinted orange with that side's size. What is locked has a filled blue box and a label that ends "locked". No file and no line are shown. Let the key go and pointing is over: the tool is the one it was before, no box stays, nothing stays pointed at, and the page is the app's again. The key pressed together with another key is not pointing. With Inspect already chosen, holding the key and letting it go changes nothing.
- **A click locks.** While pointing, a click on something locks it, with a box that stays, and a click on it again lets it go. Several things can be locked. The clicks do not reach the app. Escape lets go of all that is locked. The up arrow takes what the pointed-at thing lies in, the down arrow goes back, and a click then locks that. All that is locked is let go when the key is. With Inspect chosen and no key held, what is locked stays so until Escape, or until another tool is chosen.
- **`/point` sets the keys.** It opens a recorder on the page, since a terminal is not told of a key such as Option pressed by itself. Press a key, or several together, and it is listed; press more to add more; × takes one out. Save, or Enter, keeps them; Escape, or `/point` again, closes it with nothing changed. Holding any one of the keys listed points. They are kept in `~/.pablo/settings.json` as `pointKeys` (`PABLO_SETTINGS` names another file), each by its place on the keyboard: `[["AltLeft"], ["ControlLeft", "KeyD"]]`.
- **What is pointed at goes with what is asked.** The page says to pi what is pointed at each time that changes: every locked thing, and what the pointer is over. Of each: what it is, its words, its component, its file and line, and which one it is of several drawn from the same line. pi puts a line for each ahead of whatever is typed or said while pointing, at the start of a run or within one: `Pointed at: <button> "Choose" in Plan (app/page.tsx:14, 2nd of 3 drawn from this line)` for what is locked, and `Under the pointer: ...` for what the pointer rests on. Words spoken while pointing reach pi a moment after they were said, so for 1.5 s after the key is let go what was pointed at is still told (`LINGER` in `page.ts`). After that, nothing is.
- **Through an edit**, what is locked stays so, and its line is said anew when the edit moves it. When the page draws it anew as another element, the one of the same kind with the same words is taken instead.
- **While a change is drawn a piece at a time** (below), the file holds code the model has not finished, and pi and the model go by what it truly holds. A line read off the page then is a line of neither. So of what is written in that file only the file is told, with no line, until the edit is made or the pieces are taken back; then the line is told again. In a browser, something pointed at on line 9 was told as line 11 partway through a change before this, and as line 19 only when the change was whole. The words told are the page's own at that moment, and may be a piece's.
- **For anything else that wants it**, all of it is plain requests to the channel on this machine, so another harness or tool can use the same:
  - `POST /tool` with `{"tool": "point"}`, `{"tool": "inspect"}` or `{"tool": "pencil"}` chooses the tool, and answers with the one now on. Inspect is pointing switched on, and the other two are it switched off: it is the one switch. A page is told `pencil: true` while the pencil is on, never together with `pointing`.
  - `POST /point` with `{"on": true}` or `{"on": false}` switches pointing without a key (with nothing sent, it is switched over); `/point on` and `/point off` in pi do the same. Switched on this way, it is as if the key were held until it is switched off.
  - `GET /pointed` gives `{ pointing, pointed, line }`: the records, as a list, and the same lines, ready to be put ahead of a prompt. A page says them as `{"type": "pointed", "all": [...]}`.
  - `GET /keys` and `POST /keys` with `{"keys": [...]}` read and set the keys; `POST /record` with `{"on": true}` opens the recorder.

pi's footer says `pointing` while the key is held or the switch is on. Switching the mode off switches it off.

What can be changed in one place, at the top of the pointing part of `overlay.js`: whether what the pointer rests on is told while the key is held (`HOVER_COUNTS`), and the measures (`TINTS`).

What it does not do yet: measure between two elements; point at something that is not an element; work in a page inside a frame. The key is seen only while the page is the one being typed into: click the page once if the key does nothing. The component and the line need React while developing; without them the box and label still show, and the model is told the element and its words. Tried in Chromium only. The record (`pointed.ts`) says nothing of how the page is made, so another kind of layer could send the same.

## The toolbar

A small toolbar lies over the page at the bottom, in the middle. It is there while pi is, and shows only while the pointer is within 72 pixels of the bottom of the page, so it is never over what is being looked at.

| | |
| --- | --- |
| The light | Grey while pi waits, amber and pulsing while it works, green once a change is made. Resting on it shows what pi last said of the files ("Changed src/page.jsx."), in a tip of the light's own colour. A click on it opens the status panel (below). There is no badge in the corner any more: this is it. |
| The switch | Three tools on one grey track, with a blue pill behind the one that is on, which slides when the tool changes, wherever it was changed. **Point** (the arrow): nothing of Pablo's is over the page, and clicks are the app's. **Inspect** (the arrow in a frame): pointing, with no key held, as `/point on` does. Holding the key slides the pill to Inspect and back. **Pencil**: a drag on the page draws a note (below). |
| The microphone | Stops and starts the listening, as `/voice` does. It is struck through in red while listening is off, and not there in a pi with no hearing. |
| The computer | Starts and stops hearing what the computer plays, as `/voice computer` does, so that people on a call can speak too. It is struck through in red while the computer is not heard, which is how it starts, and not there in a pi with no way to hear it. |
| Undo | Takes the last change back, as `/undo` does. |
| Redo | Puts it back, as `/redo` does. It is there only while there is a change to put back. |
| End | The red button at the end. Leaves Pablo mode, as `/pablo` does, which stops the listening, and the toolbar goes with pi. |

Resting on a tool shows a tip above it, with its name and its keys.

Everything on the toolbar has keys, on the page:

| Keys | |
| --- | --- |
| Option V | Point |
| Option I | Inspect. Pressed while the key is held, Inspect stays on when the key is let go, with what was locked. |
| Option P | Pencil |
| Option M | The microphone, on and off |
| Option C | Hearing the computer, on and off |
| Option L | The status panel, open and closed |
| Option Escape | End. While the key is held and something is locked, Escape lets go of that first, as it does with no key held. |
| Command Z, Shift Command Z | Undo and redo (Control, off a Mac). Not while typing in a field of the app, where they stay the field's own. |

The letters are known by their place on the keyboard, and are always held with Option, whichever key `/point` set for holding. They are taken from the app while pi is there: what Option types with those letters on a Mac cannot be typed into the app meanwhile. Keys for what this pi does not have, a microphone or the computer's sound, do nothing. When a key changes the tool, the toolbar shows for a moment (1.5 s) wherever the pointer is, so that the pill is seen to slide. It also stays while the status panel is open, and while the pencil is the tool.

A tool shows only what pi says is so. A click or a key asks pi (the page says `undo`, `redo`, `voice`, `computer` or `end`, and the tool is the channel's own switch), and nothing on the toolbar changes until pi answers: what a page is told now also says whether a change can be put back (`redo`) and whether pi is not listening (`hearing`: `"off"`, or `"none"` where there is no hearing), and whether the computer is heard (`computer`: `"on"` or `"off"`, and not there where it cannot be).

### The status panel

A small dark terminal over the toolbar, opened and closed with the light or Option L, and closed with its ×. It is for seeing what Pablo is doing when it seems stuck. It shows a line for each thing pi was given or did, when it happened, the newest at the bottom:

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

It never says a change is on the page, since pi does not know that. What the hearing itself warns of (no leave to use the microphone, no model built) is still only in the terminal.

The lines are the channel's (`page.ts`): pi keeps the last 200, each cut to 400 letters, and sends each once on the same stream as the state, as an event named `log` with `{ run, n, at, kind, text }` (`ok` on an outcome that made a change, `level` on a notice). A page that joins late, or is loaded afresh, is sent those kept. Whether the panel is open is the page's own, kept through a reload (in the page's `sessionStorage`), and pi is not asked.

### Picking the model

The status panel's footer offers the models to pick from, with the one in use filled. A click asks pi for another, as `/model` would, and the filled one moves when pi says the model changed; the panel then says `Model: …`.

- **Which models**: whoever plays the `standard`, `deep` and `fast` tiers in the tier settings (`route/tiers.json`, or the file `PABLO_TIERS` names; see below), in that order. As it comes that is Sonnet, Opus and Haiku. Each is shown by its `"label"` there, or else by its name. No model is named in the mode's code, and nothing in the mode asks which is in use.
- **Only what pi can use** is offered: a model pi does not know, or is not signed in to, is left out, and with none left there is no footer.
- **A new session started in the mode begins on the standard tier's model** (`./pablo`, `--pablo`), whatever pi's own default is, unless pi was started with `--model`, `--provider` or `--models`. A session carried on (`--continue`) keeps the model it had, and so does a pi whose mode is switched on later with `/pablo`. pi's own default is not changed.
- **A pick lasts for the session.** It is pi's own change of model, which pi keeps with the session.
- **Between runs only.** A run stays with the model it began on: a pick while pi works is refused, and the panel says so.
- A model in use that is none of the three (`--model pablo/auto`) is offered as one more, by its own name.
- Only the model is changed. How hard it is to think stays as pi has it.

A page is told `model: { now, choices: [{ id, label }] }` and asks with `{"type": "model", "id": "…"}`.

### The pencil

Some things are quicker to draw than to say: this one, these three, this moved over there. With the pencil on (the third tool, or Option P) the pointer is a crosshair, and a drag anywhere on the app draws a pink stroke. The app is given none of the press.

- **Ink stays** through anything said, through pi working, and through another tool and back. It is fixed to the window, so while there is ink the wheel does not scroll the page from under it. Escape rubs all of it out, and so does loading the page afresh. A press with no drag is no stroke.
- **Send.** While there is ink and the pencil is on, one pink button, "Send" with a return key on it, sits where the toolbar is, and the toolbar and the status panel move up to make room. Enter, or a click on it, sends. Enter in a field of the app's is the field's own.
- **What pi is given**, as one message: the line "Notes are drawn on the page in pink. Do what they ask.", a line for each thing drawn over, and a picture of the page as the window shows it with the ink on it. Sending is itself what is asked. What is said aloud goes by itself, as always: say it and then send, or send and then say it. While pi works, the drawing is what it does next.
- **What was drawn over** is worked out from each stroke, and said as inspecting says it, with where it is written: `Drawn around: <h1> "Welcome" (app/page.tsx:4)`. A stroke that ends near where it began is a ring, round the things at least seven tenths inside it, each taken at the outermost that still is: a ring round a card is round the card, not its words. Any other stroke is a line, `Drawn on:` the things under its two ends and whatever a quarter of it or more lies over, but not what one of those lies in: an arrow from one thing to another is about those two. The page itself is never counted. At most twelve things in all.
- **The picture** is drawn by the page itself, so the browser asks leave for nothing: the document as it stands and its style sheets are put in an SVG and drawn on a canvas, with what the styles fetch, the page's pictures, and what is typed in its fields put in first. That begins when the pencil is picked up. It is no more than 1568 pixels on its longer side, a JPEG, with nothing of Pablo's own in it. It is not a photograph: a picture or a font from another site that may not be read, what is inside a frame or an element's own shadow root, something scrolled inside the page, and how things look under the pointer may be drawn plain or not at all. The ink, and where things lie, are right.
- **After sending** the ink fades in half a second and Send goes. The pencil stays on. If pi did not take it, the ink stays and Send shakes.
- **With no picture.** The picture goes only when one was made and pi lists the model in use as taking pictures. Otherwise the first line reads "Notes were drawn on the page.", what was drawn over still goes, and the panel says which it was: "The picture could not be taken." or "This model takes no pictures." With no picture and nothing drawn over, nothing is sent, and the panel says so.
- **The panel** says "Sent a drawing." and each `Drawn around` and `Drawn on` line.

A page sends `POST /draw` with `{"picture": "data:image/jpeg;base64,…", "marks": [{"how": "around" | "on", "all": [the same records pointing sends]}]}`, up to 4 MB. Any program on this machine may send one.

Not tried: Safari and Firefox, and how well a real model reads the ink.

## Drawing a change while it is typed

While the mode is on, a change shows on the page as the model types it, a piece at a time, and not all at once when the edit is made. It comes with the mode: `/pablo`, `--pablo` and the `pablo` command all have it, and nothing is asked of whoever starts them. It works with pi's own edit and write tools, and needs nothing from the page but the tag above.

```bash
PABLO_STREAM=0 /path/to/pablo/pablo    # off: a change appears when its edit is made, as pi does by itself
PABLO_QUIET=0 /path/to/pablo/pablo     # the model is asked for a summary of its reasoning again (below)
```

Where a change cannot be drawn early the mode works as it does with that switched off, and says nothing of it: in an app that has no TypeScript installed, while no page with the tag is open, and together with `PABLO_EDIT=lines`. `PABLO_STREAM=1` is the same as nothing set, except that the mode then says once why nothing is drawn early when that is so.

- **A guess at the file, from the part typed so far** (`stream/predict.ts`, `stream/scan.ts`). The new text typed so far goes where the old text is, whatever it leaves open is closed (elements, brackets, quotes), and the old lines it has not reached yet are kept, so nothing on the page goes away before its replacement is typed. A new line that declares what the next old line declares (the page's function, now with something given to it) is that line changed, and takes its place.
- **Nothing that is handed on is cut short.** Markup can be shown as far as it is typed: half a list of rows is fewer rows. Something written out to be handed on cannot, since half of it is another thing. So what is written out in braces is shown only whole, a list written out is shown by whole rows (and one written among an element's children not before what draws from it, its `.map`, is typed), and what a call is handed is shown when the call is whole. What a function given to a call draws, the row inside a `.map`, grows as markup does. Of an either-or (`a ? b : c`) the half typed so far is shown, with nothing in place of the other.
- **Checked before it is written** (`stream/gate.ts`), with the app's own TypeScript: it parses, it uses no name that is not there yet, it brings in nothing that does not exist, the file still gives out what it gave out, and by default under the name it had, nothing is declared twice, and nothing that a page has once (`html`, `head`, `body`, `main`) is drawn twice. What stands below a `return`, where the code never gets to, is not held against it: the old line of an empty page, kept below the new `return` that takes its place, is the case met. A guess that does not pass is not written, and the next piece is tried. There is at most one try every 120 ms.
- **Written whole** (`stream/swap.ts`): the text is written beside, in `node_modules/.cache/pablo`, and put under the file's name in one step, so the app's server never reads a file half written.
- **One piece at a time, and the page says when it has drawn it** (`stream/speculate.ts`, `overlay.js`). Each piece has a number. The page says so when it has drawn a piece (the page changed, and 50 ms later nothing has failed), and only then is the next one written. A piece that changes nothing to see is never said to be drawn: the next follows it after 0.4 s, or twice as long as the page has lately taken to draw one, and 3 s at most. Nothing is written early while no page with the tag is listening, since no one could say that a piece failed, nor while the page shows the development server's own error.
- **The page says when it fails** (`overlay.js`). While pieces are being drawn, an error nobody caught, a promise that failed, or the development server's error dialog coming up (Next.js, Vite) is told to pi, which takes the pieces back at once. The edit is then made when it is whole. The failure itself is seen first (below).
- **pi's own edit is still what changes the file** (`stream/speculate.ts`). When the call is whole the tool runs as always, and is given the file as it truly is, not as it is drawn. So a run leaves exactly what it would leave with drawing switched off, the model is shown the same, and undo keeps the same.
- **Taken back** when the run is stopped, when the edit cannot be made, and when the reply also calls a tool that only looks, which would otherwise see the guess. If something else saves the file meanwhile, the file is theirs and nothing more is drawn in that reply.
- **On record while it is in the file** (`stream/record.ts`). Before a piece is written, what the file truly holds is written down beside the app's files, in `node_modules/.cache/pablo`, and taken off again when the file is true. A pi that is closed takes its pieces back. One that is killed outright cannot (`kill -9`, a crash, the power): the next pi started in that folder finds the record, puts the file back and says so, with the mode on or off and with drawing switched off, and so does a running pi when its mode is switched on. A file someone has changed since is theirs: it is left as it is, and that is said. The record of a pi that is still running is left alone.
- **The model is asked for no summary of its reasoning** (`quiet.ts`) while the mode is on. pi asks for one, and the reply is then held back while the summary is written: an edit began half a second to a second later when that was measured (Sonnet 5.5, 13 December 2026), and arrived in a burst, with nothing to draw of it until it was nearly whole. The model reasons as much and is billed the same, and the mode shows no reasoning. Only a request for reasoning as the model sees fit (`thinking: { type: "adaptive" }`) is changed. `PABLO_QUIET=0` asks as pi asks.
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
- Not together with `PABLO_EDIT=lines`: nothing is drawn early then. `stream/` does understand edits by line, and the recorded ones are typed again in the test, but the two are not wired together.
- The record of what a file truly holds is kept with the app's files. If `node_modules` is removed while a killed pi's piece is in a file, the record goes with it and the file stays as it is.
- A formatter or a watcher that rewrites the file when it is saved counts as something else saving it: drawing stops for that reply.
- An app that already throws errors as it runs will rarely be drawn early: the first one heard while a piece is drawn takes the change back.
- The app is the folder pi was started in.
- The outline can land on a neighbouring element after an earlier change. This is so with drawing switched off too: React keeps the place an element was first written, and the development server answers with the lines of its newest build, so an element kept on the page while lines above it moved is taken for other lines. Drawing early adds cases, since an element first drawn from a piece is kept when the whole edit is made.

## Sending each ask to the right size of model (a trial)

Most of what is asked is small, and a small, fast model is the natural one for it. A few asks need a larger model and more thought. With this, each ask goes to a model of the right size, and no model or host is named in the mode's code.

```bash
/path/to/pablo/pablo --model pablo/auto
```

With any other model chosen nothing is different.

There are three tiers, and they are roles, not models: `fast` (one small change), `standard` (something new, several things at once, or a long ask) and `deep` (the whole thing thought over again). A settings file says which model plays each, as pi names it, and how hard it is to think. The one that comes with the mode is `route/tiers.json`, the only place in the mode a model is named:

| Tier | Model | Thinking |
| --- | --- | --- |
| fast | Haiku 5.5 | low |
| standard | Sonnet 5.5 | low |
| deep | Opus 5.5 | medium |

It also names the judge: Jev, a decision model, reached through OpenRouter and waited for 400 ms.

`PABLO_TIERS=/path/to/tiers.json` names another file in its place, written the same way (`"label"` is the short name the model picker shows, and may be left out):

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
- `router.ts` is the only part that knows pi: it makes `pablo/auto` a model that can be chosen (a virtual model, in pi's words), which sends the first request of each run to the model playing its tier, and asks the judge through pi. A run stays with the model it began on.

**The race.** A judge that takes time is not waited for. The fast tier's model is started at once and the judge decides beside it, so a small ask loses no time to being judged. When the judge says an ask is for a larger tier while the fast model has yet to write anything, that run is stopped, having changed nothing, and started again on the larger model: nothing is said of the stop, in pi or on the page. Once the fast model has begun to write its change the run is left alone, since a change half made is worse than a small model making it. `"race": false` on the judge has it waited for instead, and the rule, which takes no time, is never raced.

What it is not yet:

- **Not tried with real models.** The tests run it with the stand-in playing three models, a judge that is not there, and a judge that is a file and takes as long as the test says. Jev has been asked about recorded changes (`spikes/route`), but never while Pablo was running. Whether a small model's changes are good enough, and what the first ask to a model that has been idle costs, are not known.
- **The race has not met the voice, or a real page.** Words heard while a run is being moved up are not tested with it. A change drawn while it is typed is, with a stand-in for the page: a run moved up is drawn as any other is (`stream-mode`). The run it was taken from had written nothing, so there was nothing of it to draw.
- **A run moved up costs the start of a fast one.** The fast model reads the conversation and is stopped. What it had read is thrown away.
- **Size is not the same as hard.** What the judge is asked is how big the change will be. `spikes/route` has what was found about that from recorded sessions.

## Speed

```bash
node speed/run.mjs --standin
```

times each request in `speed/requests.json` on a copy of the small app in `speed/sample`, two ways: plain pi, and pi with the mode on. For each it gives the time from sending to the model's first word, to the first file written, and to the end, with how many times the model was asked and which files changed.

`--standin` answers from a script and costs nothing; its times are the wiring's, not a model's. A real model is `--provider NAME --model ID` (and `--thinking LEVEL`), as pi is signed in to it, and spends money. `--app DIR` and `--requests FILE` point it at another app and other requests; the app is copied, never changed. `--out FILE` keeps the numbers as JSON, and `--only plain` or `--only pablo` runs one way.

The last row is the middle of the requests that wrote a file. If a request fails or takes longer than `--wait` (ten minutes for a model), that way ends there and what was timed before it is still given. It does not time today's Pablo; that has its own tool in `agent/pablo/measure.py`.

## Tests

```bash
node --test
```

from this folder, with Node 24 or later. `steps`, `outcome`, `standin`, `measure`, `where`, `page`, `running` and `picker` are tested by themselves. `overlay` and `apps-page` run the page's script in a real browser, and are skipped where Playwright is not installed. `mode`, `page-mode`, `apps-mode` and `speed` run the real pi (the one named in `PI_BIN`, else a copy in `agent/pi` if this checkout has one, else the `pi` you have installed) in its RPC mode against the scripted stand-in in `test/standin.mjs`. No model is asked and pi's own settings are not touched.

More than one Pablo at once is in `apps-mode` (two pis in two folders, each with a small program listening on a port as its development server) and `apps-page` (a real page among several channels). Each pi a test starts keeps its record in a folder of its own, so a test never meets a Pablo that is really running.

What draws a change while it is typed has its parts tested by themselves (`scan`, `predict`, `gate`, `swap`, `record`, `speculate`, `quiet`) and through pi (`stream-mode`, `quiet-mode`). The tests of the page's channel (`page-mode`) switch it off, so that what they tell of is the mode without it. The parts that check with TypeScript borrow the one in `spikes/blank-app`, and are skipped where there is none (`test/typescript.mjs`). After a change to `stream/`, also run the recorded edits, which live outside this folder because they are of one app:

```bash
(cd ../spikes/stream && node --test)
```

This folder has no `node_modules` on purpose: pi supplies its own packages to an extension, and a second copy here could get in their way.
