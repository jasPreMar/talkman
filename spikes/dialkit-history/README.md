# Talkman and DialKit, a trial

Can DialKit's own panel (npm `dialkit@3`) hold Talkman's versions, handoff and reset, and the dials the dial agent adds, with DialKit's own buttons and nothing of ours added? Talkman's own `History` (`pi-mode/steps.ts`, unchanged) still moves the files. Talkman's real toolbar (`pi-mode/overlay.js`, from a real `Channel` of `pi-mode/page.ts`) is on the page and keeps undo and redo. Nothing here asks a model: the "agent changes" are seven made-up edits, and the "dial agent" is a timer.

```bash
cd spikes/dialkit-history
npm install          # once: dialkit is the only package
node server.mjs      # then open http://127.0.0.1:3480/ (PORT=… for another)
node --test          # both tests, headless Chromium, about 20 seconds
```

The server opens Talkman's channel on port 3481 (`TALKMAN_PORT=…` for another), never 3418, which the real Talkman uses. The page's one tag, `<script src="http://127.0.0.1:3481/talkman.js" async>`, brings the toolbar in. The tests need Playwright with Chromium installed globally.

On the page: the buttons at the left stand in for speaking to Talkman. The ones marked ◦ get dials from the dial agent about half a second later. "clear out the dials" stands in for saying that. DialKit is on the right. Talkman's toolbar shows at the bottom when the pointer is near it.

For the extension: `node extension/build.mjs` makes `built-extension/`, to load unpacked in Chrome. It draws the same kind of panel on every page, with made-up changes.

## The model, in Jason's words

- "we keep undo and redo inside Talkman." Cmd Z and Shift Cmd Z, and Undo and Redo in the toolbar's More panel, walk the selected version's line. No row per change in DialKit.
- "I only want panels to show up in DialKit when the DialKit agent decides it would actually help for me to tweak a change there. Those can accumulate as I work." Each batch of dials is a folder named by the words asked, in one panel.
- "DialKit copy gets the full handoff."
- "Reset takes you back to where the version you first started", and "that version … is all of the changes we've made in DialKit and in Talkman": the files and the dial values.
- "Plus saves a version only when I press it. Or really what it's doing is that version stays in the version I was in, and it starts a new version, where all of our Talkman and DialKit changes are now applied to that."

## What is here

- `server.mjs`: the design (`card.html`, `card.css`) in a temp folder; one real `History` per version, each version's files as left, and each version's dial groups and values; Talkman's `Channel`; the stand-in dial agent. `POST /change {n}`, `/undo`, `/redo`, `/dials {values}`, `/clear`, `/reset`, `/version`, `/select`, `/delete`, `/rename`; `GET /state`, `/handoff`, `/events`. A POST can name the version it is for (`for`); one for a version no longer selected is refused.
- `index.html`, `page.js`: the page. One DialKit panel, "Talkman". Each server version is a DialKit version of it.
- `trial.test.mjs`: the page, end to end, clicking DialKit's real sliders, colour fields, select, reset arrow, Copy, "+" and thumbnails, and the toolbar's keys and More panel. `extension.test.mjs`: the extension, on a site with a strict CSP and Trusted Types.
- `extension/`: a minimal MV3 extension; `content.js` is a small fake of the same model, all in the content script; `talkman.css` hides the panel's hidden row.
- `shots/`: the pictures the tests take.

## What was found

**One panel**

- One panel, named "Talkman", works. DialKit shows the name as the panel's title. It is the word in the reset arrow's label ("Reset Talkman to original values") and in DialKit's Copy prompt.
- With no dials it shows the title, the reset arrow (greyed), Copy and the version strip. Nothing else. `shots/start.png`.
- That is only because of the hidden row (below). A panel with no controls at all still draws Copy and the strip, but no reset arrow.
- Each batch of dials is a folder added with `updateConfig`. Folders in one panel read fine: a title with the words, the dials under it. `shots/first-dials.png`, `shots/dials-accumulated.png`.
- DialKit makes a folder's title from its key: first letter capital, and a space put before every capital. "says Buy now" would read "says  Buy now". So the key leaves out the space before a capital and DialKit puts it back. Dots in a key mean a folder path, so they are taken out. There is no label option for a folder.
- Every folder gets DialKit's own small reset arrow (that folder's dials only) and a "Randomize" dice, shown on hover. They are DialKit's, and they only move dials, so they are left as they are.
- Long words make a long title. Three folders (five dials) take the panel to about 500 pixels high on an 800-pixel screen (`shots/dials-accumulated.png`). More than that has not been looked at; the panel scrolls inside itself.

