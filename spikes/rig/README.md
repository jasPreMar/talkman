# A test rig: Talkman with nobody there

One command runs Talkman end to end without Jason, a microphone or a window: the blank app, pi in Talkman mode with the page's channel and listening on, and a real Chromium looking at the page. It says a list of things to pi the way the listening page does (a POST to `/heard`), and for each run keeps the time of every stage, whether the badge and the outline showed on the page, pictures of the page, and what it cost.

```bash
node spikes/rig/run.mjs --standin                    # free: the scripted stand-in, three steps, checks the rig
node spikes/rig/run.mjs --model claude-sonnet-5-6    # a real model: the card test, 35 things said. Spends money.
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

The mode draws a change while it is typed unless `TALKMAN_STREAM=0` is before the command (`pi-mode/README.md`), and the rig keeps more for each run:

- "First shows" (`firstShown`): the first time anything on the page looked different after a piece of the change was written, before the edit was made. With drawing switched off there is none. It can be little: room made for a list that has nothing in it yet moves what is under it, and counts.
- "Half shows" (`halfShown`): the first time half of what the change brought was on the page. This one is kept with drawing switched off too, where it comes as the page changes after the edit, so the two ways can be set side by side. `built` holds the whole of it for each run: the share of the change on the page, each time what could be seen changed.
- "Pieces" (`pieces`): how many pieces were written before the edit was made. "taken back" beside it, and `pageFailed`, when the page told pi that it failed on a piece and pi took the pieces back.
- `loadedAfresh`: how many times the page was loaded anew during the run, and not just redrawn. The app's server does that to get over an error, and the page loses what it held.
- `NN-building.png`: the page at that first sight of the change, while the rest was still being typed.
- In the summary: `shownWhileTyped` and `middleMsSooner` (of how many changes something could be seen before the edit was made, and how long before it, in the middle one), `halfWhileTyped` and `middleMsHalfSooner` (the same for half of the change), `broughtSomethingNew` (how many changes brought something new that could be seen: only those have a half to speak of, and a change that takes something away, or changes what the rig does not read, has none), `longWaits` (all of that again for the edits made 4 s or more after the words, or `--long S` seconds, and of how many something, and half, was there in under that), `takenBackForThePage`, and `pageLoadedAfresh`. A change whose pieces were taken back is not counted among those that showed early: it was on the page and then gone again.

What can be seen is read from the page, not from its pixels: a line for every element that takes up room, with where it is, how big, its own words and the styles that change how it looks (`run.mjs`, `sight`). "First shows" is any difference in that. "Half shows" leaves the places out, so that what a change only moves is not part of it, and asks how many of the lines the finished page has, and the page before did not, are there (`seen.mjs`, with its test). A change of a kind the reading does not hold is missed: the words an empty box shows until something is typed in it, the pointer, and the look of the page's `body` itself.

"Sooner" is counted from the edit being made ("File written"), by `gained` in `seen.mjs`. With drawing switched off the page draws an edit about 0.1 s after it is made (0.03 to 0.12 s over 52 changes of a model), so this counts a little less than was gained. It is not counted from "Page changed", the first change to the page's elements after the edit: a change that was drawn whole while it was typed changes nothing on the page when its edit is made, and has no such moment. The summary did count from it at first, and for the run with a model below it came out 0.4 s too high. For seven changes that were already on the page whole, what it took for the page changing was the rig's own picture, a second after the edit: to hide the typing caret the browser's driver sets a style on every text box and takes it off again. Pictures are now taken with the caret left as it is.

A run that was saved can be asked again, with another length for a long wait if one is given:

```bash
node spikes/rig/seen.mjs spikes/rig/out/<the run>/results.json 3
```

To see it work, free:

```bash
node spikes/rig/run.mjs --standin --script spikes/rig/standin-stream.json --say spikes/rig/standin-stream-say.json
```

Four scripted changes: a page with a heading and a card, a list of six under it, the card made three sections, and one written so that a piece of it fails on the page (its first edit draws from data that its second edit only then adds). On 13 December 2026, the same in four runs, with drawing on as it is when nothing is set:

- The first three showed while they were typed. Of the list and of the three sections something could be seen 1.0 to 1.1 s before the edit was made, and half of the change was there 0.2 to 0.4 s before. The first change turns the empty page's one line into a whole page: something of it could be seen 0.35 s before its edit, and half of it only as the edit was made. Until the mode knew that the old line stands where the code never gets to, below the new `return`, this change did not show early at all (`pi-mode/README.md`).
- The fourth was taken back when the page reported the error, 0.11 to 0.14 s after the piece was written, and no piece was written after that one. It was then made whole, with nothing wrong left on the page. Before that the app's own error screen was up for 0.14 to 0.2 s, until the app's server loaded the page afresh. In three of the four runs the edit was made within 0.07 s of that load: the page then loaded a second time, and that change had no green outline. In the fourth the edit came 0.11 s after the load, and got its outline.

The stand-in types at a steady pace, so these times are the wiring's and not a model's. An earlier count here said all four showed early: it took the page's first change of any kind for the change showing, and a list with nothing in it is a change nobody can see.

A whole page written over the empty one, the way a model builds something new, has a script of its own:

```bash
node spikes/rig/run.mjs --standin --script spikes/rig/standin-scratch.json --say spikes/rig/standin-scratch-say.json
```

One change: 86 lines written out with the write tool. A type, a list of six rows and two small components stand above the page's own function, and in it are a row of buttons drawn from a list written out among them, a grid drawn from the list above, an either-or and a section. On 13 December 2026, the same in four runs: 22 to 24 pieces, none that the page failed on, and the page was never loaded afresh. Nothing could be seen for the first 4.0 of the 7.4 s the typing took: what stands above the page's function draws nothing, and its eight or nine pieces came 0.4 s apart, each waiting out a page that had nothing to say. Then the page built from the top down, and half of it was there 1.2 s before the edit was made. With `TALKMAN_STREAM=0` before the command the whole page appears 7.7 s in.

`--with FILE` has pi load another extension beside the mode. The mode now asks the model for no written summary of its reasoning by itself (`pi-mode/quiet.ts`, and `TALKMAN_QUIET=0` asks for it again): the summary was measured to hold an edit back by about a second and deliver it in a burst, while the model reasons the same and costs the same. `spikes/latency/quiet-thinking.ts` is the trial that was measured with, from when the mode did not. A run with a model that is to judge drawing early needs nothing set (it spends money, and needs Jason's say), and the same command after `TALKMAN_STREAM=0 TALKMAN_QUIET=0` is the mode with neither:

```bash
node spikes/rig/run.mjs --model claude-sonnet-5-6
```

### The one run with a model

Made on 13 December 2026 with Jason's say: the first 70 things said in a session of real work (`--say spikes/latency/real-work-test.json --limit 70`), to Sonnet 5.5, with both, which were switches then (`TALKMAN_STREAM=1`, and `--with spikes/latency/quiet-thinking.ts`). It cost $0.57 and took 251 s. 49 of the 70 runs changed a file: 30 by an edit, 18 by writing the file out whole, one by both.

- Nothing went wrong. No piece was taken back, the page had no error and was never loaded afresh, no run ended with a file that does not parse, and no edit failed. Each of the 50 edits and writes left what it would have left without the switch: they are `spikes/stream/recorded/work-drawn.json`, typed again in that folder's test.
- 27 of the 49 changes brought something new that could be seen. Of 16 of those, half was on the page before the edit was made: 0.9 s before it in the middle one, 2.1 s at most, and 0.5 s or more in 11. The whole of it was there before the edit in 12, 0.6 s before in the middle one (worked out from `built`).
- Something on the page looked different before the edit in 22 of the 49: 1.1 s before it in the middle one, 2.7 s at most. This is the weaker measure: in five of the 22 the first thing seen was nothing that the finished change brought.
- The long waits gained most. 11 edits were made 4 s or more after the words. Nine of them brought something new, and of all nine half was on the page before the edit, 0.9 s before it in the middle one; for seven of them in under 4 s.
- It was the changes that began by writing the file out whole that gained: of those 19, half showed early in 13. Of the 30 made by an edit alone, in 3. An edit alone was made 0.65 s after its typing began, in the middle one, and nothing of any change was on the page sooner than 0.5 s after its typing began (the first piece is written 0.3 s after at the soonest, and the page takes 0.1 s to draw it). This page was small and begun empty. On a page of 240 lines the same model wrote no file whole in 24 recorded changes (`large-text` and `large-quiet` in `spikes/stream`), so less is to be expected there.
- What is on the page meanwhile is not always a part of the finished change. At the first sight of one change a label stood beside the box it was to end up above, and the rest then built up over 2 s. In another, eight labels stood over the one old box for 0.6 s before each had a box of its own. The pictures (`NN-building.png` beside `NN-done.png`) show it.
- For seven changes the last piece drawn was already the whole change. Making the edit then changed nothing on the page, and the green outline, which waits 0.7 s for the page to change before it looks anyway, came that much after the edit.
- None of the 19 changes that began by writing the file whole had an outline while it was typed. That is so without the switch too (none of 15 in an earlier run): the outline is found from the text an edit replaces.

The same 70 were said once before without either switch: 52 changes, the edit in the middle made 2.9 s after the words, against 2.2 s here. That is not a measure of the switches. The 47 changes both runs made for the same words were made 0.6 s sooner here, in the middle one, but the model's first output of any kind also came 0.4 s sooner, and leaving out the summary was measured not to move that (0.67 s with it, 0.66 s without, on another page). So 0.4 s of the 0.6 s came from neither switch. What drawing early gained is counted inside the one run, as above.

## What it does not cover

- Hearing. There is no microphone, so the 1.2 to 1.7 s Chrome takes to settle on the words is not in these times.
- The terminal. pi runs in its RPC mode, so nothing of its terminal UI is drawn.
- With `--pace step`, nothing is said while pi is working, so joining and take-back are not exercised.

The app is worked on in place (pi must be in the app's own folder, as it is live) and put back as it was at the end. The app's port (3400) and the page channel's (3418) must be free, so one rig runs at a time on a machine.
