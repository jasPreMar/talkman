"""Taking back one change and keeping what was done after it.

History is whole files, one for each state. Going back to a state puts its
whole file on screen, which also undoes everything done since: asked to take
out a shadow added five changes ago, that loses the four changes after it.

A change is the difference between the file before it and the file after it.
Taking it back applies that difference in reverse to the file as it is now,
and leaves every line it did not touch as it is. When a line the change
touched has been changed again since, the two cannot be told apart by lines,
and nothing is done: that is for a model to do by hand, with the file in
front of it.

Nothing here knows what the lines are.
"""

from __future__ import annotations

from difflib import SequenceMatcher

Hunk = tuple[int, int, list[str]]
"""Lines start..end of the file a change was made to, and the lines that take their place."""


def _hunks(base: list[str], other: list[str]) -> list[Hunk]:
    matcher = SequenceMatcher(None, base, other, autojunk=False)
    return [(a1, a2, other[b1:b2]) for tag, a1, a2, b1, b2 in matcher.get_opcodes() if tag != "equal"]


def _clash(mine: Hunk, theirs: Hunk) -> bool:
    """Do two changes to one file touch the same lines?"""
    a1, a2, _ = mine
    b1, b2, _ = theirs
    if a1 == a2 and b1 == b2:
        return a1 == b1  # both put lines in at the same place
    if a1 == a2:
        return b1 < a1 < b2  # lines put in inside what the other replaced
    if b1 == b2:
        return a1 < b1 < a2
    return a1 < b2 and b1 < a2


def take_back(before: str, after: str, now: str) -> str | None:
    """The file `now` without the change that turned `before` into `after`.

    None when that change cannot be told apart from what was done to the same
    lines since. When the change is no longer in the file, the file comes back
    as it is.
    """
    base, ours, theirs = after.split("\n"), now.split("\n"), before.split("\n")
    undo = _hunks(base, theirs)  # the change, in reverse
    since = _hunks(base, ours)  # what was done after it
    keep: list[Hunk] = list(since)
    for hunk in undo:
        clashing = [other for other in since if _clash(hunk, other)]
        if not clashing:
            keep.append(hunk)
        elif any(other != hunk for other in clashing):
            return None
        # Otherwise the same lines were already put back the same way: once is enough.
    out: list[str] = []
    at = 0
    for start, end, lines in sorted(keep, key=lambda hunk: (hunk[0], hunk[1])):
        out += base[at:start] + lines
        at = end
    return "\n".join(out + base[at:])


def changed_lines(before: str, after: str, max_lines: int = 10, max_chars: int = 140) -> str:
    """What differs between two files, as the lines taken out and the lines put in.

    For a change that draws nothing (what happens on a click, what a field
    accepts), this is the only evidence there is of what it did.
    """
    old, new = before.split("\n"), after.split("\n")
    said: list[str] = []
    for start, end, lines in _hunks(old, new):
        said += [f"took out `{line.strip()[:max_chars]}`" for line in old[start:end] if line.strip()]
        said += [f"put in `{line.strip()[:max_chars]}`" for line in lines if line.strip()]
    if len(said) > max_lines:
        return "; ".join(said[:max_lines]) + f" and {len(said) - max_lines} more lines"
    return "; ".join(said)


def changed_at(before: str, after: str) -> set[int]:
    """The lines of `after`, counted from 1, that the change put in or rewrote. Lines that were
    only taken out leave nothing of their own, so the lines on either side stand for them."""
    old, new = before.split("\n"), after.split("\n")
    lines: set[int] = set()
    for tag, _, _, b1, b2 in SequenceMatcher(None, old, new, autojunk=False).get_opcodes():
        if tag == "equal":
            continue
        lines.update(range(b1 + 1, b2 + 1) if b2 > b1 else {b1, b1 + 1})
    return {line for line in lines if 1 <= line <= len(new)}
