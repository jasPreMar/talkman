# Setting Talkman up

Talkman changes a running app while you talk to it. You say or type what you want, point at things on the page, and the page changes in front of you. This page gets it working on your Mac.

If you use a coding agent with a terminal and a browser, the `talkman` skill does all of this for you: say "start talkman". The skill is a page in Notion, in Design Home / Runbooks / Skill Files, and that page is the one copy of it. `skills/talkman/SKILL.md` here only points to it.

## What you need

- A Mac. Other machines are untried.
- [Node](https://nodejs.org) 24 or later, and git.
- Access to this repository.
- An account with a model provider that pi can sign in to. What Talkman asks of the model is charged to that account.
- For hearing what the computer plays (people on a call): Apple's command line tools, `xcode-select --install`. Without them Talkman still hears you.

## Once for your machine

Fetch Talkman, to wherever you keep code:

```bash
git clone https://github.com/jasPreMar/talkman.git ~/code/talkman
```

Set it up:

```bash
sh ~/code/talkman/install.sh
```

That installs pi if it is not there, sets up hearing (a 465 MB download the first time, kept in `~/.talkman`), and adds a `talkman` command to your shell. It is safe to run again. Then sign in to a model:

```bash
pi
```

Type `/login`, follow it, then quit pi.

Open a new terminal window, so the `talkman` command is there.

## Once for each app

Put this tag in the app's page, for development only. It is the same for every app.

```html
<script>(function ask(){var s=document.createElement("script");s.src="http://127.0.0.1:3418/talkman.js";s.onerror=function(){s.remove();setTimeout(ask,2000)};document.head.appendChild(s)})()</script>
```

| The app | Where the tag goes |
| --- | --- |
| Next.js | The root layout's `<head>` |
| Vite, or anything with an `index.html` | `index.html`, before `</body>` |
| Storybook | `.storybook/preview-head.html` (restart Storybook after) |

The tag asks Talkman for its layer, and while Talkman is not running it asks again every two seconds. So the app and Talkman can be started in either order, and the page needs no reload. The tag does nothing unless Talkman is running for that app. Leave it out of what you commit unless your team wants it there.

The app needs a dev server that redraws the page when a file changes, as Next.js, Vite and Storybook do. A plain file server does not.

## Each time

1. Start the app's own dev server, and open the app in a browser.
2. In the app's folder, in a terminal:

```bash
talkman
```

The last line in the terminal should name your page and say `voice · off`: Talkman does not listen until you turn the microphone on. Click the microphone on the toolbar, press M on the page, or type `/voice` in the terminal, and it says `voice · listening`. It is off again each time Talkman starts. The first time it is on, macOS asks whether the terminal may use the microphone.

3. Say what you want, or type it in the terminal.

Talkman's toolbar is at the bottom of the page: move the pointer to the bottom edge and it slides up.

## Using it

| | |
| --- | --- |
| Ask | Speak, or type in the terminal. Each thing asked is one undo step. |
| Point | Hold the left Option key over the page, or press I. A click locks one thing or several. Then say "this" or "these". |
| Draw | D draws on the page, in black on light and white on dark, T types a note on the page, C leaves a comment. Enter sends them. |
| Undo, redo | Command Z and Shift Command Z on the page, or `/undo` and `/redo` in the terminal. |
| See what it is doing | Press L, or click the light on the toolbar. Grey is ready, blue is hearing you, amber is working, green is done. |
| DialKit | A switch in the toolbar's More menu. One DialKit panel, "Talkman", gets a folder of sliders for a change when they would help. DialKit's "+" makes a version, its reset arrow goes back to where the version started, and its Copy gives the full handoff. Undo and redo stay Talkman's. What you dial is written into the code at your next request. Needs a React app, or a website through the extension, where the dials are kept with the site's tweaks. |
| Microphone | Off when Talkman starts. M, the microphone on the toolbar, or `/voice` turns it on and off. |
| Stop | Escape stops what Talkman is doing. Escape again puts Talkman away. |

The toolbar's More menu has every tool, a pin for each, the DialKit switch, and the toolbar's theme.

Talkman edits the app's real files. Look at `git diff` before you commit.

## Keeping it up to date

```bash
sh ~/code/talkman/install.sh update
```

## When something is wrong

Start here. It says what is ready and what is not, and changes nothing:

```bash
sh ~/code/talkman/install.sh check
```

| What you see | What to do |
| --- | --- |
| No toolbar on the page | Reload the page. Check the tag is in the page, and that `talkman` was started in the app's folder, where the dev server was started. |
| The file changes but the page does not | The app is not on a dev server that redraws. Use the app's own dev script. |
| It does not hear you | The microphone is off when Talkman starts: click it on the toolbar, or type `/voice` in the terminal. Allow the terminal in System Settings, Privacy & Security, Microphone. If pi names a setup command, run it. |
| The same words arrive twice | Computer audio is on and the microphone hears the speakers. Use headphones, or switch it off in the menu beside the microphone. |
| The terminal says `voice · paused · another Talkman hears` | Another Talkman is running and has the hearing. Click this page, or type in this terminal. |

## What it does not do yet

- Outlining what is being changed, and saying where a pointed-at thing is written, need a React app in development.
- The dials are tried on a Next.js app only. Solid, Svelte and Vue apps cannot have them yet.
- An app whose dev server runs in a container or on another machine is not found.
- Safari and Firefox are untried: use Chrome.

`pi-mode/README.md` says how all of it works.

## If you had it when it was called Pablo

Talkman was called Pablo before. Nothing has to be set up again:

- Run `sh install.sh` once more. It adds the `talkman` command, and says that the old `pablo` line in your shell's file can be deleted.
- What was kept in `~/.pablo` (your settings, and the model that hears) is still used where there is no `~/.talkman`. To move over, rename the folder to `~/.talkman`.
- An app that still has the old tag (`/pablo.js`) goes on working. The tag is now `/talkman.js`.
- An app with the earlier one-line tag (`<script src=".../talkman.js" async>`) goes on working too, but only when its page is loaded while Talkman is running: reload the page after starting Talkman, or put the tag above in its place.
- A setting named the old way, such as `PABLO_STREAM=0`, is taken as `TALKMAN_STREAM=0`.
