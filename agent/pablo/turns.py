"""The conversation as it went.

A model asked about the designer's newest words used to be given their
earlier words run together and nothing else: not what Pablo did about them,
not whether it worked, not what Pablo said back. Each question was the
first one. This keeps the conversation as turns: what the designer said,
what Pablo did about it, what the page then measured on screen (see
`seen.py`), and what Pablo said. Every question to a model carries the
latest of them.

What a change did is taken from the page's measurement and never from the
label the model gave it, so a change that showed nothing is on record as
that.

Nothing here knows what is being designed or what was asked for: every turn
and every outcome is kept alike.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from .seen import Effect

KEEP = 40
"""Turns kept. Far more than a question is given: the rest is for looking back."""
MAX_TURNS = 12
"""Turns a question is given, at most."""
MAX_CHARS = 2400
"""How long the turns given to a question may run, in all. The oldest go first."""
MAX_WORDS = 300
"""How much of one turn's words is given. The end of them is kept."""
MAX_TEXT = 240
"""How much is given of one measured effect, one reason, or one thing Pablo said."""

WAITING = "waiting"
"""Said of a turn that cannot be judged yet: the page has not measured what it made."""

# Why nothing was done about words, as the edit loop records it, in a sentence.
_NOTHING_DONE = {
    "nothing to do": "did nothing: judged there was nothing to do yet",
    "answered, nothing done": "tried, and nothing came of it",
    "cut": "did not get to these words: too many were waiting",
}


@dataclass
class Deed:
    """One thing Pablo did."""

    kind: str  # changed | showed | said | failed | nothing | note
    id: str = ""
    """The state it made, when it made one."""
    label: str = ""
    text: str = ""
    """What was said, why it failed, or what came to nothing."""
    path: str = ""
    """The other file of the project the change was made in."""
    effect: Effect | None = None
    """What the page measured on screen afterwards. None until it reports."""
    gone: str = ""
    """Why the state is no longer part of the design, when it is not."""
    detail: str = ""
    """What the page measured, at more length than the designer is shown: what a judge goes by."""
    doubt: str = ""
    """In what way the state is not what its name says, when that is known."""
    undone: bool = False
    """The designer has gone back from this state: it is not in the file or on screen as things
    stand. Set when the record is handed out, from where the designer is then."""


@dataclass
class Turn:
    words: str = ""
    why: str = ""
    """How the edit loop accounted for the words: acted, nothing to do, and so on."""
    deeds: tuple[Deed, ...] = ()
    goes_on: bool = False
    """The words are the rest of a sentence whose beginning was already acted on."""
    open: bool = False
    """Still under way: the words it answers are the ones now being asked about."""


@dataclass
class _Kept:
    n: int
    words: str
    why: str
    goes_on: bool
    deeds: list[Deed]


