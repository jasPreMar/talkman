"""The version of a file to commit, when a merge could not make it.

A story's file can hold two kinds of change: those to the data the story is shown with, which
are for looking and are not committed, and those made with a change to the design, to keep the
story working with it, which are. The host makes the version to commit by merging the second
kind onto the last commit. When a change of each kind landed on the very same words, no merge
can tell them apart, and the slower model is asked to: it is given the file as it was committed
and each change to carry over, as the file was on disk before and after it.

Nothing here is shown to the designer. With no usable answer the file is left out of the commit.
"""

from __future__ import annotations

import logging
import re
from collections import Counter

from .patching import leftover
from .preview import Complete, extract_code

log = logging.getLogger("pablo.reconcile")

RECONCILE_SYSTEM = """\
You bring changes over from one version of a file to another.

You are given a file, and one or more changes. Each change is shown as another version of the same file, before and after the change was made. That other version differs from the file you are given in ways that are not part of the change: leave those differences out.

Make each change on the file you are given, in the order they come, and nothing else. A change may add something, take something away, or reword it. Where the lines it touches read differently in your file, keep your file's reading and add only what the change added.

- Reply with the whole file, ready to save. No commentary and no code fence.
- Keep every line the changes do not touch exactly as it is in the file you are given.
"""


def render(path: str, original: str, steps: list[tuple[str, str]]) -> str:
    def block(tag: str, text: str) -> str:
        return f"<{tag}>\n{text if text.endswith(chr(10)) or not text else text + chr(10)}</{tag}>"

    body = original if original.endswith("\n") or not original else original + "\n"
    parts = [f'<file path="{path}">\n{body}</file>']
    parts += [f"<change>\n{block('before', before)}\n{block('after', after)}\n</change>" for before, after in steps]
    return "\n\n".join(parts) + "\n"


def _steps(raw: object) -> list[tuple[str, str]]:
    if not isinstance(raw, list):
        return []
    return [
        (step["before"], step["code"])
        for step in raw
        if isinstance(step, dict) and isinstance(step.get("before"), str) and isinstance(step.get("code"), str)
    ]


_WORD = re.compile(r"[A-Za-z0-9_$]+|[^\sA-Za-z0-9_$]")


def _words(text: str) -> Counter[str]:
    return Counter(_WORD.findall(text))


def _foreign(text: str, original: str, steps: list[tuple[str, str]]) -> bool:
    """Does the answer hold something that is neither in the committed file nor added by a change?

    The answer is not taken on the model's word. All it may be made of is the file it was given and
    what the changes added, counted word by word: a word of the data that was to be left out, or one
    of the model's own, is in neither, and the file is then left out of the commit.
    """
    allowed = _words(original)
    for before, after in steps:
        allowed += _words(after) - _words(before)
    return bool(_words(text) - allowed)


async def answer(msg: dict, complete: Complete) -> dict:
    """The reply to the page's request: the file with the changes made on it, or None."""
    number, path, original = msg.get("n"), msg.get("path"), msg.get("original")
    steps = _steps(msg.get("steps"))
    nothing = {"t": "reconciled", "n": number, "text": None}
    if not isinstance(path, str) or not isinstance(original, str) or not steps:
        return nothing
    try:
        text = extract_code(await complete(RECONCILE_SYSTEM, render(path, original, steps)))
    except Exception:  # noqa: BLE001 - the page is waiting on an answer either way
        log.exception("making the version of %s to commit failed", path)
        return nothing
    if not text.strip() or text.strip() == original.strip() or leftover(original, text) or _foreign(text, original, steps):
        log.info("no usable version of %s to commit came back", path)
        return nothing
    return {"t": "reconciled", "n": number, "text": text}
