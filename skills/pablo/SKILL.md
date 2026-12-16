---
name: pablo
description: Starts Pablo (voice, pointing and a toolbar on a running app, so the page changes as the designer talks) on whatever app this session is working in, a Storybook, a Next.js or Vite app, or a bare HTML page, and installs it first if it is not on this machine. Works in any coding agent that has a terminal and a browser. Use when the user says "pablo", "start pablo", "set up pablo", "get pablo working here", or wants to talk to or point at a page and have it change.
---

# Pablo

Get Pablo running on the app this session is working in, and open the app in a browser. Three things must agree on **one folder**: the app's dev server, Pablo's script tag, and Pablo itself. Almost every failure is one of them being in another folder, or the app being served by something that cannot hot reload.

## Your tools

This skill needs two things from the tool you are running in. Use whatever it has.

- **A terminal that stays open and that the user can see and type in.** The dev server and Pablo each run in one for the whole session. A one-shot shell call that waits for the command to end will not do: both run until stopped, and the user types in Pablo's. Use the tool's terminal panel or background terminal, with a way to read its output later.
- **A browser the user can see.** The user points and clicks on the page, so it must be on their screen: the tool's own browser pane if it has one, else the user's browser (`open URL` on a Mac).

In the Claude desktop app these are the Terminal panel (`mcp__terminal__run_in_terminal`, `read_terminal`) and the built-in browser (`mcp__Claude_Browser__preview_start`, then `mcp__ccd_view__show_pane` with pane `preview`). There, the browser's front tab is the user's: do your own checks in a background tab.

If the tool has neither, say so, give the user the commands in steps 4 to 6 to run themselves, and stop.

Keep a task list going where the tool has one: one step per numbered section.

## What Pablo needs from an app

- **A dev server that hot reloads.** Pablo writes files. The app's own dev server is what redraws the page. Next.js, Vite and Storybook do. A plain file server (`python -m http.server`, `npx serve`) does not: edits land in the file and the page never changes until it is reloaded by hand. Never serve an app for Pablo that way.
- **One tag in the page, for development only.** The same for every app:

```html
<script src="http://127.0.0.1:3418/pablo.js" async></script>
```

- **Pablo started in the app's folder**, or a folder that holds it.

## 0. Is Pablo on this machine?

```bash
zsh -ic 'alias pablo' 2>/dev/null || command -v pablo
```

That gives the launcher's path. Call its folder `PABLO_HOME`. If there is one, check it and go on:

```bash
sh PABLO_HOME/install.sh check
```

(An older Pablo has no `install.sh`: go on to step 1.) Anything it marks ✗ is fixed by `sh PABLO_HOME/install.sh`. Ask before running that: it may install pi, download 465 MB for hearing, and add a line to the user's shell file.

If there is no Pablo, install it. Ask first, and say what it does:

```bash
git clone https://github.com/jasPreMar/pablo.git ~/code/pablo
```

```bash
sh ~/code/pablo/install.sh
```

- The repository is private. If the clone is refused, the user needs access to it: tell them, and stop.
- It needs Node 24 or later. The installer says so if it is missing.
- **Signing in to a model is the user's to do.** If the installer says pi does not look signed in, have the user start `pi` in a terminal, type `/login`, follow it, and quit. Never type a key or a password for them.
- The `pablo` command is there in terminals opened after the install. Until then use `~/code/pablo/pablo` by its full path.

`PABLO_HOME/SETUP.md` is the same setup, written for a person.

## 1. Work out the app: its folder, dev server, port and page

`CHECKOUT` is `git rev-parse --show-toplevel` from the session's working directory (a worktree's own folder, if it is one). With no git, it is the working directory. `FOLDER` is where the app's own `package.json` or page lives; Pablo is started there.

Pick the case that fits. If it is unclear which app the user means, ask.

