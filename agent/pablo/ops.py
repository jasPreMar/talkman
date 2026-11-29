"""Incremental parser that turns streamed model text into operations.

The model answers in a small tag format (see prompts.py). Operations are
emitted the moment their closing tag arrives, so the first edit of a response
can reach the screen while the model is still writing the second.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Edit:
    label: str
    edits: list[tuple[str, str]] = field(default_factory=list)


@dataclass(frozen=True)
class Rewrite:
    label: str
    code: str


@dataclass(frozen=True)
class Show:
    id: str


@dataclass(frozen=True)
class Replay:
    pass


@dataclass(frozen=True)
class Say:
    text: str


@dataclass(frozen=True)
class Escalate:
    brief: str


Op = Edit | Rewrite | Show | Replay | Say | Escalate

_OPEN = re.compile(r"<(edit|rewrite|show|replay|say|escalate)\b([^>\n]*)>")
_BLOCK = re.compile(
    r"<{5,9} SEARCH[^\n]*\n(.*?)\n={5,9}[ \t]*\n(.*?)\n?>{5,9} REPLACE", re.DOTALL
)
_EMPTY_SEARCH_BLOCK = re.compile(r"<{5,9} SEARCH[^\n]*\n={5,9}[ \t]*\n", re.DOTALL)
_ATTR = re.compile(r'(\w+)\s*=\s*"([^"]*)"')
_FENCE = re.compile(r"^\s*```[\w-]*\n(.*?)\n?```\s*$", re.DOTALL)


class OpParser:
    def __init__(self) -> None:
        self._buf = ""

    def feed(self, chunk: str) -> list[Op]:
        self._buf += chunk
        out: list[Op] = []
        while True:
            m = _OPEN.search(self._buf)
            if not m:
                # Keep only a tail that could still become an opening tag.
                idx = self._buf.rfind("<")
                self._buf = self._buf[idx:] if idx >= 0 else ""
                break
            name = m.group(1)
            attrs = dict(_ATTR.findall(m.group(2)))
            if name in ("show", "replay"):
                self._buf = self._buf[m.end() :]
                if name == "replay":
                    out.append(Replay())
                elif attrs.get("id"):
                    out.append(Show(attrs["id"]))
                continue
            close = f"</{name}>"
            end = self._buf.find(close, m.end())
            if end < 0:
                self._buf = self._buf[m.start() :]
                break
            body = self._buf[m.end() : end]
            self._buf = self._buf[end + len(close) :]
            op = self._build(name, attrs, body)
            if op is not None:
                out.append(op)
        return out

    def close(self) -> list[Op]:
        """End of stream. Anything still incomplete is dropped."""
        self._buf = ""
        return []

    @staticmethod
    def _build(name: str, attrs: dict[str, str], body: str) -> Op | None:
        label = attrs.get("label", "").strip() or "Edit"
        if name == "edit":
            if _EMPTY_SEARCH_BLOCK.search(body):
                return None
            pairs = [(s, r) for s, r in _BLOCK.findall(body)]
            return Edit(label, pairs) if pairs else None
        if name == "rewrite":
            fenced = _FENCE.match(body)
            code = fenced.group(1) if fenced else body.strip("\n")
            return Rewrite(label, code + "\n") if code.strip() else None
        if name == "say":
            return Say(body.strip()) if body.strip() else None
        if name == "escalate":
            return Escalate(body.strip()) if body.strip() else None
        return None
