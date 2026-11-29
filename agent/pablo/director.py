"""The edit loop.

Words arrive continuously. The director decides when a clause has settled,
asks the fast brain for operations, applies them to the document one at a
time, and sends each resulting state to the browser. Only one writer runs at
a time: while the slow brain is building, new words wait and are processed
afterwards.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Protocol

from .doc import Doc, State
from .ops import Edit, Escalate, Op, Replay, Rewrite, Say, Show
from .patching import PatchError, apply_edits
from .transcript import Transcript

log = logging.getLogger("pablo.director")

MIN_NEW_WORDS = 2
INTERIM_SETTLE_S = 0.25
MAX_REPAIRS = 2


@dataclass
class BrainContext:
    code: str
    head_id: str
    states: list[State]
    handled: str
    new: str


class Brain(Protocol):
    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]: ...
    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]: ...
    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]: ...


Send = Callable[[dict], Awaitable[None]]
Speak = Callable[[str], Awaitable[None]]


class Director:
    def __init__(
        self,
        brain: Brain,
        send: Send,
        speak: Speak | None = None,
        *,
        starter: str,
        doc: Doc | None = None,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.brain = brain
        self.send = send
        self.speak = speak
        self.starter = starter
        self.doc = doc or Doc()
        self.transcript = Transcript()
        self.clock = clock
        self.min_new_words = MIN_NEW_WORDS
        self.settle_s = INTERIM_SETTLE_S
        self.ready = False

        self._wake = asyncio.Event()
        self._busy = False
        self._final_pending = False
        self._interim_changed_at = 0.0
        self._attempted: str | None = None
        self._attempted_upto = 0
        self._failures: list[tuple[str, str]] = []
        self._attempts: dict[str, int] = {}
        self._task: asyncio.Task | None = None
        self._timer: asyncio.TimerHandle | None = None

    # -- lifecycle --------------------------------------------------------

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="pablo-director")

    async def aclose(self) -> None:
        if self._timer:
            self._timer.cancel()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass

    async def wait_idle(self) -> None:
        """Wait until nothing is queued or running. Timers are not awaited."""
        await asyncio.sleep(0)
        while self._busy or self._wake.is_set():
            await asyncio.sleep(0.001)

    # -- inputs -----------------------------------------------------------

    def on_interim(self, text: str) -> None:
        before = self.transcript.new_text()
        self.transcript.on_interim(text)
        if self.transcript.new_text() != before:
            self._interim_changed_at = self.clock()
            self._wake.set()

    def on_final(self, text: str) -> None:
        self.transcript.on_final(text)
        self._final_pending = True
        self._wake.set()

    def on_typed(self, text: str) -> None:
        self.transcript.add_typed(text)
        self._final_pending = True
        self._wake.set()

    def on_result(self, id: str, ok: bool, error: str | None = None) -> None:
        if ok:
            self._attempts.pop(id, None)
            return
        log.info("state %s failed to render: %s", id, error)
        self._failures.append((id, error or "unknown error"))
        self._wake.set()

    def on_view(self, id: str) -> None:
        self.doc.set_view(id)

    async def on_hello(self, states: list[dict], view: str | None) -> None:
        if self.ready:
            await self.send({"t": "ready"})
            return
        self.ready = True
        await self.send({"t": "ready"})
        if states:
            self.doc.load(states, view)
        else:
            start = self.doc.add(self.starter, "Start", "", "start")
            await self.send(start.to_msg())
        self._wake.set()

    # -- loop -------------------------------------------------------------

    async def _run(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            if not self.ready:
                continue
            self._busy = True
            try:
                while self._failures:
                    id, error = self._failures.pop(0)
                    await self._on_failure(id, error)
                await self._maybe_tick()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("edit loop step failed")
                await self._activity("idle")
            finally:
                self._busy = False

    def _wake_later(self, delay: float) -> None:
        if self._timer:
            self._timer.cancel()
        self._timer = asyncio.get_running_loop().call_later(max(delay, 0.01), self._wake.set)

    async def _maybe_tick(self) -> None:
        t = self.transcript
        if not t.has_new():
            self._final_pending = False
            return
        new = t.new_text()
        if new == self._attempted:
            # Already considered exactly these words and nothing came of it.
            if self._final_pending and not t.has_interim():
                t.mark_handled()
                self._attempted = None
            self._final_pending = False
            return
        if not self._final_pending:
            fresh = t.word_count() - self._attempted_upto
            wait = self.settle_s - (self.clock() - self._interim_changed_at)
            if fresh < self.min_new_words and wait > 0:
                self._wake_later(wait)
                return
        await self._tick()
        if t.has_new() and t.new_text() != self._attempted:
            self._wake.set()

    async def _tick(self) -> None:
        t = self.transcript
        upto = t.word_count()
        new = t.new_text()
        only_final = self._final_pending and not t.has_interim()
        self._final_pending = False
        self._attempted = new
        self._attempted_upto = upto

        await self._activity("thinking")
        try:
            produced = await self._consume(self.brain.fast(self._ctx(new)), new, escalate=True)
        finally:
            await self._activity("idle")
        if produced or only_final:
            t.mark_handled(upto)
            self._attempted = None

    def _ctx(self, new: str) -> BrainContext:
        base = self.doc.base
        return BrainContext(
            code=base.code,
            head_id=base.id,
            states=self.doc.recent(40),
            handled=self.transcript.handled_text(),
            new=new,
        )

    async def _activity(self, status: str, detail: str = "") -> None:
        await self.send({"t": "activity", "status": status, "detail": detail})

    # -- applying operations ------------------------------------------------

    async def _consume(
        self,
        stream: AsyncIterator[Op],
        cause: str,
        *,
        escalate: bool,
        retry_patch: bool = True,
    ) -> bool:
        """Apply operations as they stream in. Returns whether anything happened."""
        produced = False
        try:
            async for op in stream:
                if isinstance(op, (Edit, Rewrite)):
                    jump = self.doc.materialize(cause)
                    if jump:
                        await self.send(jump.to_msg())
                    base = self.doc.head.code
                    try:
                        code = apply_edits(base, op.edits) if isinstance(op, Edit) else op.code
                    except PatchError as err:
                        log.info("patch failed for %r: %s", op.label, err)
                        if retry_patch:
                            produced |= await self._retry_patch(op.label, str(err), cause)
                        else:
                            await self.send({"t": "drop", "id": None, "label": op.label, "reason": str(err)})
                        break
                    if code == base:
                        continue
                    state = self.doc.add(code, op.label, cause, "edit")
                    log.info("state %s: %s", state.id, state.label)
                    await self.send(state.to_msg())
                    produced = True
                elif isinstance(op, Show):
                    try:
                        target = self.doc.resolve(op.id)
                    except (KeyError, IndexError):
                        continue
                    if target == self.doc.base.id:
                        continue
                    log.info("show %s", target)
                    await self.send(self.doc.jump(target, cause).to_msg())
                    produced = True
                elif isinstance(op, Replay):
                    await self.send({"t": "replay"})
                    produced = True
                elif isinstance(op, Say):
                    await self.send({"t": "say", "text": op.text})
                    if self.speak:
                        await self.speak(op.text)
                    produced = True
                elif isinstance(op, Escalate) and escalate:
                    log.info("escalate: %s", op.brief)
                    await self._activity("building", op.brief)
                    produced |= await self._consume(
                        self.brain.slow(self._ctx(cause), op.brief), cause, escalate=False
                    )
                    break
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()
        return produced

    async def _retry_patch(self, label: str, error: str, cause: str) -> bool:
        await self._activity("fixing", label)
        message = (
            f'Your edit "{label}" could not be applied: {error}. '
            "Re-issue it against the current file."
        )
        return await self._consume(
            self.brain.repair(self._ctx(cause), message), cause, escalate=False, retry_patch=False
        )

    async def _on_failure(self, id: str, error: str) -> None:
        """The browser could not render state `id`."""
        state = self.doc.states.get(id)
        if state is None:
            return
        was_head = self.doc.last_id == id
        self.doc.discard(id)
        if not was_head:
            return  # a later state replaced it; that one gets its own result
        attempts = self._attempts.pop(id, 0)
        if attempts >= MAX_REPAIRS:
            await self.send({"t": "drop", "id": id, "label": state.label, "reason": error})
            return

        await self._activity("fixing", state.label)
        ctx = BrainContext(
            code=state.code,
            head_id=id,
            states=self.doc.recent(40),
            handled=self.transcript.handled_text(),
            new=state.cause,
        )
        stream = self.brain.repair(ctx, f"The file failed to render: {error}")
        repaired: State | None = None
        try:
            async for op in stream:
                if not isinstance(op, (Edit, Rewrite)):
                    continue
                try:
                    code = apply_edits(state.code, op.edits) if isinstance(op, Edit) else op.code
                except PatchError:
                    break
                repaired = self.doc.add(code, state.label, state.cause, "repair")
                self._attempts[repaired.id] = attempts + 1
                await self.send(repaired.to_msg())
                break
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()
            await self._activity("idle")
        if repaired is None:
            await self.send({"t": "drop", "id": id, "label": state.label, "reason": error})
