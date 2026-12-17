"""A record of one session, written as it happens.

When Talkman does the wrong thing, or nothing, what the designer saw is not
enough to say why. This keeps the rest: every word as it was heard, every
question put to a model and the answer exactly as it came back, and what the
edit loop did with it, including what it decided not to do.

One file for each room, in Talkman's own folder under `traces/`, one JSON object
on each line. Every event has `n` (its number), `at` (the time) and `e` (what
kind it is). A file's text is written once, as a `file` event, and named by
its hash wherever it is meant.

    uv run python -m talkman.trace            the latest session, as a timeline
    uv run python -m talkman.trace --list     the sessions that are kept
    uv run python -m talkman.trace <file>     one of them

It holds the designer's words and code, and stays on this machine. Set
`TALKMAN_TRACE=0` to keep no record.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import sys
import time
from collections.abc import Callable
from pathlib import Path

log = logging.getLogger("talkman.trace")

KEEP = 40
"""How many sessions are kept. The oldest go when a new one starts."""
OFF = ("0", "off", "false", "no")


class Trace:
    def __init__(self, path: Path | None, clock: Callable[[], float] = time.time) -> None:
        """With no path nothing is written, and events are still numbered."""
        self.path = path
        self._clock = clock
        self._n = 0
        self._files: set[str] = set()
        self._out = None

    def event(self, kind: str, /, **fields) -> int:
        """Record one event. Returns its number, for a later event to refer to."""
        self._n += 1
        if self.path is not None:
            self._write({"n": self._n, "at": round(self._clock(), 3), "e": kind, **fields})
        return self._n

    def file(self, code: str) -> str:
        """A short name for this text. The text itself is written the first time it is named."""
        name = hashlib.sha1(code.encode()).hexdigest()[:10]
        if name not in self._files:
            self._files.add(name)
            self.event("file", hash=name, code=code)
        return name

    def _write(self, record: dict) -> None:
        try:
            if self._out is None:
                self.path.parent.mkdir(parents=True, exist_ok=True)
                self._out = self.path.open("a", encoding="utf-8")
            self._out.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")
            self._out.flush()
        except OSError:
            # A record that cannot be kept must not stop the session it is a record of.
            log.exception("the session record cannot be written; carrying on without it")
            self.path = None

    def close(self) -> None:
        if self._out is not None:
            self._out.close()
            self._out = None


def folder(home: Path) -> Path:
    return home / "traces"


def open_trace(home: Path, room: str, keep: int = KEEP) -> Trace:
    """The record for a room that has just opened."""
    if os.getenv("TALKMAN_TRACE", "").strip().lower() in OFF:
        return Trace(None)
    where = folder(home)
    try:
        where.mkdir(parents=True, exist_ok=True)
        kept = sorted(where.glob("*.jsonl"), key=lambda p: p.stat().st_mtime)
        for old in kept[: max(0, len(kept) - (keep - 1))]:
            old.unlink(missing_ok=True)
    except OSError:
        log.exception("the folder for session records cannot be used; keeping no record")
        return Trace(None)
    name = re.sub(r"[^A-Za-z0-9]+", "-", room).strip("-") or "room"
    return Trace(where / f"{time.strftime('%Y%m%d-%H%M%S')}-{name}.jsonl")


def load(path: Path) -> list[dict]:
    events = []
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        try:
            events.append(json.loads(line))
        except ValueError:
            continue  # a line cut short when the process was stopped
    return events


# -- reading -----------------------------------------------------------------

QUIET = {"file"}
"""Events that are only there to be looked up."""
QUIET_SENT = {"activity", "ready"}


def _short(text: object, limit: int = 160) -> str:
    text = " ".join(str(text).split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _line(e: dict) -> str | None:
    kind = e.get("e")
    if kind in QUIET or (kind == "sent" and e.get("t") in QUIET_SENT):
        return None
    if kind == "heard":
        return f'heard    {e.get("how", ""):<7} "{e.get("text", "")}"'
    if kind == "ask":
        parts = [f'ask #{e.get("n")} {e.get("brain")} ({e.get("model")}) on {e.get("head") or "-"}: "{e.get("new", "")}"']
        for name in ("sentence", "brief", "error", "pointed", "path"):
            if e.get(name):
                parts.append(f"{name}: {_short(e[name])}")
        if e.get("turns"):
            # The end of the conversation is what the question follows.
            turns = " / ".join(e["turns"].splitlines())
            parts.append(f"turns: {'…' + turns[-300:] if len(turns) > 300 else turns}")
        if e.get("screen"):
            parts.append(f"screen: {e['screen']}")
        return "  ".join(parts)
    if kind == "reply":
        first = f', first after {e["first"]}s' if e.get("first") is not None else ""
        error = f' {e["error"]}' if e.get("error") else ""
        return f'reply    to #{e.get("ask")} {e.get("end")}{error}, {e.get("ops")} ops in {e.get("took")}s{first}: {_short(e.get("text", ""), 400)}'
    if kind == "sent":
        if e.get("t") == "state":
            extra = f' replaces {e["replaces"]}' if e.get("replaces") else ""
            side = f' in {e["side"].get("path")}' if isinstance(e.get("side"), dict) else ""
            return f'state    {e.get("id")} [{e.get("kind")}] "{e.get("label")}"{side}{extra}  from "{_short(e.get("cause", ""), 80)}"'
        rest = {k: v for k, v in e.items() if k not in ("n", "at", "e", "t")}
        return f'sent     {e.get("t")} {_short(json.dumps(rest, ensure_ascii=False), 240)}'
    if kind == "seen":
        if e.get("first"):
            return f'seen     {e.get("id")} (first look, nothing to compare with)'
        hand = ", shown by hand" if e.get("hand") else ""
        return f'seen     {e.get("id")} since {e.get("since")}{hand}: {e.get("text")}'
    if kind == "handled":
        return f'handled  "{_short(e.get("words", ""))}" ({e.get("why")})'
    rest = {k: v for k, v in e.items() if k not in ("n", "at", "e")}
    return f"{kind:<8} {_short(json.dumps(rest, ensure_ascii=False), 300)}"


def render(events: list[dict]) -> list[str]:
    """The session as a timeline: seconds since it began, then what happened."""
    if not events:
        return []
    began = events[0].get("at", 0.0)
    lines = []
    for e in events:
        line = _line(e)
        if line is not None:
            lines.append(f'{e.get("at", began) - began:8.2f}  {line}')
    return lines


def main(argv: list[str]) -> int:
    from .budget import home

    kept = sorted(folder(home()).glob("*.jsonl"), key=lambda p: p.stat().st_mtime)
    if argv[:1] == ["--list"]:
        for path in kept:
            print(f"{time.strftime('%Y-%m-%d %H:%M', time.localtime(path.stat().st_mtime))}  {path}")
        return 0
    path = Path(argv[0]) if argv else (kept[-1] if kept else None)
    if path is None:
        print(f"No session has been recorded yet in {folder(home())}.")
        return 1
    print(path)
    print("\n".join(render(load(path))))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
