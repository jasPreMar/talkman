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
from dataclasses import dataclass, field, replace
from typing import Any, Protocol

from .budget import Budget, Level
from .doc import Doc, State
from .ops import (
    Ask,
    Done,
    Edit,
    Elsewhere,
    Escalate,
    Fine,
    Insert,
    Lines,
    Malformed,
    Measure,
    Op,
    Patch,
    Read,
    Replay,
    Rethink,
    Rewrite,
    Say,
    Show,
    Sub,
    Undo,
    Write,
    Wrote,
)
from .patching import Numbered, PatchError, apply_edits, refuse_leftover
from .pointing import Pointed, Pointing, Target, import_source, owned_from
from .seen import Effect, Look, _number as number, effect, parse as parse_look

MAX_TRY_NAMED = 6
MAX_TRY_DETAILS = 8
"""How much of what a tried edit would change is spelled out for the model: more than the
designer is shown, since the model has to tell from it whether the edit is right."""
from .trace import Trace
from .transcript import Transcript
from .turns import WAITING, Turn, Turns
from .undo import changed_at, changed_lines, take_back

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
# How many times a second look follows a change on to the file it belongs in.
MAX_FOLLOWS = 2
"""How many times the file a change was taken to may pass it on to another."""
MAX_TRIES = 3
"""How many edits a second look may try out of sight before it stops."""
MAX_LOOKUPS = 3
"""How many things the slower model may look up while it goes over one turn."""
MAX_READ_CHARS = 6000
"""How much of another file it is given."""
MAX_MEASURED = 3
"""How many elements written on one line are measured for it: a loop draws one line many times."""
MAX_MEASURED_STYLES = 40
LOOK_BUDGET_S = 60.0
"""How long the slower model has, in all, to go over one turn. Past it the designer is told it
stopped: a wait with no end is worse than an answer that it could not be done."""
TRY_WAIT_S = 8.0
"""How long the page has to draw an edit out of sight and say what it measured."""
CHECK_WAIT_S = 1.0
"""How long an edit waits to be drawn out of sight before it is shown. A page that takes longer
has not said the edit is wrong, and the designer is not kept waiting for it."""
RELEASE_GRACE_S = 0.6
"""After the talk key is let go, how long to listen for words that were still on their way.
Measured over 317 messages said with the key held: words came after it in more than half, and
a shorter wait than this drops the end of more of them (0.45 s of 7, 0.3 s of 12, this of 4)."""
MAX_LEVELS = 64
"""How many readings of the microphone's level are kept with a letting go of the talk key."""
RELEASE_WAIT_S = 1.5
"""How long after that a phrase speech-to-text has not finished is waited for before it is sent as it stands."""
LET_PASS = (
    "Nothing was done about what the designer said. They sent it on purpose, so something is wanted. If it asks a"
    " question about the design, answer it in one sentence and change nothing. If it asks for a change, make it. If"
    " neither can be done, say why in one sentence."
)
# The step a change made outside Pablo becomes, in an editor or by another tool.
OUTSIDE_LABEL = "Changed outside Pablo"
HARDER = "The designer asked for this to be gone over with more care. Make the change they asked for, or say in one sentence why it cannot be done."
ON_PURPOSE = (
    "The designer sent this straight to you, to be done with care, and nothing has been done about it yet. If it asks"
    " a question about the design, answer it in one sentence and change nothing. If it asks for a change, make it."
    " If neither can be done, say why in one sentence."
)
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
    found: tuple[tuple[str, str], ...] = ()
    """What the slower model looked up while going over a turn: what it asked for, and what came back."""
    sent: bool = False
    """The designer sent `new` on purpose, typed or said with the talk key held: it is the whole
    message, and no more words are coming."""
    turns: tuple[Turn, ...] = ()
    """The conversation so far: what was said, what was done about it, and what that did on screen."""
    screen: Look | None = None
    """What the page measured for the state on screen. None when it has not reported on that state."""


@dataclass(frozen=True)
class Try:
    """One edit tried out of sight on a second look."""

    label: str
    text: str
    """What the page measured it would change on screen, or why it could not be tried."""


class Brain(Protocol):
    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]: ...
    def rethink(self, ctx: BrainContext, trouble: str, tries: list[Try]) -> AsyncIterator[Op]: ...
    def judge(self, ctx: BrainContext, measured: list[tuple[str, str, str]]) -> AsyncIterator[Op]: ...
    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]: ...
    def retry(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]: ...
    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]: ...


def _label_from(cause: str) -> str:
    """A label for an operation that came without one: the words behind it."""
    words = cause.strip().rstrip(".,?!").split()
    text = " ".join(words[-6:]) if words else "Edit"
    return text[:1].upper() + text[1:]


def _apply_changes(doc: Numbered, patch: Patch) -> int:
    """Apply a step's changes. Returns how many of them left the file as it was."""
    idle = 0
    for change in patch.changes:
        before = doc.text
        if isinstance(change, Sub):
            doc.sub(change.line, change.find, change.replace)
        elif isinstance(change, Lines):
            doc.replace_lines(change.start, change.end, change.text)
        elif isinstance(change, Insert):
            doc.insert_after(change.after, change.text)
        idle += doc.text == before
    return idle


def _in_part(idle: int, op: Edit | Patch | Rewrite, label: str) -> str:
    """What to keep of a step some of whose changes did nothing, or nothing to keep.

    A step is named for everything it set out to do. When part of it replaced
    text with the same text, that part did not happen, whatever the name says.
    """
    total = len(op.changes) if isinstance(op, Patch) else len(op.edits) if isinstance(op, Edit) else 0
    if not idle or idle >= total:
        return ""
    return f"{idle} of its {total} changes changed nothing in the file"


@dataclass(frozen=True)
class Held:
    """An edit that was drawn out of sight and not shown, with what the hidden canvas said of it."""

    label: str
    base: str
    """The file it was an edit to."""
    code: str
    text: str
    """What the canvas measured, as a try is told to a model."""
    drew: bool


@dataclass(frozen=True)
class Aim:
    """Where in the page what some words were about is, and the state that page was showing."""

    keys: tuple[str, ...]
    on: str


def _aim(pointed: Pointed | None) -> Aim | None:
    """Where in the page what the words were about is: the selected element, or what was pointed
    at. None when nothing was, or the page did not say where."""
    if not pointed or not pointed.on:
        return None
    if pointed.selected is not None:
        keys = (pointed.selected.key,) if pointed.selected.key else ()
    else:
        keys = tuple(rest.target.key for rest in pointed.rests if rest.target.key)
    return Aim(keys, pointed.on) if keys else None


def _stopped(words: str) -> str:
    """What the designer is told about a message that was still being worked on when they went on."""
    said = " ".join(words.split())
    return f'I stopped on "{said if len(said) <= 60 else said[:59] + "…"}" when you went on.'


