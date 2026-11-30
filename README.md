# Pablo

A design tool that keeps you in the flow. You speak or type, and one live design changes in front of you. Every state is recorded, so you can scrub back through the session like a video.

The design is real code: a single React file styled with Tailwind, compiled and updated in place in the browser.

## Run it

You need Node, pnpm, uv, and the LiveKit CLI linked to a LiveKit Cloud project (`lk cloud auth`).

```bash
./dev.sh
```

That starts the agent and the web app. Open http://localhost:3000 in Chrome and allow the microphone.

To run the two halves separately:

```bash
cd agent && uv run agent.py dev
```

```bash
cd web && pnpm dev
```

Credentials live in `agent/.env.local` and `web/.env.local` (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). To write them from your linked project, run this in each folder:

```bash
lk app env -w -d .env.local
```

## Using it

Pablo's own interface is a small floating toolbar over the design. It follows your system's light or dark setting; the design keeps its own colours.

- **Speak.** Hold Space and think out loud, or tap Space twice to keep listening. The button in the middle of the toolbar reads "Spacebar" and does the same when held or clicked. It says "Connecting…" for the few seconds after a page load before the agent has joined, and shows your voice as a waveform while it listens.
- **Type.** Press T, or the T button, to swap the talk button for a text box. Escape goes back to speaking. Typing and speaking do the same thing.
- List options ("should it say send, submit, create?") and each one appears in turn. Choosing one that was already shown ("send, I guess") goes back to it instantly.
- **Point while you talk.** With the pointer on something in the design, "this", "that" and "here" mean that thing: "make this bigger", "can you change this icon?", "remove this". The words you say fly from the pointer into the toolbar, which is how you can tell they went with what you pointed at. Pablo is told the exact words under the pointer, so pointing at one line of text inside a larger block means that line.
- **Select.** To point for a typed change, or to keep pointing at one thing, select it: press S (or the select button) and click the element, or hold Option and click it. It stays selected, shown beside the talk button, until you press Escape or click it again. Typed changes use the selection only.
- **Measure.** Selecting also measures. While you hold Option or are in select mode, the element under the pointer shows its size, its padding in green, its margin in orange and the gaps between its children in purple, each labelled in pixels. With an element selected, red lines give the distance from it to whatever you hover.
- What you say appears as a speech bubble just above the toolbar, with the name of the change it became tagged beneath it (or "Building" while longer work is under way).
- **History.** The history button opens the scrubber in a popover. Drag it to move through history, or press play to replay the whole session in a few seconds. A dot on the button means you are looking at an earlier state. Saying "how it started", "where it got" or "play it back" does the same by voice. "Start new", in the same popover, clears the session after asking once more.
- Speaking while you are looking at an earlier state continues from that state. Nothing is deleted.
- The speaker button turns spoken replies on. They are off by default.
- The sidebar button in the top left corner of the canvas opens the session log: what you said and every change it caused.
- The design can be anything: a button, a component, a landing page, a dashboard, a small app.

| Key | Does |
| --- | --- |
| Hold Space | Talk. The microphone listens only while the key is held. |
| Space twice, or M | Continuous listening on or off. |
| T | Type instead of speaking. Escape goes back. |
| S | Select an element: the next click on the design selects instead of clicking. |
| Option (held) | Select and measure whatever is under the pointer; click to select it. |
| Escape | Stop selecting, leave text mode, or clear the selection. |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo and redo: one step back or forward in history. |
| Left, Right, Home, End | Step through history, or jump to the start or the latest state. |

These keys work wherever the keyboard focus is, including after a click on the design. They stay with the design only when it is using them: in one of its text fields, on one of its buttons or links, or when its own code handles the key.

## How it works

```
browser                                   agent (Python, LiveKit Agents)
  microphone  ── audio ───────────────▶   speech-to-text (streaming, interim words)
                                           │
                                           ▼
                                          Director: decides when a clause has settled
                                           │
                                           ├─ fast brain: small edits, going back, replay
                                           └─ slow brain: larger structural changes, in steps
                                           │
  canvas frame ◀── states (text stream) ──┘
    renders each new state off-screen first;
    shows it only if it works, in place
  timeline: every state, saved in the browser
```

- `agent/pablo/director.py` is the edit loop. It reads the transcript as it streams and does not wait for the end of a turn. Calls to the fast brain race: each question is asked twice, a newer question never waits for an older one, and the first answer wins.
- The fast brain edits by line number (`<sub line="12">Send ==> Submit</sub>`), which keeps its replies to a few tokens. The slow brain uses search-and-replace blocks and whole-file rewrites.
- A garbled edit, or one that names a line one off, is not dropped: the edit lands on the neighbouring line when that is unambiguous, and otherwise the fast brain is asked to issue it again.
- Designs need no import lines: React and every lucide-react icon are already in scope in the canvas.
- Pointing works through source lines. The canvas compiles each design so that every rendered element carries the line it was written on (`web/frame/compile.ts`), and `web/frame/pointer.ts` reports the element under the pointer and draws the outline. `agent/pablo/pointing.py` remembers where the pointer rested and hands the brains what was pointed at while the words were being said, with the line to edit. When a loop draws the element several times, it says so, and which copy was meant.
- `agent/pablo/brains.py` calls the models through LiveKit Inference. `agent/pablo/prompts.py` holds the prompts.
- `web/frame/` runs inside the canvas frame. It compiles the design with Sucrase, checks each new state off-screen, and swaps it in with react-refresh so the DOM and component state survive.
- `web/src/lib/usePablo.ts` connects the room, the frame and the timeline.

