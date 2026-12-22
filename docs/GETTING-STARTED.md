# Getting started with Talkman

How to start Talkman by yourself on a Storybook in the work monorepo, and what to do when the page layer (pointing, the status badge, the outlines) does not show.

Three things have to be running, and they all have to agree on **one folder**:

1. **Storybook**, started from the checkout you are working in.
2. **Talkman's tag**, in that same checkout's Storybook settings.
3. **Talkman** (pi in the Rex terminal), started from that same checkout.

Nearly every "I see my page but pointing and status are dead" comes from one of these being in a different checkout or worktree, or from the page having been opened before Talkman was running.

## Once per computer

You have done these already. They are here in case you move to another machine.

```bash
npm install -g --ignore-scripts @earendil-works/pi-coding-agent   # pi itself
pi                                # then type /login once, and quit
sh ~/code/talkman/voice/setup.sh    # voice: a 465 MB download, once
```

- `talkman` is an alias for `~/code/talkman/talkman`. If it is missing, add `alias talkman=~/code/talkman/talkman` to `~/.zshrc`.
- The first time Talkman listens, macOS asks whether Rex may use the microphone. Say yes.

## Before a demo: update Talkman

```bash
cd ~/code/talkman
git status          # see which branch you are on
git checkout main && git pull
```

If git refuses because of local changes, run `git stash` first, then try again.

## Every session

Below, `CHECKOUT` means the folder your branch lives in. Normally that is `~/code/web`. If Claude Code made a worktree for the branch, it is that worktree's folder instead.

### 1. Get on your branch

```bash
cd ~/code/web
git checkout your-branch-name
```

### 2. Add Talkman's tag (once per checkout)

Run this from `CHECKOUT`. It is safe to run again.

```bash
grep -qs talkman.js apps/cloud/.storybook/preview-head.html || \
  printf '%s\n' '<script>(function ask(){var s=document.createElement("script");s.src="http://127.0.0.1:3418/talkman.js";s.onerror=function(){s.remove();setTimeout(ask,2000)};document.head.appendChild(s)})()</script>' >> apps/cloud/.storybook/preview-head.html
```

If the file already has the earlier one-line tag, the command leaves it. That tag works only when the page is loaded while Talkman is running, so replace the line with the one above when you can.

This file is for your machine only. **Do not commit it.** To keep git from offering it:

```bash
echo 'apps/cloud/.storybook/preview-head.html' >> "$(git rev-parse --git-common-dir)/info/exclude"
```

For another package, use its folder instead of `apps/cloud`.

### 3. Start Storybook

In one Rex tab, from `CHECKOUT`:

```bash
pnpm turbo dev:storybook --filter=cloud
```

It serves `http://localhost:6002` (bytes-react is 6001, docs is 6003). If Storybook was already running when you added the tag, stop it and start it again: it only reads that file when it starts.

Check that the tag is being served:

```bash
curl -s localhost:6002/iframe.html | grep talkman
```

You should see the script line. If you see nothing, go to "Nothing shows on the page" below.

### 4. Start Talkman

In a second Rex tab:

```bash
cd ~/code/web/apps/cloud        # inside CHECKOUT, the app's own folder
talkman --model claude-opus-5-5 --thinking medium
```

pi opens with Talkman mode on and says "Listening. Speak."

### 5. Open the page, after Talkman is running

Open `http://localhost:6002` in terminal-browser (or Chrome) and pick a story. **If the page was already open, hard refresh it** (Cmd+Shift+R). The page looks for Talkman only when it loads.

### 6. Check the bottom line of pi

| It says | Meaning |
| --- | --- |
| `talkman` | Talkman mode is on. |
| `voice · listening` | It hears you. Your words show here as you speak. |
| `page · localhost:6002` | The page has found Talkman. Pointing, status and outlines will work. |

All three there: you are ready.

## Using it

- **Speak.** Short pieces are fine. Pause, and it starts.
- **Status.** A small badge at the bottom right of the page says when Talkman is working and what changed last.
- **Outlines.** What is being edited is outlined in amber, then turns green and fades when the change is in.
- **Point.** Hold **left Option** over the page. A blue box follows the pointer. Click to lock one or more things, then say what to do with "this". Let go of Option and it all clears. If Option does nothing, click once on the story itself, then hold it again.
- **Undo.** Say "undo that", or type `/undo` in pi. `/redo` puts it back.
- `/talkman` switches the mode off and on. `/voice` mutes and unmutes the microphone. `/point` changes the pointing key. `/reload` reloads Talkman after you update it.

## When something is wrong

### Nothing shows on the page (no badge, no pointing), or the footer has no `page ·`

Work down this list. Stop at the first one that fixes it.

1. **Hard refresh the page** (Cmd+Shift+R). This fixes it whenever the page was opened before Talkman started, or Talkman was restarted.
2. **Is Talkman mode on?** The footer must say `talkman`. If not, type `/talkman`.
3. **Is the tag being served?** Run `curl -s localhost:6002/iframe.html | grep talkman`.
   - Nothing printed, and you have not restarted Storybook since adding the tag: restart Storybook.
   - Still nothing: Storybook is running from a different folder than the one you put the tag in. This shows where it is really running:
     ```bash
     lsof -a -d cwd -p $(lsof -ti tcp:6002 | head -1) -Fn | tail -1
     ```
     Do step 2 of "Every session" in that checkout, then restart Storybook.
4. **Did pi warn that port 3418 is in use?** An old Talkman is still running. Quit the other pi, or stop it with `lsof -ti tcp:3418 | xargs kill`, then quit and start `talkman` again and hard refresh.
5. **Is the browser on the right address?** It must be `localhost:6002`, the same port you ran `curl` against.

### The badge shows, but holding Option does nothing

Click once on the story (inside the picture, not Storybook's sidebar), then hold left Option again. To check or change the key, type `/point` in pi.

### Talkman changes files but the story does not change

Talkman is in a different checkout than Storybook. Quit pi, `cd` to the app folder inside the checkout Storybook runs from (see the `lsof` line above), and start `talkman` again.

### Changes appear all at once, not while they are typed

Start with `TALKMAN_STREAM=1 talkman --model claude-opus-5-5 --thinking medium`. pi then says why it cannot draw early. The usual reason is being started from the wrong folder: start from the app's folder, such as `apps/cloud`.

### It does not hear me

- The footer should say `voice · listening`. If not, type `/voice`.
- If pi names a setup command, run `sh ~/code/talkman/voice/setup.sh`.
- macOS: System Settings, Privacy & Security, Microphone: Rex must be on.

### A port is busy

```bash
lsof -ti tcp:6002 | xargs kill     # an old Storybook
lsof -ti tcp:3418 | xargs kill     # an old Talkman
```

## A five minute demo

Have it all running and checked before people arrive, on a story with a few clear parts (a card, a form, a table).

1. **Say what it is.** "I talk, and the real component changes. This is our code, in Storybook, on my branch."
2. **One small change by voice.** "Make the heading larger." Point out the badge and the amber outline while it works.
3. **Point.** Hold left Option, hover a few things so they see the blue box and label, then: "make this bolder", "give this more room".
4. **Several at once.** Still holding Option, click two or three things to lock them: "make these the same width".
5. **Think out loud.** Try three options in a row: "try it with an icon... no, on the right... smaller."
6. **Undo.** "Undo that." Then show `git diff` in the monorepo: it is ordinary code on your branch.

If something stalls in front of people: hard refresh the page, and carry on.