class Turns:
    def __init__(self, keep: int = KEEP) -> None:
        self.keep = keep
        self._turns: list[_Kept] = []
        self._open: list[Deed] = []
        self._n = 0

    # -- what Pablo did -----------------------------------------------------

    def _find(self, id: str) -> tuple[list[Deed], int] | None:
        for deeds in [self._open, *(turn.deeds for turn in reversed(self._turns))]:
            for i, deed in enumerate(deeds):
                if deed.id == id:
                    return deeds, i
        return None

    def _turn(self, n: int | None) -> _Kept | None:
        return next((turn for turn in reversed(self._turns) if turn.n == n), None)

    def _deeds(self, to: int | None) -> list[Deed]:
        """Where a deed goes: with the words now in hand, or with turn `to`, which it is about."""
        turn = self._turn(to)
        return turn.deeds if turn else self._open

    def changed(
        self,
        id: str,
        label: str,
        *,
        replaces: str | None = None,
        path: str = "",
        after: str | None = None,
        to: int | None = None,
    ) -> None:
        """A state was made. `replaces` names the state it takes the place of (more of the
        same step), `after` the state it stands in for (a repair of one that did not draw)."""
        deed = Deed("changed", id=id, label=label, path=path)
        found = self._find(replaces or after) if replaces or after else None
        if found and replaces:
            found[0][found[1]] = deed
        elif found:
            found[0].insert(found[1] + 1, deed)
        else:
            self._deeds(to).append(deed)

    def showed(self, id: str, label: str) -> None:
        """An earlier state was put back on screen, as state `id`."""
        self._open.append(Deed("showed", id=id, label=label))

    def said(self, text: str, *, to: int | None = None) -> None:
        self._deeds(to).append(Deed("said", text=text))

    def failed(self, label: str, reason: str) -> None:
        """An edit was written and could not be applied."""
        self._open.append(Deed("failed", label=label, text=reason))

    def nothing(self, text: str) -> None:
        """Something was attempted and came to nothing, in a few words."""
        self._open.append(Deed("nothing", text=text))

    def note(self, text: str, *, to: int | None = None) -> None:
        """Something worth keeping that is neither a change nor a failure, in a few words."""
        self._deeds(to).append(Deed("note", text=text))

    def dropped(self, id: str, reason: str) -> None:
        """A state is no longer part of the design: it did not draw, or should never have been made."""
        found = self._find(id)
        if found:
            found[0][found[1]].gone = reason

    def joined(self, id: str, into: str) -> None:
        """State `id` was the first part of a step that state `into` now holds whole: one
        instruction stays one state. What the page measured for that part is kept with the whole."""
        found = self._find(id)
        if not found:
            return
        part = found[0].pop(found[1])
        whole = self._find(into)
        if not whole:
            return
        deed = whole[0][whole[1]]
        deed.path = deed.path or part.path
        shown = lambda effect: bool(effect) and (effect.changed or effect.unseen)  # noqa: E731
        if shown(part.effect) and shown(deed.effect):
            both = replace(deed.effect, changed=part.effect.changed or deed.effect.changed, text=f"{part.effect.text} {deed.effect.text}")
            deed.effect, deed.detail = both, f"{part.detail or part.effect.text} {deed.detail or deed.effect.text}"
        elif shown(part.effect) or not deed.effect:
            # The last part drew nothing, or was not measured: what the step did is what the part before it did.
            deed.effect, deed.detail = part.effect, part.detail

    def seen(self, id: str, effect: Effect, detail: str = "") -> None:
        """What the page measured on screen for a state, and the same at more length."""
        found = self._find(id)
        if found:
            found[0][found[1]].effect = effect
            found[0][found[1]].detail = detail or effect.text

    def doubt(self, id: str, text: str) -> None:
        """A state is not what its name says: part of it did nothing, or it is not what was asked."""
        found = self._find(id)
        if found:
            found[0][found[1]].doubt = text

    def measured(self, n: int) -> list[tuple[str, str, str]]:
        """What turn `n` put on screen that the page has measured: each state, its name and the measurement."""
        turn = self._turn(n)
        states = [deed for deed in (turn.deeds if turn else []) if deed.kind in ("changed", "showed") and not deed.gone]
        return [(deed.id, deed.label, deed.detail) for deed in states if deed.effect is not None]

    def reason_to_judge(self, n: int) -> str | None:
        """What the page measured that speaks against turn `n` being what was asked, if anything.

        Whether a change is what was meant is for the designer, who is looking at it. A model
        is asked for its view only where a measurement gives a reason to doubt the change:
        part of its edit left the file as it was; it changed something, in itself, outside what
        was pointed at; or it drew nothing, and nothing that is not drawn was set either. None
        where nothing is measured against it.
        """
        turn = self._turn(n)
        states = [deed for deed in (turn.deeds if turn else []) if deed.kind in ("changed", "showed") and not deed.gone]
        measured = [deed.effect for deed in states if deed.effect is not None]
        if not measured:
            return None
        if any(deed.doubt for deed in states):
            # Known without the page: part of what the model wrote left the file as it was.
            return "part of the edit changed nothing in the file"
        if any(effect.outside for effect in measured):
            return "it changed something outside what was pointed at"
        last = measured[-1]
        if not last.changed and not last.unseen:
            return "it drew nothing"
        return None

    # -- what the designer said -----------------------------------------------

    def heard(self, words: str, why: str, *, goes_on: bool = False) -> int:
        """Words have been accounted for. What was done since the last words goes with them.
        Returns the number the turn is known by from now on."""
        deeds, self._open = self._open, []
        if goes_on and self._turns and not self._turns[-1].deeds:
            # Nothing was done about the beginning of this sentence: it is one thing said.
            before = self._turns.pop()
            words, goes_on = f"{before.words} {words}".strip(), before.goes_on
        self._n += 1
        self._turns.append(_Kept(self._n, words, why, goes_on, deeds))
        del self._turns[: -self.keep]
        return self._n

    # -- reading ---------------------------------------------------------------

    def latest(self) -> int | None:
        """The number of the latest turn, or None before there is one."""
        return self._turns[-1].n if self._turns else None

    def words(self, n: int) -> str:
        turn = self._turn(n)
        return turn.words if turn else ""

    def turn_of(self, id: str) -> int | None:
        """The turn that made state `id`."""
        return next((turn.n for turn in reversed(self._turns) if any(deed.id == id for deed in turn.deeds)), None)

    def silent(self, n: int) -> bool:
        """Is there nothing to show for turn `n`: no state of it left standing, and nothing said?"""
        turn = self._turn(n)
        if turn is None:
            return True
        standing = any(deed.kind in ("changed", "showed") and not deed.gone for deed in turn.deeds)
        return not standing and not any(deed.kind == "said" for deed in turn.deeds)

    def elsewhere(self, n: int) -> bool:
        """Did turn `n` change another file of the project?"""
        turn = self._turn(n)
        return bool(turn) and any(deed.path for deed in turn.deeds)

    def trouble(self, n: int) -> str | None:
        """What went wrong in turn `n` for certain: the words came to nothing on screen. An
        edit could not be applied or changed nothing, a state did not draw and was not
        repaired, an answer came to nothing, and nothing of the turn is left standing.

        None when the turn left something on screen, however much else it tried: whether
        that is what was asked takes judging. WAITING while the page has yet to measure it.
        A turn where the model judged there was nothing to do is not trouble by this either:
        whether that judgment was right is not something a measurement can say.
        """
        turn = self._turn(n)
        if turn is None:
            return None
        standing = [deed for deed in turn.deeds if deed.kind in ("changed", "showed") and not deed.gone]
        if standing:
            # Something of the turn is on screen. Whether it is what was asked is a question about
            # what is on screen, whatever else was tried along the way: that is for the judge,
            # once the page has measured it.
            return WAITING if standing[-1].effect is None else None
        wrong: list[str] = []
        for deed in turn.deeds:
            if deed.kind == "failed":
                wrong.append(f'the edit "{deed.label}" could not be applied: {_short(deed.text)}')
            elif deed.kind == "nothing":
                wrong.append(_short(deed.text))
            elif deed.gone:
                wrong.append(f'"{deed.label}" did not draw: {_short(deed.gone)}')
        if not turn.deeds and turn.why == "answered, nothing done":
            wrong.append("the answer came to nothing")
        return "; ".join(wrong) or None

    def recent(self, n: int = MAX_TURNS, *, standing: set[str] | None = None) -> tuple[Turn, ...]:
        """The latest turns as they stand, oldest first, with what is under way last.

        `standing` is the states that are part of the design as the designer sees it now. A
        state that is not among them was gone back from, and is told as undone.
        """

        def copy(deed: Deed) -> Deed:
            undone = standing is not None and bool(deed.id) and not deed.gone and deed.id not in standing
            return replace(deed, undone=undone)

        closed = self._turns[-n:] if n > 0 else []
        out = [Turn(t.words, t.why, tuple(copy(deed) for deed in t.deeds), t.goes_on) for t in closed]
        if self._open:
            out.append(Turn(deeds=tuple(copy(deed) for deed in self._open), open=True))
        return tuple(out)

    def undone(self, standing: set[str]) -> set[int]:
        """The turns whose changes the designer has gone back from, every one of them."""
        out: set[int] = set()
        for turn in self._turns:
            made = [deed.id for deed in turn.deeds if deed.kind in ("changed", "showed") and not deed.gone]
            if made and not any(id in standing for id in made):
                out.add(turn.n)
        return out

    def load(self, states: list[dict]) -> None:
        """Make the record again from saved states, when a session is picked up.

        A state keeps the words that caused it and what it was measured to do,
        so the turns that changed something come back. Words nothing was done
        about, and what Pablo said, were not saved and do not.
        """
        self._turns.clear()
        self._open.clear()
        cause = ""
        for raw in states:
            words = str(raw.get("cause") or "")
            kind = raw.get("kind")
            if kind == "start" or not words:
                continue
            if self._open and words != cause:
                self.heard(cause, "acted")
            cause = words
            id, label = str(raw.get("id") or ""), str(raw.get("label") or "")
            if kind == "jump":
                self.showed(id, label)
            else:
                side = raw.get("side")
                self.changed(id, label, path=str(side.get("path") or "") if isinstance(side, dict) else "")
            told = raw.get("effect")
            if isinstance(told, dict) and isinstance(told.get("text"), str):
                self.seen(id, Effect(bool(told.get("changed")), told["text"]))
        if self._open:
            self.heard(cause, "acted")


