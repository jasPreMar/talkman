# Talkman MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Speak or type, and one live React design changes in place within about a second, with every state recorded and scrubbable.

**Architecture:** A Next.js page hosts a sandboxed frame that compiles and hot-swaps one React + Tailwind file in place. A Python LiveKit agent transcribes the designer's speech as a stream and runs a continuous edit loop: a fast model turns each settled clause into small search-and-replace operations, and a stronger model takes structural work. Operations travel to the browser over LiveKit text streams; the browser validates each state off-screen, shows it, and records it on a timeline.

**Tech Stack:** Next.js (App Router, TypeScript, Tailwind), `livekit-client`, `livekit-server-sdk`, esbuild, Sucrase, `react-refresh`, `@tailwindcss/browser`, `lucide-react`, Vitest. Python 3.12+, `uv`, `livekit-agents` with LiveKit Inference for STT, LLM and TTS, pytest.

**Spec:** `docs/superpowers/specs/2026-11-29-talkman-mvp-design.md`

## Global Constraints

- Nothing in prompts, starter, canvas layout or edit format may assume a composer or a small centered component. The design file owns its own layout; the frame fills the whole stage.
- The designer never sees a broken preview: a state reaches the screen only after it compiled and rendered off-screen without error.
- Screen changes update the live component in place: no frame reload, no remount unless hooks changed.
- Models go through LiveKit Inference on the linked project. No provider keys.
- Spoken replies are off by default.
- Small edit target: visible within about one second of the words.
- The agent's dispatch name is `talkman`. Text stream topics are `talkman.agent` (agent to browser) and `talkman.client` (browser to agent). Every message is one JSON object with a `t` field.

## Review Focus

1. A patch whose search text does not match exactly (whitespace drift, or text that occurs twice): the edit applies when the intent is unambiguous and is otherwise rejected whole. The code is never half-patched. Test in Task 2.
2. A model response cut off or malformed mid-operation: the incomplete operation is dropped and earlier complete ones stand. Test in Task 3.
3. Code that compiles but throws while rendering: the preview stays on the last good state and the agent receives the error and repairs. Tests in Task 6 (agent side) and manual check in Task 12.
4. The designer scrubs back and then speaks: the edit builds on the state on screen, and nothing after it is deleted. Tests in Tasks 5 and 9.
5. Speech-to-text revises its interim words: no operation is issued twice for the same words. Test in Task 4.

---

## File Structure

```
agent/
  pyproject.toml
  .env.local                 LiveKit credentials (not committed)
  talkman/
    patching.py              apply search-and-replace edits to a string
    ops.py                   incremental parser: model text -> Op objects
    transcript.py            running transcript, handled vs new words
    doc.py                   states, head, jumps
    prompts.py               system prompts for fast and slow brains, starter code
    brains.py                model calls through LiveKit Inference, yields Ops
    director.py              the edit loop: ticks, escalation, repair, jumps
    main.py                  LiveKit entrypoint, text-stream protocol, wiring
    bench.py                 time-to-first-edit benchmark across models
  tests/                     pytest, one file per module above
web/
  .env.local                 LiveKit credentials (not committed)
  scripts/build-frame.mjs    bundles the frame runtime to public/frame/runtime.js
  frame/                     source of the code that runs inside the sandboxed frame
    refresh-setup.ts         installs react-refresh before React DOM loads
    compile.ts               source -> evaluated module + component registry
    runtime.ts               message handling, off-screen validation, in-place apply
  public/frame/index.html    frame document
  src/app/page.tsx           the tool
  src/app/api/token/route.ts access token with agent dispatch
  src/lib/protocol.ts        message types shared by both directions
  src/lib/timeline.ts        pure timeline reducer
  src/lib/storage.ts         save and load the timeline (IndexedDB)
  src/lib/useTalkman.ts        LiveKit room, mic, messages, timeline wiring
  src/components/            Stage, Captions, Bar, Scrubber, ChatPanel
  src/lib/*.test.ts          Vitest
```

## Protocol

Agent to browser (`talkman.agent`):

