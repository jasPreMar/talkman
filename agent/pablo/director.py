"""The edit loop.

Words arrive continuously. Each time the designer's words change, the
director asks the fast brain what to do with them. Calls race: every question
is asked twice at once because a single call is slow about one time in eight,
and a newer question never waits for an older one that has not answered. The
first call to produce an operation becomes the writer and the others are
cancelled.

Only one writer runs at a time. While it applies operations (or the slow
brain builds, or a repair runs) no new call starts; the words that arrive in
the meantime are picked up as soon as it finishes.

The model service refuses requests past a number of tokens a minute, and
asking on every word spends them quickly. The loop keeps a budget and slows
down as the minute fills: first it stops racing two calls, then it waits for
the end of a phrase, and when another request would be refused it waits for
room and asks then. Slower for a few seconds, instead of words that are lost.
"""

from __future__ import annotations

import asyncio
import logging
import math
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine
from dataclasses import dataclass, field
from typing import Any, Protocol

from .budget import Budget, Level
from .doc import Doc, State
from .ops import Edit, Elsewhere, Escalate, Insert, Lines, Malformed, Op, Patch, Replay, Rewrite, Say, Show, Sub
from .patching import Numbered, PatchError, apply_edits
from .pointing import Pointed, Pointing, Target, import_source, owned_from
from .seen import Look, effect, parse as parse_look
from .trace import Trace
from .transcript import Transcript
from .turns import Turn, Turns

log = logging.getLogger("pablo.director")

MIN_NEW_WORDS = 1
INTERIM_SETTLE_S = 0.25
MAX_REPAIRS = 2
FANOUT = 2
"""Identical fast calls raced for each set of words. The first answer wins."""
MAX_TEXTS = 2
"""Different sets of words that may be in flight at once."""
HOLD_CHECK_S = 1.0
"""While waiting for room under the per-minute limit, how often to look again."""
FILE_WAIT_S = 4.0
"""How long the page has to hand over another file of the project before Pablo stops waiting for it."""
MAX_HOPS = 1
"""How many times the file a change was taken to may pass it on to another."""
POINT_LOOKBACK_S = 1.0
"""How far before words were heard the pointer still counts as pointing for them.
Words are heard about half a second after they are said, and a hand tends to
arrive before the word it goes with."""


@dataclass
class BrainContext:
    code: str
    head_id: str
    states: list[State]
    handled: str
    new: str
    sentence: str = ""
    """The sentence `new` belongs to, including any part already acted on."""
    pointed: Pointed = field(default_factory=Pointed)
    """What the designer was pointing at while saying or typing `new`, and what is selected."""
    project: str = ""
    """The file's path in the designer's own project. Empty for a design made from nothing."""
    turns: tuple[Turn, ...] = ()
    """The conversation so far: what was said, what was done about it, and what that did on screen."""
    screen: Look | None = None
    """What the page measured for the state on screen. None when it has not reported on that state."""


class Brain(Protocol):
    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]: ...
    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]: ...
    def retry(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]: ...
    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]: ...


def _label_from(cause: str) -> str:
    """A label for an operation that came without one: the words behind it."""
    words = cause.strip().rstrip(".,?!").split()
    text = " ".join(words[-6:]) if words else "Edit"
    return text[:1].upper() + text[1:]


def _apply_changes(doc: Numbered, patch: Patch) -> None:
    for change in patch.changes:
        if isinstance(change, Sub):
            doc.sub(change.line, change.find, change.replace)
        elif isinstance(change, Lines):
            doc.replace_lines(change.start, change.end, change.text)
        elif isinstance(change, Insert):
            doc.insert_after(change.after, change.text)


Send = Callable[[dict], Awaitable[None]]
Speak = Callable[[str], Awaitable[None]]


