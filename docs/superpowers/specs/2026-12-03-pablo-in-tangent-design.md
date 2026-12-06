# Pablo in Tangent: zoom into a screen, change it, zoom back out

Status: approved by the user, 2026-12-03.

## Intent

Pablo is the lean-in tool. You stay engaged, see each change land within seconds, and judge it yourself. It works on one thing at a time.

Tangent is the zoomed-out tool: an infinite canvas where many screens and notes sit side by side. It is a coworker's macOS app (github.com/ddotolo-live/Tangent; Electron, React, tldraw).

The two fit together:

1. In Tangent, you find a screen.
2. You pull it to the front, and Pablo's toolbar is on it.
3. You talk or type, and Pablo changes the real code.
4. You zoom back out, and the screen on the canvas already shows the change.

This is the first step toward a larger idea: Pablo as a small app that other tools open when they need it, the way Claude can open Notion inside a chat without its own navigation. So Pablo stays its own app in its own repo, and Tangent opens it.

## Goals

- **Open from a preview card.** A Tangent preview card is a live web page shown in the canvas. It can be any http(s) address, production sites included. From a card showing a local dev server, open Pablo on that screen. You get Pablo's toolbar, pointing, measuring, history and voice. You do not get its project and session navigation.
- **Edit the real code.** Edits land straight in the folder the card's dev server runs from. Because the card shows the same dev server, it updates as the files change, with nothing to send back.
- **Leave quickly.** Escape, or a Done button, returns to Tangent quickly.
- **Come back to where you were.** Opening the same screen again picks up the history where it was, so undo still reaches earlier changes. Edits made outside Pablo in between appear in the history as a step of their own.
- **Keep the seam small.** Tangent and Pablo share only a few messages: open, done, and on the canvas. Either side can change without breaking the other.
- **Daily use.** This is for daily use, for the user alone first, behind a setting in Tangent marked experimental.

## Non-goals (for now)

- **Code cards.** Tangent's code cards (prototypes its agent writes into the canvas) are not supported. Only preview cards, which are real projects, are.
- **Pablo as a package.** That is option 2 below. It is planned for later, once this works.
- **Running without keys.** Pablo still needs LiveKit Cloud credentials and `uv`. Removing that is a separate piece of work, started 2026-12-03 as its own research task, and it must be done before anyone else uses this.
- **A Tangent look.** Pablo's toolbar keeps Pablo's look.
- **Git operations.** Pablo has no commit, merge, branch or worktree here. The user commits in git as usual.
- **Starting dev servers.** Pablo does not start the project's dev server. Tangent's cards point at servers the user runs.

## Anti-goals (would make this a failure even if it works)

- **Slow.** Opening Pablo feels slow or heavy. The point is a quick zoom in and out.
- **Lying.** Pablo says a change happened when it didn't. This rule holds here as everywhere in Pablo.
- **Hijacked shortcuts.** Tangent's shortcuts fire behind Pablo, for example ⌘Z undoing the canvas instead of Pablo's change.
- **Overwritten work.** Pablo overwrites edits the user made to a file between visits.
- **Fitting.** Anything in Pablo is fitted to one project, framework or design. Pablo must work with any project and any model.
- **A big footprint in Tangent.** The change to Tangent's repo is large, or touches its core. It has to be easy for its owner to review and keep through their own updates.

## Approaches

Three ways were considered:

1. **Pablo beside Tangent (chosen).** Tangent treats Pablo the way it treats Claude Code and Codex: a tool on the Mac that it starts when needed. Tangent shows Pablo's own page full screen in a webview, and the two exchange a few messages.
   - Smallest change to Tangent.
   - Pablo stays standalone, and the seam is tiny.
   - Cost: two looks, and Tangent supervises Pablo's processes.
2. **Pablo as a package (later).** Pablo is split into pieces that Tangent imports: the toolbar, the pointing layer and the file editing. Tangent's own toolbar gains a variant that morphs into Pablo's.
   - Native, with one look.
   - Cost: refactoring Pablo first, and every Pablo change becomes a release that Tangent picks up. It could start behind the same experimental setting.
3. **Pablo moves into Tangent (dropped).** The same pieces as option 2, but copied into Tangent's repo. Standalone Pablo would end, and Pablo's core work would move into a coworker's repo. That conflicts with Pablo becoming its own product or a plugin for other tools.

Also rejected: forking Tangent and building Pablo into the fork. It would make two parallel projects out of a coworker's work.

The user chose 1, then 2 if 1 earns it.

## Decided with the user