| `t` | Fields | Meaning |
| --- | --- | --- |
| `state` | `id`, `parent`, `code`, `label`, `cause`, `kind` (`edit`, `jump`, `repair`, `start`) | A new state to validate, show and record. `jump` states reuse code already validated. |
| `replay` | none | Play the timeline from the first state. |
| `heard` | `seg`, `text`, `final` | Live transcript for captions. |
| `say` | `text` | A short text reply. |
| `activity` | `status` (`idle`, `thinking`, `building`, `fixing`), `detail` | Work indicator. |
| `drop` | `id`, `reason` | A state was abandoned after failed repairs. |

Browser to agent (`talkman.client`):

| `t` | Fields | Meaning |
| --- | --- | --- |
| `hello` | `states` (list of `{id, parent, code, label, cause, kind}`), `view` | Sent on connect. Empty list means a new session. |
| `result` | `id`, `ok`, `error` | Outcome of validating a state. |
| `text` | `text` | Typed input. |
| `view` | `id` | The designer scrubbed to this state. |
| `config` | `voice` | Spoken replies on or off. |

State ids are strings `s1`, `s2`, ... issued by the agent.

## Model output format

Both brains answer in this plain-text format, parsed as it streams:

```
<edit label="Short label">
<<<<<<< SEARCH
exact existing text
=======
replacement text
>>>>>>> REPLACE
</edit>
<rewrite label="Short label">
complete new file
</rewrite>
<show id="s12"/>
<replay/>
<say>one short sentence</say>
<escalate>brief for the slow brain</escalate>
```

An `<edit>` may hold several SEARCH/REPLACE blocks; they apply together as one state. Listing alternatives is expressed as consecutive `<edit>` elements, each building on the previous one.

---

### Task 1: Scaffold both projects

**Files:** `agent/pyproject.toml`, `agent/talkman/__init__.py`, `web/` via `create-next-app`, both `.env.local`, `.gitignore`, `README.md`.

- [ ] Create `agent/` with `uv init`, add `livekit-agents`, `python-dotenv`, `pytest`, `pytest-asyncio`.
- [ ] Create `web/` with Next.js (TypeScript, Tailwind, App Router, `src/` directory), add `livekit-client`, `livekit-server-sdk`, `@livekit/protocol`, `esbuild`, `sucrase`, `react-refresh`, `@tailwindcss/browser`, `lucide-react`, `idb-keyval`, `vitest`.
- [ ] Write LiveKit credentials to both `.env.local` files with `lk app env`.
- [ ] Verify: `uv run pytest` reports no tests collected without import errors; `pnpm build` in `web/` succeeds.

### Task 2: Patching

**Files:** `agent/talkman/patching.py`, `agent/tests/test_patching.py`

**Produces:** `apply_edits(code: str, edits: list[tuple[str, str]]) -> str`, raising `PatchError(message)`.

- [ ] Tests: exact match replaces once; a search that differs only in leading or trailing whitespace per line still applies and keeps the file's own indentation; a search that matches twice raises `PatchError`; a search that matches nowhere raises `PatchError` and names the first line of the search; with two edits where the second fails, `apply_edits` raises and the caller's string is unchanged; an empty search raises.
- [ ] Implement, run, pass.

### Task 3: Operation parser

**Files:** `agent/talkman/ops.py`, `agent/tests/test_ops.py`

**Produces:** dataclasses `Edit(label, edits)`, `Rewrite(label, code)`, `Show(id)`, `Replay()`, `Say(text)`, `Escalate(brief)`; `class OpParser` with `feed(chunk: str) -> list[Op]` and `close() -> list[Op]`.

- [ ] Tests: a whole response fed in one chunk yields the ops in order; the same response fed one character at a time yields the same ops, each emitted on the chunk that completes it; an `<edit>` cut off before `</edit>` yields nothing for that edit while earlier ops stand; text outside elements is ignored; an `<edit>` with two blocks yields one `Edit` with two pairs; code containing `<` and JSX closing tags inside a block parses intact; a `<rewrite>` wrapped in a Markdown code fence has the fence stripped.
- [ ] Implement, run, pass.

### Task 4: Transcript tracker

**Files:** `agent/talkman/transcript.py`, `agent/tests/test_transcript.py`

**Produces:** `class Transcript` with `on_interim(text)`, `on_final(text)`, `add_typed(text)`, `new_text() -> str`, `handled_text(max_chars=600) -> str`, `mark_handled() -> str` (returns the text just consumed), `has_new() -> bool`, `new_word_count() -> int`.