**Dials**

- A change with no dials adds nothing to the panel. A change with dials adds its folder about half a second later. Each dial drives the card through a CSS variable that the change's CSS reads.
- Dial moves are not undo steps.
- Undo of a change takes its folder away. Redo brings it back with the values it had.
- "clear out the dials" takes every folder away. Their values stay in the design (the CSS variables stay set), as if baked into the code, and the handoff still lists them, marked as cleared.
- In a DialKit colour field, Cmd/Ctrl+Z is the field's own: it takes the text back, and DialKit takes that as a dial move. Talkman does not hear it.

**Versions: files and dial values**

- DialKit's own per-version values cannot be trusted for this. All versions share one config, and every `updateConfig` reconciles every stored version to it:
  - a folder added later gets its default in every version, including versions made before it existed;
  - a folder taken out of the config is dropped from every version; put back, it is at its default everywhere;
  - a new default rewrites every stored value that held the old default, in every version (tried: V1 at 8, V2's default made 30, V1 became 30).
- So the server keeps each version's dial values, with its files and its undo line. On every switch the page rebuilds the config for that version and sets the values from the server. What DialKit stores for other versions is a mirror that may be wrong; it is never read.
- Switching by thumbnail moves the files and the dials, both ways. Each version's undo walks its own line. Tested.
- After a reload, versions, names, lines, folders and values come back from the server. The pictures are lost (no `persist`).

**"+"**

- DialKit's real "+" makes "V2", selected. The files are untouched. V2 has the same folders at the same values and an empty line. `shots/saved-second-version.png`.
- Natively, edits not yet kept go to the new version and the old one keeps what it held before them. Here every dial move is sent to the server at once, and the edits still unsent at the press are sent for the old version first. So V1 stays exactly as it was at the press. Tested by switching back to V1: files, dial values and its undo.
- The carried values become V2's defaults (the config is rebuilt with them). That is the moment the real Talkman would bake dial values into the code. Because the page rebuilds the config on every switch, each version's reset goes to its own start. The rewrite this does to other versions' stored values in DialKit does not matter, because they are never read.
- There is no `keepEdits` before "+" here: DialKit gives no hook before its "+" acts, so the page cannot run anything first. Sending the edits with the new version's notice does the same job.
- In practice that guard is rarely needed: DialKit's "+" first takes a picture of the page (async), and only then makes the version, so the page has already sent any move. Taking the guard out does not make a test fail, because a real click cannot get a move into that gap.
- `DialStore.markApplied(id, values, otherVersionId)` changes only the defaults and no version's values. It could set defaults without `updateConfig`. Not used.

**The reset arrow**

- It is DialKit's own arrow on the panel. It sets each dial to its config default, which here is where the selected version started.
- To make it live when only Talkman changed files, the panel has one hidden row: a slider `talkmanChanges`, default 0, set to the number of Talkman changes in the selected version's line plus "clear" presses since it started. The reset arrow sets it to 0; the page sees that and asks the server to take the version back to its start.
- The server takes the files back with Talkman's undo, one step at a time, so redo can bring them back. Carried dials go to their start values. A clear is taken back.
- Dials added during the version go with the change that made them. Redo brings the change and its folder back, with the values it had.
- Not got back after a reset: moves of dials that were there when the version started. A reset is not an undo step.
- Tested both ways: a dial moved plus a change with dials, then reset (`shots/after-reset.png`); only a file change, no dial moved, then reset.
- It is greyed when nothing differs: at the start, and in a new version right after "+".
- A locked dial (DialKit draws a lock on hover) is skipped by the reset arrow. Not tested.
- When no Talkman change is in the line, the arrow only moves dials, which is the same as the version's start.

**What the hidden row costs**

- It is hidden by one CSS rule: `.dialkit-lock-row:has([role="slider"][aria-label="Talkman Changes"]) { display: none; }`. Both the class and the label are DialKit's, not documented. If either changes, the row shows as "Talkman Changes 3". The tests catch that (no row may show at the panel's top level).
- Its value is in DialKit's own Copy prompt, which is replaced. It shows in no other place.
- It costs one row in DialKit's mirror of each version, and a slider in the root reset group.

**Copy**