The fast and slow brains are a stand-in for LiveKit's own fast-brain and slow-brain support, which is not released yet.

## Settings

Set these in `agent/.env.local` to change models:

| Variable | Default | Role |
| --- | --- | --- |
| `PABLO_FAST_MODEL` | `deepseek-ai/deepseek-v4.1-flash` | Small edits. Chosen for the lowest and steadiest time to first edit. |
| `PABLO_SLOW_MODEL` | `google/gemma-4-31b-it` | Structural changes and repairs. Chosen because it reliably finishes multi-step builds. `google/gemini-4-hydrogen` builds richer results and takes two to three times as long. |
| `PABLO_FANOUT` | `2` | Identical fast calls raced per set of words. A single call is slow about one time in eight; the best of two almost never is. Set to `1` to halve the fast brain's cost. |
| `PABLO_STT_MODEL` | `deepgram/nova-3` | Speech-to-text. |
| `PABLO_TTS_MODEL` | `cartesia/sonic-3` | Spoken replies. |

### Running the brains on your own machine

Either brain can run locally instead of through LiveKit Inference, which costs no credits. Start any server that speaks the OpenAI chat API (LM Studio, llama.cpp's `llama-server`, Ollama, an MLX server) and name the model with a `local:` prefix:

```
PABLO_LOCAL_URL=http://localhost:1234/v1
PABLO_FAST_MODEL=local:inkling-2-mini
PABLO_SLOW_MODEL=local:inkling-2-mini
```

`PABLO_LOCAL_URL` defaults to `http://localhost:1234/v1`, which is LM Studio's. The two brains are set separately, so one can be local and the other not. Speech-to-text, spoken replies and the room itself still go through LiveKit. Measure a local fast brain with `tools/voice_probe.py --standard` before relying on it: the default answers in about 0.3s.

## Latency

Measured with `tools/voice_probe.py --standard` on 2026-11-29, from the end of a spoken phrase to the change on screen:

| | First build | After the latency work |
| --- | --- | --- |
| Typical (median) | 1.06s | 0.71s |
| 90th percentile | 1.79s | 0.97s |
| Worst of 30 phrases | 3.6s | 2.0s |

About 0.5s of the typical delay is audio transit and speech-to-text, and about 0.3s is the fast brain. Going back to a state already shown usually lands before the phrase has finished.

Measured again on 2026-11-30 with pointing in place: every phrase of the standard script still changed the design, and the fast brain's share was 0.36s (median). That run's speech-to-text was slower than usual, so its totals (median 0.93s) are not comparable with the table.

Acting this early means acting on words speech-to-text may still change. When it corrects words that already caused a change, Pablo undoes that change and puts the corrected words to the fast brain again.

## Cost and credits

Every model call is billed to the LiveKit Cloud project as LiveKit Inference usage. The free Build plan includes $2.50 of Inference credits, which is roughly an hour of designing. When the credits run out, every model call is refused and Pablo says so on screen. A separate cap limits tokens per minute (200,000 on this project); hitting it shows a rate-limit message and clears within a minute. The benchmark tools below call many models and can use the credits up quickly, especially `bench lab` with the larger models.

## Tests and measurements

```bash
cd agent && uv run pytest
```

```bash
cd web && pnpm test
```

Measurement tools, all run from `agent/`:

- `uv run python -m pablo.bench fast` checks the fast brain's behavior and speed across models. `latency` shows the spread over repeated runs. `lab` writes each slow model's result to `web/public/lab/` for comparing by eye.
- `uv run python tools/stt_probe.py` measures how quickly each speech-to-text model surfaces a spoken word.
- `uv run python tools/voice_probe.py --standard --runs 3` speaks a fixed script of synthesized audio into a real room and reports, per phrase, the time from the end of the phrase to the change on screen. This is the latency benchmark. Add `--verbose` for the full timeline, or pass your own script: `--seed "a text box with a send button" "!make it blue |0.5| !now make it red"`. Add `--point Save` to rest the pointer on the element showing "Save" while it speaks; it then prints the lines that changed.
- `uv run python -m pablo.point_eval` checks that the fast brain changes the right element when the designer points: a plain "make this red", a request worded as a question, an element drawn by a loop, two things pointed at in one sentence, and words that name their own target while the pointer rests elsewhere. Each case runs several times and is scored as a pass rate.

## Not built yet

Connecting a repository, multiple files or pages, point-and-speak, viewport sizes, a properties panel, accounts and sharing. See `docs/superpowers/specs/2026-11-29-pablo-mvp-design.md`.