- Approach 1 first, and approach 2 later.
- Edits go straight into the folder the card's dev server runs from. There is no worktree and no commit button.
- This is for daily use and should be merged into Tangent. It starts as the user's own and sits behind an experimental setting.
- Escape returns to Tangent.
- Pablo's look doesn't matter yet.
- Keys and `uv` are fine for the user's own use. They are solved before anyone else uses it.
- Pablo's repo can be made accessible to the coworker.
- v1 handles apps on `localhost:<port>` only (decided 2026-12-03, after review). LiveKit's own local sites, such as `cloud.livekit.run`, come next. They are HTTPS, sit behind a local proxy that routes by name, and need you signed in.
- A file changed outside Pablo becomes a visible step, "Changed outside Pablo", and the history carries on. Undo can step back over it, and redo brings it back (decided 2026-12-03).
- In v1, opening a different screen than last time may show "Connecting…" for a few seconds. It also stops a change still running on the old screen, with a note saying so. Reopening the same screen is instant (decided 2026-12-03).

## Design

### The seam

These are the only messages that cross between the two apps:

| Direction | Message | Carries |
| --- | --- | --- |
| Tangent → Pablo | `open` | `address`: the card's current URL, including its path. `size`: the card's viewport (width and height), optional. |
| Pablo → Tangent | `done` | nothing |
| Pablo → Tangent | `ready` | nothing. Sent once, when the page has loaded and can take `open`. |

- **No `warm` message in v1 (my call, after review).** A hint sent when a card is selected would only help if Pablo also worked out the folder and file at that point. The review showed the voice room is tied to the file, so the hint is left for later.
- **What Pablo works out itself.** Pablo finds the folder and the file, and keeps its history. Tangent never learns either.
- **Transport (my call).** Tangent gives Pablo's webview a small preload script of Tangent's own. It exposes `open` to the page and relays `done` and `ready` with `ipcRenderer.sendToHost`. Pablo's page only uses those calls when they exist, so outside Tangent nothing changes.
- **Why a preload.** It keeps the seam out of URLs and out of Pablo's server, so a later host (another app, a plugin frame) can provide the same three calls its own way.

### In Tangent

Small changes, all behind the setting:

- **Settings → Experimental → Pablo.**
  - A switch, off by default.
  - The folder where Pablo lives. Default: empty, and the switch asks for it the first time.
  - Stored in Tangent's user-data folder, beside its other app preferences.
- **Pablo's processes.** With the switch on, Tangent makes sure Pablo is running when it opens:
  - **Already running:** if Pablo's server answers on its port, for example because the user ran `./dev.sh`, Tangent uses it and never stops it.
  - **Not running:** otherwise Tangent runs Pablo's start command in that folder. It stops it on quit only if it started it.
  - **Failure:** if Pablo fails to start, the button stays, and pressing it says why in one line, with the log path. It is never a blank screen.
- **The button.** "Open in Pablo" in a preview card's selection pill.
  - **Why not "Zoom in" (my call):** Tangent's View menu already has a "Zoom In" (⌘=) for the canvas, so a second "Zoom in" would confuse.
  - **No shortcut in v1:** double-click already means Use on a preview card.
  - **Which cards (decided):** only cards whose address is `localhost` or `127.0.0.1` with a port. A production address has no folder whose edits it would show. Local proxy names such as `cloud.livekit.run` come after v1.
- **Showing Pablo.**
  - **Placement (my call):** Pablo's page is a webview that covers the canvas area, the way the existing preview Full screen does, and fades in.
  - **Warm page:** Tangent creates it once Pablo is running and keeps it loaded but hidden between uses. So opening is a show and an `open` message, not a page load.
  - **Isolation:** its own partition (for example `persist:pablo`), allowed only for Pablo's page address. Tangent's `will-attach-webview` check (`src/main/index.ts:318-325`) currently strips every preload and refuses any webview outside the preview partition. It changes to allow this one partition, at that address only, with Tangent's own preload. Preview cards keep today's rule.
  - **Microphone:** granted for that partition and that address only. Tangent's preview partition keeps denying it.
- **Escape.** Tangent must not handle Escape for Pablo's webview, the way it does for previews. Pablo decides what Escape means and sends `done` when it should close.
- **Menu shortcuts while Pablo shows.** Tangent's menu claims ⌘Z, ⇧⌘Z, ⌘A, ⌘F, ⌘K, ⌘J, ⌘L and others, and they would fire behind Pablo.
  - **Passed to Pablo:** undo, redo and select all go to Pablo's webview as the same keys.
  - **Waiting:** Tangent's other commands wait until Pablo is hidden.
  - **Still work:** Quit and window commands.
- **On `done`.** Hide the webview and give the canvas focus back. The card needs nothing: it is on the same dev server and has been updating all along.

### In Pablo

These are a new way of running, used when the page is inside a host that provides the seam:

