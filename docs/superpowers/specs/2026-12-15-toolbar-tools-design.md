# The toolbar's tools, a status panel and a model picker: design

The toolbar on the page gets three tools in one switch, shortcuts, a small terminal that says what pi has been doing, and a way to pick the model. It follows Jason's mock-up in `spikes/blank-app/app/toolbar.tsx`. The pencil is drawn in the switch here, and has a design of its own after a trial.

## Why

- Pointing is one switch today. Jason wants to click around his prototype as usual, inspect, or draw, and see at a glance which it is.
- When Talkman seems stuck there is nothing on the page that says why. "It gives me a preview into what's going on with Talkman, so I can kind of debug if it's not working."
- Picking a model means leaving the page and typing in the terminal.

## Goals

- One tool is on at a time, and the toolbar always shows which.
- Everything on the toolbar can be reached with a key.
- The panel says what was asked and what pi did, soon enough to tell working from stuck.
- A model is picked with one click.

## Not in this part

- The pencil's drawing and sending. Its own design follows a trial.
- The "Looking at" and Save parts of the mock-up (`context`), which the mock-up leaves switched off.
- Changing how a page finds its pi. Another branch is doing that.

## What would make it a failure

- The toolbar or panel saying something pi has not said: a tool shown on that is off, a change claimed that the files do not show, the model's own words shown as fact.
- A shortcut that takes a key the designer's prototype needs, with no way round.
- Anything in the harness behaving differently by which model is picked.

## Approaches

**The tool.** One place has to say which tool is on.

1. **The channel keeps it, beside the pointing switch. Picked.** What a page is told gains `tool`. Every page, pi's footer and any other program see the same tool, as they do pointing today. `POST /point` goes on working: on is Inspect, off is Point.
2. **Each page keeps its own.** Less to build, but two pages could show different tools, and pi would not know the pencil is on.

**The panel's lines.** They have to reach the page.

1. **A list of lines the channel keeps, sent one at a time. Picked.** A page that joins late is sent what it missed. The state stays small.
2. **Put the lines in the state.** The whole list would be sent again with every piece of every change.
3. **The page works the lines out from the state.** It cannot: the state says nothing of what was asked.

**The models to pick from.** The mode's code may name no model.

1. **The three tiers in `route/tiers.json`. Picked.** That file is already the one place a model is named. The picker lists who plays `standard`, `deep` and `fast`, in that order. Each may have a `label` there: Sonnet, Opus, Haiku.
2. **Every model pi knows.** A long list, and not what was asked for.

## What Jason sees

**The switch.** Point, Inspect, Pencil, side by side on one grey track, with a blue pill behind the one that is on. The pill slides when the tool changes.

- **Point**: nothing of Talkman is over the page. Clicks are the prototype's.
- **Inspect**: what pointing is today, with nothing held. What is under the pointer has its box, label and measures. A click keeps it, and several can be kept. They stay kept until Escape, or until another tool is chosen.
- **Pencil**: in the switch once the pencil is built.

**Holding the key.** Holding left Option (or whatever `/point` recorded) slides to Inspect and, when let go, back to the tool before. What was kept with clicks meanwhile is let go, as today. If Inspect is already on, holding the key changes nothing and neither does letting it go.

**Shortcuts.** Always Option with a letter, by the key's place on the keyboard. `/point` still sets only the key that is held.

| Keys | Does |
| --- | --- |
| Option V | Point |
| Option I | Inspect |
| Option P | Pencil |
| Option M | Microphone on and off |
| Option C | Hear the computer, on and off |
| Option L | Open and close the status panel |
| Option Escape | End Talkman. While the key is held and something is kept, Escape lets go of that first. (Found while building: with Option as the key held, the two meet.) |
| Command Z, Shift Command Z | Undo, redo. Not while typing in a field of the prototype, where they stay the field's own. Control off a Mac. |

Each tool has a tip above it with its name and its keys. A shortcut for something this pi does not have (no hearing) does nothing.

**When the toolbar shows.** As now, while the pointer is near the bottom. Also while the panel is open, and for a moment (1.5 s) after a key changes the tool, so the pill is seen to slide.

**The light** is a button. A click, or Option L, opens the panel over the toolbar, as wide as the toolbar. Its tip says what it says today, with the keys.

