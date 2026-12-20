# Talkman's extension for Chrome

Talkman on the page of any website. With `talkman site` running, every site you visit in Chrome has Talkman's toolbar, and what you ask changes the site in front of you. How it fits with pi is in "Any website" in `pi-mode/README.md`.

On a site, the toolbar's X puts Talkman away altogether: nothing of the toolbar is left on the page (on your own app it folds to one small button). Click the extension's button in Chrome's toolbar to bring it back, and again to put it away. Pin the extension to have its button at hand.

## Load it

```bash
node browser/build.mjs
```

builds it into `browser/dist/` (`talkman site` does this for you each time). In Chrome open `chrome://extensions`, switch Developer mode on, choose "Load unpacked" and pick `browser/dist`. After a new build, press the extension's reload button there.

`--door PORT` builds it for a front door other than 3418 (or `TALKMAN_PAGE_PORT`), and `--out DIR` builds it elsewhere.

## What is in it

- `manifest.json`: Manifest V3. A content script on every page, top frame only, and leave to ask `http://127.0.0.1` from the background. A button in Chrome's toolbar (`action`), with no popup and no more permissions.
- `content.js`, built: `bridge.js`, then `pi-mode/overlay.js` whole, wrapped so that its `fetch` and `EventSource` are the bridge's, then `tweaks.js`. An extension may not load code from elsewhere, so the page script is copied in at build time and stays one source. It does nothing on pages of this machine, which bring the page script in with their tag.
- `bridge.js`: a page of a site may not ask this machine for anything (its Content Security Policy, and Chrome's Local Network Access, stop it or ask first). So what is for pi goes over a port of the extension to `background.js`; anything else is fetched as usual.
- `background.js`: asks pi, and listens to its channel, reading the stream of events by hand. It asks nothing but `http://127.0.0.1:<port>/`. A click on the extension's button is passed to the page in front.
- `tweaks.js`: tells pi which page this is and sends a picture of it; puts the site's tweaks on (the stylesheet as a constructed sheet in `document.adoptedStyleSheets`, the changes one by one, each taken back before the next set); makes them again when the site redraws; outlines in green for a moment what a new tweak changed; and adds a selector and a few words on how it looks to what is pointed at. And it answers the extension's button: put away, Talkman starts again; on, it does what the X does (stops the model while it works, else puts Talkman away).

Under a strict policy (`default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; require-trusted-types-for 'script'`) a stylesheet adopted from the extension applies, and HTML put in from the extension is let in: an extension's own scripts are not held to the page's policy. The test serves its site with that policy.

## Test

```bash
cd browser && node --test
```

needs Node 24, pi installed (as for `pi-mode`'s tests) and Playwright with its Chromium (skipped without). It builds the extension into a temporary folder, serves a site under the name `site.test` with a strict policy, starts pi in site mode with the scripted stand-in, and checks in Chromium that the toolbar shows, the page is pictured, an ask changes the page, a reload keeps the change, undo takes it back, what is pointed at is told with a selector, and the X puts the toolbar away altogether until the extension's button brings it back. It saves pictures to `/tmp/talkman-site/`: the changed page (`tweaked.png`), and the toolbar put away and back (`hidden.png`, `back.png`).

## What it cannot do yet

Frames, and shadow roots of the site's own, are not changed or pictured. Chrome only.
