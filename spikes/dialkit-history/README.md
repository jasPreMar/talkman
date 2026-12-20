# Talkman's changes in DialKit, a trial

Can the DialKit panel (npm `dialkit@3`) be the face of Talkman's change history? Talkman's own history (`History` in `pi-mode/steps.ts`) still moves the files. DialKit only shows it and steers it. Nothing here asks a model; the "agent changes" are four made-up edits.

```bash
cd spikes/dialkit-history
npm install          # once: dialkit is the only package
node server.mjs      # then open http://127.0.0.1:3480/ (PORT=… for another)
node --test          # both tests, headless Chromium, about 15 seconds
```

The tests need Playwright with Chromium installed globally (it is not a dependency here).

On the page: the four "Agent change" buttons stand in for speaking to Talkman. DialKit's panel is on the right. Clicking a version there moves the files. Add `?tidy=1` to hide DialKit's "+" and delete buttons on the Changes panel, `?hidecopy=1` to hide DialKit's own Copy buttons, `?panels=none` to mount the root with no panel at all.

For the extension: `node extension/build.mjs` makes `built-extension/`, which can be loaded unpacked in Chrome. It draws a "Changes" panel with two made-up versions on every page.

## What is here

- `server.mjs`: a design (`card.html`, `card.css`) in a temp folder, the real `History` over it (imported straight from `../../pi-mode/steps.ts`; Node 22 strips the types), and `POST /change {n}`, `/undo`, `/redo`, `/goto {step}`, `GET /state`, `GET /handoff`, `GET /events` (server-sent events).
- `/goto` moves by repeated undo and redo. The real thing needs a proper "go to step N" in `History`.
- `index.html`, `page.js`: the page. A "Changes" panel (`talkman:changes`) with Undo, Redo and Copy handoff actions. Each history step is a DialKit version of that panel, named with the words asked. A "Card" panel (radius slider, accent colour) stands in for the dial agent's dials and changes the card through CSS variables.
- `trial.test.mjs`: the page, end to end. `extension.test.mjs`: the extension, on a site with a strict CSP and Trusted Types.
- `extension/`: a minimal MV3 extension (manifest, content script). `build.mjs` copies DialKit's script-tag build and styles in.
- `shots/`: the pictures the tests take.

## What was found

**DialKit as history**

- Empty start: with no panel registered, DialKit's root draws nothing at all (`display: none`, no box). `shots/empty.png`. So "start empty" means: show a Changes panel with only its base version. `shots/empty-changes.png`.
- A panel with only action controls (no values) can hold versions. `savePreset` works, `loadPreset`/`clearActivePreset` select, `subscribe` + `getActivePresetId` tell which one the user picked. No hidden "step" value is needed: the page keeps a map from step to preset id. Each preset then "holds" the action configs as its values (`{undo: {type: "action"}, …}`), which is harmless noise.
- The base version can stand for "before any change": `renamePreset(panelId, null, "Before any change")` works and shows in the strip and the grid.
- Selecting a version moves the files: by the store (`loadPreset`) and by clicking the real thumbnail. Yes, tested both ways.
- Undo/Redo actions in the panel move history, and the page moves the selected version with it. Yes. No loops: a flag is set while the page itself selects.
- A new change after going back deletes the cut-off versions (`deletePreset`). Yes.
- After a reload the page builds the versions again from the server's history. DialKit keeps nothing (no `persist`). The pictures are lost.
- Two panels in one root: the card gets a "DialKit" title bar with "Changes" and "Card" as sections, each with its own Copy button, its own version strip and its own "+". The Card panel's versions are dial values only; they do not move with the Changes versions, and going back in Changes does not undo dial moves. `shots/three-changes.png`.

**Version pictures (thumbnails)**

- DialKit draws its own pictures: it copies the whole page into an SVG (`foreignObject`), draws it to a canvas and keeps a webp data URL. The panel itself is left out. It is the whole viewport, so a small card is tiny in the strip; it reads better in the "All versions" grid. `shots/versions-open.png`, `shots/thumb-0.webp`, `shots/thumb-3.webp`.
- A picture is only taken when a version has stayed selected for 0.9 s. Changes that come quicker than that leave the versions between them blank until someone selects one and waits. Tested: three quick changes give pictures for the base and the last only.
- A picture is taken once. A dial moved later is not in the old pictures.

**What shows that we would rather it didn't**

- DialKit's own Copy button, big and first in each panel. For Changes it copies "Update the createDialKit configuration for "Changes" with these values:" and the action configs, plus a note about DialKit's save helpers. Useless for us. It cannot be replaced by an option.
- Hiding it with CSS works: `.dialkit-root button.dialkit-action[data-action="copy"]`. It hangs on a `data-action="copy"` attribute and the class `dialkit-action`, neither documented. It could break with any DialKit update. `shots/copy-hidden.png`.
- DialKit's "+" (New version) in the Changes panel makes a version that stands for no step. The page ignores it (the files stay), but it sits in the strip, selected. Tested.
- Each version's delete (x): deleting a step's version leaves the step in history, but going to that step then cannot select anything; `loadPreset` of a deleted id does nothing, and the strip keeps showing the next step as selected. Tested.
- Both can be hidden for the Changes panel only: `.dialkit-versions[data-panel="talkman:changes"] .dialkit-versions-button[data-primary]` and `… .dialkit-version-thumb-delete`. Same brittleness: undocumented classes.
- Labels are cut to about 9 letters in the strip ("change t…"). The full words show on hover and in the grid.
- Double-click renames a version. The page does not care (it maps by id), but the name stops being the words asked.

**Copy handoff**

- Works: the server writes the words asked and a line diff of each file for the steps up to where history is; the page adds the dial values and writes it to the clipboard. Cut-off steps are left out. `shots/handoff.png`.

**In a browser extension (content script)**

- Draws from the isolated world: yes. The page's own world does not see `window.DialKit`. `shots/site-panel.png`.
- DialKit's styles apply when injected by the manifest's `css`: yes.
- Strict CSP (`default-src 'self'; style-src 'self'; script-src 'self'`) and `require-trusted-types-for 'script'`: no console errors, no CSP violations, and the version pictures (data: images) still work, because they are made by the content script.
- DialKit's stylesheet does not change the host page: every computed property of `html`, `body`, `h1`, `p`, `a`, `button`, `input`, `ul`, `li`, `aside` is the same with and without the extension. Every selector in `styles.css` is scoped to a `dialkit-` class; there is no `:root`, `html`, `body` or `*` rule.
- Clipboard from the content script: yes, both our Copy handoff and DialKit's Copy, on a click. The test site is plain http, which has no clipboard API, so the test counts it as secure (`--unsafely-treat-insecure-origin-as-secure`); real sites are https.
- Staying on top: no, not by itself. DialKit's panel is `position: fixed; z-index: 9999`. On a page with a fixed header at z-index 100000 and a chat bubble at 2147483000 it is covered. `shots/site-busy-covered.png`.
- Fix tried: mount the root inside our own `popover="manual"` element shown with `showPopover()`. That is the browser's top layer, above any z-index. The panel is then on top and works, and the rest of the page still takes clicks. `shots/site-busy-top-layer.png`. Not tried: DialKit's dropdowns and colour picker are put on `document.body`, so they would be under the top layer.

**Surprises**

- DialKit's Copy prompt for an actions-only panel includes the action configs and a paragraph asking the agent to install DialKit's save helper.
- Nothing in DialKit needs a value for versions to work; versions are just named snapshots, and the strip is happy to be driven entirely from outside.
