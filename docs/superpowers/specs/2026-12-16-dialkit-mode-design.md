# DialKit mode: design

A tool on the toolbar that is switched on and off. While it is on, every request that changes the app is followed by a DialKit panel made for that change: sliders, colours, toggles and springs for what was just built. The panel lasts until the next request, and undo and redo bring back the panel each step had.

Since 17 December 2026 the dials stay across requests and can be spoken to: see "Dials that stay, and talking to them" below, which changes what "How it works" says of a panel lasting only until the next request.

## Why

A request gets the design close. The last part is feel: a little more radius, a slower spring, a darker tint. Saying each of those is slow, and each one is a wait. Dials make that part direct. Normally the dials are coded into the page by hand and taken out by hand. Here Talkman does both, so the designer only ever sees a panel that fits what they just asked for.

## Goals

- Switch the tool on, ask for something, and a panel for it appears without being asked for.
- The request itself is no slower. The outcome line shows when the change is made, as now.
- The code never keeps dials. What was dialled in is written into the code as plain values.
- Undo and redo move the panel with the change.
- The real DialKit panel (Jason's choice), version 3.0.0 or later (Jason, 2026-12-16).

## Not in this part

- DialKit's timeline and its dock. They are the second stage, below: wanted, and built after the dials on the same machinery.
- Presets, and copying values out of the panel.
- Solid, Svelte and Vue. DialKit supports them, but the shape of the code differs in each. React first (this includes Next.js); in another app the tool is greyed out with the reason. (My call: say if the others must be in the first part.)
- Dials for a request that changed no file.
- Choosing which things get dials. The side agent decides from the request and the change.

## What would make it a failure

- A request that is slower, or that fails, because the tool is on.
- Dial code left in a file after the tool is off, or after the next request has started.
- Values that were dialled in and then lost without the designer being told.
- An undo that leaves a file half dialled, or that brings back the wrong panel.
- Talkman saying a panel was made when the files do not show one.
- Anything in `pi-mode/` that names an app. It must work in any React app.

## Approaches

Decided with Jason on 2026-12-16.

**The panel.** Talkman's own panel in DialKit's style would work in any app with nothing installed. Jason chose the real DialKit: the real panel, at the cost of working only in apps of a framework DialKit supports, and of dial code in the app while a panel is up.

**What happens to the dials at the next request.** Leave the hooks in (they pile up, and the model must work round them), remove them without keeping values (work is lost), or bake and remove. Jason chose bake and remove: the values are written in as plain values and the `useDialKit` calls are taken out. Switching the tool off does the same.

**An app not set up for DialKit.** Never install (the tool is greyed out), set up and take out again each time (an install on every switch), or set up once and leave it. Jason chose: Talkman sets it up the first time, and it stays.

**Baking with DialKit's own Save.** DialKit 3 can write dialled values back into the source through a helper beside the dev server (`dialkit/vite`, `dialkit/next`, the `dialkit --` command). It was considered for the bake and not used: it rewrites the defaults inside the `useDialKit` config and leaves the calls in, it has no documented way to be started from a page's script, and it needs the app's dev command or config changed. Talkman bakes itself, and does not set the helper up.

**Who writes the dials.** The main agent as it builds (every request slower and harder), the main agent in a second turn (pi is busy the whole time), or a side agent after the run. Jason chose the side agent.

## How it works

Changed on 16 December 2026, after real use: spoken requests come at every pause, and of 13 that changed files only 2 got a panel, because the next thing said stopped the side agent. Now the side agent works on copies, a request that changes nothing gives the panel back, and why there was no panel is said and kept.

### The tool

- A toggle, like the microphone, not one of the five tools that change what a click does. It is in the More panel with a pin, and on the toolbar when pinned. Option D switches it. (My call: the key and the place.) Changed on 20 December 2026: see below.
- What a page is told gains `dials`: not there when off, `"on"`, `"making"` while the side agent works, `"none"` where the app cannot have it, with `dialsWhy` saying why in a few words.
- On or off is kept with the session, like the mode.
- Switching it off bakes the panel that is up (below) and leaves the code clean. Off, nothing below happens.

### Setting an app up, once

When the tool is first switched on, Talkman looks at the app's `package.json`:

- No `react`: the tool is `"none"`, "DialKit needs React, Solid, Svelte or Vue" (and for the three others, "not yet").
- `dialkit` missing: Talkman installs `dialkit@3` itself (DialKit 3 needs no other package) with the app's package manager, known from its lock file. This is the extension starting a program; the model still has no shell.
- No mount: Talkman adds one small file to the app that renders `<DialRoot />`, imports `dialkit/styles.css`, and puts DialKit's store where the page layer can reach it (`window.__talkmanDials = DialStore`, from `dialkit/store`). The side agent then adds one line to the app's root so the file is rendered. Finding the root is the model's work; everything else is the harness's.
- The mount file and the root's line are one step in the history, and pi says what was installed and added. Undoing that step removes those two and switches the tool off. The packages stay installed; `package.json` and the lock file are not part of the step. (My call.)
- The `package.json` read is the nearest one at or above pi's folder that has `react`. The install is run in its folder.
- An app that already uses DialKit keeps its own `<DialRoot />`: Talkman adds only the file that hands over the store. Its own `useDialKit` calls are never touched, checked, baked or counted: Talkman's are known by an `id` that starts `talkman:`. A `dialkit` older than 3.0.0 is not upgraded; the tool is `"none"` and says so. (My calls.)
- An install that fails leaves the tool off and says why.

### After a request

1. The run ends as now. The outcome line is shown. pi is free.
2. If the tool is on and files changed, Talkman starts the side agent: a second pi in RPC mode, without a session. It works in a new folder of its own that holds copies of the step's files, laid out as they are around the app so each keeps its name from the app, and edits those: nothing of the designer's is touched while a panel is made. Other files are read from the app. It is given the designer's words, the step's changes, and DialKit's rules. It can read, and can edit only the copies. (My call: it uses the session's model unless `/dials model` names another. No routing by size.) The folder is always removed.
3. `dials` is `"making"` from the end of the request until the panel is up or given up. The toolbar's button shows it. The status light is not changed by it.
4. When the side agent settles, Talkman checks its copies. If a copy it changed is out of shape, or it changed nothing and an edit failed, the same pi is sent a complaint built from the check's reason and the file (which file, why, the line as written, and to correct it or put it back), up to two times within the one time limit. One that changed nothing and tried nothing is ended. When the side agent ends, Talkman reads its copies and checks them against the strict shape (below). The panel is put up (the dialled text written into the real files, kept as the step's **dial layer**, `dials` `"on"`) only when the copies are in shape, the step is still the current one with no panel, each real file still holds exactly the step's text, and pi is not in a run. If pi is in a run, the result waits for the run to settle and is judged then: a request that changed nothing lets the panel appear late.
5. A request that makes a new step, an undo, the tool or the mode going off, and pi closing stop the side agent: what it made could no longer be used. Anything else asked meanwhile does not. One side agent runs at a time. The tool is told of every step, also one closed partway through a run when something else asked joins it; when the run settles, the current step gets a side agent if the run made it, it has no panel, and none was tried for it.
6. Each side agent's end is kept with the session (`talkman-dials-made`: the step's files, the model, the seconds it took, and how it ended), and when there is no panel the status panel says why, from the files and the process, never from what the model said: no dials were added, the shape's own reason, it took too long, the file changed before it was ready, or pi could not be started or ended before it answered, or its edits could not be written. With no panel the entry also keeps each tool call the side agent made (with pi's error or the child's refusal for one that failed) and each copy it changed, cut to 20,000 characters, and a refusal of the shape says what was found and on which line. The entry also keeps how many repairs were asked and each complaint. `/dials why` prints the last entry. Nothing is said when it was stopped for a new step, which gets its own.