# -- telling it ------------------------------------------------------------------


def _short(text: str, limit: int = MAX_TEXT) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _deed(deed: Deed) -> str:
    if deed.kind in ("changed", "showed"):
        made = f'made {deed.id} "{deed.label}"' if deed.kind == "changed" else f'showed an earlier state again as {deed.id} "{deed.label}"'
        if deed.path:
            made += f" in {deed.path}"
        if deed.gone:
            return f"{made}, which is gone: {_short(deed.gone)}"
        if deed.undone:
            then = f" On screen then: {_short(deed.effect.text)}" if deed.effect else ""
            return f"{made}, which the designer has since undone: it is not in the file or on screen now.{then}"
        doubt = f" In doubt: {_short(deed.doubt)}" if deed.doubt else ""
        return f"{made}. On screen: {_short(deed.effect.text) if deed.effect else 'not measured.'}{doubt}"
    if deed.kind == "said":
        return f'said "{_short(deed.text)}"'
    if deed.kind == "failed":
        return f'tried "{deed.label}" and could not apply it: {_short(deed.text)}'
    return _short(deed.text)


def _turn(turn: Turn) -> str:
    lines = []
    if turn.words:
        words = " ".join(turn.words.split())
        if len(words) > MAX_WORDS:
            cut = words[-MAX_WORDS:]
            words = "…" + (cut[cut.find(" ") + 1 :] if " " in cut else cut)
        lines.append(f"{'designer, going on' if turn.goes_on else 'designer'}: {words}")
    who = "pablo, so far for the new words" if turn.open else "pablo"
    lines += [f"{who}: {_deed(deed)}" for deed in turn.deeds]
    if turn.words and not turn.deeds:
        lines.append(f"pablo: {_NOTHING_DONE.get(turn.why, 'did nothing')}")
    return "\n".join(lines)


def caveats(turns: tuple[Turn, ...]) -> dict[str, str]:
    """For each state that is not what its name says, in what way. A name is what the model
    meant to do, and it is the name that the list of states shows."""
    out: dict[str, str] = {}
    for turn in turns:
        for deed in turn.deeds:
            if not deed.id:
                continue
            if deed.gone:
                out[deed.id] = "taken back"
            elif deed.undone:
                out[deed.id] = "undone"
            elif deed.doubt:
                out[deed.id] = f"in doubt: {_short(deed.doubt, 120)}"
    return out


def render(turns: tuple[Turn, ...], *, max_turns: int = MAX_TURNS, max_chars: int = MAX_CHARS) -> str:
    """The latest turns as a model is given them, oldest first.

    Whole turns only, the newest kept first when there is not room for all.
    The newest is always given, however long.
    """
    kept: list[str] = []
    room = max_chars
    for turn in reversed(turns[-max_turns:] if max_turns > 0 else ()):
        text = _turn(turn)
        if not text:
            continue
        if kept and len(text) + 1 > room:
            break
        kept.append(text)
        room -= len(text) + 1
    return "\n".join(reversed(kept))