| The app | Dev server | Where the tag goes |
| --- | --- | --- |
| A Storybook | Its own start script (see the table below for the web repo) | `FOLDER/.storybook/preview-head.html` |
| Next.js | `pnpm dev` (or the project's script) | The root layout's `<head>`, or `<Script>` in it, in development only |
| Vite, or another dev server with an `index.html` | The project's dev script | `index.html`, before `</body>` |
| A bare HTML page with no build | `npx vite --port PORT` in its folder (asks once to fetch Vite: say so) | The page itself, before `</body>` |

Use the project's own package manager and scripts where it has them. Read `package.json` before guessing.

The web repo's Storybooks:

| Package | Folder | Port | Turbo filter |
| --- | --- | --- | --- |
| cloud | `apps/cloud` | 6002 | `cloud` |
| bytes-react | `packages/bytes-react` | 6001 | `@repo/bytes-react` |
| docs | `apps/docs` | 6003 | `docs` |

Start them from `CHECKOUT` with `pnpm turbo dev:storybook --filter=FILTER`. A story id is the title lowercased with `/` turned into `-`, then `--`, then the export name in kebab case, e.g. `Pages/NewProjectPage` + `FirstProjectAcceptsTerms` → `pages-newprojectpage--first-project-accepts-terms`. With no clear pick, open the Storybook root.

## 2. Check what is already running

```bash
lsof -nP -i tcp:PORT -sTCP:LISTEN; lsof -nP -i tcp:3418 -sTCP:LISTEN
```

- A server already on `PORT`: find its folder with `lsof -a -d cwd -p PID -Fn | tail -1`, and what it is with `ps -o command -p PID`. Inside `CHECKOUT` and a real dev server: keep it (it needs a restart only if step 3 adds a tag it reads at start, as Storybook does). A plain file server, or one from another checkout: ask before stopping it, then start the right one.
- Something on 3418 is normal. It is a Pablo, most likely another app's, and every page asks there which Pablo is its own. Leave it. Only a Pablo already started in this `CHECKOUT` matters (`cat ~/.pablo/running/*.json` lists each one's folder): reuse it.
- An older Pablo keeps only one Pablo for the whole machine: it is older if `PABLO_HOME/pi-mode/README.md` has no section "One Pablo for each app". There, if something holds 3418, ask before stopping it, or this app's page will talk to the wrong Pablo.
- Reuse terminals this session already started instead of opening duplicates.

## 3. Add Pablo's tag (once per app)

Safe to repeat. The tag is for this machine: leave it out of any commit unless the user wants it in.

Storybook, from `CHECKOUT`:

```bash
grep -qs pablo.js FOLDER/.storybook/preview-head.html || printf '%s\n' '<script src="http://127.0.0.1:3418/pablo.js" async></script>' >> FOLDER/.storybook/preview-head.html
ex="$(git rev-parse --git-common-dir)/info/exclude"; grep -qx 'FOLDER/.storybook/preview-head.html' "$ex" || echo 'FOLDER/.storybook/preview-head.html' >> "$ex"
```

Any other app: add the tag by hand where the table in step 1 says, once. That file is usually tracked in git, so the exclude does nothing: tell the user the tag is there.

## 4. Start the dev server

In a terminal that stays open, named `dev server` (or `storybook`), in the folder its script wants. Wait for its ready line (a Storybook can take a minute). Then check the tag is served:

```bash
curl -s localhost:PORT/ | grep pablo.js
```

For a Storybook the page is `localhost:PORT/iframe.html`. Nothing printed means the server is running from another folder, started before the tag, or the tag is in the wrong file.

## 5. Start Pablo

