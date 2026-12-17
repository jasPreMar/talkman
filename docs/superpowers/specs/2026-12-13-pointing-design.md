# Pointing: design (SYM-13, SYM-15)

Point at something on the page and say what to do with it. Jason approved this on 2026-12-13; it follows the spike SYM-14.

## What the spike found (SYM-14)

- terminal-browser's ctrl+g is react-grab 0.2.0. It works only in terminal-browser.
- On a Next 16 page drawn in the browser, react-grab placed 4 of 12 elements in the right file and line after an edit the server swapped in, and 12 of 12 only after a reload. Talkman's own finder placed 12 of 12, 12 of 13 and 12 of 12.
- LocatorJS and click-to-react-component need what React 19 no longer keeps, or a change to the app's build.

So pointing is built on the mode's own layer on the page, and nothing is adopted whole. From react-grab come ideas only: which element counts as under the pointer, and the one line that tells a model of an element.

## The principle it has to keep

Any browser, any app, any harness. The mode is a sidecar and a set of harness settings. So the switch and what is pointed at live in the channel, which is plain HTTP on this machine, and pi is one of the things that use it.

## The line finder first

A line told to a model has to be right, or the edit is made in the wrong place. Two faults were fixed before pointing was built, with a test on a real development server that asks about every element after every edit (`spikes/lines`):

- React keeps for an element the place it was first drawn from, and does not renew it when the element stays on the page through an edit. The place is now taken from what the element's parent was last given to draw.
- The development server can only answer for the build it now has, and the browser may still be running an older one. Where the component's own code is on the page, the file and line are read from it, with no server asked.

## Hover and hold (SYM-13)

First built as a switch flipped with a key. Jason tried it the same day and asked for a key that is held instead, and then for the keys to be his to set.

- Pointing is on while a key is held on the page: the left Option key until others are recorded. What is under the pointer has a box, tints for padding and margin, and a label: what it is, its component, its size. No file or line is shown.
- When the key is let go, pointing is over and nothing stays pointed at. (It first stayed on what was under the pointer; Jason found that stuck, and asked for this.) The key with another key is not pointing.
- While pointing, a click locks what is under the pointer and a click on it again lets it go, so several things can be locked. Each has a box that stays. Escape lets go of them all, and so does letting the key go.
- Everything typed or said while pointing is told every locked thing and what the pointer is over. Since spoken words reach pi a moment after they are said, what was pointed at is still told for 1.5 s after the key is let go. That is not Jason's ask but follows from it; one constant sets it.
- `/point` opens a recorder on the page: press a key or several together, see it listed, add more, save. The keys are pressed on the page because a terminal is not told of a key such as Option by itself. They are kept in `~/.talkman/settings.json`, not in the browser.
- The switch itself, `pointing`, is the channel's, and the key uses it. `POST /point`, and `/point on` in pi, flip it without a key, for any other harness: it is then as if the key were held.
- It is drawn in the same layer as the edit outline and the badge: blue for pointed at, amber for being edited, green for changed.

## What is pointed at goes with what is said (SYM-15)

- The page says a list of small records each time what is pointed at changes, one for each thing: `tag`, `text`, `component`, `file`, `line`, `nth` and `of` for one of several drawn from the same line, `box`, and `hover` when it was not locked with a click. The record says nothing of the web.
- The channel keeps it and gives it at `GET /pointed`, with the line a model is told.
- pi puts that line ahead of what is next typed or said, through its `input` hook, so it is there at the start of a run and for words that join one.

## Chosen without being asked, and easy to change

- While the key is still held, what the pointer rests on is told to the model as "Under the pointer". One constant stops that.
- Padding and margin tints show on what the pointer is over, and not on what is locked. One constant turns them off.
- Tried in Chromium only.

## Not in this

Measuring between two elements, tools for the agent to highlight or measure, pointing inside frames, and anything for apps not drawn by React beyond the box and label.