@dataclass(eq=False)
class _Call:
    """One fast-brain call that has not produced an operation yet."""

    new: str
    sentence: str
    upto: int
    only_final: bool
    interim: bool = False
    """Some of its words were still unsettled when it was asked."""
    segment: int = 0
    first_state: int = 0
    pointed: Pointed = field(default_factory=Pointed)
    task: asyncio.Task | None = None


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
        budget: Budget | None = None,
        trace: Trace | None = None,
    ) -> None:
        self.brain = brain
        self.trace = trace or Trace(None)
        """The record of this session: what was heard, and what was done or not done about it."""
        self.budget = budget or Budget()
        """What the brain's calls have cost in the last minute. The brain charges it."""
        self.hold_check_s = HOLD_CHECK_S
        self._level = Level.OPEN
        self._holding = False
        self._send = send
        self.speak = speak
        self.starter = starter
        self.doc = doc or Doc()
        self.transcript = Transcript()
        self.pointing = Pointing(clock)
        self.clock = clock
        self.min_new_words = MIN_NEW_WORDS
        self.settle_s = INTERIM_SETTLE_S
        self.fanout = FANOUT
        self.max_texts = MAX_TEXTS
        self.ready = False
        self.project = ""
        self.can_fetch = False
        """The page can hand over other files of the project, so a change that belongs to one can be made there."""
        self.file_wait_s = FILE_WAIT_S
        self._files: dict[int, asyncio.Future] = {}
        self._file_n = 0
        # States that changed another file and not this one.
        self._side: set[str] = set()
        self.screen: Look | None = None
        """What the page last said it drew: the latest state it looked at, and what changed in it."""
        # States that were on screen already when they were recorded: the designer had scrubbed to them.
        self._quiet: set[str] = set()
        self.turns = Turns()
        """The conversation as it went. Every question to a model is given the latest of it."""

        self._wake = asyncio.Event()
        self._dispatching = False
        self._writing = False
        self._calls: list[_Call] = []
        self._final_pending = False
        self._interim_changed_at = 0.0
        self._attempted: str | None = None
        self._attempted_upto = 0
        self._failures: list[tuple[str, str]] = []
        self._attempts: dict[str, int] = {}
        self._activity_sent: tuple[str, str] = ("idle", "")
        self._problem_sent: tuple[str, float] = ("", 0.0)
        # States made from words speech-to-text had not settled yet, by segment.
        self._segment = 0
        self._unsettled: list[tuple[str, int]] = []
        self._revert_segment: int | None = None
        self._misheard = ""
        # What the pointer was on when typed words were sent, by the word they start at.
        self._typed_at: list[tuple[int, Target]] = []
        self._task: asyncio.Task | None = None
        self._tasks: set[asyncio.Task] = set()
        self._timer: asyncio.TimerHandle | None = None

    # -- the record ---------------------------------------------------------

    async def send(self, msg: dict) -> None:
        """Send a message to the page, and note it in the session's record."""
        noted = {("req" if key == "n" else key): value for key, value in msg.items() if key not in ("at", "e")}
        if "code" in noted:
            noted["file"] = self.trace.file(noted.pop("code"))
        side = noted.get("side")
        if isinstance(side, dict):
            noted["side"] = {
                "path": side.get("path"),
                "before": self.trace.file(side.get("before") or ""),
                "file": self.trace.file(side.get("code") or ""),
            }
        self.trace.event("sent", **noted)
        await self._send(msg)

    def _handled(self, why: str, upto: int | None = None) -> None:
        """Words stop being new. The record says which, and whether anything was done about them."""
        # Are these the rest of a sentence whose beginning was already accounted for?
        goes_on = bool(self.transcript.sentence_text())
        words = self.transcript.mark_handled(upto)
        if words:
            self.trace.event("handled", words=words, why=why)
            self.turns.heard(words, why, goes_on=goes_on)

    def _note_cut(self) -> None:
        """More words were waiting than a question holds, so the oldest were let go unasked."""
        cut = self.transcript.take_cut()
        if cut:
            log.info("%d words were let go unasked: more were waiting than a question holds", len(cut.split()))
            self.trace.event("cut", words=cut)
            self.turns.heard(cut, "cut")

    # -- lifecycle --------------------------------------------------------

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="pablo-director")

    async def aclose(self) -> None:
        if self._timer:
            self._timer.cancel()
        for call in list(self._calls):
            self._cancel(call)
        pending = [t for t in [self._task, *self._tasks] if t]
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)

    async def wait_idle(self) -> None:
        """Wait until nothing is queued or running. Timers are not awaited."""
        await asyncio.sleep(0)
        while self._writing or self._calls or self._dispatching or self._wake.is_set():
            await asyncio.sleep(0.001)

    def _spawn(self, coro: Coroutine[Any, Any, None]) -> asyncio.Task:
        task = asyncio.create_task(coro)
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    # -- inputs -----------------------------------------------------------

    def on_interim(self, text: str) -> None:
        before = self.transcript.new_text()
        self.trace.event("heard", how="interim", text=text)
        self.transcript.on_interim(text, self.clock())
        self._note_cut()
        self._note_revision()
        if self.transcript.new_text() != before:
            self._interim_changed_at = self.clock()
            self._wake.set()

    def on_final(self, text: str) -> None:
        self.trace.event("heard", how="final", text=text)
        self.transcript.on_final(text, self.clock())
        self._note_cut()
        self._note_revision()
        self._segment += 1
        self._final_pending = True
        self._wake.set()

    def _note_revision(self) -> None:
        """Speech-to-text corrected words that were already acted on."""
        misheard = self.transcript.take_revision()
        if misheard is not None:
            log.info("misheard %r, looking again", misheard)
            self._misheard = misheard
            self._revert_segment = self._segment
            self._wake.set()

    def on_typed(self, text: str, hover: Target | None = None) -> None:
        """Typed words, with the element the pointer was on when they were sent.

        The page sends that element only while the pointer is showing over the
        design. Typed words have no moment they were said, so it comes with them.
        """
        if hover is not None:
            self._typed_at.append((self.transcript.word_count(), hover))
        self.trace.event("heard", how="typed", text=text, **({"on": f"<{hover.tag}> line {hover.line}"} if hover else {}))
        self.transcript.add_typed(text)
        self._note_cut()
        self._final_pending = True
        self._wake.set()

    def on_point(self, hover: Target | None, selected: Target | None, seq: int | None = None) -> None:
        """The pointer moved to another element, or the selection changed.

        No element means the pointer is not pointing: it left the design, is over
        Pablo's own controls, or was hidden after not moving for a while.
        """
        self.pointing.update(hover, selected, seq)

    def on_result(self, id: str, ok: bool, error: str | None = None) -> None:
        self.trace.event("result", id=id, ok=ok, **({"error": error} if error else {}))
        if ok:
            self._attempts.pop(id, None)
            return
        log.info("state %s failed to render: %s", id, error)
        self._failures.append((id, error or "unknown error"))
        self._wake.set()

    async def on_seen(self, raw: object) -> None:
        """The page read back what it drew for a state, and what differs from the state before.

        This is the only word Pablo has on what a change did, as against what it
        was meant to do. It is recorded, and the designer is told: what was
        measured, or that nothing they can see changed.
        """
        look = parse_look(raw)
        if look is None or look.id not in self.doc.states:
            return
        self.screen = look
        told = effect(look)
        # The designer put this state on screen by hand. What differs from the screen before
        # says nothing about what the state did, so it is measured and nothing is said of it.
        hand = isinstance(raw, dict) and bool(raw.get("hand"))
        self.trace.event(
            "seen",
            id=look.id,
            **({"hand": True} if hand else {}),
            since=look.since,
            first=look.first,
            changed=bool(told and told.changed),
            text=told.text if told else "",
            view=list(look.view),
            layout=look.layout,
            changes=[change.to_dict() for change in look.changes],
            more=look.more,
            beyond=look.beyond,
            elements=list(look.elements),
        )
        if told is None or hand or self.doc.states[look.id].kind == "start":
            return
        self.turns.seen(look.id, told)
        if look.id in self._quiet:
            # It was on screen before the designer spoke, so it changing nothing is no news.
            self._quiet.discard(look.id)
            return
        await self.send({"t": "effect", "id": look.id, "changed": told.changed, "text": told.text})

    def on_view(self, id: str) -> None:
        self.trace.event("view", id=id)
        before = self.doc.base.id if not self.doc.empty else None
        self.doc.set_view(id)
        if not self.doc.empty and self.doc.base.id != before:
            # Calls in flight were asked about a different state.
            for call in list(self._calls):
                self._cancel(call)
            self._forget_attempt()
            self._wake.set()

    def on_file(self, n: object, path: object, code: object) -> None:
        """The page's answer to a `need`: another file of the project, or no path when it found none."""
        waiting = self._files.pop(n, None) if isinstance(n, int) else None
        if waiting and not waiting.done():
            waiting.set_result((path, code) if isinstance(path, str) and path and isinstance(code, str) else None)

    async def on_hello(self, states: list[dict], view: str | None, project: str = "", can_fetch: bool = False) -> None:
        self.trace.event("hello", states=len(states), view=view, project=project, fetch=can_fetch, again=self.ready)
        if self.ready:
            await self.send({"t": "ready"})
            return
        self.ready = True
        self.project = project
        self.can_fetch = can_fetch and bool(project)
        await self.send({"t": "ready"})
        if states:
            self.doc.load(states, view)
            self.turns.load(states)
            if not project and len(self.doc.order) == 1 and self.doc.head.kind == "start":
                # Nothing has been designed yet. Begin from the starting file as
                # it is now, not from one an older version saved in the browser.
                self.doc.head.code = self.starter
        else:
            start = self.doc.add(self.starter, "Start", "", "start")
            await self.send(start.to_msg())
        self._wake.set()

    # -- dispatch ---------------------------------------------------------

    async def _run(self) -> None:
        while True:
            await self._wake.wait()
            self._wake.clear()
            if not self.ready or self._writing:
                continue  # whoever is writing wakes us when it finishes
            self._dispatching = True
            try:
                if self._revert_segment is not None:
                    await self._revert_misheard()
                if self._failures:
                    id, error = self._failures.pop(0)
                    self._writing = True
                    self._spawn(self._repair_render(id, error))
                else:
                    await self._consider_call()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("edit loop step failed")
            finally:
                self._dispatching = False

    async def _revert_misheard(self) -> None:
        """Undo what was done on words that turned out to be a mishearing.

        The words behind those states were never said, so the states go. This is
        bookkeeping, not a judgment about what the designer meant: the corrected
        words are then put to the fast brain as new.
        """
        segment, self._revert_segment = self._revert_segment, None
        misheard, self._misheard = self._misheard, ""
        for call in list(self._calls):
            self._cancel(call)  # they were asked about the wrong words
        self._forget_attempt()
        ids = [id for id, seg in self._unsettled if seg == segment and id in self.doc.states]
        self._unsettled = [(id, seg) for id, seg in self._unsettled if seg != segment]
        if not ids or self.doc.order[-len(ids) :] != ids:
            # Nothing was done on them, or the design has moved on since.
            self.trace.event("revert", misheard=misheard, states=[], made=ids)
            return
        self.trace.event("revert", misheard=misheard, states=ids)
        for id in ids:
            self.turns.dropped(id, "undone, the words it was made from were misheard")
        before = self.doc.states[ids[0]].parent
        if before and before in self.doc.states:
            log.info("reverting %s, made from misheard words", ", ".join(ids))
            await self.send(self.doc.jump(before, "").to_msg())

    def _forget_attempt(self) -> None:
        """Whatever words are new now have not been asked about."""
        t = self.transcript
        self._attempted = None
        self._attempted_upto = t.word_count() - t.new_word_count()

    def _wake_later(self, delay: float) -> None:
        if self._timer:
            self._timer.cancel()
        self._timer = asyncio.get_running_loop().call_later(max(delay, 0.01), self._wake.set)

    async def _consider_call(self) -> None:
        t = self.transcript
        if not t.has_new():
            self._final_pending = False
            self._holding = False
            self._typed_at.clear()
            return
        new = t.new_text()
        if new == self._attempted:
            # These exact words are being considered, or were and nothing came of it.
            finished = self._final_pending and not t.has_interim()
            same = [c for c in self._calls if c.new == new]
            if same:
                for call in same:
                    call.only_final = call.only_final or finished
            elif finished:
                # They were asked about while still arriving and nothing came of it.
                self._handled("not asked again")
                self._forget_attempt()
            self._final_pending = False
            return
        level = self._pace()
        if level is Level.FULL:
            await self._hold()
            return  # the words keep: they are asked once there is room
        self._holding = False
        if level is Level.TIGHT and not self._final_pending:
            return  # only the end of a phrase is acted on now, and it wakes the loop
        if not self._final_pending:
            fresh = t.word_count() - self._attempted_upto
            wait = self.settle_s - (self.clock() - self._interim_changed_at)
            if fresh < self.min_new_words and wait > 0:
                self._wake_later(wait)
                return

        only_final = self._final_pending and not t.has_interim()
        self._final_pending = False
        self._attempted = new
        self._attempted_upto = t.word_count()
        # Make room: the oldest words in flight are the least useful.
        texts = list(dict.fromkeys(c.new for c in self._calls))
        while len(texts) >= self.max_texts:
            oldest = texts.pop(0)
            for call in [c for c in self._calls if c.new == oldest]:
                self._cancel(call)
        sentence = t.sentence_text()
        # What was pointed at while the words were being said, however long ago that
        # was by now. Typed words bring what the pointer was on along with them.
        heard = t.new_heard()
        handled = t.word_count() - t.new_word_count()
        self._typed_at = [(at, target) for at, target in self._typed_at if at >= handled]
        pointed = self.pointing.pointed(
            None if heard is None else heard[0] - POINT_LOOKBACK_S,
            None if heard is None else heard[1],
            tuple(target for _, target in self._typed_at),
        )
        if pointed:
            log.info(
                "%r with pointer on %s, selected %s",
                new,
                [f"<{r.target.tag}> line {r.target.line}" for r in pointed.rests],
                pointed.selected and f"<{pointed.selected.tag}> line {pointed.selected.line}",
            )
        # Racing two calls buys speed with tokens, so only while there are plenty.
        copies = self.fanout if level is Level.OPEN else 1
        for _ in range(max(1, copies)):
            call = _Call(
                new=new,
                sentence=sentence,
                upto=t.word_count(),
                only_final=only_final,
                interim=t.has_interim(),
                segment=self._segment,
                pointed=pointed,
            )
            self._calls.append(call)
            call.task = self._spawn(self._fast_call(call))
        await self._activity("thinking")

    def _pace(self) -> Level:
        """How close the last minute is to the model service's limit."""
        level = self.budget.level()
        if level != self._level:
            self._level = level
            self.trace.event(
                "pace",
                level=level.name.lower(),
                tokens=self.budget.used(),
                token_limit=self.budget.limit,
                requests=self.budget.requests(),
                request_limit=self.budget.request_limit,
            )
            log.info(
                "budget %s: %d of %d tokens, %d of %d requests in the last minute",
                level.name.lower(),
                self.budget.used(),
                self.budget.limit,
                self.budget.requests(),
                self.budget.request_limit,
            )
        return level

    async def _hold(self) -> None:
        """Another request would be refused. Say so once, then look again when there is room."""
        wait = self.budget.wait()
        if not self._holding:
            self._holding = True
            seconds = max(1, math.ceil(wait))
            log.info("waiting %d s for room under the per-minute limit", seconds)
            unit = "second" if seconds == 1 else "seconds"
            text = f"Near the model service's per-minute limit. Carrying on in about {seconds} {unit}."
            await self.send({"t": "say", "text": text})
        self._wake_later(min(wait, self.hold_check_s))

    def _cancel(self, call: _Call) -> None:
        self._drop(call)
        if call.task:
            call.task.cancel()

    def _drop(self, call: _Call) -> None:
        if call in self._calls:
            self._calls.remove(call)

    async def _fast_call(self, call: _Call) -> None:
        claimed = False
        lost = False
        refused = False
        produced = False

        def claim() -> bool:
            """Called before this call's first operation is applied."""
            nonlocal claimed, lost
            if claimed:
                return True
            if self._writing or call not in self._calls:
                lost = True  # another writer got there first
                return False
            self._writing = True
            claimed = True
            call.first_state = len(self.doc.order)
            self._drop(call)
            for other in list(self._calls):
                self._cancel(other)
            return True

        try:
            ctx = self._ctx(call.new, call.sentence, call.pointed)
            produced = await self._consume(
                self.brain.fast(ctx), call.new, escalate=True, claim=claim, shown=ctx.code, pointed=call.pointed
            )
        except asyncio.CancelledError:
            if claimed:
                self._writing = False
            raise
        except Exception as err:
            if self.budget.learn(str(err.__cause__ or err)):
                log.warning("the model service turned a request away: over its per-minute limit")
                # It lifts by itself. If nothing was done yet, the words are asked again then.
                refused = not claimed or len(self.doc.order) == call.first_state
            else:
                log.exception("fast call failed")
            self.trace.event("error", where="fast call", error=str(err.__cause__ or err), refused=refused)
            if not refused:
                await self._problem(err)

        t = self.transcript
        if refused:
            if claimed:
                self._writing = False
            self._drop(call)
            self._forget_attempt()
            # The end of the phrase already came and went: it still counts when these are asked again.
            self._final_pending = self._final_pending or call.only_final
        elif claimed:
            # An answer can come to nothing: an edit that changes nothing or does not fit, a state that is not there.
            self._handled("acted" if produced or len(self.doc.order) > call.first_state else "answered, nothing done", call.upto)
            self._forget_attempt()
            self._writing = False
            if call.interim and call.segment == self._segment:
                self._unsettled += [(id, call.segment) for id in self.doc.order[call.first_state :]]
        elif lost:
            # It had something to do but another writer was active: look again afterwards.
            self._drop(call)
            self._forget_attempt()
        elif call in self._calls:
            # It answered that there is nothing to do. Its twin may still disagree:
            # a missed instruction costs the designer more than a second opinion.
            self._drop(call)
            if call.sentence:
                # The start of this sentence was already acted on, so the danger
                # here is doing it twice: the first answer stands.
                for other in [c for c in self._calls if c.new == call.new]:
                    self._cancel(other)
            twins = any(other.new == call.new for other in self._calls)
            if not twins and call.only_final and t.new_text() == call.new:
                self._handled("nothing to do", call.upto)
                self._forget_attempt()
        if not self._calls and not self._writing:
            await self._activity("idle")
        self._wake.set()

    def _ctx(self, new: str, sentence: str = "", pointed: Pointed | None = None) -> BrainContext:
        base = self.doc.base
        return BrainContext(
            code=base.code,
            head_id=base.id,
            states=self.doc.recent(40),
            handled=self.transcript.handled_text(),
            new=new,
            sentence=sentence,
            pointed=pointed or Pointed(),
            project=self.project,
            turns=self.turns.recent(),
            screen=self._on_screen(base.id),
        )

    def _on_screen(self, id: str) -> Look | None:
        """What the page measured for state `id`, when that is the state it last reported on."""
        return self.screen if self.screen and self.screen.id == id else None

    async def _problem(self, err: BaseException) -> None:
        """Tell the designer when the model service fails, instead of going quiet."""
        detail = str(err.__cause__ or err)
        lowered = detail.lower()
        if "rate limit" in lowered or "tpm" in lowered:
            # A cap on tokens per minute, not on credits. It lifts by itself.
            text = "The model service is rate limited: too many tokens in the last minute. It clears within a minute."
        elif "credit" in lowered:
            text = "The model service refused the request: the LiveKit Inference credit quota is used up."
        else:
            text = f"The model service failed: {detail[:160]}"
        now = self.clock()
        if text == self._problem_sent[0] and now - self._problem_sent[1] < 30:
            return
        self._problem_sent = (text, now)
        await self.send({"t": "problem", "text": text})

    async def _activity(self, status: str, detail: str = "") -> None:
        if (status, detail) == self._activity_sent:
            return
        self._activity_sent = (status, detail)
        await self.send({"t": "activity", "status": status, "detail": detail})

    # -- applying operations ------------------------------------------------

    async def _consume(
        self,
        stream: AsyncIterator[Op],
        cause: str,
        *,
        escalate: bool,
        retry_patch: bool = True,
        claim: Callable[[], bool] | None = None,
        shown: str | None = None,
        pointed: Pointed | None = None,
    ) -> bool:
        """Apply operations as they stream in. Returns whether anything happened.

        `shown` is the file the model was shown, which is what its line numbers refer to.
        `pointed` goes with the words to whichever brain is asked next about them.
        """
        produced = False
        numbered: Numbered | None = None
        last: tuple[str, str] | None = None  # label and id of the previous state in this reply
        try:
            async for op in stream:
                if claim and not claim():
                    break
                if isinstance(op, (Edit, Patch, Rewrite)):
                    jump = self.doc.materialize(cause)
                    if jump:
                        self._quiet.add(jump.id)
                        await self.send(jump.to_msg())
                    base = self.doc.head.code
                    try:
                        if isinstance(op, Patch):
                            if numbered is None and shown == base:
                                numbered = Numbered(base)
                            if numbered is None or numbered.text != base:
                                raise PatchError("the file changed since it was shown, so the line numbers are stale")
                            trial = numbered.clone()
                            _apply_changes(trial, op)
                            code = trial.text
                            numbered = trial
                        elif isinstance(op, Edit):
                            code = apply_edits(base, op.edits)
                        else:
                            code = op.code
                    except PatchError as err:
                        log.info("patch failed for %r: %s", op.label, err)
                        self.trace.event("failed", label=op.label, error=str(err), asked_again=retry_patch)
                        if retry_patch:
                            produced |= await self._retry_patch(op.label, str(err), cause, pointed)
                        else:
                            self.turns.failed(op.label, str(err))
                            await self.send({"t": "drop", "id": None, "label": op.label, "reason": str(err)})
                        break
                    if code == base:
                        self.trace.event("skip", label=op.label, why="changed nothing")
                        self.turns.nothing(f'"{op.label}" changed nothing in the file')
                        continue
                    label = op.label or _label_from(cause)
                    replaces = None
                    if last and last[0] == label and self.doc.last_id == last[1]:
                        # Same step, more of it: one instruction is one state.
                        self.doc.discard(last[1])
                        replaces = last[1]
                    state = self.doc.add(code, label, cause, "edit")
                    self.turns.changed(state.id, label, replaces=replaces)
                    last = (label, state.id)
                    log.info("state %s: %s%s", state.id, state.label, " (amends)" if replaces else "")
                    message = state.to_msg()
                    if replaces:
                        message["replaces"] = replaces
                    await self.send(message)
                    produced = True
                elif isinstance(op, Malformed):
                    # The model meant to change something and garbled it. Ask again.
                    log.info("unreadable operation %r: %s", op.label, op.reason)
                    self.trace.event("failed", label=op.label, error=op.reason, unreadable=True, asked_again=retry_patch)
                    if retry_patch:
                        produced |= await self._retry_patch(op.label, op.reason, cause, pointed)
                    else:
                        self.turns.failed(op.label, op.reason)
                        await self.send({"t": "drop", "id": None, "label": op.label, "reason": op.reason})
                    break
                elif isinstance(op, Show):
                    try:
                        target = self.doc.resolve(op.id)
                    except (KeyError, IndexError):
                        self.trace.event("skip", label=f"show {op.id}", why="no such state")
                        self.turns.nothing(f"went to show state {op.id}, and there is no such state")
                        continue
                    if target == self.doc.base.id:
                        self.trace.event("skip", label=f"show {op.id}", why="already on screen")
                        self.turns.nothing(f"went to show state {target}, which was on screen already")
                        continue
                    log.info("show %s", target)
                    jump = self.doc.jump(target, cause)
                    self.turns.showed(jump.id, jump.label)
                    await self.send(jump.to_msg())
                    produced = True
                elif isinstance(op, Replay):
                    self.turns.nothing("played the session back from its first state")
                    await self.send({"t": "replay"})
                    produced = True
                elif isinstance(op, Say):
                    self.turns.said(op.text)
                    await self.send({"t": "say", "text": op.text})
                    if self.speak:
                        await self.speak(op.text)
                    produced = True
                elif isinstance(op, Elsewhere):
                    log.info("elsewhere: %s", op.component)
                    produced |= await self._elsewhere(op, cause, pointed, self.project, self.doc.base.code)
                elif isinstance(op, Escalate) and escalate:
                    log.info("escalate: %s", op.brief)
                    await self._activity("building", op.brief)
                    produced |= await self._consume(
                        self.brain.slow(self._ctx(cause, pointed=pointed), op.brief), cause, escalate=False
                    )
                    break
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()
        return produced

    def _open_hint(self, op: Elsewhere, pointed: Pointed | None, path: str, code: str) -> tuple[dict, dict | None]:
        """What the page needs to find a component's file: where the file at `path` imports
        it from, the file the page saw it come from, and what uses it. With it, the element
        the designer pointed at, to take along."""
        about = pointed and (pointed.selected or (pointed.rests[-1].target if pointed.rests else None))
        by = about.by if about else ()
        # Should the component named not be a file of the project, what uses it is the next
        # best place: never a piece it is made of. Inside what this file uses, that stops at
        # this file. Named from further out (whoever arranges this file's own component),
        # it goes on outward.
        names = [name for name, _ in by]
        mine = owned_from(by, code, path)
        at = names.index(op.component) if op.component in names else None
        if at is None:
            outward: list[str] = []
        elif mine is not None and at < mine:
            outward = names[at + 1 : mine]
        else:
            outward = names[at + 1 :]
        hint = {
            "component": op.component,
            "source": import_source(op.component, code),
            "file": next((file for name, file in by if name == op.component and file), ""),
            "others": [name for name in outward if name and name != op.component][:4],
        }
        if not about:
            return hint, None
        return hint, {
            "id": 0,
            "line": 0,
            "tag": about.tag,
            "text": about.text,
            "cls": about.cls,
            "under": about.under,
            "by": [{"name": name, "file": file} for name, file in by],
        }

    async def _fetch(self, path: str, hint: dict) -> tuple[str, str] | None:
        """Ask the page for the file a component is written in. None when it has none to give."""
        self._file_n += 1
        n = self._file_n
        waiting: asyncio.Future = asyncio.get_running_loop().create_future()
        self._files[n] = waiting
        await self.send({"t": "need", "n": n, "from": path, "open": hint})
        try:
            return await asyncio.wait_for(waiting, self.file_wait_s)
        except TimeoutError:
            log.info("the page did not hand over the file of %s", hint["component"])
            return None
        finally:
            self._files.pop(n, None)

    async def _elsewhere(
        self, op: Elsewhere, cause: str, pointed: Pointed | None, path: str, code: str, hops: int = 0
    ) -> bool:
        """A change belongs to a component the file at `path` only uses.

        It is made there: the page hands over that component's file and the same
        words are put to it. The designer stays where they are, and the change
        is one step of this history. When there is no such file to be had (it
        comes from a package, or the page cannot say), Pablo says where the
        change belongs and the page offers that component to open.
        """
        hint, about = self._open_hint(op, pointed, path, code)
        found = await self._fetch(path, hint) if self.can_fetch else None
        if found is None:
            message: dict = {"t": "say", "text": op.text, "open": hint, "words": cause}
            if about:
                message["about"] = about
            self.turns.said(op.text)
            await self.send(message)
            if self.speak:
                await self.speak(op.text)
            return True
        return await self._change_file(found[0], found[1], cause, pointed, hops)

    async def _change_file(self, path: str, code: str, cause: str, pointed: Pointed | None, hops: int) -> bool:
        """Put the designer's words to another file of the project and apply what comes back."""
        current = code
        produced = False

        def ctx() -> BrainContext:
            return BrainContext(
                code=current,
                head_id="",
                states=[],
                handled=self.transcript.handled_text(),
                new=cause,
                pointed=pointed or Pointed(),
                project=path,
                turns=self.turns.recent(),
                screen=self._on_screen(self.doc.base.id),
            )

        last: tuple[str, str, str] | None = None  # label, id and starting text of the previous step here

        async def land(new: str, label: str) -> None:
            """One step of this history: this file as it is, and the other file changed."""
            nonlocal current, produced, last
            jump = self.doc.materialize(cause)
            if jump:
                self._quiet.add(jump.id)
                await self.send(jump.to_msg())
            label = label or _label_from(cause)
            before, replaces = current, None
            if last and last[0] == label and self.doc.last_id == last[1]:
                # Same step, more of it: one instruction is one state, from the file as it first was.
                self.doc.discard(last[1])
                self._side.discard(last[1])
                before, replaces = last[2], last[1]
            state = self.doc.add(self.doc.head.code, label, cause, "edit")
            self.turns.changed(state.id, label, replaces=replaces, path=path)
            self._side.add(state.id)
            last = (label, state.id, before)
            log.info("state %s: %s (in %s)%s", state.id, state.label, path, " (amends)" if replaces else "")
            message = {**state.to_msg(), "side": {"path": path, "before": before, "code": new}}
            if replaces:
                message["replaces"] = replaces
            await self.send(message)
            current = new
            produced = True

        async def run(stream: AsyncIterator[Op], first: bool) -> None:
            """Apply a reply. Only the first reply may be asked again, built larger, or passed on."""
            nonlocal produced
            shown = current
            numbered: Numbered | None = None
            try:
                async for op in stream:
                    problem = ""
                    if isinstance(op, (Edit, Patch, Rewrite)):
                        try:
                            if isinstance(op, Patch):
                                if numbered is None and shown == current:
                                    numbered = Numbered(current)
                                if numbered is None or numbered.text != current:
                                    raise PatchError("the file changed since it was shown, so the line numbers are stale")
                                trial = numbered.clone()
                                _apply_changes(trial, op)
                                new, numbered = trial.text, trial
                            elif isinstance(op, Edit):
                                new = apply_edits(current, op.edits)
                            else:
                                new = op.code
                        except PatchError as err:
                            problem = str(err)
                        else:
                            if new != current:
                                await land(new, op.label)
                            else:
                                self.trace.event("skip", label=op.label, why="changed nothing", path=path)
                                self.turns.nothing(f'"{op.label}" changed nothing in {path}')
                            continue
                    elif isinstance(op, Malformed):
                        problem = op.reason
                    if problem:
                        log.info("patch failed for %r in %s: %s", op.label, path, problem)
                        self.trace.event("failed", label=op.label, error=problem, path=path, asked_again=first)
                        if first:
                            again = f'Your edit "{op.label}" could not be applied: {problem}. Re-issue it against the current file.'
                            await run(self.brain.retry(ctx(), again), False)
                        else:
                            self.turns.failed(op.label, problem)
                            await self.send({"t": "drop", "id": None, "label": op.label, "reason": problem})
                        break
                    if isinstance(op, Say):
                        self.turns.said(op.text)
                        await self.send({"t": "say", "text": op.text})
                        if self.speak:
                            await self.speak(op.text)
                        produced = True
                    elif isinstance(op, Escalate) and first:
                        await self._activity("building", op.brief)
                        await run(self.brain.slow(ctx(), op.brief), False)
                        break
                    elif isinstance(op, Elsewhere):
                        # Asked in the file it named, the model says the change belongs one further
                        # on. Follow it once; after that the component is only offered.
                        log.info("elsewhere again, from %s: %s", path, op.component)
                        if first and hops < MAX_HOPS:
                            produced |= await self._elsewhere(op, cause, pointed, path, current, hops + 1)
                        else:
                            hint, about = self._open_hint(op, pointed, path, current)
                            self.turns.said(op.text)
                            await self.send({"t": "say", "text": op.text, "open": hint, "words": cause, **({"about": about} if about else {})})
                            produced = True
                        break
            finally:
                aclose = getattr(stream, "aclose", None)
                if aclose:
                    await aclose()

        await run(self.brain.fast(ctx()), True)
        return produced

    async def _retry_patch(self, label: str, error: str, cause: str, pointed: Pointed | None = None) -> bool:
        """An edit did not match the file. Ask the fast brain to issue it again."""
        message = (
            f'Your edit "{label}" could not be applied: {error}. '
            "Re-issue it against the current file."
        )
        ctx = self._ctx(cause, pointed=pointed)
        return await self._consume(
            self.brain.retry(ctx, message), cause, escalate=False, retry_patch=False, shown=ctx.code
        )

    async def _repair_render(self, id: str, error: str) -> None:
        try:
            await self._on_failure(id, error)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("repair failed")
        finally:
            self._writing = False
        await self._activity("thinking" if self._calls else "idle")
        self._wake.set()

    async def _on_failure(self, id: str, error: str) -> None:
        """The browser could not render state `id`."""
        state = self.doc.states.get(id)
        if state is None:
            return
        was_head = self.doc.last_id == id
        self.doc.discard(id)
        self.turns.dropped(id, error)
        if id in self._side:
            # It changed another file, which the page has put back. Nothing of this file's broke.
            self._side.discard(id)
            await self.send({"t": "drop", "id": id, "label": state.label, "reason": error})
            return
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
            project=self.project,
            turns=self.turns.recent(),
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
                self.turns.changed(repaired.id, state.label, after=id)
                self._attempts[repaired.id] = attempts + 1
                await self.send(repaired.to_msg())
                break
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()
        if repaired is None:
            await self.send({"t": "drop", "id": id, "label": state.label, "reason": error})