### The strict shape

So that Talkman can bake without a model, the side agent's rules allow one form only:

- One `const NAME = useDialKit("Title", { ... }, { id: "..." })` in a component, and the `import` for it.
- Every value is read as `NAME.key`, or `NAME.folder.key`. No destructuring, no passing `NAME` whole, no `useDialKitController`, no actions.
- Controls: slider, toggle, text, colour, select, spring, folder.
- The `id` starts `talkman:`.
- A file that is not a client component may be given `"use client"` as its first line, only if it is not `async` and imports nothing marked for the server. Baking takes the line out again. Any other server file gets no dials, and the status panel says why. (My call. The trial should say how often this leaves a Next.js change with no panel.)

How far the side agent may rewrite to make a value dialable is under "Rewriting" below.

The check is done by reading the code, not by asking the model.

### Rewriting

Much of what is asked for lands where no expression can read a dial: a Tailwind class, a style sheet, a constant. Jason chose rewriting (2026-12-16), over dials only on values that are already values: the side agent may rewrite a class or a constant in the changed file into a value read from the dial (for example `rounded-xl` into an inline radius), and may not touch style sheets. If no dial was moved, baking puts the step's own file back byte for byte, so a panel nobody used leaves no trace. If a dial was moved, the rewritten form stays, with the value in it.

### Values

