# Talkman's extension for Chrome

Talkman on the page of any website. With `talkman site` running, every site you visit in Chrome has Talkman's toolbar, and what you ask changes the site in front of you. Each tab has a Talkman of its own, with its own changes and undo, kept in `~/.talkman/sites/tabs/<tab>/<host>/`. How it fits with pi is in "Any website" in `pi-mode/README.md`.

On a site the toolbar rests at the top of the page in the middle until you move it, and each site keeps the place you gave it. The toolbar's X puts Talkman away altogether: nothing of the toolbar is left on the page (on your own app it folds to one small button). Click the extension's button in Chrome's toolbar to bring it back, and again to put it away. Pin the extension to have its button at hand.

## Load it

```bash
node browser/build.mjs
```

builds it into `browser/dist/` (`talkman site` does this for you each time). In Chrome open `chrome://extensions`, switch Developer mode on, choose "Load unpacked" and pick `browser/dist`. After a new build, press the extension's reload button there.

`--door PORT` builds it for a hub at a port other than 3419 (or `TALKMAN_HUB_PORT`), and `--out DIR` builds it elsewhere.

## What is in it

- `manifest.json`: Manifest V3. A content script on every page, top frame only, leave to ask `http://127.0.0.1` from the background, and `storage`, for the tabs' names. A button in Chrome's toolbar (`action`), with no popup.
- `content.js`, built: `bridge.js`, then, once the extension has said which tab this is (`__talkmanTab`), `pi-mode/overlay.js` whole, wrapped so that its `fetch` and `EventSource` are the bridge's, then `tweaks.js` and `here.js`. An extension may not load code from elsewhere, so the page script is copied in at build time and stays one source. It does nothing on pages of this machine, which bring the page script in with their tag.
- `bridge.js`: a page of a site may not ask this machine for anything (its Content Security Policy, and Chrome's Local Network Access, stop it or ask first). So what is for pi goes over a port of the extension to `background.js`; anything else is fetched as usual.
- `background.js`: asks pi and the hub, and listens to pi's channel, reading the stream of events by hand. It asks nothing but `http://127.0.0.1:<port>/`. It names each tab: a few random letters, kept in `chrome.storage.session` through the tab's reloads and wherever it goes, never another tab's (a tab copied from another is a new one), and forgotten when the browser ends. When a tab is closed it tells the hub (`POST /gone`), which ends that tab's Talkman. A click on the extension's button is passed to the page in front. The hub's address is put in at build time.
- `here.js`: while the page is in view, says every 30 s that it is there (`POST /here`), so that the hub keeps its tab's Talkman. A tab out of view for 10 minutes has its Talkman ended, and gets one again when it is in view.
- `dials.js`: the dials on a site. It draws DialKit's one panel, "Talkman", in a `<talkman-dials popover="manual">` element in the top layer, so nothing of the site is drawn over it; its folders are the groups of the site's `dials.json`. It sets each dial's `--tm-…` variable on the page, from the file and, while the panel is shown, from DialKit's live values. It gives the page script `window.__talkmanDials` (DialKit's store) and `window.__talkmanPanel`, as an app's mount does, and makes DialKit's grid of versions a popover too. `talkman-dials.css` places the layer and hides the panel's hidden row.
- `vendor/dialkit/`: DialKit 3.0.1's browser build and stylesheet, MIT, with its licence and a README on how to update it. The manifest loads them on every page as a content script and its stylesheet (a page's policy does not stop either), and the build copies the licence in as `DIALKIT-LICENSE`.
- `tweaks.js`: tells pi which page this is and sends a picture of it; puts the site's tweaks on (the stylesheet as a constructed sheet in `document.adoptedStyleSheets`, the changes one by one, each taken back before the next set); makes them again when the site redraws; outlines in green for a moment what a new tweak changed; and adds a selector and a few words on how it looks to what is pointed at. And it answers the extension's button: put away, Talkman starts again; on, it does what the X does (stops the model while it works, else puts Talkman away).

Under a strict policy (`default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; require-trusted-types-for 'script'`) a stylesheet adopted from the extension applies, and HTML put in from the extension is let in: an extension's own scripts are not held to the page's policy. The test serves its site with that policy.

## Test

```bash
cd browser && node --test
```

needs Node 24, pi installed (as for `pi-mode`'s tests) and Playwright with its Chromium (skipped without). It builds the extension into a temporary folder, serves a site under the name `site.test` with a strict policy, starts the hub with the scripted stand-in as every tab's model, and checks in Chromium that the toolbar shows, the page is pictured, an ask changes the page, a reload keeps the change, undo takes it back, Reset after two asks puts the page back as the site serves it and one undo brings both back, and what is pointed at is told with a selector. With two tabs on the same site it checks that each has its own pi and folder, that what is asked in one changes that tab alone, that undo in one leaves the other's change, that a reload of each keeps its own, and that closing one ends its pi and not the other's. `test/dials.test.mjs` checks, with the real DialKit, that its stylesheet changes nothing of how a site looks; that the DialKit switch in More shows the panel in the top layer above a header at z-index 100000 and a chat column at 2147483000; that the stand-in dial agent's groups are folders that accumulate; that a real drag of a slider changes the site as it moves and is told as one move that one undo takes back; that DialKit's "+", a thumbnail, Copy, the grid and the reset arrow do what they should; and that off, the panel goes and the values stay. Its pictures are in `test/shots/`. The extension's other test saves a picture of the changed page to `/tmp/talkman-site/tweaked.png`, and of the two tabs side by side to `/tmp/talkman-tabs/side-by-side.png`.

## What it cannot do yet

Frames, and shadow roots of the site's own, are not changed or pictured. A tab's name ends with the browser, so after the browser is opened again its tabs start afresh: what was made in them before stays on disk, but is not put on again. At most 8 tabs have a Talkman at once. Chrome only.
