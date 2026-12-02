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

# Why nothing was done about words, as the edit loop records it, in a sentence.
_NOTHING_DONE = {
    "nothing to do": "did nothing: judged there was nothing to do yet",
    "answered, nothing done": "tried, and nothing came of it",
    "cut": "did not get to these words: too many were waiting",
}


@dataclass
class Deed:
    """One thing Pablo did."""

    kind: str  # changed | showed | said | failed | nothing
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


class Turns:
    def __init__(self, keep: int = KEEP) -> None:
        self.keep = keep
        self._turns: list[tuple[str, str, bool, list[Deed]]] = []
        self._open: list[Deed] = []

    # -- what Pablo did -----------------------------------------------------

    def _find(self, id: str) -> tuple[list[Deed], int] | None:
        for deeds in [self._open, *(turn[3] for turn in reversed(self._turns))]:
            for i, deed in enumerate(deeds):
                if deed.id == id:
                    return deeds, i
        return None

    def changed(self, id: str, label: str, *, replaces: str | None = None, path: str = "", after: str | None = None) -> None:
        """A state was made. `replaces` names the state it takes the place of (more of the
        same step), `after` the state it stands in for (a repair of one that did not draw)."""
        deed = Deed("changed", id=id, label=label, path=path)
        found = self._find(replaces or after) if replaces or after else None
        if found and replaces:
            found[0][found[1]] = deed
        elif found:
            found[0].insert(found[1] + 1, deed)
        else:
            self._open.append(deed)

    def showed(self, id: str, label: str) -> None:
        """An earlier state was put back on screen, as state `id`."""
        self._open.append(Deed("showed", id=id, label=label))

    def said(self, text: str) -> None:
        self._open.append(Deed("said", text=text))

    def failed(self, label: str, reason: str) -> None:
        """An edit was written and could not be applied."""
        self._open.append(Deed("failed", label=label, text=reason))

    def nothing(self, text: str) -> None:
        """Something was attempted and came to nothing, in a few words."""
        self._open.append(Deed("nothing", text=text))

    def dropped(self, id: str, reason: str) -> None:
        """A state is no longer part of the design: it did not draw, or should never have been made."""
        found = self._find(id)
        if found:
            found[0][found[1]].gone = reason

    def seen(self, id: str, effect: Effect) -> None:
        """What the page measured on screen for a state."""
        found = self._find(id)
        if found:
            found[0][found[1]].effect = effect

    # -- what the designer said -----------------------------------------------

    def heard(self, words: str, why: str, *, goes_on: bool = False) -> None:
        """Words have been accounted for. What was done since the last words goes with them."""
        deeds, self._open = self._open, []
        if goes_on and self._turns and not self._turns[-1][3]:
            # Nothing was done about the beginning of this sentence: it is one thing said.
            before, _, was_going_on, _ = self._turns.pop()
            words, goes_on = f"{before} {words}".strip(), was_going_on
        self._turns.append((words, why, goes_on, deeds))
        del self._turns[: -self.keep]

    # -- reading ---------------------------------------------------------------

    def recent(self, n: int = MAX_TURNS) -> tuple[Turn, ...]:
        """The latest turns as they stand, oldest first, with what is under way last."""
        closed = self._turns[-n:] if n > 0 else []
        out = [Turn(words, why, tuple(replace(deed) for deed in deeds), goes_on) for words, why, goes_on, deeds in closed]
        if self._open:
            out.append(Turn(deeds=tuple(replace(deed) for deed in self._open), open=True))
        return tuple(out)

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
                self.changed(id, label)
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
        return f"{made}. On screen: {_short(deed.effect.text) if deed.effect else 'not measured.'}"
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