The page layer follows the store it was given and tells pi each value as it changes, a little after the last movement (`POST /dials`). pi keeps the latest values with the dial layer. The panel is DialKit's own, drawn by the app's `DialRoot`; the layer does not draw it.

### Baking

When the next request starts, or the tool is switched off:

- In each file of the dial layer, every `NAME.key` is replaced by the value last told (a number, a string, a boolean, or the object a spring is), and the `useDialKit` call and its import are removed.
- The result is written, and becomes what the step it belongs to "left": the step's own after. So the next request's step starts from baked code.
- A file that no longer matches (the designer or something else changed it since) is not baked. It is put back as the step left it where that is still safe, and pi says the values were not kept.
- Baking is done before the next run's first read, and must not be felt.
- A layer keeps where its dialled text's config starts each dial (never changed), the values last baked into its plain text, and the latest. A dial counts as moved by what the plain text holds, and a file changed beside its dials is always baked with every value that is not its config's start, so a panel that came back never loses what was baked.
- A request that changes nothing gives the panel back. The bake at its start is recorded as final, but when the run settles (stopped or not) with no new step and each file exactly as baked, the dialled text is written back, the layer is on again, and the page is told the values last told, as undo's put-on does. Nothing is said. A run that made a step, a file that differs, an undo or redo, and the tool, the mode or pi going off leave the bake as it is. A run that starts before the give-back is judged carries it to its own end. A pi killed meanwhile leaves plain baked code that the session agrees with.
- Baking also happens when the mode is switched off and when pi closes. While a layer is on, a record of it is kept on disk, as `stream/record.ts` does for a change being drawn; a pi that starts and finds a record left by one that was killed puts those files back as the step left them, and says the values were not kept. A panel being made needs no record: nothing real is written until it is up. A session carried on does not bring a panel back live. (My call.)

### Undo and redo

A step may carry a dial layer: for each file, the file with dials, and the values last told.

- Undo: the current step's dial layer is taken off first (the baked form is not written; the step is being undone), then the step is undone as now. If the step now current has a dial layer, it is put on again, and the page layer sets the values last told into the store when its panel appears. Its panel is back, as it was left.
- Redo: the mirror of that.
- A dial moved on a panel that undo brought back changes that layer's values only. A redo after it goes ahead as now, and pi says those values were not kept. (My call: the other choice, a moved dial clearing redo, loses more for a nudge.)
- With the tool off, layers are kept but not put on. Switching the tool on puts on the current step's layer if it has one.
- The rule that a file changed by something else is left alone holds for layers as for steps.

## Dials that stay, and talking to them

Added on 17 December 2026, after Jason's first real use, and approved by him that day. Three things were wrong: each new change wiped the dials of the one before; "make that a slider" reached only the main agent, which sees code with the dials already baked out; and the pulse that says dials are being made was on a button that is off the toolbar unless pinned.

- **Dials stay.** Baking before each request is kept: the main agent never reads dial code. After the request, the dials that were up are laid over the files as they now are by a three-way merge of whole lines, with no model, and are the new step's panel at once, with their values. Where the request changed the lines the dials are on, nothing is laid for that file. The side agent then makes the new panel on plain code, shown the earlier dials to write again, and what it makes takes the place of what was laid. Each dial in it starts at the code's value, so no value has to be carried between two configs. A side agent that fails or adds nothing leaves the laid dials up, so keeping dials does not rest on a model.
- **Talking to the dials.** The main agent has a `dials` tool while the dials are on, and passes on what is said of the dials themselves. The side agent is then asked for the current step with those words and the dials that are up. No words are matched: the model decides.
- **Status.** The Dials button is on the toolbar whenever the dials are on, pinned or not.

Changed on 20 December 2026, on Jason's word, when this work was joined with the newer main. D is Draw now, so the dials have no key; `/dials` stays. The Dials button, its row and its pin are gone: the dials are a switch named "DialKit" in the More panel, made as "Computer audio" is, under the tools and above Theme. While dials are made the switch's knob and More pulse, since More is always on the toolbar. Where the app cannot have dials the switch is greyed with why in its tip. On a site the switch is there too, since 20 December 2026 ("Dials on a live website", below). Reset takes the panel off first, as undo does; one undo of the reset brings the step back with its panel.

Limits, known and not yet tried: none of this has run on the real DialKit or with a real model; the side agent can still leave an earlier dial out after its one reminder; a dial moved while new dials are made drops the new ones; asking for every dial to go, by voice, leaves them up, since an edit that adds nothing reads as "nothing to add"; the panel is still DialKit's own, with its header and buttons.

