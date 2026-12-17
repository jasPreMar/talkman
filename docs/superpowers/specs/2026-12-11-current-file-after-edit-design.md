# Show the model the file after each edit, so it need not look again

A short design for Jason to approve. Nothing here is built yet.

## Why

The wait for a change is almost all the model's own time. Measured stage by stage on the runs of 2026-12-11, for words said to an idle Talkman: the browser takes about 0.7 seconds to decide the speaker has paused, the model takes about 3 seconds to write the edit, and everything in between takes nothing measurable.

So the model's time is what there is to shorten, without changing the model. Where it went in each five-minute Sonnet run:

| What the model was doing | Replies | Seconds |
|---|---|---|
| Writing edits | 24 to 30 | 94 to 108 |
| Looking at files before editing | 8 to 9 | 20 to 31 |
| Answering in words, or with nothing | 4 to 7 | 6 to 13 |

**Looking is the part that can go.** After the first look of a session, the model went back 4 or 5 times a run to read again a file it had already read and edited. Each time that added a whole reply of 1.5 to 10 seconds before the edit, and those are the slow changes: a look and then an edit.

**Why it looks again.** pi's edit tool tells the model only "Successfully replaced 1 block". The model never sees the file after its own edits. To make its next edit it must type the exact text now in the file, and after several edits it is no longer sure what that is. So it reads again.

## What I got wrong about "leaner edits"

I said a leaner way of editing, without retyping the old text, would save about half a second an edit. Measured, it is less:

| | Old text typed, per typical edit | Over a five-minute run |
|---|---|---|
| Haiku | 0.1 s | 4 s |
| Sonnet | 0.2 to 0.3 s | 13 to 15 s |
| Opus | 0.6 s | 28 s |

That is a new tool for the model to learn, for a gain smaller than the spread between two runs on Sonnet. It also depends on the model having a current picture of the file, which is this design. So it comes second, if at all.

## The change

In Talkman's mode, when an edit has been made, what the model gets back is pi's own line and then **the file as it now is**. When the file is long, it gets the part around the change, with a line saying which lines those are.

When an edit could not be made, the model gets pi's own message and the file as it is, so it can put the edit right without reading first.

Nothing else changes: the edit tool is pi's own, taking the same things; the run still ends at its edits; the designer sees nothing different.

## What the designer should notice

- Fewer of the slow changes, where the model looked first and then edited.
- No change to a typical edit.

## How it is judged

Jason reruns the five-minute card test on Sonnet. Against the two baseline runs:

- Looks at a file already seen: 4 to 5 a run now. This should fall to 1 or none.
- The slow end of the wait: 9.7 to 10.3 seconds now. This should fall.
- Failed edits and build errors must not rise.

If the model still reads again as often, the change has not worked and comes out.

## What it costs

- Nothing is thrown away and nothing waits.
- The model reads more: one copy of the file for each edit, about thirty in five minutes. That is more to pay for, not more to wait for. In these runs the time a reply took did not grow as the conversation grew.

## Approaches considered

- **A. Show the file after each edit.** Chosen: it removes whole replies, changes nothing the model has to learn, and is small.
- **B. Edit by line number, typing no old text.** Smaller gain than I first said, a new tool, and it needs A first.
- **C. Tell the model in the rules not to read again.** The rules already said so, and it read again four or five times a run all the same. It reads again because it is unsure of the text.
- **D. Read the file for the model before every reply.** The same information, but it changes the start of every request, which makes the model read the whole conversation afresh each time.

## Not included

- No line numbers in what is shown. Numbers are for editing by line, which is not built here, and a model may copy them into the text it is replacing.
- No change for whole-file writes: the model has just written the whole file.
- Nothing about the first look of a session (finding the files, then reading one).

## Tests, written first

With the stand-in model, in the mode's own tests:

- After an edit in the mode, what the model is next shown holds the file's current text.
- After an edit that could not be made, it holds pi's message and the file's current text.
- For a long file, it holds the part around the change and says which lines, and not the rest.
- With the mode off, what the model is shown is pi's own, unchanged.
- The run still ends at its edit.

## My calls, for Jason to check

- How long a file is "long", and how much is shown around the change. I would start at 300 lines, and 40 lines either side.
- This goes in Talkman's mode (`pi-mode/`), not the voice trial, because it is about editing and not about speech. It names no project and no kind of file.

## As built (2026-12-11)

- In `pi-mode/shown.ts` and the edit tool's wrapper in `pi-mode/extension.ts`. 109 tests pass in the mode, 16 in the voice trial. Tried only with the stand-in model.
- One addition to what was approved: the role now says so. "After an edit you are shown the file as it now is, or the part of a long file around the change. That is the text your next edit must match: work from it, and do not read the file again for it." The older line that allowed a reread after a failed edit no longer allows it, since a failed edit now shows the file too.
- A file of few lines but more than 60,000 characters is not shown, so one very long line cannot flood the conversation.

## What the first test showed (2026-12-11, one run on Sonnet, take-back off)

Saved in `spikes/voice-in/runs/6-sonnet-file-after-edit/`. Every one of the 24 edits showed the file.

| | Baseline (two runs) | This run |
|---|---|---|
| Rereads of a file already seen | 4 to 5 | 0 |
| Model time spent looking | 20 to 24 s | 10 s (6 s of it the mistaken undo at the end) |
| Typical wait, last word to change | 4.8 s | 4.8 s |
| Slow end of the wait | 9.7 to 10.3 s | 6.9 s |
| Failed edits | 0 | 1, put right in the next reply without a read |
| What the model read, in tokens | 510,000 | 935,000 |
| Cost | $0.24 | $0.33 |

It is one run, so the slow end is a sign and not yet a fact; no rereads in 24 edits is clear. Still open, and not from this change: one edit took 17.5 s (four labels with lines), the model answered five things with nothing, two of them his description of four icons, and it took "pretty close" for an undo, then put the change back.
