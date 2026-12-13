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

pi is in a terminal and the app is in a browser beside it (any browser; [terminal-browser](https://github.com/zenbu-labs/terminal-browser) keeps both in one terminal). While the mode is on, pi answers on this machine at port 3418 (`PABLO_PAGE_PORT` names another), and a page that brings in one script can listen to it and speak to it. Put the tag in the app's page, for development only:

```html
<script src="http://127.0.0.1:3418/pablo.js" async></script>
```

- **pi tells the page how things stand** (`page.ts`): whether it is working, the file being edited and the lines the edit is on, and the last line the mode showed. Each change is sent whole, and a page that joins late is told at once.
- **The page can speak** to pi. What it says is given to other extensions as the `pablo:page` event. When it says hello, pi's footer names the page.
- **On the page** (`overlay.js`), `window.__pablo` has `state`, `follow(fn)` and `say(type, more)`. Anything to be drawn on the page is built on those, in a shadow root of its own. It draws a small badge in the corner, and an outline over what is being edited.
- **What is being edited is outlined** on the page. While the model is still typing an edit, pi finds the lines it will replace (`where.ts`) and the page outlines every element drawn from them, in amber. Once the edit is written, pi sends the lines that changed, and the outline turns green on what the page then draws, and fades. Which element comes from which lines is read from React, which while developing keeps for every element the place it was written: [bippy](https://www.npmjs.com/package/bippy), kept in `vendor/` and served beside the script, reads it, and where it cannot turn built code back into a line (code the server drew, and code swapped in after an edit) the app's development server is asked, which Next.js answers. Nothing is added to the app's build. A page not drawn by React is outlined nowhere yet. An edit to something that is not an element, such as a stylesheet, outlines nothing.

Only pages on this machine are answered. With the mode off nothing listens, and without the tag, or when the port is taken, the mode works as before.

What it cannot do yet: it knows a change reached the file, not that it drew on screen. That comes back with pointing.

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

from this folder, with Node 24 or later. `steps`, `outcome`, `standin`, `measure`, `where` and `page` are tested by themselves. `overlay` runs the page's script in a real browser, and is skipped where Playwright is not installed. `mode`, `page-mode` and `speed` run the real pi (the one named in `PI_BIN`, else a copy in `agent/pi` if this checkout has one, else the `pi` you have installed) in its RPC mode against the scripted stand-in in `test/standin.mjs`. No model is asked and pi's own settings are not touched.

What draws a change while it is typed has its parts tested by themselves (`scan`, `predict`, `gate`, `swap`, `record`, `speculate`, `quiet`) and through pi (`stream-mode`, `quiet-mode`). The tests of the page's channel (`page-mode`) switch it off, so that what they tell of is the mode without it. The parts that check with TypeScript borrow the one in `spikes/blank-app`, and are skipped where there is none (`test/typescript.mjs`). After a change to `stream/`, also run the recorded edits, which live outside this folder because they are of one app:

```bash
(cd ../spikes/stream && node --test)
```

This folder has no `node_modules` on purpose: pi supplies its own packages to an extension, and a second copy here could get in their way.
