# The recorded edits, typed again

A free test of the part of the mode that draws a change while the model types it (`pi-mode/stream`, on with the mode unless `TALKMAN_STREAM=0` is set). Every edit and write a real model made in nine saved runs of the rig is given to it again, a piece at a time, as pi would give it. No model is asked.

```bash
(cd spikes/blank-app && pnpm install --frozen-lockfile)   # once: what is drawn early is checked with the app's TypeScript
cd spikes/stream && node --test
```

It takes about 17 seconds. Without the empty app's packages the recorded edits are skipped, and say so.

## What each edit is held to

Each of the 287 is typed twice: at the pace the run recorded, and seven letters at a time so that every stage of the typing is tried. Both times:

- The tool that runs at the end is given the file as it truly was, whatever was drawn early.
- Whatever was written early is code that parses, and was in the file whole when it was said to be.
- When the tool has run and the reply is over, the file is exactly what the tool left. No other file has changed, and nothing is left beside. For a call that failed, the file is as it was, at once.

And over all of them, at least 4 in 10 are drawn before they are whole. Today it is 140 of 287 at the recorded pace and 147 of 287 a few letters at a time. That number is there to notice the drawing stop, since a module that drew nothing would pass everything else.

Ten ways of breaking `pi-mode/stream` on purpose were tried against this test when it had its first eight recordings, and each made it fail: the tool given the file as drawn, nothing taken back, nothing drawn, the check letting everything through, a write to another file, the tool's write forgotten, the file beside left lying, a failed call not taken back, the wrong truth told with a write, and a wait between tries so long that little is drawn.

## The recordings

All are of Claude Sonnet 5.5, one thing said at a time, on 13 December 2026 (by the clock of the recordings, which is UTC).

| Recording | What was said | Edit tool | Edits |
| --- | --- | --- | --- |
| `cards-text` | the rig's card test, from the empty page | pi's own, by text | 32 |
| `cards-lines` | the same | the mode's, by line | 31 |
| `work-text` | 70 things from one working session, from the empty page | by text | 54 |
| `work-lines` | the same | by line | 44 |
| `later-text` | the later 34 things of that session, from the page as it then stood | by text | 24 |
| `later-lines` | the same | by line | 28 |
| `large-text` | 30 things said to a page of 240 lines | by text | 14 |
| `large-quiet` | the same, with the model's reasoning not sent as a summary | by text | 10 |
| `work-drawn` | the 70 things of `work-text` again, each change drawn while it was typed and the reasoning not sent as a summary, both of them switches then | by text | 50 |

`work-drawn` is the one run made with a model while changes were drawn early (`spikes/rig/README.md`, "The one run with a model"). That its 50 edits pass here says that what the tool left in that run, with pieces of each change written to the file before it, is what the calls leave when they are made on their own.

Three of the calls failed when they were made (`cards-lines` r01, `work-text` r65, `later-lines` r22b), and are typed again as calls that fail. In `later-lines` the model's own edits by line left the page not parsing from r08b to r18. That is what the tool left, so it is what the test expects, and while the file does not parse nothing is drawn early.

`recorded/<name>.json` holds, for each edit: the call, the time between each update of its typing and the next, a short mark of the file as the tool left it, and the text of any file that is not as the edits before left it (how a file began, or what an undo put back). The top of `record.mjs` says it field by field.

## Adding a recording

Run the rig with a real model (that costs money and needs Jason's say), then:

```bash
node spikes/stream/record.mjs spikes/rig/out/<the run> <name> "<what the run was, in a line>"
```

It keeps an edit only when the call can be made again from the record and gives what the mode itself recorded the run left, and says what it left out. It then reads its own file back and makes every edit again, as the test will.

## What is here

- `recorded/` the nine recordings, 308 KB.
- `record.mjs` makes a recording from a saved run of the rig.
- `made.mjs` what a recorded call leaves in its file, and the short mark of a text.
- `partial.mjs` what a call's arguments hold while only the start of their text has arrived, read as pi reads it.
- `test/` the test of the recorded edits, and of the two helpers.

## What it does not show

- That the page draws. Nothing here runs a browser or the app. The rig does, with the stand-in: `node spikes/rig/run.mjs --standin --script spikes/rig/standin-stream.json --say spikes/rig/standin-stream-say.json`.
- pi's own tool. The file the tool leaves is made here from the record. pi's edit and write tools themselves run in `pi-mode/test/stream-mode.test.mjs`.
- What each update held. A run keeps when each update of a call's typing came, not what it held, so the call's text is spread evenly over them.
- An old text that differs a little from the file. pi's edit finds such a text; `made.mjs` does not, and `record.mjs` would leave such a call out. None of these 287 needed it.

`partial.mjs` was checked against the reader in pi 1.10.0 (`parseStreamingJson`): every start of every call in the first eight recordings (149,703 texts) and of 4,000 made-up sets of arguments (186,516 texts) is read the same by both. pi takes the blanks off the end of what has arrived before reading it, so spaces at the end of a text being typed come with the next letter; the helper does the same.