In a second terminal that stays open, named `pablo`, in `FOLDER` (the app's own folder, not the repo root):

```bash
pablo
```

It starts on Pablo's standard model. Add `--model ID` only if the user asks for another. If the shell lacks the command, run `PABLO_HOME/pablo` by its full path. Read the terminal: its last line should end with `pablo voice · listening`.

Starting Pablo opens the microphone, and each thing heard can start a model run that costs money. Say so when it starts, and stop it when the user is done.

## 6. Open the page, after Pablo is running

Open the page's URL in the browser (for a story, `http://localhost:PORT/?path=/story/STORY_ID`), where the user can see it. A tab that was already open should be reloaded if Pablo's last line does not show `page ·` within a few seconds.

## 7. Confirm

Read the last line of Pablo's terminal. Ready means all three: `pablo`, `page · localhost:PORT`, `voice · listening`. Check the port in `page ·` is this app's. On the page, move the pointer to the bottom edge: Pablo's toolbar should slide up in the middle.

Then prove a change shows by itself: ask the user to say or type one small change, and see the page change with no reload. If the file changes and the page does not, the dev server is not hot reloading: go back to step 1.

Tell the user, saying where both terminals are:

- **Speak, or type in Pablo's terminal.** Each thing asked is one undo step.
- **The toolbar** (pointer near the bottom of the page; drag its dots to move it). From the left: a light, the tools, More, the microphone, and Pause.
- **The light.** Grey while Pablo is ready, blue while it hears a voice, amber while it works, green for a moment when it is done. A click on it, or L, opens a small terminal on the page that says what Pablo was asked and what it did, with a line to type on and a choice of model.
- **Pointing.** Hold **left Option** over the page (click inside it first if Option does nothing), or press I for Inspect. A click locks one thing or several, then say "this" or "these".
- **Drawing and notes.** P is a pencil, T types a note on the page, C leaves a comment. Enter sends them.
- **Dials.** Option D, or Dials in the More menu. After each change, a small panel of sliders for it appears; what is dialled is written into the code at the next request. It needs a React app, and installs the `dialkit` package in the app the first time: say so.
- **More** (the three dots, or `.`): undo and redo, every tool with a pin, and the toolbar's theme.
- **Undo and redo.** Command Z and Shift Command Z on the page, or `/undo` and `/redo` in the terminal.
- **Computer audio.** The arrow beside the microphone, or H, or `/voice computer`, has Pablo hear what the Mac plays too, so people on a call can speak. It starts off. While on, anything the Mac plays is taken as an instruction. Use headphones, or words can arrive twice.
- **Pause** (the last button, or Escape): stops what Pablo is doing while it works; otherwise puts Pablo away, and a click on its one button brings it back.
- **In the terminal:** `/undo`, `/redo`, `/pablo` (the mode), `/voice` (the mic), `/point` (the pointing key), `/dials`.
- **The microphone belongs to the program the terminal runs in.** macOS asks once whether that program may use the microphone, and separately whether it may record system audio. If words never show in Pablo's last line, turn that program on in System Settings → Privacy & Security → Microphone, then `/voice` twice.
- **Pablo edits files in `CHECKOUT`.** If another session has uncommitted work there, say so: check `git diff` before committing.
- With more than one Pablo running, only one hears: the one whose page or terminal was last used. The others say `voice · listening elsewhere`.

`PABLO_HOME/pi-mode/README.md` says how each tool works: read "## The toolbar" there if the user asks about one.

## When something is wrong

| Symptom | Fix |
| --- | --- |
| Anything at all | `sh PABLO_HOME/install.sh check` says what is ready and what is not, and changes nothing. |
| Edits land in the file but the page only changes on reload | The app is on a plain file server, or its dev server is not hot reloading. Check with `ps -o command -p PID` for the port. Serve it with a real dev server (step 1). |
| No toolbar, or no `page ·` in Pablo's last line | Reload the page. Then: last line says `pablo`? (`/pablo`). Tag served (`curl` above)? Dev server's folder (the `lsof` line) inside `CHECKOUT`, and Pablo started inside it too? Browser on the same `PORT`? |
| `page ·` shows another app's port | This Pablo is serving a page that is not its own. An older Pablo without one-per-app: stop the other, or close that page. |
| The toolbar is old or missing, though the page joined | `pablo` runs old code. `zsh -ic 'alias pablo'` shows which copy. Tell the user which folder and branch it is; `sh PABLO_HOME/install.sh update` fetches the newest, if they want it. |
| Pablo edits files but the page doesn't change, with a real dev server | Pablo and the dev server are in different checkouts. Restart Pablo from `FOLDER`. |
| Changes land all at once | Restart Pablo with `PABLO_STREAM=1` in front; pi says why. Usually the wrong start folder. |
| "No panel: …" after a change, with the dials on | The line says why. The change is made either way. |
| `voice · listening elsewhere` | Another Pablo has the hearing. Click the page or type in this Pablo's terminal. |
| The same words arrive twice | Computer audio is on and the mic hears the speakers too. Headphones, or turn computer audio off. |
| Doesn't hear | `/voice`; if pi names a setup command, `sh PABLO_HOME/voice/setup.sh` (465 MB download: ask first); mic permission as above. |

Don't update, merge or switch branches in Pablo's own folder (`PABLO_HOME`), don't change the `pablo` command, and don't run `pi update`, unless the user asks.