The stage after this, agreed in outline: DialKit's own panel is not drawn. Each change's dials are a pin on the page beside what was changed, movable, deletable, hidden with the dials off, opening a small card of Talkman's own with only the controls, drawn with DialKit's bare controls (`ControlRenderer`, or `mountControlRenderer` from `dialkit/vanilla`). A select whose options are an ordered scale is drawn as a slider with detents, and one of two options as a switch; each stays a select in the code. It needs a trial first, that the bare controls run in Talkman's layer on the app's store, and it needs pins that hold to an element, which comments do not yet do.

## Versions, and dial moves as steps

Added on 20 December 2026, to Jason's model, settled by the trial in `spikes/dialkit-history/`. This part is pi's side only. The page side (one Talkman panel in the app's DialKit, whose own buttons do the work) is the next stage, and says these things to pi.

**A dial move is a step.** Each `POST /dials` that changes a value of the panel that is up is one move, and one step of the line, in order with the requests' changes. It writes no file: the panel's code is the same, only its values change. A move is kept on the step's dial layer (`moves`, and how many of them are in effect), so the step is still the current one and its layer stays where it was. Undo takes back the latest of either kind: a move first, while its layer is on; the page is then told the values to set (`dialSet`), as undo's put-on does. Redo is the mirror. A new step of either kind after an undo drops what could be redone: a move drops the steps past it and the moves past it; a request's step drops the moves past the one in effect. Values told for a panel heard for the first time are where it starts, as before, and no move. Values the same as those held are no move. The line is said from the values only: `Radius 20 → 36`, `Took back: Radius 36 → 20`, `Put back: Radius 20 → 36`, dials of one move joined with commas. Moves are walked only while the layer is on: with the dials off, or after a session is taken up again, undo takes back the step, as before. The bake, the carry across requests, the give-back and the side agent's panel taking a laid one's place are as before: the bake writes in the values in effect; a laid or new panel starts with no moves. A dial moved while a new panel is made still keeps the dials that are up ("dial moved").

**Where a move ends** is the page's to say, so pi takes each telling as one move. The page tells a move when the pointer is let go (and 80 ms after, since DialKit writes a click on a slider's track after its own `pointerup`), or after 350 ms with nothing changed when no pointer is held, at once when a new press starts, and before it says anything else to pi, which waits for the move to be in.

**A version** is the files and the dials as one line left them: a line of its own (steps, moves, layers, reset), the files at its start, and its name. There is always one, "V1", the session's own; a session with no versions on record loads as that one. Only the selected version's line is walked by undo, redo and reset.

