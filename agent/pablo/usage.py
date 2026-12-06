"""How close each model is to its limit, as told to the page.

LiveKit Inference limits each model by itself, and differently by kind:

- A language model has a limit on tokens a minute and one on requests a
  minute. `budget.py` keeps Pablo's own count of both for each model, and
  takes the service's figures whenever it gives them.
- A speech model, heard or spoken, has a limit on connections open at once.
  The service says nothing about how many are open until it refuses one, so
  the count here is of the rooms this machine has open, each holding one.
- The project's monthly credits are one sum for every model. When they are
  used up every request is refused, whichever model it goes to.

Each of those limits, for the models in use, is a gauge: a share of the limit
from 0 to 100 with the amounts behind it. The page shows the fullest ones and
links to LiveKit's own page for the rest, which only LiveKit can show.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path

from .budget import WINDOW_S, Budgets
from .models import BRAINS, KIND_NAMES, Choices, is_local, split

log = logging.getLogger("pablo.usage")

SPEECH = ("stt", "tts")
DEFAULT_CONNECTIONS = 5
"""Connections a speech model allows at once on LiveKit's free plan. Set
`PABLO_STT_LIMIT` and `PABLO_TTS_LIMIT` to the project's own figures."""
REFUSED_FOR_S = WINDOW_S
"""How long a refused connection keeps its model showing as full."""
USAGE_URL = "https://cloud.livekit.io/projects/p_/settings/quotas"
"""LiveKit Cloud's Usage and limits page, which opens on the signed-in project.
Set `PABLO_USAGE_URL` to point somewhere else."""


def _alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True  # it is there, and belongs to someone else
    return True


def _write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    scratch = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    scratch.write_text(json.dumps(data))
    os.replace(scratch, path)


def _read(path: Path) -> dict:
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


class Rooms:
    """Which speech models each open room on this machine holds a connection to.

    Every room runs in a process of its own and writes a small file named
    after it. A file whose process has gone is cleared away by whoever reads next."""

    def __init__(
        self,
        folder: str | Path | None = None,
        *,
        pid: int | None = None,
        alive: Callable[[int], bool] = _alive,
        changed: Callable[[], None] | None = None,
    ) -> None:
        self._folder = Path(folder) if folder else None
        self._pid = pid or os.getpid()
        self._alive = alive
        self._mine: dict[str, str] = {}
        self.changed = changed

    def hold(self, **models: str | None) -> None:
        """This room's connections are now these: a model for each kind that has one open."""
        mine = {kind: model for kind, model in models.items() if model}
        if mine == self._mine:
            return
        self._mine = mine
        if self._folder:
            try:
                _write(self._folder / f"{self._pid}.json", mine)
            except OSError as err:
                log.warning("cannot share this room's connections in %s (%s)", self._folder, err)
                self._folder = None
        if self.changed:
            self.changed()

    def leave(self) -> None:
        """This room is closing."""
        self._mine = {}
        if self._folder:
            (self._folder / f"{self._pid}.json").unlink(missing_ok=True)

    def open(self, kind: str) -> dict[str, int]:
        """How many connections are open to each model of `kind`, over every room."""
        rooms = [self._mine]
        if self._folder:
            rooms = []
            try:
                files = list(self._folder.glob("*.json"))
            except OSError:
                files = []
            for file in files:
                if not file.stem.isdigit():
                    continue
                if not self._alive(int(file.stem)):
                    file.unlink(missing_ok=True)
                    continue
                rooms.append(_read(file))
        counts: dict[str, int] = {}
        for room in rooms:
            model = room.get(kind)
            if isinstance(model, str) and model:
                counts[model] = counts.get(model, 0) + 1
        return counts


class Credits:
    """Whether the project's monthly credits are used up.

    They are one sum for every model and every room, so what one room learns
    is kept where the others can read it."""

    def __init__(
        self,
        path: str | Path | None = None,
        *,
        clock: Callable[[], float] = time.time,
        changed: Callable[[], None] | None = None,
    ) -> None:
        self._path = Path(path) if path else None
        self._here: dict = {}
        self.clock = clock
        self.changed = changed

    def spent(self) -> None:
        """The service refused a request because the credits are used up."""
        self._set(out=True)

    def working(self) -> None:
        """A request went through, so there are credits."""
        if self.out():
            self._set(out=False, used=None, limit=None)

    def told(self, *, used: float, limit: float) -> None:
        """The service's own figures, in whatever unit it counts credits."""
        if limit > 0:
            self._set(out=used >= limit, used=used, limit=limit)

    def out(self) -> bool:
        return bool(self._known().get("out"))

    def used(self) -> int | None:
        """The share of the credits used, from 0 to 100, when the service has said."""
        known = self._known()
        used, limit = known.get("used"), known.get("limit")
        if not isinstance(used, (int, float)) or not isinstance(limit, (int, float)) or limit <= 0:
            return None
        return min(100, round(100 * used / limit))

    def _known(self) -> dict:
        return _read(self._path) if self._path else self._here

    def _set(self, **facts) -> None:
        known = self._known()
        new = {**known, **facts}
        if new == known:
            return
        new["at"] = self.clock()
        self._here = new
        if self._path:
            try:
                _write(self._path, new)
            except OSError as err:
                log.warning("cannot share what is known about credits in %s (%s)", self._path, err)
                self._path = None
        if self.changed:
            self.changed()


