# Measuring a test run

These scripts measure the standard voice test from pi's own record of the session. They were written while the test runs were being made, and are kept so that the next run is measured the same way. They are rough and are not tested.

pi keeps each session as a file in `~/.pi/agent/sessions/`. The blank app's sessions are in the folder `--Users-jason.marsh-code-talkman-spikes-blank-app--`. Each saved run's `session.txt` names its file. The files are only on the computer that ran the test.

## One run

```bash
node spikes/voice-in/measure/run.cjs <session file> --quiet
```

It counts five minutes from the first words heard. Without `--quiet` it also prints a line for each message the model got, with what was said and what happened.

What goes in the results table:

| Table | Script | Meaning |
|---|---|---|
| Said | `messages` | Messages the model got. Pieces of speech joined into one message count once. |
| Changes | `changes` | Messages that ended in a change to the files. |
| Typical wait | `wholeMedian` | The median time, in seconds, from the last word of a message to its change. |
| Slow end | `wholeSlow` | The wait that nine changes in ten came in under. |
| Cost | `cost` | The whole session, in dollars. |

Also useful: `model` (check it is the one meant), `failedEdits`, `undoTool` and `undoThenRedo` (mistaken undos show here), `repliesInWords` and `silent` (things said that got no change), and `takenBack`.

## All runs

```bash
node spikes/voice-in/measure/all-runs.cjs ~/.pi/agent/sessions/--Users-jason.marsh-code-talkman-spikes-blank-app-- spikes/voice-in/runs
```

This rewrites `runs/all-runs.html`. It counts the rereads for each run (a reply that reads a file the model had already read or edited) from the session files. Everything else for each run is written in the list at the top of the script: the numbers from `run.cjs`, a rank and a reason. The rank and reason are a reading of the card against what was said, not a measurement. Add a new run to that list.

## Cutting a picture to the card

```bash
python3 spikes/voice-in/measure/card-box.py spikes/voice-in/runs/*/page.png
```

It prints the box around everything that is not background in each picture, skipping the 200 pixels at the left, where a small badge sits. Put the box in the run's `box` in `all-runs.cjs`.

Each `page.png` is a screenshot of the blank app at port 3400, 1280 pixels wide, taken with Chrome without a window, for example:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --screenshot=page.png --window-size=1280,1700 http://localhost:3400
```
