# A test rig: Pablo with nobody there

One command runs Pablo end to end without Jason, a microphone or a window: the blank app, pi in Pablo mode with the page's channel and listening on, and a real Chromium looking at the page. It says a list of things to pi the way the listening page does (a POST to `/heard`), and for each run keeps the time of every stage, whether the badge and the outline showed on the page, pictures of the page, and what it cost.

```bash
node spikes/rig/run.mjs --standin                    # free: the scripted stand-in, three steps, checks the rig
node spikes/rig/run.mjs --model claude-sonnet-5-5    # a real model: the card test, 35 things said. Spends money.
node spikes/rig/run.mjs --model claude-haiku-5-5 --limit 8
```

A real model needs `ANTHROPIC_API_KEY` in the environment, and Jason's say (AGENTS.md). The whole card test cost $0.24 on Sonnet, $0.55 on Opus and $0.02 on Haiku when Jason spoke it; `--limit N` says only the first N things.

## Setting up a cloud container

```bash
npm i -g --ignore-scripts @earendil-works/pi-coding-agent
(cd spikes/blank-app && pnpm install --frozen-lockfile)
export NODE_PATH=/opt/node22/lib/node_modules        # where Playwright is; Chromium is already there
```

## What is said

`card-test.json` is what Jason said in the first five minutes of the baseline card test (`spikes/voice-in/runs/2-sonnet`), word for word as Chrome heard it, with the second each thing reached pi. `--say FILE` names another list.

- `--pace step` (the default) says each thing when pi has finished the one before. Each thing gets a run to itself, so the times are clean and can be compared between runs of the rig.
- `--pace real` says each thing at its own second, as it was spoken, so words pile up, join a run under way and take replies back as they did live. `--speed 2` is twice as fast.

## What comes out

In `spikes/rig/out/<time>-<model>/` (not kept in git):

- `report.html`: the table, and the pictures for each run. `NN-editing.png` is the moment the outline first showed, `NN-written.png` just after it turned green, `NN-done.png` a second after pi finished.
- `results.json`: the same as numbers, and every event with its time.
- `final-page.png`, `app-after/`: the page and the app's code at the end.
- `session/`: pi's own record, which `spikes/voice-in/measure/run.cjs` and the latency tools read like a live session.

After every edit or write that worked, the rig reads the file with the app's own TypeScript to see that it still parses (`broken.mjs`), and after each step looks for the app's build error on the page. A file that does not parse throws nothing in the page: the app's server keeps the last good screen up, so the pictures show the page from before the break. The report's "File parses" column, and `brokenFiles`, `brokenRuns` and `buildErrorsSeen` in the summary, say when that happened. To see the check itself work, free:

```bash
node spikes/rig/run.mjs --standin --script spikes/rig/standin-broken.json --say spikes/rig/standin-broken-say.json
(cd spikes/rig && node --test)
```

The second of its four steps leaves a stray bracket, and the fourth mends it: two runs end with a file that does not parse. It finds mistakes in how the file is written, not a name that does not exist or an error thrown when the page draws.

Times are seconds from the words reaching pi: the model's first output, the edit's arguments starting to arrive, the outline showing on the page, the file written, the page's first change after that, the outline turning green, and pi settling.

## A change drawn while it is typed

`PABLO_STREAM=1` before the command starts pi with that switch on (`pi-mode/README.md`), and the rig then keeps more for each run:

- "First shows" (`firstShown`): the first time anything on the page looked different after a piece of the change was written, before the edit was made. Without the switch there is none. It can be little: room made for a list that has nothing in it yet moves what is under it, and counts.
- "Half shows" (`halfShown`): the first time half of what the change brought was on the page. This one is kept with the switch off too, where it comes as the page changes after the edit, so the two ways can be set side by side. `built` holds the whole of it for each run: the share of the change on the page, each time what could be seen changed.
- "Pieces" (`pieces`): how many pieces were written before the edit was made. "taken back" beside it, and `pageFailed`, when the page told pi that it failed on a piece and pi took the pieces back.
- `loadedAfresh`: how many times the page was loaded anew during the run, and not just redrawn. The app's server does that to get over an error, and the page loses what it held.
- `NN-building.png`: the page at that first sight of the change, while the rest was still being typed.
- In the summary: `shownWhileTyped` and `middleMsSooner` (of how many changes something could be seen before the edit was made, and how much sooner than the page changed after the edit, in the middle one), `halfWhileTyped` and `middleMsHalfSooner` (the same for half of the change), `takenBackForThePage`, and `pageLoadedAfresh`. A change whose pieces were taken back is not counted among those that showed early: it was on the page and then gone again.

What can be seen is read from the page, not from its pixels: a line for every element that takes up room, with where it is, how big, its own words and the styles that change how it looks (`run.mjs`, `sight`). "First shows" is any difference in that. "Half shows" leaves the places out, so that what a change only moves is not part of it, and asks how many of the lines the finished page has, and the page before did not, are there (`seen.mjs`, with its test). A change of a kind the reading does not hold would be missed.

To see it work, free:

```bash
PABLO_STREAM=1 node spikes/rig/run.mjs --standin --script spikes/rig/standin-stream.json --say spikes/rig/standin-stream-say.json
```

Four scripted changes: a page with a heading and a card, a list of six under it, the card made three sections, and one written so that a piece of it fails on the page (its first edit draws from data that its second edit only then adds). On 13 December 2026, the same in seven runs:

- The list and the three sections showed while they were typed: something could be seen 1.2 s before the page changed after the edit, and half of the change was there 0.4 s before.
- The first change did not show early. It turns the empty page's one line into a whole page, and that old line can neither stand beside what replaces it nor be dropped before the new text has passed it (`pi-mode/README.md`).
- The fourth was taken back when the page reported the error, and was then made whole, with nothing wrong left on the page. Before that the app's own error screen was up for 0.14 to 0.2 s, and the app's server then loaded the page afresh. In two runs of the seven the edit was made while the page was still loading, and that change then had no green outline.

The stand-in types at a steady pace, so these times are the wiring's and not a model's. An earlier count here said all four showed early: it took the page's first change of any kind for the change showing, and a list with nothing in it is a change nobody can see.

`--with FILE` has pi load another extension beside the mode. `spikes/latency/quiet-thinking.ts` is the one meant to go with the switch: it asks the model for no written summary of its reasoning, which was measured to hold an edit back by about a second and deliver it in a burst. The model reasons the same and costs the same. A run with a model that is to judge the switch has both (it spends money, and needs Jason's say):

```bash
PABLO_STREAM=1 node spikes/rig/run.mjs --model claude-sonnet-5-5 --with spikes/latency/quiet-thinking.ts
```

## What it does not cover

- Hearing. There is no microphone, so the 1.2 to 1.7 s Chrome takes to settle on the words is not in these times.
- The terminal. pi runs in its RPC mode, so nothing of its terminal UI is drawn.
- With `--pace step`, nothing is said while pi is working, so joining and take-back are not exercised.

The app is worked on in place (pi must be in the app's own folder, as it is live) and put back as it was at the end. The app's port (3400) and the page channel's (3418) must be free, so one rig runs at a time on a machine.
