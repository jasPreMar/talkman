# Talkman MVP design

Date: 2026-11-29. Status: awaiting approval.

## Intent

Talkman is a design tool that keeps the designer in flow. The MVP has one goal, set by Jason: using it should feel like Talkman Stanley's video "Designing a composer" (https://youtu.be/8q0pwh98qmU). A designer thinks out loud about one component and the component changes as they speak. Everything beyond that is later work.

## What the video actually demands

Taken from the video's transcript and chapters:

1. **One component, centered on an empty page.** Nothing else is on screen.
2. **A monologue, not a conversation.** He never waits for a reply and nothing talks back.
3. **Options are auditioned.** "Send, submit, create, talk?" Each option appears as he names it, then he settles on one.
4. **Flip-flopping.** "14, 15, 14, 15... or 16." Going back to an option already seen is instant.
5. **Changes land mid-sentence.** He does not pause and wait for the tool.
6. **Changes range from tiny to structural.** Copy, icon, font, size, radius and shadow, then a second row, a popover menu, submenus, hover and click behavior, states, and animation.
7. **Reversal is constant.** "Remove. Delete. Bye. Or not." "Back to a single story."
8. **The closing replay.** On "how it started" the component drops back to the bare box. On "where it got" it runs forward through every state of the session in about five seconds and lands on the final design. The component changes in place the whole way: same spot, same object, no reload or flash. Jason called this out as an important part of the experience.
9. **His words sit on the canvas.** The phrase he is saying appears above the component in a quiet italic, with the current phrase dark and the rest dimmed.

## Goals

- Speak, and a small change is visible within about a second of the words. Larger structural changes take a few seconds and stream in step by step.
- Naming several options shows each one in turn. Returning to any earlier option or state is instant, with no code generation.
- The designer never sees a broken preview.
- Every state is saved automatically, and a scrubber plays the session back and forth like a video.
- Typed input works as well as voice. Spoken replies are off by default and can be turned on.

- **It is general, not fitted to the composer.** The composer video is the test, not the target. The same tool must design a single button, a component, a whole landing page, a dashboard, or an interactive single-page app, and a design must be able to start small and grow large. Nothing in the prompts, starter, canvas layout or edit format may assume a composer or a small centered component.

## Non-goals for the MVP

Connecting a repo, multiple files or pages, point-and-speak, an infinite canvas, a properties panel, accounts, sharing, and component-library-driven generation.

## Anti-goals

- A turn-taking chat feel: speak, wait, see, think.
- A tool that talks over the designer or asks questions before acting on a clear instruction.
- A visible error state or a blank preview.

## Constraints

- Use LiveKit for as much as possible: real-time transport, speech-to-text, text-to-speech, and the agent framework. LiveKit's fast-brain and slow-brain support is not released, so the MVP builds its own split.
- It runs locally on a Mac against the existing LiveKit Cloud project linked in the `lk` CLI.
- The video is an edited film. Its fastest per-word changes are quicker than any model can write code. The target is "feels simultaneous", measured as under about one second for small changes, and not a frame-exact match.

## Approaches considered

**A. Realtime speech model with an edit tool.** A full duplex speech-to-speech model listens and calls a coding tool. This is the least code. It was rejected for the MVP because these models act at the end of a turn, which is exactly the speak-then-wait feel the video does not have, and they are weak at writing code.

**B. Streaming transcript into a continuous edit loop (chosen).** Speech-to-text streams partial words. A fast model reads each clause as it settles and emits small edits immediately, without waiting for the designer to stop. A stronger model takes over for structural changes while the fast one keeps listening. Every state is a snapshot, so flipping back is a swap and needs no model. This matches items 2 to 7 above. It costs more custom orchestration, which will be replaced when LiveKit's own fast-brain and slow-brain support ships.

**C. A parameter layer.** The model first exposes knobs such as radius, font size and label, and speech then turns knobs. Value changes are instant. It was rejected for now because most of the video is structural and would fall outside the knobs, and it is a second system to build. It is worth revisiting for the latency phase.