- [ ] Tests: interim "should it say send" then `mark_handled`, then interim "should it say send submit" gives `new_text() == "submit"`; a revised interim with the same word count reports no new words; a final replacing an interim does not re-surface handled words; typed text is always new and whole; `handled_text` is capped at `max_chars` from the end.
- [ ] Implement, run, pass.

### Task 5: Document and states

**Files:** `agent/talkman/doc.py`, `agent/tests/test_doc.py`

**Produces:** `@dataclass State(id, parent, code, label, cause, kind)`; `class Doc` with `head: State`, `states: dict[str, State]`, `order: list[str]`, `add(code, label, cause, kind) -> State`, `jump(id, cause) -> State`, `set_view(id)`, `load(states, view)`, `revert_head(to_id)`, `recent(n=40) -> list[State]`, `first_id`, `last_id`.

- [ ] Tests: `add` issues `s1`, `s2`, ... with `parent` set to the previous head; `jump("s1", ...)` appends a new `jump` state carrying `s1`'s code and label `Back to: <label>`; after `set_view("s2")` on a five-state doc, the next `add` first appends a jump to `s2`, then the edit, and all five earlier states remain in `order`; `set_view` to the current head adds nothing; `load` continues numbering after the highest loaded id; `show` of `first` and `last` resolve to the first and last ids.
- [ ] Implement, run, pass.

### Task 6: Director

**Files:** `agent/talkman/director.py`, `agent/tests/test_director.py`

**Consumes:** Tasks 2 to 5. A brain is any object with `async def fast(ctx: BrainContext) -> AsyncIterator[Op]`, `slow(ctx, brief)`, `repair(ctx, error)`. `BrainContext` carries `code`, `handled`, `new`, `states` (recent), `head_id`.

**Produces:** `class Director(doc, brain, send, speak)` with `on_interim(text)`, `on_final(text)`, `on_typed(text)`, `on_result(id, ok, error)`, `on_view(id)`, `on_hello(states, view)`, `start()`, `aclose()`. `send(msg: dict)` is awaited for every outgoing message. Constants: `MIN_NEW_WORDS = 2`, `INTERIM_SETTLE_S = 0.25`, `MAX_REPAIRS = 2`.

- [ ] Tests with a scripted fake brain: a final transcript triggers one fast call and each yielded `Edit` sends one `state` message built on the previous one; an `Edit` whose patch fails sends nothing and triggers a repair call carrying the patch error; `Show("s1")` sends a `jump` state; `Show("first")` resolves to the first id; `Replay` sends `replay`; `Escalate` runs the slow brain and, while it runs, new finals do not start a second writer and are processed afterwards; `on_result(ok=False)` for the head reverts the head, calls `repair` with the error and sends a `repair` state, and after `MAX_REPAIRS` failures sends `drop`; interim text with fewer than `MIN_NEW_WORDS` new words does not trigger a call until it has been stable for `INTERIM_SETTLE_S`; `activity` goes `thinking` then `idle` around a call; `on_hello` with an empty list sends the starter state.
- [ ] Implement, run, pass.

### Task 7: Brains and model choice

**Files:** `agent/talkman/prompts.py`, `agent/talkman/brains.py`, `agent/talkman/bench.py`

**Produces:** `STARTER_CODE`, `FAST_SYSTEM`, `SLOW_SYSTEM`, `REPAIR_SYSTEM`; `class InferenceBrain(fast_model, slow_model)` implementing the brain interface by streaming `inference.LLM(...).chat(...)` through `OpParser`.

- [ ] Write prompts that describe the general job (any React + Tailwind design, any size), the output format, when to act, when to stay silent, and when to escalate. No composer vocabulary.
- [ ] `bench.py` sends a fixed small-edit request to each candidate model three times and prints time to first complete `<edit>` and total time. Run it, then set `TALKMAN_FAST_MODEL` and `TALKMAN_SLOW_MODEL` defaults in `brains.py` from the results.

### Task 8: LiveKit entrypoint

**Files:** `agent/talkman/main.py`