**The panel.** A dark terminal with a header (the light, "pi · talkman", a close button), lines, and a footer with the model picker. It keeps the last 200 lines and scrolls, staying at the newest. Open or closed is the page's own, kept through a reload.

```
● pi · talkman                                  ×
> make the heading bigger
  Pointed at: <h1> "Welcome" in Page
  Editing app/page.tsx
✓ Changed app/page.tsx.
> and blue
  Working… 4s
                        Sonnet | Opus | Haiku
```

## What the panel says, and what it does not

Each line is something pi did or was given, said when it happened:

| Line | From |
| --- | --- |
| `> words` | What was asked, typed or heard, as pi was given it. |
| `Pointed at: …` | The lines put ahead of it for the model. |
| `Reading …`, `Searching`, `Editing …`, `Writing …` | A tool of the model's began. |
| `✓ Changed …`, `Nothing changed.`, `Took back …` | The outcome line, worked out from the files. Green when a change was made, amber when not. |
| Notices | Whatever the mode tells the terminal: a port taken, an edit that could not be made, a file put back. |
| `Listening`, `Not listening`, `Hearing the computer` | The hearing switched. |
| `Page joined: host`, `The page failed: …` | A page said hello, or failed while a change was drawn. |
| `Model: name` | The model changed. |
| `The model said: …` | Words the model wrote, cut short, dim, and marked as the model's. |
| `The model could not be asked: …` | The model's service failed, with its reason. |
| `Working… 4s` | Only while pi says it is working: the seconds since it began, counted on the page. |

It never says a change is on screen: pi does not know that. A line that a tool began does not say it finished. The model's words are shown only as the model's.

## The model picker

- Three choices in the panel's footer, the one in use filled. A click asks pi; the filled one moves when pi says the model changed.
- **A fresh Talkman session starts on the `standard` tier's model** (Sonnet), unless `--model`, `--provider` or `--models` was given. A session carried on with `--continue` keeps its model. pi's own default outside Talkman is not touched.
- A pick lasts for the session. It is pi's own `setModel`, so pi records it.
- A model other than the three (`--model talkman/auto`) is shown as a fourth, filled, by its own name.
- Asked while pi is working, the pick is refused and the panel says so. A model pi is not signed in to is not offered at all. (As first written it was offered and said so when picked; leaving it out is plainer, and found while building.)
- Only the model is changed. How hard it thinks is left as pi has it.

## What pages are told

- The tool is told by what is already there: `pointing` is Inspect, and neither is Point. The pencil will add `drawing`. (As first written this was a new `tool` in the state; it was dropped while building, since `pointing` already says it and every page and program that reads it goes on working.) State gains `model?: { now, choices: [{ id, label }] }`.
- `POST /tool` with `{"tool": "point" | "inspect" | "pencil"}` switches it. `POST /point` is as before.
- A page asks for a model with `POST /say` and `{ "type": "model", "id": "…" }`.
- The lines come on the same stream as events named `log`: `{ n, at, kind, text }`, with `ok` on an outcome. A page that joins is sent those kept.

## Tests, first

- The channel: the tool switches and tells; `/point` and `/tool` agree; lines are kept, capped, and sent to a page that joins late.
- The page layer, in a browser: the pill is on the tool pi says; a click and each shortcut ask for the right thing; holding the key goes to Inspect and back, and does nothing with Inspect on; Command Z is left alone in a field; the panel opens, closes, shows its lines and counts while working; the picker shows and asks; the toolbar shows when it should.
- Through pi with the stand-in: asking, an edit and its outcome appear as lines in order; a fresh start is on the standard tier and `--model` is left alone; a pick changes the model the next ask goes to; a pick while working is refused.

## My calls, not Jason's

- The panel also shows the model's own words and the tools it began, marked as such. They are the most use when nothing changes.
- Inspect chosen in the switch keeps what is clicked until Escape or another tool. Held with the key, letting go lets them go, as today.
- Open or closed is each page's own, not pi's.
- Labels for the three models live in `route/tiers.json`.
- What the hearing itself warns of (no microphone leave, no model built) is not in the panel: that needs a change to `voice/`, which another branch is working in.
- Option with a letter is taken from the prototype while Talkman is on, so the letters Option types on a Mac (√, π) cannot be typed into it then.
