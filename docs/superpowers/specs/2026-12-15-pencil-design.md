# The pencil: design

The third tool in the toolbar's switch. The designer draws notes on the app, a circle or an arrow, and sends them. pi gets a picture of the page with the ink on it, and everything drawn over, told as if it had been inspected. It follows `2026-12-15-toolbar-tools-design.md`, which drew the switch.

## Why

Some things are quicker to draw than to say: "this, moved over there", "these three", "not this one". Inspecting picks whole elements one at a time. A drawn note can pick several at once, and can point from one to another.

## Goals

- Draw, press Enter, and pi is working. Nothing else to do.
- pi knows what was drawn over as surely as if each thing had been inspected: what it is, its words, and where it is written.
- It works in any app and any browser the layer works in, with nothing to allow and nothing to install.
- Fast. The trial took the picture in about 0.2 seconds on a page of 2,100 elements, and worked out what was drawn over in 0.03.

## Not in this part

- Typing words onto the page. A note is ink only.
- Rubbing out one mark. Escape clears all of them.
- Ink that stays with the page when it scrolls. A mark is fixed to the window, and scrolling with ink up is held still.
- Colours and widths to choose from.

## What would make it a failure

- pi told a thing was drawn over that was not, or the panel saying a picture went that did not.
- A prompt from the browser to allow something.
- A wait the designer can feel between Enter and the light turning to working.
- Ink left on the page after it was sent, or lost before it was.

## What the trial found

Three throwaway trials, none kept in the repository.

- **The picture reaches a model through pi.** An extension that calls `pi.sendUserMessage` with words and an image part: the service was sent the picture. When the model in use is not listed as taking pictures, pi sends "(image omitted: model does not support images)" in its place, by itself.
- **The page can draw itself.** The document as it stands, with the page's own style sheets beside it, is put in an SVG and drawn onto a canvas. 0.2 seconds, and a picture of about 220 KB at 1024 by 768. Writing every element's worked-out style onto a copy instead gave the same picture in 0.85 seconds from 23 MB of text. The first is the one to build.
- **What is drawn over can be worked out from the stroke.** A stroke that ends near where it began is a ring: the things inside it are those at least seven tenths within it, each taken at its outermost such ancestor, so a ring round a card gives the card and not its heading. Any other stroke is a line: the things under its two ends, and anything a quarter of it or more lies over. A ring round one card gave the card; round a button, the button; an arrow from a heading to a card gave both. A line under a heading gave only the page behind it, so the page itself is never counted.

## Approaches

**Taking the picture.**

1. **The page draws itself. Picked.** No prompt, any browser, quick. It is not a photograph: pictures from another site that do not allow copying, some fonts, and what is inside a frame from another site may be drawn plain or left blank. The ink and where things lie are always right, and those are what the picture is for. What each thing is and says comes from the records beside it.
2. **The browser's screen sharing.** Exact, but the browser asks each time the page loads, shows a sharing bar, and in Safari and Firefox asks which window.
3. **The machine takes it** (`screencapture`, a second browser). Exact, but different on every system, and it has to find the right window.

**Getting it to pi.**

1. **A new call on the channel, and `pi.sendUserMessage` with the picture. Picked.** It is pi's own way to send a picture, so pi does the right thing for each model.
2. **Save the picture to a file and tell the model to read it.** One more step for the model, and a file left behind.

**What the drawing asks.** A drawing alone has no words.

1. **Send is the instruction. Picked.** The message is the picture, the line "Notes are drawn on the page in pink. Do what they ask.", and what was drawn over. What is said aloud goes as it does today, by itself. Say it, then send, or send, then say it: pi has both either way.
2. **Ink waits for the next thing said and goes with it.** Fewer steps when speaking, but the Send button would mean nothing, and typing in the terminal would have to fetch a picture from the page first.

## How it behaves

**The tool.** Pencil joins the switch, third, with Option P. What a page is told gains `pencil: true`, and `POST /tool` takes `"pencil"`. Pointing is off while it is on. The toolbar stays shown while Pencil is the tool. The held key still slides to Inspect and back.

**Drawing.** With Pencil on, the pointer is a crosshair and a drag anywhere on the app draws a stroke, 3 pixels wide, pink (`#ec4899`), with round ends. The app beneath does not get the press. A stroke shorter than 4 pixels is not kept. Marks stay through anything said, through pi working, and through switching tool and back. They go when sent, when Escape is pressed with the pencil on, and when the page is reloaded.

**Send.** While there is ink, one button sits at the bottom middle where the toolbar is: "Send" and a return-key icon, in the ink's pink. The toolbar and the status panel move up to make room. Enter, or a click, sends. Enter is taken only while there is ink and the pencil is on, and not while typing in a field.

**What is sent.** The page takes the picture of what the window shows, with the ink on it and Talkman's own toolbar left out, no more than 1568 pixels on its longer side, as a JPEG. It works out what each stroke was drawn over, at most 12 things in all, with the same record inspecting makes. It posts both to `POST /draw`, which takes up to 4 MB.

pi is sent, as one message:

```
Notes are drawn on the page in pink. Do what they ask.
Drawn around: <the same line inspecting gives>
Drawn on: <the same line inspecting gives>
```

and the picture. If pi is working, it is given as the next thing to do. The panel says "Sent a drawing." and each "Drawn around" and "Drawn on" line.

**After sending.** The ink fades over half a second once the channel has taken it, and the Send button goes. The tool stays Pencil.

**When it cannot.**

- The picture cannot be made: the records and the line still go, the first line reads "Notes were drawn on the page.", and the panel says "The picture could not be taken. pi was told what was drawn over."
- The model in use is not listed as taking pictures: the same, and the panel says "This model takes no pictures. pi was told what was drawn over."
- The channel does not answer: the ink stays, and the Send button shakes once.

## My calls, to check

- The ink is pink, `#ec4899`: not the blue of inspecting, the orange of measuring or the red of End.
- Send is the instruction, and speech goes by itself (above).
- The picture is the window as shown, not the whole page.
- Marks do not move with the page, so the page is held from scrolling while there is ink.
- Getting ready (reading the style sheets, and the fonts and pictures the page uses) starts when the pencil is picked up, so that sending is quick.

## How it is tested

Tests first, with the stand-in, in this order: the channel (`pencil`, `/tool`, `/draw` and its limits); the layer in a headless browser (the switch and Option P, a stroke drawn and kept, Send shown and the toolbar moved, Enter and click, Escape, ink gone after sending, what a ring and a line are drawn over, a picture that is a picture with pink in it where the stroke was); through pi (the service is sent the words, the lines and a picture; a model that takes none is sent the words and lines; the panel's lines).

Not checked by tests: Safari and Firefox, and how well a real model reads the ink. A real model is not asked without Jason's say.

## Changed while building

- A line is not drawn on what one of the things it found lies in: an arrow from a heading to a button crossed the section both are in for more than a quarter of its way, and that is not what the arrow is about.
- With no picture and nothing drawn over, nothing is sent, and the panel says so.
- Only the wheel is held while there is ink. The keyboard can still scroll the page from under it.
- The Send button shows only while the pencil is on. With another tool the ink still shows, and waits.