- DialKit's Copy on the one panel now copies Talkman's handoff: the version, the words asked in each version along the way, the ones taken back named, the file diffs from the very first state, and the current dial values grouped by the change they belong to. Cleared dials are marked. `shots/handoff.png`.
- How: the page wraps `navigator.clipboard.writeText`. Text that starts "Update the " and has `configuration for "Talkman"` or `"talkmanChanges":` in it is replaced with the handoff. Anything else goes through as it came. The file part is fetched after every move. The dial part is read from DialKit at the moment of the click, so it is never stale.
- Brittle: it depends on DialKit's wording of its prompt starting "Update the ". If DialKit rewords it, Copy gives DialKit's prompt again. The test catches that.

**Talkman's toolbar**

- It is on the page: the real overlay from a real `Channel`. Its root is `<talkman-overlay>`; the bar shows when the pointer is near the bottom. `shots/dials-accumulated.png`.
- It takes Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z itself and says `undo`/`redo` to the channel. The page does not handle the keys a second time (tested: one undo heard per press). Undo and Redo in its More panel work too. Its light shows the outcome line; its Redo is enabled when a redo waits.
- The toolbar (bottom middle) and the panel (top right) do not overlap.

**Where the toolbar and DialKit fight** (not fixed here; each needs a change in `pi-mode/overlay.js`)

- Escape. With the "All versions" grid open, Escape goes to Talkman as "end" (in pi that switches Talkman mode off) and is stopped there. DialKit's grid stays open. Its own close button still works. `shots/versions-grid.png`. The test keeps this as found.
- Option. Holding Option is Talkman's key for pointing. DialKit uses Option for fine dragging of a slider. Holding it over a DialKit slider switches Talkman's pointing on. Seen by hand before, not in the tests.
- Single letters. With focus on a DialKit control, P turns on Talkman's pencil; V, I, T, C, ".", M, H, L likewise.

**Version pictures**

- DialKit takes a picture of the whole page when a version is made, and again when one is left if its values changed. The selected version's picture is stale while he works in it. A file change alone does not retake it.

**Undocumented things we depend on**

- The class `.dialkit-lock-row` and the slider's `aria-label` (made from the key): to hide the row.
- DialKit's title-from-key rule (`formatLabel`): to get folder titles that read as the words.
- The Copy prompt's first words, "Update the … configuration for "…" with these values:": to swap in the handoff.
- That DialKit's Copy writes with `navigator.clipboard.writeText`.
- That the panel's reset arrow writes every control's config default with `DialStore.updateValues` (the page sees the hidden row go to 0).
- `DialStore.keepEdits`, `savePreset`, `loadPreset`, `clearActivePreset`, `renamePreset`, `deletePreset`, `getPresets`, `getActivePresetId`, `getBaseName`: public on `DialStore`, but not in DialKit's README.
- The tests also use DialKit's classes and labels (`.dialkit-versions[data-panel]`, `.dialkit-version-thumb`, `.dialkit-folder-title`, `"Reset Talkman to original values"`, `"<label> color value"`).

**In a browser extension (content script)**

- The same model works from the isolated world: one panel, a folder from the fake dial agent a moment after a change, Cmd/Ctrl+Z takes a change and its folder (the fake has no toolbar, so it takes the keys itself), "+" carries the words and dials into V2, reset goes back to the version's start, thumbnails switch, "clear" takes folders away. No buttons of ours. `shots/site-panel.png`.
- DialKit's Copy gives the handoff through the same wrapping. In an isolated world `navigator.clipboard` is the content script's own; the page's world still has the browser's own `writeText`. Tested both.
- The hidden row's rule is a CSS file of the extension (`extension/talkman.css`, in the manifest), so the page's strict CSP does not block it.
- Strict CSP and Trusted Types: no console errors, no CSP violations, version pictures still work. DialKit's stylesheet changes nothing of the host page.
- DialKit alone (`z-index: 9999`) is covered by a page's fixed elements above that. Inside our own `popover="manual"` (the top layer) it is on top. Its colour picker and select dropdown go with it. The "All versions" grid does not: DialKit puts it on `document.body` at `z-index: 9998`. `shots/site-top-layer-picker.png`, `shots/site-top-layer-grid.png`.

## What the real `History` would need

- A set of lines, one per version, and which is selected, kept with the session. Here: one `History` per version plus a snapshot of the files when a version is left.
- The words asked with each step. `History` keeps only file changes; the trial keeps the words beside it.
- Dial groups tied to the step that made them, so undo and redo can take them away and bring them back.
- Each version's dial values and the values it started with.
- For the handoff: the state before any change, and each version's path (the words asked in its parent when it was made).
