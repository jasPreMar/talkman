# Pointing: design (SYM-13, SYM-15)

Point at something on the page and say what to do with it. Jason approved this on 2026-12-13; it follows the spike SYM-14.

## What the spike found (SYM-14)

- terminal-browser's ctrl+g is react-grab 0.2.0. It works only in terminal-browser.
- On a Next 16 page drawn in the browser, react-grab placed 4 of 12 elements in the right file and line after an edit the server swapped in, and 12 of 12 only after a reload. Pablo's own finder placed 12 of 12, 12 of 13 and 12 of 12.
- LocatorJS and click-to-react-component need what React 19 no longer keeps, or a change to the app's build.

So pointing is built on the mode's own layer on the page, and nothing is adopted whole. From react-grab come ideas only: which element counts as under the pointer, and the one line that tells a model of an element.

## The principle it has to keep

Any browser, any app, any harness. The mode is a sidecar and a set of harness settings. So the switch and what is pointed at live in the channel, which is plain HTTP on this machine, and pi is one of the things that use it.

## The line finder first

A line told to a model has to be right, or the edit is made in the wrong place. Two faults were fixed before pointing was built, with a test on a real development server that asks about every element after every edit (`spikes/lines`):

- React keeps for an element the place it was first drawn from, and does not renew it when the element stays on the page through an edit. The place is now taken from what the element's parent was last given to draw.
- The development server can only answer for the build it now has, and the browser may still be running an older one. Where the component's own code is on the page, the file and line are read from it, with no server asked.

## Hover and hold (SYM-13)

- One switch, `pointing`, kept by the channel and told to every page. `/point` in pi, Alt+P on the page, and `POST /point` all flip the same one.
- With it on, what is under the pointer has a box, tints for padding and margin, and a label: what it is, its component, its size. No file or line is shown.
- A click holds; it does not reach the app. Escape lets go. Up and down arrows move to what the held element lies in, and back.
- It is drawn in the same layer as the edit outline and the badge: blue for pointed at, amber for being edited, green for changed.

## What is pointed at goes with what is said (SYM-15)

- The page says a small record each time what is pointed at changes: `tag`, `text`, `component`, `file`, `line`, `nth` and `of` for one of several drawn from the same line, `box`, and `hover` when it was not chosen with a click. The record says nothing of the web.
- The channel keeps it and gives it at `GET /pointed`, with the line a model is told.
- pi puts that line ahead of what is next typed or said, through its `input` hook, so it is there at the start of a run and for words that join one.

## Chosen without being asked, and easy to change

- The key is Alt+P.
- Resting the pointer counts as pointing, told to the model as "Under the pointer" so it can weigh it. One constant makes it a click only.
- Padding and margin tints are on from the start. One constant turns them off.
- Tried in Chromium only.

## Not in this

Measuring between two elements, tools for the agent to highlight or measure, pointing inside frames, and anything for apps not drawn by React beyond the box and label.