- [ ] `AgentServer` with `@server.rtc_session(agent_name="talkman")`. Start an `AgentSession` with Inference STT and TTS and no LLM. Forward `user_input_transcribed` to the director and to the browser as `heard`. Register a text-stream handler on `talkman.client` that routes `hello`, `result`, `text`, `view`, `config`. `send` writes JSON with `send_text(topic="talkman.agent")`. `speak` calls `session.say` only when voice is on.
- [ ] Verify: `uv run python -m talkman.main dev` registers a worker with LiveKit Cloud without errors.

### Task 9: Timeline

**Files:** `web/src/lib/protocol.ts`, `web/src/lib/timeline.ts`, `web/src/lib/timeline.test.ts`, `web/src/lib/storage.ts`

**Produces:** `type DesignState = {id, parent, code, label, cause, kind, at}`; `type Timeline = {states: DesignState[], view: number, following: boolean}`; pure functions `append(t, s)`, `scrubTo(t, index)`, `follow(t)`, `replayFrames(t, totalMs) -> {index, atMs}[]`.

- [ ] Tests: `append` while following moves `view` to the new state; `append` after `scrubTo` an earlier index moves `view` to the new state and keeps every earlier state; `scrubTo` clamps to range and sets `following` false unless it lands on the last index; `replayFrames` of n states spans `clamp(n * 120, 2000, 8000)` ms, starts at index 0 and ends on the last index.
- [ ] Implement, run, pass. `storage.ts` saves on every append with `idb-keyval` under key `talkman.session`.

### Task 10: Frame runtime

**Files:** `web/frame/*.ts`, `web/scripts/build-frame.mjs`, `web/public/frame/index.html`

**Produces:** messages into the frame `{type: "apply", id, code, validate}`; messages out `{type: "ready"}`, `{type: "applied", id, ok, error}`, `{type: "runtime-error", id, error}`.

- [ ] `compile.ts`: Sucrase transform (`typescript`, `jsx`, `imports`), evaluate with a `require` that serves `react` and `lucide-react`, collect top-level capitalized declarations and a per-file hook signature for react-refresh.
- [ ] `runtime.ts`: on `apply` with `validate`, render the candidate in an off-screen root inside an error boundary, wait two animation frames, and fail on any caught or window error; on success register the components and call `performReactRefresh()` so the live root updates in place. On the first apply, mount the live root. Cache compiled output by id. A live-root error after apply posts `runtime-error` and remounts the last good state.
- [ ] Build with esbuild in development mode. Verify in the browser: applying two versions that differ by a label keeps typed input text in place; applying code that throws leaves the first version on screen and returns `ok: false`.

### Task 11: Connection

**Files:** `web/src/app/api/token/route.ts`, `web/src/lib/useTalkman.ts`

- [ ] Token route issues a token for a fresh room name with `RoomAgentDispatch({agentName: "talkman"})`.
- [ ] `useTalkman` connects, publishes the microphone, registers the `talkman.agent` handler, sends `hello` with the stored timeline once the agent joins, validates each `state` through the frame before appending, replies with `result`, and exposes timeline, captions, activity, chat log and actions (`sendText`, `scrub`, `replay`, `setMic`, `setVoice`, `newSession`).

### Task 12: Interface and end-to-end check

**Files:** `web/src/app/page.tsx`, `web/src/components/*`

- [ ] Stage: the frame fills the window. Captions overlay near the top: last three phrases, current dark, older dimmed; during scrub and replay show the state's `cause`. Bottom bar: mic toggle, text input, speaker toggle, activity mark, chat toggle, new session. Scrubber above the bar: one tick per state, drag to scrub, play button. Chat panel on the left, hidden by default: utterances, operations (click to jump), replies, drops.
- [ ] End-to-end, typed: starting from the starter, type a sequence that adds a button, lists four label options, settles on one, changes font and size, flips between two sizes, then asks for a structural addition. Check each change appears, flips are jumps with no model edit, the scrubber sweeps, replay runs, a reload restores the timeline, and a deliberately broken state never shows.
- [ ] End-to-end, generality: in a new session, ask for a landing page hero, then a dashboard with a sidebar and a table. Check both render full-bleed and edits still apply.
- [ ] End-to-end, voice: publish synthesized speech into the room and check interim-driven edits and timing.
