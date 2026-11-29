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

- Click the microphone and think out loud, or type in the box. Both do the same thing.
- List options ("should it say send, submit, create?") and each one appears in turn. Choosing one that was already shown ("send, I guess") goes back to it instantly.
- Drag the scrubber, or use the left and right arrow keys, to move through history. The play button replays the whole session in a few seconds. Saying "how it started", "where it got" or "play it back" does the same by voice.
- Speaking while you are looking at an earlier state continues from that state. Nothing is deleted.
- The speaker button turns spoken replies on. They are off by default.
- The chat button opens the session log: what you said and every change it caused.
- The design can be anything: a button, a component, a landing page, a dashboard, a small app.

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

- `agent/pablo/director.py` is the edit loop. It reads the transcript as it streams and does not wait for the end of a turn.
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
| `PABLO_STT_MODEL` | `deepgram/nova-3` | Speech-to-text. |
| `PABLO_TTS_MODEL` | `cartesia/sonic-3` | Spoken replies. |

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
- `uv run python tools/voice_probe.py --seed "a text box with a send button" "make it blue |0.5| now make it red"` speaks synthesized audio into a real room and prints when each word was heard and when each change arrived.

## Not built yet

Connecting a repository, multiple files or pages, point-and-speak, viewport sizes, a properties panel, accounts and sharing. See `docs/superpowers/specs/2026-11-29-pablo-mvp-design.md`.