- **Port.** Pablo's page moves off port 3000, which is where users' own apps often run (Tangent even offers `localhost:3000` as a preview preset). It goes to a fixed port next to its server's 3210, for example 3211. The server's allowed origins and `./dev.sh` follow. This applies to standalone Pablo too.
- **What's hidden.** Moving between projects, sessions and branches is hidden, along with the commit and merge button and the folder picker. What stays:
  - the toolbar
  - pointing and measuring
  - the view switcher
  - history and the scrubber
  - the session log
  - the component list
  - diving into a component on the screen, including the "Open" offer
- **The side panel (my call, after review).** The session log and the component list live in the left side panel (`web/src/components/SidePanel.tsx`), so the panel stays, with only those in it. Its button in the top-left corner stays too.
- **The Done button (my call, after review).** It goes top right, where the commit and merge button sits in standalone Pablo, and fades with the other controls.
- **Component previews are off in this mode (my call, after review).** In standalone Pablo, diving into a component the app isn't drawing writes a `pablo-preview` page into Pablo's own copy of the code. Here that copy is the user's real folder, so those pages would show up in their running app and their own tooling. Instead, Pablo says the app isn't drawing that component right now.
- **Opening on an address.** On `open`, the page asks Pablo's server to attach to the address. The server:
  1. **Finds the folder.**
     - **Local address:** for `localhost:<port>` or `127.0.0.1:<port>`, it reads the folder of the process listening on that port. That is the app's own folder, even inside a monorepo, and `apps.mjs` already reasons from it.
     - **When that fails:** if the listening process can't be read, it asks once with the folder dialog it already has (`pickFolder`). It remembers the answer for that address's origin. This is the same fallback local proxy names will use later.
  2. **Finds or makes the session.** It finds or makes the workspace for that folder, and one in-place session for it. That is a session whose working folder is the project folder itself, like today's session for a folder outside git, except that git is present and is simply left alone. One in-place session per folder is the "picks up where you left off" key.
  3. **Fronts the dev server.** It puts Pablo's proxy in front of the card's dev server instead of starting one. For a `localhost:<port>` upstream the proxy is otherwise unchanged: the layer goes in, and hot reload passes through. Local proxy names are out of v1, because they need more. The proxy forces the host and origin to `localhost:<port>` (`host/proxy.mjs:18-25`), which breaks proxies that route by name. It also only speaks plain HTTP (`host/proxy.mjs:33`), and the card's sign-in doesn't carry over.
  4. **Aims the canvas.** It points the canvas at the card's exact path, so a page with a value in its address (`/projects/abc/logs`) opens as it is.
  5. **Finds the file.** It looks for the page file by matching the path against `routeFor` over the project's files, including patterns with changing parts. Today that works for Next.js, SvelteKit, Astro, Nuxt and plain HTML. If a file matches, the page dives into it.
     - **When no file matches (my call, after review).** This covers apps that route in their own code, such as Vite or React Router apps.
     - **Pablo opens on the screen's top component (revised 2026-12-04, after the hands-on run).** The first version opened with "Click what you want to change", because no agent is called in until a file is picked (`web/src/lib/usePablo.ts:662`). The user rejected the click. Instead, the page asks Pablo's layer which components wrote the screen, outermost first (`topWriters` in `web/frame/owners.ts`, following each element's writers all the way out, so a provider that only holds the app is not one of them). The first one written in the project is opened (`topFile` in `web/src/lib/embed.ts`). The agent joins and voice works with no click.
     - **Changes to other parts** of the screen are made in the files of the components that draw them, through the hop Pablo already does for a component the open file uses.
     - **Where the code is written stays out of sight (revised 2026-12-06, at the user's word).** Nothing offers a file to open in this mode. A change that goes wrong in another file is retried there: the judge and the second look work on the file the change went to, and a second look that finds the change belongs to another file goes on in that file. Only when that file cannot be had (a component from a package) does Pablo say where the change belongs.
     - **When no component is found,** for example outside a framework's development build, Pablo says it can't tell which file draws the screen and offers the component list.
     - Pablo never acts as if it changed something it didn't. This keeps the agent unchanged.
- **Escape.** Escape keeps its current jobs, one per press, in the current order (`web/src/app/page.tsx:527-533`): dismiss what Pablo offered, turn down an offer to open another component, leave text mode, clear the selection. When none of those is left, Escape sends `done`. So it works like backing out of nested things, one at a time.
  - Escape pressed on the design's own field, button or link stays with the design, as today (`web/frame/keys.ts:48`). The design's own Escape still works.
  - The Done button always leaves at once.
- **Voice.**
  - **Connecting:** the page connects to the voice agent when Pablo is first opened on a screen.
  - **Same screen again:** reopening it is instant, because the page and its voice room are still there.
  - **Different screen:** the voice room is tied to the file (`web/src/app/page.tsx:109`), so opening a different screen shows "Connecting…" for a few seconds, as opening a file does today. Accepted for v1. Keeping voice connected across screens comes later.
  - **Disconnecting (my call):** 10 minutes after Pablo was last shown, so an all-day Tangent window doesn't keep a LiveKit agent session open.
- **Work in progress when you leave.**
  - **Hiding Pablo doesn't stop it.** The page stays loaded, so a slower-model change keeps going, lands in the files, and the card picks it up. Its outcome waits on Pablo's screen for the next time it is opened, and is never shown as done before it is.
  - **Opening a different screen does stop it.** The page writes the files, and opening another file rebuilds the page. Pablo then says it stopped on that change, as it does today when a new message arrives mid-change, and Return on the old screen tries it again. Accepted for v1.
- **History.**
  - **What the review found.** Today's code does less than the first draft of this document claimed. The main file is written without first checking what is on disk (`web/src/lib/usePablo.ts:280-296`). A file the page loads finding changed on disk throws the whole history away (`usePablo.ts:745-757`). Another component's file is checked only the first time it is written in a page's life (`usePablo.ts:352-361`).
  - **Why it matters here.** The page stays loaded between visits, so an outside edit would be overwritten by undo, the scrubber, or a change that lands while Pablo is hidden.
  - **What changes (decided).** Pablo checks a file against what it last left there at three moments: before any write, on opening a screen, and when it's shown again.
    - **When they differ,** Pablo first adds the file as it is on disk to the history, as a step named "Changed outside Pablo". Then it carries on from there.
    - **Stepping back over that step** (undo or the scrubber) puts the earlier content back. Redo brings the outside edit back. Nothing is lost, and nothing is overwritten without being a visible step.
    - **This replaces today's behaviour,** which throws the history away on load when the file changed.
    - **The same holds for other components' files** that a change touched: each is checked before every write, not only the first.
- **Port, and what it costs standalone (my call).** Moving the page to 3211 leaves standalone histories behind, because browser storage is tied to the page's address. They are working histories, not saved work (the files are on disk), so they aren't migrated. The user is told once.

### Not changed

- The agent, prompts, models and voice pipeline.
- Standalone Pablo, apart from the new port and the safer write check, which it shares.

## Constraints

- **Pablo must stay general:** any project, framework, design and model. Nothing names a project, design or test case.
- **The change to Tangent stays small and owner-friendly.** It goes on a branch of Tangent, and its owner reviews it before anything merges.
- **Git identities differ.** Pablo commits use the user's personal identity and the `jasPreMar` account. Commits on the Tangent branch use whichever identity the user picks for that repo, asked at the first commit.
- **Pablo's repo is private today.** The user will give the coworker access.
- **Microphone access in macOS.** The process running Tangent must be allowed to use the microphone. Tangent runs from source through a launcher app (`scripts/install-launcher.sh`), so which app macOS asks about has to be checked first. See Risks.

## Risks to check first

These are spike-sized checks, done before the build:

1. **Microphone in Tangent's webview from source.** Does macOS ask for, and grant, microphone access to Tangent's process, and does Pablo's page get the audio?
2. **Hold ⌘ to talk inside a webview.** Do keydown and keyup for Command alone reach Pablo's page while Tangent's menu is installed?
3. **Undo inside the webview.** Can Tangent pass ⌘Z, ⇧⌘Z and ⌘A to the webview so that Pablo's existing key handling sees them, not the canvas?
4. **Folder from the port.** Does reading the folder of the process listening on a port work for the dev servers Tangent's cards point at, under the user's account, without extra permissions?

## Left to the builder

- Names, files and how the in-place session is stored in `~/.pablo/state.json`.
- The exact Done button and fade.
- How the server answers "attach": one call, or the existing workspace and session calls plus a new one.
- How `owners.ts` hands a file to the first request when no page file matched.
- Tests: Pablo's server tests for attach, the folder from a port, and reverse routes (`host/*.test.mjs`); Tangent's own test setup (Vitest) for the setting and the seam.

## Open questions for the user

None. The three questions the review raised were answered on 2026-12-03 (see Decided with the user).

## Review notes

A fresh reviewer read the first draft against both codebases on 2026-12-03. It corrected these claims:
- Pablo's history protection (see History).
- The voice room per file, and no agent before a file is picked (see Voice, and Finds the file).
- Cards show any http(s) page.
- The proxy rewrites the host.
- The session log lives in the side panel.
- Escape can take several presses.

The design above reflects the corrections.