Jason handed over the how, so B is Claude's pick.

## Design

### The canvas

- The design is one self-contained React component in a single file, styled with Tailwind, with the Lucide icon set available. This is Claude's call: it is what teams ship, and it covers the icons, menus and states the video needs.
- The file is compiled in the browser and rendered in a sandboxed frame, centered on an empty page. No dev server or build step sits in the loop.
- A session starts from a starter component. The default starter is a bare text box, as in the video.

### The edit loop

- The browser sends microphone audio to a LiveKit room. A Python agent built on LiveKit Agents joins the room and runs streaming speech-to-text.
- **Fast brain.** Each time a clause settles (a final transcript segment or a short pause), the fast model receives the current code, the recent transcript, and the list of existing states. It returns zero or more operations, streamed:
  - `edit`: a small search-and-replace patch with a short label.
  - `variants`: several labeled alternatives of the same spot, shown one after another.
  - `show`: jump to an existing state by its id. This is how "14, 15, 14, 15" and "the first one" are instant.
  - `escalate`: hand a structural request to the slow brain.
  - nothing, when the designer is only musing.
- **Slow brain.** A stronger model handles structural requests and streams its patches one at a time. The fast brain keeps listening meanwhile. Later speech is queued and applied on top; it does not interrupt work in progress.
- The agent holds the source of truth for the code. Operations reach the browser over the LiveKit room's data channel.
- Typed input enters the same loop as a settled clause.

### Never showing a break

- The browser compiles and renders each new state in a hidden frame. If it compiles and mounts without an error, the same code is applied to the visible component in place. If not, the visible preview stays on the last good state and the error is sent to the agent, which repairs it. After two failed repairs the change is dropped and noted in the chat panel.

### History and the scrubber

- Every state that reaches the screen is appended to a timeline with its time, label, and the words that caused it. The timeline is saved in the browser as it grows.
- A scrubber sits under the canvas. Dragging it moves through states with no delay, in either direction, as fast as the hand moves.
- The scrubber is laid out by state, not by clock time. Ten minutes of thinking between two changes takes no space, so a whole session can be swept in one short drag.
- Play runs the session from the first state to the last as a time-lapse of a few seconds, whatever the session's real length. Saying "how it started" or "where it got" jumps to the first or last state.
- Moving between states updates the live component in place. It is never reloaded or swapped for a copy, so the box stays put and only what changed changes, as in the video. This holds for live edits too.
- The words that caused each state are stored with it. During scrubbing and replay they show above the component, as they did live.
- Speaking while rewound continues from the state on screen. That state is appended as the new head, so nothing is ever deleted.

### Interface

- An empty page with the component centered.
- The words being spoken appear above the component in a quiet italic, current phrase dark, earlier phrases dimmed. This can be turned off.
- A slim bar at the bottom: microphone toggle, a live caption of what was heard, a text input, a speaker toggle (off by default), and a small activity mark that shows when work is in progress.
- The scrubber, with tick marks for each state.
- A side panel, hidden by default, with a standard chat view: transcript, each operation, and any replies.

### Models

- Speech-to-text, text-to-speech and the language models go through LiveKit Inference on the linked project where it offers a suitable model. The fast model is chosen by measured time to first edit; the slow model by code quality. Exact models are picked during the build after checking LiveKit's current docs. If a model must be called directly, Claude will ask Jason for a key.

## How we will know it works

Jason performs the first three minutes of the video script out loud, at the video's pace: button label, icon, placeholder, font, size, width, background, shadow, corners. Each change appears within about a second, flips are instant, nothing ever looks broken, and the scrubber then replays "how it started, where it got". Then the same for a structural stretch: the second row, attachment icons, and the plus menu.

## Left to the builder

Project layout, the exact patch format, the in-browser compiler, the storage format for the timeline, prompt wording, and the pause length that counts as a settled clause.
