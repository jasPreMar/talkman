"""The design document: every state that has been sent to the screen.

States are a recording. Going back to an earlier state appends a `jump` state
that carries the earlier code, so nothing is ever deleted and a replay shows
the session as it happened.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

BACK = "Back to: "


@dataclass
class State:
    id: str
    parent: str | None
    code: str
    label: str
    cause: str
    kind: str  # start | edit | jump | repair

    def to_msg(self) -> dict:
        return {"t": "state", **asdict(self)}


class Doc:
    def __init__(self) -> None:
        self.states: dict[str, State] = {}
        self.order: list[str] = []
        self._n = 0
        self._rewound: str | None = None

    # -- reading ----------------------------------------------------------

    @property
    def empty(self) -> bool:
        return not self.order

    @property
    def head(self) -> State:
        return self.states[self.order[-1]]

    @property
    def base(self) -> State:
        """The state the next edit builds on: what the designer is looking at."""
        return self.states[self._rewound] if self._rewound else self.head

    @property
    def first_id(self) -> str:
        return self.order[0]

    @property
    def last_id(self) -> str:
        return self.order[-1]

    def standing(self) -> set[str]:
        """The states that are part of the design as the designer sees it: the one on screen
        and every state it was built on. A state the designer went back from is not among
        them, and is again when they go forward to it."""
        out: set[str] = set()
        at = self.base.id if self.order else None
        while at and at in self.states and at not in out:
            out.add(at)
            at = self.states[at].parent
        return out

    def recent(self, n: int = 40) -> list[State]:
        return [self.states[i] for i in self.order[-n:]]

    def resolve(self, ref: str) -> str:
        """Turn `first`, `last`, `previous` or an id into a state id."""
        ref = ref.strip()
        if ref == "first":
            return self.first_id
        if ref == "last":
            return self.last_id
        if ref in ("previous", "prev", "undo"):
            return self.base.parent or self.first_id
        if ref not in self.states:
            raise KeyError(ref)
        return ref

    # -- writing ----------------------------------------------------------

    def _append(self, parent: str | None, code: str, label: str, cause: str, kind: str) -> State:
        self._n += 1
        state = State(f"s{self._n}", parent, code, label, cause, kind)
        self.states[state.id] = state
        self.order.append(state.id)
        return state

    def add(self, code: str, label: str, cause: str, kind: str = "edit") -> State:
        """Append a new state on top of the head. Call materialize() first."""
        if self._rewound:
            raise RuntimeError("materialize() the rewound view before adding")
        parent = self.head.id if self.order else None
        return self._append(parent, code, label, cause, kind)

    def adopt(self, id: str, parent: str | None, code: str, label: str, cause: str, kind: str) -> State:
        """A state the page made itself, kept under the page's id. It is built on `parent`, or
        on what the designer is looking at when that is not known, and is what they look at now."""
        if parent not in self.states:
            parent = self.base.id if self.order else None
        self._rewound = None
        state = State(id, parent, code, label, cause, kind)
        self.states[id] = state
        self.order.append(id)
        digits = "".join(ch for ch in id if ch.isdigit())
        if digits:
            self._n = max(self._n, int(digits))
        return state

    def jump(self, ref: str, cause: str) -> State:
        target = self.states[self.resolve(ref)]
        self._rewound = None
        label = target.label if target.label.startswith(BACK) else BACK + target.label
        return self._append(target.id, target.code, label, cause, "jump")

    def set_view(self, id: str) -> None:
        """The designer scrubbed to this state."""
        if id not in self.states:
            return
        self._rewound = None if id == self.last_id else id

    def materialize(self, cause: str) -> State | None:
        """If the designer is looking at an earlier state, record a jump to it."""
        if not self._rewound:
            return None
        return self.jump(self._rewound, cause)

    def discard(self, id: str) -> State | None:
        """Remove a state that never reached the screen."""
        state = self.states.pop(id, None)
        if state is None:
            return None
        self.order.remove(id)
        for other in self.states.values():
            if other.parent == id:
                other.parent = state.parent
        if self._rewound == id:
            self._rewound = None
        return state

    def load(self, states: list[dict], view: str | None) -> None:
        self.states.clear()
        self.order.clear()
        self._rewound = None
        self._n = 0
        for raw in states:
            state = State(
                id=str(raw["id"]),
                parent=raw.get("parent"),
                code=raw["code"],
                label=raw.get("label", ""),
                cause=raw.get("cause", ""),
                kind=raw.get("kind", "edit"),
            )
            self.states[state.id] = state
            self.order.append(state.id)
            digits = "".join(ch for ch in state.id if ch.isdigit())
            if digits:
                self._n = max(self._n, int(digits))
        if view:
            self.set_view(view)