- **New ("+", `version`)**: only between runs; while pi works it is done when the run has settled, and when a panel being made for its change is up or given up, so the change and its panel stay with the version they were asked in and go into the new one. The version left keeps its line and where it was in it. The new one is selected, with an empty line, starting from the files as they are. If a panel is up, its dials go with it at the same values: the new line starts with a copy of the layer as its **base**, whose plain text is the dialled text baked with the values in effect (the carried values are the new version's start, as the trial made them its defaults). Nothing is written: the files hold the same dialled text, and the layer is on in the new version. The old version's layer, moves and all, is as it was, and is put on again when it is selected.
- **Select**: as undo does with a run: an undo would stop it, so a select stops it and waits for it to be over. The layer that is up is taken off; each file goes to what the other version holds; a file that something else changed since the version being left last held it is left alone, and that is said, as undo does; the other version's current layer is put on, with its values. Each version keeps its own redo.
- **Delete (`remove`)**: not the first. Deleting the selected one selects the one listed before it first, as DialKit does. Its line goes; the session keeps its entries.
- **Rename**: the name only. Names are "V1", "V2"… by default, or the name the page says DialKit chose.
- **Reset** goes back to where the selected version started, as one step that one undo takes back, as before: each file to what it held at the version's start, and the dials to the base's values, put on again. With no base (V1), it is today's reset. A version with only moves since its start is reset by one move back.

**Kept with the session.** Every version act is an entry among the history's own (`talkman-history`), in order, so the entries rebuild the versions, each line, which is selected, and the names: a step, a move, an undo and the rest go to the version selected when they were written. A version's entry holds its name, its start, its base and its trail (below).

**What a page says and is told.** A page says `version` (`name`), `select` (`id`), `remove` (`id`) and `rename` (`id`, `name`). Only while the dials are on; there are no slash commands for them. Told, while the dials are on: `versions`, each `{ id, name }` in order, and `version`, the id selected. With the dials off nothing of versions is told and the selected version's line is walked as the one line; the versions are kept, and are told again when the dials are on.

**The handoff**, `GET /handoff`, plain text, for DialKit's Copy: for the selected version, what was asked along the versions that led to it (each version's words at the time it was left by "+", then this version's, a change taken back named so), each file's diff from the very first state of the session (with the dials that are up baked in at their values), and the dial values in effect, by panel and the request it was made for.

Not here, at first: site sessions had no dials, so they kept one line. They have both now ("Dials on a live website", below). The page side, and DialKit's own reset arrow, which the page will say as `reset`.

What building taught, and changed above:

- A move of an old session's kind (`values`, a value told with no step) is still read, so old sessions load; nothing writes it now.
- A redo after a dial was moved on a panel that undo brought back no longer loses the values: the move dropped the redo. "The dialled values were not kept." is no longer said for it.
- Each line counts its turns from one count for all lines, so a side agent made for a step of one version is never taken for one of another, and a step of a new version is never taken as already tried.
- After a session is taken up again a panel is not live, so its moves are walked only once the panel is put on again (switching the dials on, or selecting a version).
- The handoff names each panel by its title, as DialKit shows it, and "for" the request in the selected version's line whose step first had it. A panel whose values no page has told yet has none to list.
- The page put off its telling each time it looked at the store, even with nothing new, so a move could wait past the start of a run. It now counts only a change since it last looked.

## The page side: one Talkman panel in the app's DialKit

Built on 20 December 2026, to Jason's model: nothing of ours inside DialKit's panel, and DialKit's own buttons do the work.

**One panel.** The app shows one DialKit panel, "Talkman". Each change's dials are a folder of it, named by the change's title, and only when the dial agent adds them; folders accumulate as he works. With the dials on and no dials yet, the panel is there with only DialKit's own header, Copy and version strip.

**Talkman's own `useDialKit`.** The mount file (`talkman-dials.tsx`) exports a `useDialKit(title, config, { id })` that works as DialKit's does, on DialKit's store. Each call is a folder of the one panel, registered with `registerPanel` and `updatePanel`; its values are read with `getValues` through `useSyncExternalStore` and resolved with `resolveDialValues`. A folder goes a moment after its component unmounts (so StrictMode and a hot update do not make it blink). The side agent is given, for each file, the exact line to import it with (`Import line for this file: ...`); the check accepts only that line, and a file that already imports `useDialKit` from `"dialkit"` gets no dials. The bake still takes out an import from `"dialkit"`, so an old session's dials still bake. Setup rewrites a mount file older than this one, as a step undo takes back.

**Translation at the page's edge.** pi still knows a panel per id (`talkman:x`). The page's `dialStore` turns that into the one panel's paths (`<folder>.<key>`) and back, so nothing in pi changed for it.

**DialKit's controls, and what the page says for each:**

- "+" (New version): `version`, with DialKit's name. Thumbnail: `select`. Its x: `remove`. A double-click rename: `rename`. Each is said once. pi's own versions are made DialKit's presets (after a reload too); the selected one is loaded, and pi's `dialSet` values are set over it, never told back as moves.
- The reset arrow: DialKit greys it while the panel is at its start. A hidden root slider, `talkmanChanges`, is 1 while pi says a reset could be made, so the arrow is alive after a Talkman change with no dials. Pressing it is said as `reset`; DialKit's own writes from it are no move.
- Copy: DialKit's prompt for the Talkman panel is swapped on the clipboard for `GET /handoff`. Other text, and DialKit's prompt when pi has no handoff, go through as they came.
- Undo and redo stay Talkman's (Cmd/Ctrl+Z and Cmd/Ctrl+Shift+Z).
- With the dials off, the panel goes.

**Keys and the pointer.** With DialKit's grid open, Escape is DialKit's: the grid closes, Talkman hears no end. With focus in DialKit's panel or grid, single letters are DialKit's, not Talkman's tools. Option with the pointer over DialKit is not pointing (DialKit uses it for fine dragging). Cmd/Ctrl+Z on a slider is still Talkman's undo; in DialKit's text fields it is the field's.

**Undocumented DialKit things this leans on** (each tried on DialKit 3.0.1 in `spikes/dials` and `spikes/dialkit-history`):

- Store calls outside the README: `registerPanel`, `updatePanel`, `unregisterPanel`, `getPresets`, `getActivePresetId`, `getBaseName`, `savePreset`, `loadPreset`, `clearActivePreset`, `deletePreset`, `renamePreset`; and `resolveDialValues` from `dialkit/store`.
- That `getValues` gives the same object until a value changes (needed by `useSyncExternalStore`).
- A folder's title from its key: a space before each capital, the first letter a capital; dots divide paths.
- Classes and attributes: `.dialkit-root`, `.dialkit-version-overlay` (on the body), `.dialkit-versions[data-panel]`, `.dialkit-version-thumb`, `.dialkit-versions-button`, `button[aria-label="New version"]`, `button[aria-label="Reset Talkman to original values"]`, `button.dialkit-action[data-action="copy"]`, `.dialkit-lock-row`, a slider's `aria-label` made from its key, `.dialkit-folder-title`.
- The hidden row is hidden with CSS: `.dialkit-lock-row:has([role="slider"][aria-label="Talkman Changes"])`.
- The Copy prompt's wording: `Update the <hook> configuration for "<panel>" with these values:`.
- The grid's Escape is a window listener in the capture phase, added when it opens; the page steps aside for it.

**Seen in the screenshots** (`spikes/dials/shots/`): the panel with no dials (title, greyed arrow, Copy, the strip with V1, no hidden row); two folders; two versions with V2 selected. A sub-folder is drawn at the same indent as a folder's title, so a change's inner folder can read as a change of its own.

Not done: `persist` is not used, so DialKit's presets are rebuilt from pi after a reload; `keepEdits` is not called; when DialKit selects the version before one removed, that selection is not said (pi does the same itself).

## Dials on a live website

Built on 20 December 2026, to Jason's model: the same one Talkman panel, drawn by the browser extension on any site, with DialKit's own buttons doing the work.

**dials.json.** A site's folder gets a third file beside `tweaks.css` and `changes.json`: a JSON list of groups, each a folder of the panel.

```json
[
  {
    "id": "title",
    "title": "Title",
    "for": "make the title bigger",
    "controls": {
      "size": { "type": "slider", "var": "--tm-title-size", "value": 48, "min": 16, "max": 96, "step": 1, "unit": "px" },
      "tint": { "type": "color", "var": "--tm-title-tint", "value": "#335577" }
    }
  }
]
```

Five kinds: `slider` (number value, `min` < `max`, `step` > 0, `unit` one of "", px, rem, em, %, vw, vh, ms, s, deg, ch, fr), `color` (hex, rgb or hsl), `select` (`options`, the value one of them), `toggle` (boolean, with the CSS text for `on` and `off`), `text`. Ids are lowercase words with dashes, keys letters and digits, each `var` `--tm-…` and used once. Text values are kept from breaking out of a declaration (no `; { } < >`, backslash or comments, quotes balanced). Each dial drives its CSS variable: `tweaks.css` reads it as `var(--tm-NAME)`, and the page sets the variables. The file is checked as `changes.json` is: a bad one is said once and the last good dials stay. It is never made empty by Talkman: a site with no dials has no file. (`pi-mode/site/dials.ts`.)

**Who writes it.** The dial agent, the same side agent as in an app (`dials/side.ts`, `agent.ts`), started after a change with site rules (`SITE_DIAL_RULES`): put `var(--tm-NAME)` in place of a literal value only, add a group, keep the earlier groups and their values, and leave one out only when asked, putting the literal back. Its shape is checked by reading, not by a build: each dial's variable is read in `tweaks.css`, each variable read has a dial, and `tweaks.css` with every variable put back to its value is the same text as before. What it adds goes into the request's own step, so one undo takes both. What is said of the dials ("clear out the dials") reaches it through the `dials` tool, as in an app. The main agent never edits `dials.json` (its notes say so); when it writes a plain value where a dial was, the dial that is no longer read is taken away in the same step. (`pi-mode/site/tool.ts`.)

**A move** is a `POST /dials` as in an app; on a site it writes the value into `dials.json` and is one step. Its line is said from the values (`Size 48 → 56`), undo says `Took back: Size 56 → 48`. Versions, select, reset and the handoff work through the site's files (`versions.ts` as before). The site handoff says that these are overrides over the live site, found by CSS selectors, not the site's code; its diffs are of `tweaks.css`, with each dial's value put in place, and `changes.json`; then the dial values in effect by group, each with its variable.

**The page side.** The extension brings DialKit itself (`browser/vendor/dialkit/`, below), as a content script with its stylesheet, so a site's policy does not stop it. `browser/dials.js` draws the one panel "Talkman" in a `<talkman-dials popover="manual">` element, in the top layer, so no part of the site, whatever its z-index, is drawn over it. Its folders are the groups of `dials.json`, with the same hidden row as in an app. It gives the page script `window.__talkmanDials` and `window.__talkmanPanel`, as the app's mount does, so `overlay.js` is the same code for both. The variables are set on `<html>` with a constructed stylesheet: from the file, and from DialKit's live values while the panel is shown, so a slider changes the site while it moves. A value the file brings is not set while a press is held. DialKit's grid of versions, which it puts on the body at z-index 9998, is made a popover where it is. The switch is in More on a site, as in an app; off, the panel goes and the values stay in the files.

**DialKit, vendored.** DialKit 3.0.1's vanilla browser build (`dist/vanilla/browser.global.js` without its source map line, 557 KB) and its stylesheet (141 KB), MIT, with the licence beside them and a README that says how to update them. They go into the built extension, the licence as `DIALKIT-LICENSE`. The stylesheet is on every page the extension is on; a test checks it changes no computed style of a site.

**What building taught.** A thumbnail in DialKit puts back what it kept for that version, the hidden row's value among it; the page read that as the reset arrow and reset the version it selected. It is no reset now while a select is waiting for pi, in an app too.

**Seen in the screenshots** (`browser/test/shots/`, a busy test site with a fixed header at z-index 100000 and a chat column at 2147483000): the panel with no dials above the chat column, the DialKit switch on in More; two folders (Title, Lead) with the title at 48px and the lead tinted; two versions with V2 selected and the title red; the grid above the site's header, V1 and V2.

**Limits.** DialKit's flying picture after "+" (`.dialkit-appshot`) is still on the body, so a site's high parts can be drawn over it for that second. DialKit's script is parsed on every page the extension is on, dials or not. DialKit keeps its root's empty frame when the panel goes; the layer is closed. In the grid, V1's picture showed the site as served, not as V1 was left: the pictures are DialKit's, and not looked into. No real model and no real site have been tried.

## Tests

Tests first, with the stand-in for both agents. No real model without Jason's say.

- `steps`: a step with a layer; undo, redo, and a file changed since.
- Baking: each control kind, folders, a file that does not match.
- The shape check: each thing it must refuse.
- Setup: what is found from `package.json` and the lock file; the install is a pretend program in tests.
- The mode: a run with the tool on starts the side agent; asking during it stops it; off bakes.
- The page layer: the button, the states, values told to pi.
- One test on a real development server with the real DialKit, in `spikes/`, that a value moved in the store reaches pi and that a baked file renders the same.

## What DialKit 3 changed, and what was proved on it

Read from DialKit's README, `docs/reference.md` and its agent guide on 2026-12-16, then tried on the real DialKit 3.0.1 in the blank app (Next.js 16, React 19) by `spikes/dials/dials.test.mjs`, with Talkman's own mount, page layer, check and bake.

- No runtime dependencies: `motion` is not needed.
- Frameworks: React, Solid, Svelte, Vue, Lit, and plain JavaScript (`dialkit/vanilla`, with `createDialKit`, `createDialRoot` and a script-tag build). This part is still React only.
- `useDialKit(name, config, options)` and the control forms are as in 1.4, and `id` is still the stable id of a panel.
- The mount works as written: `<DialRoot />` with `dialkit/styles.css`, rendered from the root layout, and `DialStore` from `dialkit/store` set on `window.__talkmanDials`. It is the same store `useDialKit` registers in. No error and no hydration warning.
- The shape the rules prescribe passes `check` and renders: a slider, a toggle, a colour, a select, a folder and a spring, read as `NAME.key` and `NAME.folder.key`.
- How the page reads, follows and sets a panel, all on `DialStore`:
  - `getPanels()` gives the panels there are, each `{ id, name, controls, values, shortcuts }`.
  - `getValues(id)` gives the values flat, by path: `{ radius: 12, "inner.gap": 8, pop: { type: "spring", visualDuration: 0.3, bounce: 0.2 } }`. A spring comes whole, with its `type`. This is the shape `heard` and `bake` take.
  - `getDefaults(id)` gives the values the panel's code starts it at.
  - `updateValues(id, { path: value })` sets values, by the same flat paths. It takes only a dial the panel has, and only while the panel is registered.
  - `resetValues(id)` puts a panel back to its starting values.
  - `subscribeGlobal(listener)` hears panels come and go, and nothing else.
  - `subscribe(id, listener)` hears one panel's values change.
- What differed from what was assumed:
  - **A value moved is not heard by `subscribeGlobal`.** The page looked for moves only every half second, so a hot update just after a drag put back a value from the middle of it. The page now follows each of Talkman's panels with `subscribe` as well.
  - **A panel's values outlive it.** A panel with an `id` keeps its state in the store after it unmounts, and the next panel with that id gets back every value that was moved from the last one's start, even when its own code starts elsewhere. Talkman uses an id again for the next request's panel, so the page now puts a panel that comes back to its own starting values first (`resetValues`), and then gives it what pi asked for or what the page kept for it. A hot update still keeps a moved dial, since the page keeps that. An option on the call would not do it: `useDialKit` always keeps a panel with an id, and `persist` is off unless asked for, so nothing is kept across a reload.
- Versions (snapshots kept in the browser) are DialKit's own and are left alone.

## Stage two: the timeline

Agreed with Jason on 2026-12-16: the timeline is part of this tool, built after the dials. When a request is about how something moves over time (an entrance, a sequence, a stagger), the side agent adds a timeline in place of, or beside, a panel of dials, and the dock is up until the next request.

What is the same as the dials: the toggle, setting up, the side agent after the run, the layer on a step, undo and redo, the record for a pi that is killed, and that nothing of DialKit is left in the code afterwards.

What DialKit 3 gives (read from `docs/timeline.md` and the agent guide, not run):

- `useDialTimeline(name, config, { id })` and one `<DialTimeline />` for the dock. `DialRoot` is not needed for it. No other package.
- A clip has `at`, and `duration`, `from`/`to`, `steps` or `props`, and a `transition` (a spring or an easing). Clips nest one level.
- The component reads a clip as it is scrubbed: `timeline.enter.current.opacity`, with `progress`, `active`, `done` beside it.
- DialKit's own guide: the sampled `current` bindings must be replaced with production animation code before the timeline is removed.

**What is different, and why it is its own stage.** A dial is one value read in one place, so baking is a swap. A timeline's bindings are not the app's real animation: they are a scrubbed preview of it. There is nothing to swap them for. So the bake cannot be "replace each read with a number".

Proposed shape, to be proved by a trial before it is planned:

- The step's own code, the animation as the request made it, stays the production form. The side agent does not rewrite it into a different kind of animation.
- The side agent adds the timeline as a preview that mirrors it, and gives Talkman a map: each clip's `at`, `duration`, `from`, `to` and transition, to the literal in the step's file that holds that value (a delay, a duration, a keyframe value, an easing).
- Talkman checks the map by reading the code: every place named holds the value the timeline starts with. A map that does not check gets no timeline.
- Baking writes the tuned values into those literals in the step's own file and drops the preview whole. No model is asked.

Not yet known, for the trial and for Task 0b's kind of test on the real DialKit 3:

- Whether a timeline's values can be read and followed from outside as a panel's can. The documents name only `play`, `pause`, `replay` and `seek`.
- Whether a model can write a preview and a true map for ordinary animation code (CSS transitions and keyframes, and a motion library's props), and how often.
- How close DialKit's preview of a spring is to the app's own. DialKit says it is not promised to match frame for frame. If what is baked does not move as what was scrubbed, the designer must be told, or the stage is not worth building.
- Which requests get a timeline and which get dials. Proposed: the side agent chooses; a timeline only when the step's change has more than one timed part.

This stage gets its own trial, and its part of the plan is written after it. The section above is a direction, and is Jason's to approve again once the trial has been run.

## A trial first

Before the plan is built in full, one short trial with a real model, with Jason's say: can a model write the strict shape for five ordinary changes, how long does it take, and are the dials it picks the ones a designer would want. What it finds goes here.

### What it found (16 December 2026, Sonnet 5.5, one run of each)

The trial was run after the dials were built, so it used the real side agent and the real check, not rules given by hand. `spikes/dials/trial.mjs` runs it, and what the model wrote is kept in `spikes/dials/trial/`.

| Change | Shape | Time | Dials it chose |
| --- | --- | --- | --- |
| A card's corner radius, an inline style | kept | 7.7 s | radius, padding |
| A button's colour, an inline style | kept | 2.8 s | background, text colour, padding up and across, radius |
| A spring on a sliding panel | kept | 4.5 s | stiffness, damping, how far it slides |
| The gap in a list, a Tailwind class | kept | 4.8 s | gap |
| A heading in a server component | left alone, as the rules say | 1.1 s | none |

- The shape was kept every time an edit was made, and the server component was not touched.
- The dials were the changed value and its close neighbours, which is what was hoped for.
- The spring was given as two sliders, not as DialKit's own spring control.
- The Tailwind gap was rewritten as an inline style read from the panel, and `"use client"` was added to that file, both as the rules allow.
- One thing was mended after the trial: a value read inside a template string bakes as `` `${10}px ${18}px` ``. It is right, but it is not what a person would write. The bake now folds it to `"10px 18px"`.
- Five cases on one model is a small trial. It says the shape can be kept. It does not say how often.

## Left to the builder

- The exact words of the side agent's rules.
- How the code is read for the check and the bake (pi supplies no parser; no `node_modules` in `pi-mode/`).
- Where the mount file is put in an app.
- The button's icon.