def _limit(kind: str) -> int:
    try:
        return max(1, int(os.getenv(f"PABLO_{kind.upper()}_LIMIT") or DEFAULT_CONNECTIONS))
    except ValueError:
        return DEFAULT_CONNECTIONS


class Usage:
    def __init__(
        self,
        choices: Choices,
        budgets: Budgets,
        rooms: Rooms,
        credits: Credits,
        *,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.choices = choices
        self.budgets = budgets
        self.rooms = rooms
        self.credits = credits
        self.clock = clock
        self._refused: dict[tuple[str, str], float] = {}

    def refused(self, kind: str, model: str) -> None:
        """The service turned away a connection to a speech model: every one it allows is open."""
        self._refused[(kind, model)] = self.clock()

    def snapshot(self) -> dict:
        """A gauge for every limit of the models in use, the ones that stop Pablo soonest first."""
        # A brain given to pi is counted under the model pi asks.
        using = {kind: split(model)[1] for kind, model in self.choices.all().items()}
        shared = using["fast"] == using["slow"]
        brains: dict[str, list[dict]] = {}
        for kind in BRAINS:
            model = using[kind]
            # A model on this machine has no limit of the service's. Two brains on one model share its minute.
            if is_local(model) or (shared and kind == "slow"):
                brains[kind] = []
                continue
            budget = self.budgets.of(model)
            id, who = ("brains", "Both brains") if shared else (kind, KIND_NAMES[kind])
            own = not budget.heard()
            brains[kind] = [
                self._gauge(f"{id}.requests", f"{who} requests", budget.requests(), budget.request_limit, own),
                self._gauge(f"{id}.tokens", f"{who} tokens", budget.used(), budget.limit, own),
            ]
        gauges = [*brains["fast"], self._speech("stt", using["stt"]), *brains["slow"], self._speech("tts", using["tts"])]
        credits = self.credits.used()
        if self.credits.out() or credits is not None:
            out = self.credits.out()
            amount = "used up" if out else f"{credits}% used"
            gauges.insert(
                0,
                {
                    "id": "credits",
                    "label": "Monthly credits",
                    "used": 100 if out else credits,
                    "amount": amount,
                    "span": "this month",
                    "own": False,
                },
            )
        return {
            "gauges": [gauge for gauge in gauges if gauge],
            "credits": {"out": self.credits.out(), "used": credits},
            "link": os.getenv("PABLO_USAGE_URL") or USAGE_URL,
        }

    @staticmethod
    def _gauge(id: str, label: str, count: int, limit: int, own: bool, span: str = "last minute") -> dict:
        used = min(100, round(100 * count / limit)) if limit > 0 else 0
        return {"id": id, "label": label, "used": used, "amount": f"{count:,} of {limit:,}", "span": span, "own": own}

    def _speech(self, kind: str, model: str) -> dict | None:
        if is_local(model):
            return None
        limit = _limit(kind)
        label = f"{KIND_NAMES[kind]} connections"
        refused = self._refused.get((kind, model))
        if refused is not None and self.clock() - refused < REFUSED_FOR_S:
            return self._gauge(f"{kind}.connections", label, limit, limit, False, "LiveKit refused another")
        count = self.rooms.open(kind).get(model, 0)
        return self._gauge(f"{kind}.connections", label, min(count, limit), limit, True, "open now")


class Reporter:
    """Tells the page the usage when it has changed, and only then.

    A count falls by itself as its minute passes, with nothing to announce
    it, so the figures are looked at again every so often: sooner while
    anything is in use. Looking sends nothing unless they differ from what
    the page was last told."""

    def __init__(
        self,
        snapshot: Callable[[], dict],
        send: Callable[[dict], Awaitable[None]],
        *,
        busy_s: float = 2.0,
        quiet_s: float = 10.0,
        gap_s: float = 0.5,
    ) -> None:
        self._snapshot = snapshot
        self._send = send
        self._busy_s = busy_s
        self._quiet_s = quiet_s
        self._gap_s = gap_s
        self._told: dict | None = None
        self._changed: asyncio.Event | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def poke(self) -> None:
        """Something changed: look soon. Safe to call from anywhere."""
        if self._loop and self._changed:
            self._loop.call_soon_threadsafe(self._changed.set)

    async def look(self, again: bool = False) -> bool:
        """Send the figures if they changed, or in any case when `again`. Returns whether they were sent."""
        now = self._snapshot()
        if now == self._told and not again:
            return False
        self._told = now
        await self._send({"t": "usage", **now})
        return True

    def pause(self) -> float:
        """How long until the next look when nothing announces a change."""
        told = self._told or {}
        busy = any(gauge["used"] for gauge in told.get("gauges", ()))
        return self._busy_s if busy else self._quiet_s

    async def run(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._changed = asyncio.Event()
        while True:
            try:
                await self.look()
            except Exception:  # noqa: BLE001 - the readout must never stop the room
                log.exception("could not report usage")
            try:
                await asyncio.wait_for(self._changed.wait(), self.pause())
            except asyncio.TimeoutError:
                pass
            # A burst of requests is one change to the page, not one each.
            await asyncio.sleep(self._gap_s)
            self._changed.clear()