def _measured(raw: dict) -> str:
    """One element as the page measured it for the slower model: what it is, its size and place,
    and the styles that make it look as it does."""
    box = raw.get("box") if isinstance(raw.get("box"), list) and len(raw["box"]) == 4 else [0, 0, 0, 0]
    left, top, width, height = (number(float(v)) if isinstance(v, (int, float)) else "?" for v in box)
    text = " ".join(str(raw.get("text") or "").split())[:60]
    said = f"<{str(raw.get('tag') or '?')[:24]}>" + (f' "{text}"' if text else "") + f" {width}x{height} at {left},{top}"
    if isinstance(raw.get("hidden"), str) and raw["hidden"]:
        said += f", cannot be seen: {raw['hidden'][:60]}"
    styles = raw.get("styles") if isinstance(raw.get("styles"), dict) else {}
    listed = "; ".join(f"{str(name)[:40]}: {str(value)[:80]}" for name, value in list(styles.items())[:MAX_MEASURED_STYLES])
    return f"{said}. {listed}" if listed else f"{said}."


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
    explicit: bool = False
    """The words were sent on purpose: typed, or said with the talk key held."""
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
        self.can_try = False
        """The page can draw an edit out of sight and say what it measured, so a second look is possible."""
        self.try_wait_s = TRY_WAIT_S
        # Where the page has a hidden canvas, every edit is drawn there before it is shown.
        self.check_first = True
        self.look_budget_s = LOOK_BUDGET_S
        # What the page was asked to measure or to read for the slower model, by number.
        self._lookups: dict[int, asyncio.Future] = {}
        self._lookup_n = 0
        # What the slower model offered to do instead, by the turn it offered it for.
        self._offers: dict[int, tuple[str, ...]] = {}
        self.check_wait_s = CHECK_WAIT_S
        # Edits that were held back: of the answer under way, and of each turn since.
        self._kept_back_open: list[Held] = []
        self._kept_back: dict[int, list[Held]] = {}
        self._tries: dict[int, asyncio.Future] = {}
        self._try_n = 0
        # Turns that have had their second look, or are from before this agent joined.
        self._checked: set[int] = set()
        # Turns whose measured effect has been put to the judge.
        self._judged: set[int] = set()
        self._judging = 0
        self._settled_upto = 0
        self._look_task: asyncio.Task | None = None
        self._look_turn: int | None = None
        # Tries put on screen on a project's page, each waiting for the page's word on it.
        self._watch: dict[str, asyncio.Future] = {}
        self._looking = ""
        self._looking_as = "checking"
        # What the fast brain said is wrong, when it handed the words in hand to a second look.
        self._rethink = ""
        # Holding the talk key: what is said is kept until the key is let go, and sent as one message.
        self.release_grace_s = RELEASE_GRACE_S
        self.release_wait_s = RELEASE_WAIT_S
        self._talking = False
        self._talk_from = 0.0
        self._said: list[str] = []
        self._saying = ""
        self._releasing: asyncio.Task | None = None
        # What was pointed at while a message was being said, by the word it starts at.
        self._spoken_at: list[tuple[int, Pointed]] = []
        # Turns whose words were sent on purpose. Those always get an outcome.
        self._explicit: set[int] = set()
        # What each state, and each turn, was aimed at: where in the page the thing pointed at was.
        self._state_aim: dict[str, Aim] = {}
        self._turn_aim: dict[int, Aim] = {}
        # And what was pointed at with each turn's words, for whoever goes over the turn later.
        self._turn_pointed: dict[int, Pointed] = {}
        # Another file of the project that the answer in hand took the change to: its path, and
        # its text as it is now. Kept with the turn, so that whoever goes over the turn works there.
        self._place: tuple[str, str] | None = None
        self._turn_place: dict[int, tuple[str, str]] = {}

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

    def _handled(self, why: str, upto: int | None = None, explicit: bool = False, pointed: Pointed | None = None) -> None:
        """Words stop being new. The record says which, and whether anything was done about them.

        Words sent on purpose (`explicit`) are never let pass in silence: when the fast brain
        did nothing about them, they are gone over.
        """
        # Are these the rest of a sentence whose beginning was already accounted for?
        goes_on = bool(self.transcript.sentence_text())
        words = self.transcript.mark_handled(upto)
        place, self._place = self._place, None
        if words:
            self.trace.event("handled", words=words, why=why)
            turn = self.turns.heard(words, why, goes_on=goes_on)
            if explicit:
                self._explicit.add(turn)
            self._aimed(turn, pointed)
            if place:
                self._turn_place[turn] = place
            if self._kept_back_open:
                self._kept_back[turn], self._kept_back_open = self._kept_back_open, []
            said_wrong, self._rethink = self._rethink, ""
            self._check(turn, said_wrong)
            if explicit and not said_wrong and why in ("nothing to do", "not asked again"):
                self._let_pass(turn)

    def _aimed(self, turn: int, pointed: Pointed | None) -> None:
        """Keep what was pointed at with a turn's words: a second look at it is given the same."""
        if not pointed:
            return
        self._turn_pointed[turn] = pointed
        aim = _aim(pointed)
        if aim:
            self._turn_aim[turn] = aim

    def _to_slower(self, text: str, pointed: Pointed, how: str) -> None:
        """A message the designer sent to the slower model on purpose. The fast brain is not
        asked first: the slower model tries its edit out of sight and is shown what the page
        measured, as on any second look, and nothing is on screen until it calls a try right."""
        self.trace.event("heard", how=how, text=text, to="slower")
        turn = self.turns.heard(text, "sent to the slower model")
        self._explicit.add(turn)
        self._aimed(turn, replace(pointed, on=self.doc.base.id))
        self._second_look(turn, ON_PURPOSE)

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

    def looked(self) -> bool:
        """No second look is under way, and nothing is with the judge."""
        return not self._judging and (self._look_task is None or self._look_task.done())

    async def wait_looked(self) -> None:
        """Wait until no second look is under way and nothing else is queued or running."""
        while not self.looked():
            await asyncio.sleep(0.001)
        await self.wait_idle()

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

    def _held(self) -> bool:
        """Is what is heard now part of a message being held: the talk key is down, or was let go a moment ago?"""
        return self._talking or (self._releasing is not None and not self._releasing.done())

    def on_talk(self, on: bool, slower: bool = False, levels: object = None) -> None:
        """The designer pressed the talk key, or let it go.

        While it is held nothing is asked: what is said is kept. Letting go
        sends all of it as one message, once the last words have been heard.
        So nothing changes on screen in the middle of a sentence, and whether
        something was an instruction is not left to a model to guess: a
        message is always one.
        """
        # How loud the microphone was just before it was let go, as the page measured it. It is
        # only kept: from it and what was heard afterwards, the wait below can be set by what happens.
        measured = (
            not on
            and isinstance(levels, list)
            and 0 < len(levels) <= MAX_LEVELS
            and all(isinstance(level, (int, float)) and not isinstance(level, bool) for level in levels)
        )
        self.trace.event("talk", on=on, **({"levels": levels} if measured else {}))
        if on:
            if self._releasing is not None and not self._releasing.done():
                self._releasing.cancel()  # pressed again at once: the same message goes on
            elif not self._talking:
                self._talk_from = self.clock()
            self._talking = True
            return
        if not self._talking:
            return
        self._talking = False
        self._releasing = self._spawn(self._release(self.clock(), slower and (self.can_try or bool(self.project))))

    async def _release(self, until: float, slower: bool = False) -> None:
        """Send what was said with the key held, once speech-to-text has caught up with it.
        With `slower`, it goes to the slower model.

        A phrase that was unfinished as the key came up is known to be on its way, and the
        message goes the moment it is finished. With nothing unfinished there is no telling:
        speech-to-text says nothing of the last second until it finishes a phrase, so the
        whole of the grace is waited for words that may still be coming."""
        if not self._saying:
            await asyncio.sleep(self.release_grace_s)
            deadline = self.clock() + self.release_wait_s
        else:
            deadline = self.clock() + self.release_grace_s + self.release_wait_s
        while self._saying and self.clock() < deadline:
            await asyncio.sleep(0.01)
        text = " ".join([*self._said, self._saying]).strip()
        self._said, self._saying = [], ""
        if not text:
            return
        pointed = self.pointing.pointed(self._talk_from - POINT_LOOKBACK_S, until)
        if slower:
            self._to_slower(text, pointed, "said")
            return
        self._spoken_at.append((self.transcript.word_count(), pointed))
        self.trace.event("heard", how="said", text=text)
        self.transcript.add_typed(text)
        self._note_cut()
        self._final_pending = True
        self._wake.set()

    def on_again(self, turn: object, how: object) -> None:
        """The designer took up an offer made when nothing came of a message: try it again, or think harder."""
        words = self.turns.words(turn) if isinstance(turn, int) else ""
        if not words:
            return
        self.trace.event("again", turn=turn, how=how)
        offered = self._offers.get(turn, ()) if isinstance(turn, int) else ()
        if isinstance(how, str) and how.startswith("offer") and how[5:].isdigit() and int(how[5:]) < len(offered):
            # Something the slower model offered to do instead. It is the one that does it.
            self._to_slower(offered[int(how[5:])], self._turn_pointed.get(turn) or Pointed(), "offer")
        elif how == "harder" and (self.can_try or self.project):
            # The same words, straight to the slower model.
            self.trace.event("heard", how="again", text=words)
            again = self.turns.heard(words, "sent to the slower model")
            self._explicit.add(again)
            self._aimed(again, self._turn_pointed.get(turn))
            self._second_look(again, HARDER)
        else:
            # The same words again, with what was pointed at when they were first sent.
            pointed = self._turn_pointed.get(turn) if isinstance(turn, int) else None
            on = pointed and (pointed.selected or (pointed.rests[-1].target if pointed.rests else None))
            self.on_typed(words, on or None)

    def on_interim(self, text: str) -> None:
        if self._held():
            self.trace.event("heard", how="interim", text=text, held=True)
            self._saying = text
            return
        before = self.transcript.new_text()
        self.trace.event("heard", how="interim", text=text)
        self.transcript.on_interim(text, self.clock())
        self._note_cut()
        self._note_revision()
        if self.transcript.new_text() != before:
            self._interim_changed_at = self.clock()
            self._wake.set()

    def on_final(self, text: str) -> None:
        if self._held():
            self.trace.event("heard", how="final", text=text, held=True)
            self._said.append(text)
            self._saying = ""
            return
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

    def on_typed(self, text: str, hover: Target | None = None, slower: bool = False) -> None:
        """Typed words, with the element the pointer was on when they were sent.

        The page sends that element only while the pointer is showing over the
        design. Typed words have no moment they were said, so it comes with them.
        With `slower`, the designer sent them to the slower model.
        """
        if slower and (self.can_try or self.project):
            self._to_slower(text, self.pointing.pointed(None, None, (hover,) if hover else ()), "typed")
            return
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
        watching = self._watch.get(id)
        if watching and not watching.done():
            # A try on a second look. It is told to the model, which tries something else: no repair.
            watching.set_result(error or "unknown error")
            return
        log.info("state %s failed to render: %s", id, error)
        self._failures.append((id, error or "unknown error"))
        self._wake.set()

    def _target(self, aim: Aim | None, since: str | None) -> tuple[str, ...]:
        """Where what was pointed at is, for a change measured from the state `since`.

        A place in the page holds for the page it was pointed at on. A change measured from
        another page is not held to it: what was pointed at may sit somewhere else there.
        """
        if aim is None:
            return ()
        was, now = self.doc.states.get(aim.on), self.doc.states.get(since or "")
        return aim.keys if was and now and was.code == now.code else ()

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
        # The lines of the file this state's change touched: the elements written there are
        # what the change was about, and are what is said first.
        state = self.doc.states[look.id]
        before = self.doc.states.get(state.parent or "")
        edited = changed_at(before.code, state.code) if before else set()
        # And where what the designer pointed at was: what changed elsewhere is said apart.
        target = self._target(self._state_aim.get(look.id), look.since)
        told = effect(look, edited=edited, target=target)
        # The designer put this state on screen by hand. What differs from the screen before
        # says nothing about what the state did, so it is measured and nothing is said of it.
        hand = isinstance(raw, dict) and bool(raw.get("hand"))
        self.trace.event(
            "seen",
            id=look.id,
            **({"hand": True} if hand else {}),
            **({"edited": sorted(edited)} if edited else {}),
            # Where what was pointed at is, so that the record can be measured against it afterwards.
            **({"target": list(target)} if target else {}),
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
        watching = self._watch.get(look.id)
        if watching and not watching.done():
            watching.set_result(look)
        if told is None or hand or self.doc.states[look.id].kind == "start":
            return
        detail = effect(look, MAX_TRY_NAMED, MAX_TRY_DETAILS, edited, target).text
        if not told.changed:
            # Nothing was drawn differently. What changed in the file is then the only
            # evidence of what the state did, and it may be how the design behaves.
            in_file = changed_lines(before.code, state.code) if before else ""
            if in_file:
                detail += f" In the file: {in_file}."
                if not told.unseen:
                    told = Effect(False, f"{told.text} The code changed, so it may behave differently.")
        self.turns.seen(look.id, told, detail)
        self._check(self.turns.turn_of(look.id))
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
            self._settle_undone()
            self._wake.set()

    def on_outside(self, id: str, parent: object, code: str) -> None:
        """The file changed outside Pablo, and the page made what it holds now a step of its own,
        so undo can step back over it. The same step goes into this history, under the page's id.
        Before hello there is nothing to add it to: the page's history, sent with hello, has it."""
        if not self.ready or not id or not code or id in self.doc.states:
            return
        self.trace.event("outside", id=id, chars=len(code))
        self.doc.adopt(id, parent if isinstance(parent, str) else None, code, OUTSIDE_LABEL, "", "outside")

    def _record(self) -> tuple[Turn, ...]:
        """The conversation as a model is given it, from where the designer is now: a change
        they have gone back from is told as undone, and as made again once they go forward."""
        return self.turns.recent(standing=self.doc.standing() if not self.doc.empty else None)

    def _settle_undone(self) -> None:
        """The designer went back from a change. They have judged it, so it is not gone over
        again: a fix landing on what they went back to would undo their undo."""
        undone = self.turns.undone(self.doc.standing())
        if undone - self._checked:
            self.trace.event("undone", turns=sorted(undone - self._checked))
        self._checked |= undone

    def on_measured(self, msg: dict) -> None:
        """The page's answer to a `measure`: the elements written on a line, as drawn."""
        waiting = self._lookups.pop(msg.get("n"), None) if isinstance(msg.get("n"), int) else None
        if waiting and not waiting.done():
            elements = msg.get("elements")
            waiting.set_result([e for e in elements if isinstance(e, dict)] if isinstance(elements, list) else [])

    def on_file(self, n: object, path: object, code: object, near: object = None) -> None:
        """The page's answer to a `need`: another file of the project, or no path when it found none.
        With no path, `near` is the files whose names come closest to what was asked for."""
        reading = self._lookups.pop(n, None) if isinstance(n, int) and n < 0 else None
        if reading and not reading.done():
            if isinstance(path, str) and path and isinstance(code, str):
                reading.set_result((path, code))
            else:
                reading.set_result([str(name) for name in near if name][:6] if isinstance(near, list) else [])
            return
        waiting = self._files.pop(n, None) if isinstance(n, int) else None
        if waiting and not waiting.done():
            waiting.set_result((path, code) if isinstance(path, str) and path and isinstance(code, str) else None)

    def on_tried(self, msg: dict) -> None:
        """The page's answer to a `try`: what the edit would change on screen, or why it did not draw."""
        waiting = self._tries.pop(msg.get("n"), None) if isinstance(msg.get("n"), int) else None
        if waiting and not waiting.done():
            waiting.set_result(msg)

    async def on_hello(
        self, states: list[dict], view: str | None, project: str = "", can_fetch: bool = False, can_try: bool = False
    ) -> None:
        self.trace.event(
            "hello", states=len(states), view=view, project=project, fetch=can_fetch, again=self.ready, **{"try": can_try}
        )
        if self.ready:
            await self.send({"t": "ready"})
            return
        self.ready = True
        self.project = project
        self.can_fetch = can_fetch and bool(project)
        self.can_try = can_try
        await self.send({"t": "ready"})
        if states:
            self.doc.load(states, view)
            self.turns.load(states)
            self._side = {str(s.get("id")) for s in states if isinstance(s.get("side"), dict) and s.get("id") in self.doc.states}
            # What was done before this agent joined is not gone over again.
            self._settled_upto = self.turns.latest() or 0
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
                self._handled("not asked again", explicit=t.new_heard() is None)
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
        # A message said with the talk key held brings what was pointed at while it was said.
        self._spoken_at = [(at, said) for at, said in self._spoken_at if at >= handled]
        if self._spoken_at:
            pointed = self._spoken_at[-1][1]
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
                pointed=replace(pointed, on=self.doc.base.id),
                # Typed words, and words said with the talk key held, have no moment they were heard.
                explicit=heard is None,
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
            self._place = None
            call.first_state = len(self.doc.order)
            self._drop(call)
            for other in list(self._calls):
                self._cancel(other)
            return True

        try:
            ctx = replace(self._ctx(call.new, call.sentence, call.pointed), sent=call.explicit)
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
            done = "acted" if produced or len(self.doc.order) > call.first_state else "answered, nothing done"
            self._handled(done, call.upto, call.explicit, call.pointed)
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
                self._handled("nothing to do", call.upto, call.explicit, call.pointed)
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
            turns=self._record(),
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
        if status == "idle" and self._looking:
            # Nothing else is going on, and a second look still is.
            status, detail = self._looking_as, self._looking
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
        wrote: str | None = None  # the state the last file a coding agent wrote was made into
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
                            idle = _apply_changes(trial, op)
                            code = trial.text
                            numbered = trial
                        elif isinstance(op, Edit):
                            code = apply_edits(base, op.edits)
                            idle = sum(find == replace for find, replace in op.edits)
                        else:
                            code, idle = op.code, 0
                        refuse_leftover(base, code)
                    except PatchError as err:
                        log.info("patch failed for %r: %s", op.label, err)
                        self.trace.event("failed", label=op.label, error=str(err), asked_again=retry_patch)
                        if retry_patch:
                            produced |= await self._retry_patch(op.label, str(err), cause, pointed)
                        else:
                            self.turns.failed(op.label, str(err))
                            await self._dropped(op.label, str(err))
                        break
                    if code == base:
                        self.trace.event("skip", label=op.label, why="changed nothing")
                        self.turns.nothing(f'"{op.label}" changed nothing in the file')
                        continue
                    label = op.label or _label_from(cause)
                    if self.can_try and self.check_first:
                        drawn = await self._draw_first(base, code, label, cause)
                        if drawn is None:
                            # Held back. What follows in this answer was written to come after it.
                            break
                        code = drawn
                    replaces = None
                    if last and last[0] == label and self.doc.last_id == last[1]:
                        # Same step, more of it: one instruction is one state.
                        self.doc.discard(last[1])
                        replaces = last[1]
                    state = self.doc.add(code, label, cause, "edit")
                    aim = _aim(pointed)
                    if aim:
                        self._state_aim[state.id] = aim
                    self.turns.changed(state.id, label, replaces=replaces)
                    last = (label, state.id)
                    log.info("state %s: %s%s", state.id, state.label, " (amends)" if replaces else "")
                    message = state.to_msg()
                    if replaces:
                        message["replaces"] = replaces
                    await self.send(message)
                    produced = True
                    part = _in_part(idle, op, label)
                    if part:
                        self.trace.event("skip", label=label, why=part)
                        self.turns.doubt(state.id, part)
                elif isinstance(op, Malformed):
                    # The model meant to change something and garbled it. Ask again.
                    log.info("unreadable operation %r: %s", op.label, op.reason)
                    self.trace.event("failed", label=op.label, error=op.reason, unreadable=True, asked_again=retry_patch)
                    if retry_patch:
                        produced |= await self._retry_patch(op.label, op.reason, cause, pointed)
                    else:
                        self.turns.failed(op.label, op.reason)
                        await self._dropped(op.label, op.reason)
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
                    self._settle_undone()
                    await self.send(jump.to_msg())
                    produced = True
                elif isinstance(op, Undo):
                    produced |= await self._undo(op, cause, retry_patch, pointed)
                elif isinstance(op, Replay):
                    self.turns.note("played the session back from its first state")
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
                elif isinstance(op, Write):
                    wrote = await self._write(op, cause, pointed, wrote)
                    produced |= wrote is not None
                elif isinstance(op, Rethink) and escalate and self.can_try:
                    # The designer says an earlier change did not do it. It is gone over once these
                    # words are accounted for, out of sight, with the page measuring each try.
                    log.info("rethink: %s", op.brief)
                    self._rethink = op.brief
                    self.turns.note("handed to a second look")
                    produced = True
                elif isinstance(op, (Escalate, Rethink)) and escalate:
                    log.info("escalate: %s", op.brief)
                    await self._activity("building", op.brief)
                    produced |= await self._consume(
                        self.brain.slow(self._ctx(cause, pointed=pointed), op.brief), cause, escalate=False, pointed=pointed
                    )
                    break
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()
        return produced

    async def working(self, detail: str) -> None:
        """Show the designer what is being done while nothing has changed on screen yet."""
        await self._activity("building", detail)

    def _own_loop(self) -> bool:
        """Whether the brain is an agent that is told what each change drew and goes on from
        there by itself. Its turns are not gone over by another model as well."""
        return bool(self.project) and bool(getattr(self.brain, "own_loop", False))

    async def _write(self, op: Write, cause: str, pointed: Pointed | None, last: str | None = None) -> str | None:
        """Make a change a coding agent wrote, as a step of this history, and tell the agent
        what the page drew for it. Gives the id of the state it made, or `last` when it made none.

        The page writes the file and reports as for any step. A change that draws nothing
        stays: it may be half of one that takes two files, and the agent is told so and goes
        on. One the page could not draw is put back by the page, and the agent is told why.

        `last` is the state the write before this one made, for the same words. While that is
        still what is on screen, this one takes its place: what was asked is one step of the
        history however many edits and files it took, and one step back takes all of it away.
        """
        jump = self.doc.materialize(cause)
        if jump:
            self._quiet.add(jump.id)
            await self.send(jump.to_msg())
        label = op.label or _label_from(cause)
        here = op.path == self.project
        base = self.doc.head.code
        part = self.doc.states.get(last) if last and last == self.doc.last_id == self.doc.base.id else None
        state = self.doc.add(op.code if here else base, label, cause, "edit")
        aim = _aim(pointed)
        if aim:
            self._state_aim[state.id] = aim
        message = state.to_msg()
        if part:
            # Not known to have been drawn yet, so the part before it stays until it has.
            message["replaces"], message["parent"] = part.id, part.parent
        if here:
            self.turns.changed(state.id, label)
        else:
            self.turns.changed(state.id, label, path=op.path)
            message["side"] = {"path": op.path, "before": op.before, "code": op.code}
        if not here or (part and part.id in self._side):
            self._side.add(state.id)
        waiting: asyncio.Future = asyncio.get_running_loop().create_future()
        self._watch[state.id] = waiting
        log.info("state %s: %s (written by the agent%s)", state.id, label, "" if here else f", in {op.path}")
        await self.send(message)
        try:
            answer = await asyncio.wait_for(waiting, self.try_wait_s)
        except TimeoutError:
            log.info("the page did not say what the agent's change did")
            answer = None
        finally:
            self._watch.pop(state.id, None)
        if isinstance(answer, str):
            # It did not draw, and the page kept what it was showing.
            self.doc.discard(state.id)
            self._side.discard(state.id)
            self.turns.dropped(state.id, answer)
            op.answer(Wrote(False, False, answer))
            return last
        if part:
            self.doc.discard(part.id)
            self._side.discard(part.id)
            self.turns.joined(part.id, state.id)
        if not here:
            self._place = (op.path, op.code)
        told = effect(answer, MAX_TRY_NAMED, MAX_TRY_DETAILS, changed_at(base, op.code) if here else None) if answer else None
        # A page that said nothing, or had nothing to measure against, is taken at its word that it wrote.
        op.answer(Wrote(True, told.changed or told.unseen, told.text) if told else Wrote(True, True, ""))
        return state.id

    async def _draw_first(self, base: str, code: str, label: str, cause: str) -> str | None:
        """Draw an edit out of sight before the designer sees it. Gives the file to show: the
        edit, or a repair of it. None when it is held back.

        Held back is what is certain: an edit that does not draw and could not be repaired, and
        one that would draw the same as what is on screen. Neither would show the designer
        anything but a name for a change that did not happen. A held edit is kept with the
        turn, and the second look starts from it.

        Whether an edit that draws is the right one is not decided here. And what the hidden
        canvas cannot tell is never held back: the check is not what the designer waits for.
        """
        tried, error = code, ""
        for attempt in range(MAX_REPAIRS + 1):
            asked = self.clock()
            answer = await self._try(base, tried, self.check_wait_s)
            # How long the designer waited for the check, and how much of that the page spent on it.
            took = {"waited_ms": round((self.clock() - asked) * 1000)}
            if answer and isinstance(answer.get("took"), (int, float)):
                took["page_ms"] = round(answer["took"])
            if answer is None or answer.get("broken"):
                why = "no answer" if answer is None else str(answer.get("error"))[:200]
                self.trace.event("unchecked", label=label, why=why, **took)
                return tried
            if answer.get("ok"):
                look = parse_look(answer)
                told = effect(look, MAX_TRY_NAMED, MAX_TRY_DETAILS, changed_at(base, tried)) if look else None
                if told is None or told.changed or told.unseen:
                    self.trace.event("checked", label=label, repaired=attempt, text=told.text if told else "", **took)
                    return tried
                # It draws, and the same as what is there. What it changes in the file is all there is to go by.
                text = f"{told.text} In the file: {changed_lines(base, tried)}."
                self._hold_back(Held(label, base, tried, text, True), "it would draw the same as what is on screen")
                return None
            error = str(answer.get("error") or "unknown error")[:300]
            self.trace.event("failed", label=label, error=error, unseen=True, file=self.trace.file(tried), **took)
            fixed = await self._repair_unseen(tried, label, cause, error) if attempt < MAX_REPAIRS else None
            if fixed is None or fixed == tried:
                break
            tried = fixed
        self._hold_back(Held(label, base, code, f"did not draw: {error}", False), f"it did not draw: {error}")
        return None

    def _hold_back(self, held: Held, why: str) -> None:
        log.info("held back %r: %s", held.label, why)
        self.trace.event("held", label=held.label, why=why, file=self.trace.file(held.code))
        self._kept_back_open.append(held)
        self.turns.nothing(f'"{held.label}" was not shown: {why}')

    async def _repair_unseen(self, code: str, label: str, cause: str, error: str) -> str | None:
        """An edit did not draw on the hidden canvas. Have it repaired without the designer
        having seen it. Gives the repaired file, or None when there is none."""
        await self._activity("fixing", label)
        ctx = BrainContext(
            code=code,
            head_id=self.doc.head.id,
            states=self.doc.recent(40),
            handled=self.transcript.handled_text(),
            new=cause,
            project=self.project,
            turns=self._record(),
        )
        try:
            op = await self._first(self.brain.repair(ctx, f"The file failed to render: {error}"), (Edit, Rewrite))
            if op is None:
                return None
            fixed = apply_edits(code, op.edits) if isinstance(op, Edit) else op.code
            refuse_leftover(code, fixed)
            return fixed
        except PatchError:
            return None
        except asyncio.CancelledError:
            raise
        except Exception as err:
            # No repair is no reason to show a broken edit: it stays held back.
            if not self.budget.learn(str(err.__cause__ or err)):
                log.warning("the repair failed: %s", err.__cause__ or err)
            self.trace.event("error", where="repair", error=str(err.__cause__ or err))
            return None
        finally:
            await self._activity("thinking")

    async def _dropped(self, label: str, reason: str) -> None:
        """An edit could not be applied. The designer is told so only where nobody will go over
        it: where the turn gets a second look, what they are told is how that ends."""
        if self.can_try or self.project:
            return
        await self.send({"t": "drop", "id": None, "label": label, "reason": reason})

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
        self._place = found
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
                turns=self._record(),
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
            self._place = (path, new)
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
                                idle = _apply_changes(trial, op)
                                new, numbered = trial.text, trial
                            elif isinstance(op, Edit):
                                new = apply_edits(current, op.edits)
                                idle = sum(find == replace for find, replace in op.edits)
                            else:
                                new, idle = op.code, 0
                        except PatchError as err:
                            problem = str(err)
                        else:
                            if new != current:
                                await land(new, op.label)
                                part = _in_part(idle, op, op.label or _label_from(cause))
                                if part:
                                    self.trace.event("skip", label=op.label, why=part, path=path)
                                    self.turns.doubt(last[1] if last else "", part)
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
                    elif isinstance(op, (Escalate, Rethink)) and first:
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

    async def _undo(self, op: Undo, cause: str, retry: bool, pointed: Pointed | None) -> bool:
        """Take back what one state changed and keep everything done since.

        Going back to a state shows its whole file, which undoes all that came
        after it. This puts only that state's change into reverse, on the file
        as it is now (see `undo.py`). When the lines it changed were changed
        again since, the fast brain is asked to take it out by hand.
        """
        ref = op.id.strip()
        # "The last one" is the change the designer is looking at.
        target = self.doc.base.id if ref in ("last", "previous", "prev", "undo") else ref
        state = self.doc.states.get(target)
        if state is None:
            self.trace.event("skip", label=f"undo {ref}", why="no such state")
            self.turns.nothing(f"went to take back state {ref}, and there is no such state")
            return False
        before = self.doc.states.get(state.parent) if state.parent else None
        if target in self._side and target == self.doc.base.id and before is not None:
            # The change on screen was made in another file, so this file has nothing of it to put
            # into reverse. Taking it back is a step back: the page puts the other file as it was.
            log.info("undo %s: a step back to %s", target, before.id)
            jump = self.doc.jump(before.id, cause)
            self.turns.showed(jump.id, jump.label)
            self._settle_undone()
            await self.send(jump.to_msg())
            return True
        if state.kind not in ("edit", "repair") or before is None or target in self._side:
            self.trace.event("skip", label=f"undo {target}", why="not a change to this file")
            self.turns.nothing(f"went to take back state {target}, which is not a change to this file")
            return False
        code = take_back(before.code, state.code, self.doc.base.code)
        if code is None:
            self.trace.event("failed", label=f"undo {target}", error="changed again since", asked_again=retry)
            if retry:
                message = (
                    f'What state {target} "{state.label}" changed has been changed again since, so it cannot be'
                    " taken back by itself. Make the edit that takes it out, against the current file, and leave"
                    " everything else as it is."
                )
                return await self._retry_patch("", "", cause, pointed, message)
            self.turns.failed(f"Undo {state.label}", "what it changed has been changed again since")
            return False
        if code == self.doc.base.code:
            self.trace.event("skip", label=f"undo {target}", why="no longer in the file")
            self.turns.nothing(f'went to take back state {target} "{state.label}", and what it changed is no longer in the file')
            return False
        jump = self.doc.materialize(cause)
        if jump:
            self._quiet.add(jump.id)
            await self.send(jump.to_msg())
        label = f"Undid: {state.label}"
        new = self.doc.add(code, label, cause, "edit")
        self.turns.changed(new.id, label)
        log.info("state %s: %s", new.id, label)
        await self.send(new.to_msg())
        return True

    async def _retry_patch(
        self, label: str, error: str, cause: str, pointed: Pointed | None = None, message: str | None = None
    ) -> bool:
        """An edit did not match the file. Ask the fast brain to issue it again."""
        message = message or (
            f'Your edit "{label}" could not be applied: {error}. '
            "Re-issue it against the current file."
        )
        ctx = self._ctx(cause, pointed=pointed)
        return await self._consume(
            self.brain.retry(ctx, message), cause, escalate=False, retry_patch=False, shown=ctx.code, pointed=pointed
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
        self._check(self.turns.latest())
        self._wake.set()

    # -- looking again ------------------------------------------------------------

    def _check(self, turn: int | None, said_wrong: str = "") -> None:
        """Did turn `turn` go wrong? If so it gets a second look, once.

        What counts is what can be told without judging what was meant (see
        `Turns.trouble`), or the fast brain reading in the designer's words
        that an earlier change did not do it (`said_wrong`). Only the latest
        turn is gone over: an older one has been overtaken by what was said since.
        """
        if turn is None or not (self.can_try or self.project) or turn in self._checked or turn <= self._settled_upto:
            return
        if self._own_loop():
            return
        if turn != self.turns.latest() or (self.turns.elsewhere(turn) and turn not in self._turn_place):
            # Overtaken by what was said since; or made in another file that is not known here,
            # where a second look would put it right in the wrong place.
            return
        why = said_wrong or self.turns.trouble(turn)
        if why == WAITING:
            return
        if why is None:
            # Nothing went wrong for certain. Whether what is on screen is what was meant is
            # the designer's to say. The slower model is asked for its view once, and only
            # where the page measured something that speaks against the change.
            reason = self.turns.reason_to_judge(turn)
            if reason and turn not in self._judged and self.turns.measured(turn):
                self._judged.add(turn)
                self._judging += 1
                self.trace.event("judging", turn=turn, why=reason)
                self._spawn(self._judge(turn))
            return
        self._second_look(turn, why)

    async def _judge(self, turn: int) -> None:
        """Put what a turn was measured to do beside what was asked, and have the slower model
        say whether they agree. It runs after the change is on screen and holds nothing up.
        What it finds wrong is kept with the state and goes to a second look."""
        measured = self.turns.measured(turn)
        base = self.doc.base
        place = self._turn_place.get(turn)
        ctx = BrainContext(
            code=place[1] if place else base.code,
            head_id="" if place else base.id,
            states=[],
            handled="",
            new=self.turns.words(turn),
            project=place[0] if place else self.project,
            turns=self._record(),
        )
        try:
            verdict = await self._first(self.brain.judge(ctx, measured))
        except asyncio.CancelledError:
            raise
        except Exception as err:
            # No verdict is no alarm: the change stands as it is.
            if not self.budget.learn(str(err.__cause__ or err)):
                log.warning("the judge failed: %s", err.__cause__ or err)
            self.trace.event("error", where="judge", error=str(err.__cause__ or err))
            return
        finally:
            self._judging -= 1
        wrong = verdict.brief if isinstance(verdict, Rethink) else ""
        self.trace.event("judged", turn=turn, ok=not wrong, **({"why": wrong} if wrong else {}))
        if not wrong or turn != self.turns.latest() or turn in self._checked:
            return
        self.turns.doubt(measured[-1][0], wrong)
        # Should nothing come of it, nothing is said: the change is on screen, the designer has
        # not complained of it, and the judge can be mistaken.
        self._second_look(turn, wrong, quiet=True)

    def _let_pass(self, turn: int) -> None:
        """A message was sent on purpose and the fast brain did nothing about it. That is never
        the end of it: the slower model goes over it, and where it cannot, the designer is told.
        A brain with a loop of its own has already gone over it, so there the designer is told."""
        if (self.can_try or self.project) and not self._own_loop():
            self._second_look(turn, LET_PASS)
        else:
            self._spawn(self._cant(turn, ""))

    async def _cant(self, turn: int, text: str, offers: tuple[str, ...] = (), said: bool = False, keep: bool = False) -> None:
        """Nothing came of a message. Say so, and offer what can be done about it: the designer
        is never left to work out for themselves that nothing happened.

        `offers` are things the slower model said it could do instead. The first is taken with
        Return. With none, the offer is to try again or to have it thought about harder.
        """
        text = text or "I didn't change anything."
        if not said:
            self.turns.note("told the designer nothing was changed", to=turn)
        self._offers[turn] = offers
        options = [{"id": f"offer{i}", "label": offer} for i, offer in enumerate(offers)] or [
            {"id": "again", "label": "Try again"},
            {"id": "harder", "label": "Think harder"},
        ]
        message = {"t": "cant", "turn": turn, "words": self.turns.words(turn), "text": text, "options": options}
        if keep:
            # It is about an earlier message than the one now being answered: what that one puts
            # on screen must not take this away before the designer has read it.
            message["keep"] = True
        await self.send(message)

    async def _look_up(self, op: Measure | Read, found: list[tuple[str, str]]) -> None:
        """Get the slower model what it asked for, and add it to what it has found. It is told
        what came back whatever that is: a page that does not answer does not stop it."""
        if len(found) >= MAX_LOOKUPS:
            if found[-1][0] != "no more lookups":
                found.append(
                    (
                        "no more lookups",
                        f"You have looked up {MAX_LOOKUPS} things, which is all there is. Reply with an edit, <done/>, <ask> or <say>.",
                    )
                )
            return
        waiting: asyncio.Future = asyncio.get_running_loop().create_future()
        if isinstance(op, Measure):
            self._lookup_n += 1
            n, label = self._lookup_n, f"measured line {op.line}"
            self._lookups[n] = waiting
            await self.send({"t": "measure", "n": n, "line": op.line})
        elif not self.project:
            found.append((f"read {op.file}", "This design is one file, the one in <file>. There is no other to read."))
            return
        else:
            # Reads are numbered below zero, apart from the files asked for to make a change in.
            self._lookup_n += 1
            n, label = -self._lookup_n, f"read {op.file}"
            self._lookups[n] = waiting
            await self.send({"t": "need", "n": n, "from": self.project, "read": op.file})
        try:
            answer = await asyncio.wait_for(waiting, self.file_wait_s)
        except TimeoutError:
            answer = None
        finally:
            self._lookups.pop(n, None)
        if answer is None:
            text = "The page did not answer."
        elif isinstance(op, Measure):
            text = "\n".join(_measured(raw) for raw in answer[:MAX_MEASURED]) or f"Nothing on screen is written on line {op.line}."
        elif isinstance(answer, tuple):
            label, code = answer
            text = code.rstrip() if len(code) <= MAX_READ_CHARS else code[:MAX_READ_CHARS].rstrip() + "\n… (the rest is left out)"
        else:
            text = "There is no such file." + (f" Near it: {', '.join(answer)}" if answer else "")
        self.trace.event("found", what=label, text=text[:400])
        found.append((label, text))

    def _second_look(self, turn: int, why: str, quiet: bool = False) -> None:
        self._checked.add(turn)
        self.trace.event("trouble", turn=turn, words=self.turns.words(turn), why=why)
        log.info("looking again at %r: %s", self.turns.words(turn), why)
        if self._look_task and not self._look_task.done():
            self._look_task.cancel()  # it was about words that have been overtaken
            was = self._look_turn
            if was is not None and was != turn and was in self._explicit and self.turns.silent(was):
                # A message sent on purpose is never dropped without a word. The designer went
                # on before anything came of it, so they are told, and can have it tried again.
                self._spawn(self._cant(was, _stopped(self.turns.words(was)), keep=True))
        self._look_turn = turn
        self._look_task = self._spawn(self._look_again(turn, why, quiet))

    async def _try(self, base: str, code: str, wait: float | None = None) -> dict | None:
        """Have the page draw `code` out of sight and say what differs from `base` as drawn. None when it does not answer."""
        self._try_n += 1
        n = self._try_n
        waiting: asyncio.Future = asyncio.get_running_loop().create_future()
        self._tries[n] = waiting
        await self.send({"t": "try", "n": n, "base": base, "code": code})
        try:
            return await asyncio.wait_for(waiting, self.try_wait_s if wait is None else wait)
        except TimeoutError:
            log.info("the page did not say what a tried edit would change")
            return None
        finally:
            self._tries.pop(n, None)

    async def _look_again(self, turn: int, why: str, quiet: bool = False) -> None:
        """Go over a turn that went wrong, with the stronger model.

        The model is given what was asked, what was done and what the page
        measured. It may try an edit, and is shown what the page measured of
        it before it says anything is right.

        A design made from nothing is tried out of sight: nothing reaches the
        designer's screen until the model calls a try done, and the edit loop
        is not held up meanwhile. If the design has moved on by the time
        there is a fix, the fix is let go.

        A project's own page cannot draw an edit out of sight, because the
        project's dev server builds the real file. There each try is a step
        on screen, measured from the state before the first of them, and taken
        back if it is not called done. Nothing else writes while that goes on:
        words that arrive wait, as they do for the builder.

        A change that belongs to another file of the project is gone over in
        that file: the one the fast brain took it to, or the one the model
        names here with <elsewhere>. Where the code is written is not the
        designer's to know, so nothing is said of it while the file can be had.
        """
        # The other file this turn's change belongs to, when it does: its path, and its text now.
        place = self._turn_place.get(turn)
        followed = 0
        visible = not self.can_try or place is not None
        words = self.turns.words(turn)
        tries: list[Try] = []
        in_hand: tuple[str, str] | None = None  # label and file of the edit last tried, if it drew
        tried_files: dict[str, int] = {}  # each file that was tried, with the number of the try
        drew: set[str] = set()  # the tried files that the page drew and measured
        shown: State | None = None  # on a project: the try that is on screen now
        since = ""  # on a project: the state that was on screen before the first try
        held = False
        kept: tuple[str, str] | None = None  # the fast brain's own edit, held back though it drew
        found: list[tuple[str, str]] = []  # what the model looked up, and what came back
        outcome = "stopped"
        # Sent to the slower model on purpose, it is building what was asked. Otherwise it is
        # looking again at something that went wrong, and says what.
        direct = why in (ON_PURPOSE, HARDER)
        self._looking_as = "building" if direct else "checking"
        self._looking = " ".join((words if direct else why).split())[:160]
        try:
            await self._activity(self._looking_as, self._looking)
            if visible:
                while self._writing:
                    await asyncio.sleep(0.005)
                self._writing = held = True
            base = self.doc.base
            deadline = asyncio.get_running_loop().time() + self.look_budget_s
            for held in self._kept_back.pop(turn, []):
                # The edit the fast brain made was drawn out of sight already, and not shown.
                # It is the first try: the model is told what it measured, and may call it right.
                if visible or held.base != base.code or held.code in tried_files:
                    continue
                tries.append(Try(held.label, held.text))
                tried_files[held.code] = len(tries)
                self.trace.event("tried", turn=turn, label=held.label, ok=held.drew, text=held.text, held=True)
                if held.drew:
                    drew.add(held.code)
                    in_hand = kept = (held.label, held.code)
            for _ in range(MAX_TRIES + MAX_LOOKUPS + 2):
                if turn != self.turns.latest() or (not visible and self.doc.base.id != base.id):
                    outcome = "the design moved on"
                    break
                # The file being gone over: the one in hand, or the other file the change belongs to.
                path, file_text = place or (self.project, base.code)
                ctx = BrainContext(
                    code=file_text,
                    head_id="" if place else base.id,
                    states=[] if place else self.doc.recent(40),
                    handled="",
                    new=words,
                    pointed=self._turn_pointed.get(turn) or Pointed(),
                    found=tuple(found),
                    project=path,
                    turns=self._record(),
                    screen=self._on_screen(self.doc.base.id),
                )
                try:
                    left = deadline - asyncio.get_running_loop().time()
                    op = await asyncio.wait_for(self._first(self.brain.rethink(ctx, why, tries)), max(left, 0.001))
                except TimeoutError:
                    outcome = "took too long"
                    break
                if isinstance(op, (Measure, Read)):
                    # It wants to know something before it tries. That is not a try.
                    await self._look_up(op, found)
                    continue
                if isinstance(op, Ask):
                    # It cannot be done as asked, or it is not clear what is meant. The designer
                    # is told why, with what could be done instead to choose from.
                    outcome = "asked"
                    if not tries:
                        self.turns.note("looked again", to=turn)
                    self.turns.said(op.text, to=turn)
                    await self._cant(turn, op.text, op.options, said=True)
                    break
                if isinstance(op, Fine) or (isinstance(op, Done) and not tries):
                    # "Done" before anything was tried can only mean that nothing needs doing.
                    outcome = "fine as it is"
                    self.turns.note("looked again, and what is on screen does what was asked", to=turn)
                    break
                if isinstance(op, Say):
                    outcome = "said"
                    if not tries:
                        self.turns.note("looked again", to=turn)
                    self.turns.said(op.text, to=turn)
                    await self.send({"t": "say", "text": op.text})
                    if self.speak:
                        await self.speak(op.text)
                    break
                if isinstance(op, Elsewhere):
                    # The change belongs to another file. The look goes on there, with nothing said:
                    # only when that file cannot be had is the designer told where the change belongs.
                    pointed = self._turn_pointed.get(turn)
                    hint, about = self._open_hint(op, pointed, path, file_text)
                    can = self.can_fetch and visible and not tries and followed < MAX_FOLLOWS
                    got = await self._fetch(path, hint) if can else None
                    if got is not None:
                        followed += 1
                        place = self._turn_place[turn] = got
                        continue
                    outcome = "said"
                    self.turns.note("looked again", to=turn)
                    self.turns.said(op.text, to=turn)
                    await self.send({"t": "say", "text": op.text, "open": hint, "words": words, **({"about": about} if about else {})})
                    if self.speak:
                        await self.speak(op.text)
                    break
                if isinstance(op, Done) and in_hand:
                    if visible:
                        outcome, shown = "fixed", None  # it is on screen already, and stays
                        if place:
                            self._turn_place[turn] = (path, in_hand[1])
                    else:
                        outcome = "fixed" if await self._land(turn, base.id, in_hand, words) else "the design moved on"
                    break
                if not isinstance(op, (Edit, Rewrite)) or len(tries) >= MAX_TRIES:
                    outcome = "gave up" if tries else "no answer"
                    break
                label = op.label or _label_from(words)
                try:
                    code = apply_edits(file_text, op.edits) if isinstance(op, Edit) else op.code
                    refuse_leftover(file_text, code)
                except PatchError as err:
                    tries.append(Try(label, f"could not be applied: {err}"))
                    self.trace.event("tried", turn=turn, label=label, ok=False, text=tries[-1].text)
                    continue
                if code == file_text:
                    tries.append(Try(label, "changed nothing in the file"))
                    self.trace.event("tried", turn=turn, label=label, ok=False, text=tries[-1].text)
                    continue
                if code in tried_files:
                    # Asking the page again would only say the same. What that try measured stands.
                    tries.append(Try(label, f"is the same edit as try {tried_files[code]}, and would measure the same"))
                    # It is in hand again only if it drew, and on a project only if it is the try on screen.
                    again = code in drew and (not visible or (shown is not None and shown.code == code))
                    in_hand = (label, code) if again else None
                    continue
                tried_files[code] = len(tries) + 1
                if visible:
                    if not since:
                        # What the designer is looking at, which is what every try is measured from.
                        jump = self.doc.materialize(words)
                        if jump:
                            self._quiet.add(jump.id)
                            await self.send(jump.to_msg())
                        since = self.doc.head.id
                        self.turns.note("looked again", to=turn)
                    answer, state = await self._show_try(turn, since, shown, label, code, words, place)
                    shown = state or shown
                else:
                    answer, state = await self._try(base.code, code), None
                    if answer is not None and not answer.get("broken"):
                        answer = parse_look(answer) if answer.get("ok") else str(answer.get("error") or "unknown error")[:300]
                    else:
                        answer = None
                if answer is None:
                    # The trying itself failed, which says nothing about the edit.
                    outcome = "the page could not try it"
                    break
                told = (
                    effect(
                        answer,
                        MAX_TRY_NAMED,
                        MAX_TRY_DETAILS,
                        # The lines of another file are not where anything in this one is written.
                        set() if place else changed_at(file_text, code),
                        self._target(self._turn_aim.get(turn), since if visible else base.id),
                    )
                    if isinstance(answer, Look)
                    else None
                )
                if told is None:
                    text = f"did not draw: {answer if isinstance(answer, str) else 'the page could not compare it'}"
                    in_hand = None
                else:
                    text, in_hand = told.text, (label, code)
                    if not told.changed:
                        # It would draw the same. What it changes in the file is what there is to go by.
                        text += f" In the file: {changed_lines(file_text, code)}."
                    drew.add(code)
                tries.append(Try(label, text))
                self.trace.event("tried", turn=turn, label=label, ok=told is not None, text=text, file=self.trace.file(code))
            else:
                outcome = "gave up" if tries else "no answer"
            if shown is not None:
                # A try is still on screen and was not called right.
                await self._take_back(since, shown, words)
            if kept and outcome in ("gave up", "no answer", "the page could not try it", "took too long") and self.turns.silent(turn):
                # Nothing better was found for an edit that was held back for drawing the same.
                # That is not proof that it is wrong: the page cannot measure everything an edit
                # does. So it is not thrown away. The designer gets it, with what was measured,
                # which says that nothing they can see changed, and judges it themselves.
                if await self._land(turn, base.id, kept, words, "looked again and found nothing better"):
                    outcome = "shown as it was"
            count = f"{len(tries)} edit{'' if len(tries) == 1 else 's'}"
            if outcome == "gave up":
                where = "" if visible else " out of sight"
                self.turns.note(f"looked again and tried {count}{where}; none did what was asked", to=turn)
            if turn in self._explicit and outcome != "the design moved on" and self.turns.silent(turn):
                # The words were sent on purpose and there is nothing to show for them.
                said = {
                    "gave up": f"I couldn't do that. Tried {count}; none did it.",
                    "fine as it is": "I didn't change anything: it looks to be that way already.",
                    "took too long": "That took too long, so I stopped. Nothing was changed.",
                }
                await self._cant(turn, said.get(outcome, ""))
            elif turn in self._explicit and outcome == "the design moved on" and self.turns.silent(turn):
                # The designer went on, or went back, before anything came of it. That is said too.
                await self._cant(turn, _stopped(words), keep=True)
            elif outcome == "gave up" and not quiet:
                await self.send(
                    {"t": "drop", "id": None, "label": _label_from(words), "reason": f"Tried {count}; none did it."}
                )
        except asyncio.CancelledError:
            outcome = "overtaken"
            raise
        except Exception as err:
            outcome = "error"
            if not self.budget.learn(str(err.__cause__ or err)):
                log.exception("second look failed")
            self.trace.event("error", where="second look", error=str(err.__cause__ or err))
            await self._problem(err)
        finally:
            self._looking = ""
            if held:
                self._writing = False
                self._wake.set()
            self.trace.event("looked", turn=turn, outcome=outcome, tries=len(tries), visible=visible)
            log.info("second look at %r: %s after %d tries", words, outcome, len(tries))
        await self._activity("thinking" if self._calls else "idle")

    async def _show_try(
        self,
        turn: int,
        since: str,
        shown: State | None,
        label: str,
        code: str,
        words: str,
        place: tuple[str, str] | None = None,
    ) -> tuple[Look | str | None, State | None]:
        """Put a try on screen on a project's page and wait for the page's word on it.

        Gives what the page measured, or why the try did not draw, or None when
        the page said nothing; and the state the try became, when it is on
        screen. It takes the place of the try before it, and is measured from
        `since`, the state from before any of them.

        With `place`, the try changes that other file of the project, from its
        text as it was before any try: this file stays as it is, as for any
        change made in another file.
        """
        path = place[0] if place else ""
        state = self.doc.add(self.doc.head.code if place else code, label, words, "edit")
        if turn in self._turn_aim:
            self._state_aim[state.id] = self._turn_aim[turn]
        message: dict = {**state.to_msg(), "since": since}
        if place:
            message["side"] = {"path": path, "before": place[1], "code": code}
            self._side.add(state.id)
        if shown is not None:
            message["replaces"] = shown.id
        waiting: asyncio.Future = asyncio.get_running_loop().create_future()
        self._watch[state.id] = waiting
        log.info("state %s: %s (a try on a second look)", state.id, label)
        await self.send(message)
        try:
            answer = await asyncio.wait_for(waiting, self.try_wait_s)
        except TimeoutError:
            log.info("the page did not say what a try did")
            answer = None
        finally:
            self._watch.pop(state.id, None)
        if isinstance(answer, str):
            # It did not draw, and the page kept what it was showing.
            self.doc.discard(state.id)
            self._side.discard(state.id)
            return answer, None
        if shown is not None:
            # It is on screen in place of the try before it.
            self.doc.discard(shown.id)
            self._side.discard(shown.id)
            self.turns.changed(state.id, label, replaces=shown.id, path=path)
        else:
            self.turns.changed(state.id, label, to=turn, path=path)
        # The page's reading came in before the try was on record: put it with it now.
        was = self.doc.states.get(since)
        edited = None if place or not was else changed_at(was.code, code)
        told = effect(answer, edited=edited) if isinstance(answer, Look) else None
        if told:
            self.turns.seen(state.id, told)
        return answer, state

    async def _take_back(self, since: str, shown: State, words: str) -> None:
        """A try on a project's page was not right: put back what was there before it."""
        self.turns.dropped(shown.id, "taken back, it did not do what was asked")
        if since not in self.doc.states:
            return
        jump = self.doc.jump(since, words)
        self._quiet.add(jump.id)  # the designer saw the try come; its going is no news
        await self.send(jump.to_msg())

    @staticmethod
    async def _first(stream: AsyncIterator[Op], kinds: tuple[type, ...] | None = None) -> Op | None:
        """The first operation of a reply, or the first of `kinds`. A second look says one thing at a time."""
        try:
            async for op in stream:
                if kinds is None or isinstance(op, kinds):
                    return op
            return None
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose:
                await aclose()

    async def _land(self, turn: int, base_id: str, edit: tuple[str, str], words: str, note: str = "looked again") -> bool:
        """Put a fix on screen as a step of this history, unless the design has moved on since it was tried."""
        while self._writing:
            await asyncio.sleep(0.005)
        if self.doc.base.id != base_id:
            return False
        label, code = edit
        self._writing = True
        try:
            jump = self.doc.materialize(words)
            if jump:
                self._quiet.add(jump.id)
                await self.send(jump.to_msg())
            state = self.doc.add(code, label, words, "edit")
            if turn in self._turn_aim:
                self._state_aim[state.id] = self._turn_aim[turn]
            self.turns.note(note, to=turn)
            self.turns.changed(state.id, label, to=turn)
            log.info("state %s: %s (second look)", state.id, label)
            await self.send(state.to_msg())
        finally:
            self._writing = False
            self._wake.set()
        return True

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
            turns=self._record(),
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
