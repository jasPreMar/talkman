"""How much has been sent to the model service in the last minute.

LiveKit Inference turns requests away once a project has sent a model a set
number of tokens, or made it a set number of requests, in any 60 seconds. It
keeps that count for each model by itself. Talkman asks the fast brain on every
word, so a few sentences can reach that. A budget keeps the count the service
keeps for one model, so the edit loop can slow down before it is refused
instead of after, and `Budgets` hands out the budget of each model.

The service counts a request in full when it is sent, including one that is
cancelled a moment later. So a request is charged an estimate as it leaves,
and the estimate is replaced by the real figure when the reply reports one.

The limit belongs to the project, not to one process, and every room runs in a
process of its own. Given a `path`, the count is kept in a small file that
every agent process on this machine appends to. Keeping count never gets in
the way of an edit: if the file cannot be used, the count stays in memory.

The limits themselves are settings until the service states them, which it
does with a refusal. What it stated is kept in a second small file, so the
next room starts from the service's figure.
"""

from __future__ import annotations

import enum
import json
import logging
import os
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

log = logging.getLogger("talkman.budget")

WINDOW_S = 60.0
"""The service counts over the last 60 seconds, sliding."""
DEFAULT_LIMIT = 600_000
"""Tokens a minute for each LLM: what LiveKit documents for its free plan, and
shows on the project's Usage and limits page. Set `TALKMAN_TPM_LIMIT` to the
project's own figure. Believing a limit that is too high puts itself right,
since the first refusal states the real one. Believing one that is too low
never does: Talkman would slow down early for good, with nothing to say so."""
DEFAULT_REQUESTS = 100
"""Requests a minute for each LLM, from the same page. Set `TALKMAN_RPM_LIMIT` to
the project's own figure."""
STATED_FOR_S = 24 * 3600.0
"""How long a limit the service stated is kept in place of the setting. A limit
that was raised since brings no refusal to say so, so it is asked for again."""
EASE_AT = 0.5
"""Share of a limit from which each question is asked once instead of being raced."""
TIGHT_AT = 0.75
"""Share of a limit from which only the end of a phrase is acted on."""
FULL_AT = 0.9
"""Share of a limit the next request must stay under. The rest is room for
estimates that ran low and for anything else using the project."""
CHARS_PER_TOKEN = 3.5
"""Where the estimate starts. Real usage corrects it."""
RATIO_STEP = 0.5
"""How far one report moves the estimate towards what it showed."""
RATIO_FROM_CHARS = 1_000
"""A request shorter than this is mostly the fixed wrapping every request
carries, so its token count says nothing about characters per token."""
PRUNE_BYTES = 64_000
"""The shared file is rewritten without its expired lines once it is this large."""

_USAGE = re.compile(r"current_usage:\s*(\d+)")
_REMAINING = re.compile(r"remaining_limit:\s*(\d+)")


class Level(enum.IntEnum):
    OPEN = 0
    """Plenty of room."""
    EASED = 1
    """Half used: ask each question once."""
    TIGHT = 2
    """Three quarters used: wait for the end of a phrase."""
    FULL = 3
    """Another request would be refused: wait."""


@dataclass(frozen=True)
class Spent:
    """A request that was charged an estimate when it was sent."""

    at: float
    tokens: int
    chars: int


Entry = tuple[float, int, int]
"""When, how many tokens, how many requests. A correction has no requests."""


def home() -> Path:
    """Talkman's own folder, where the agent processes on this machine share what they know."""
    return Path(os.getenv("TALKMAN_HOME") or Path.home() / ".talkman")


def shared_path() -> Path:
    """The count every agent process on this machine shares, in Talkman's own folder."""
    return home() / "tokens.log"


def _from_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name) or default)
    except ValueError:
        return default


def _totals(entries: list[Entry]) -> tuple[int, int, int]:
    """Tokens, requests, and the largest single request among `entries`."""
    tokens = sum(entry[1] for entry in entries)
    requests = sum(entry[2] for entry in entries)
    largest = max((entry[1] for entry in entries if entry[2]), default=0)
    return max(tokens, 0), requests, largest


class Budget:
    def __init__(
        self,
        limit: int | None = None,
        *,
        requests: int | None = None,
        clock: Callable[[], float] = time.time,
        path: str | Path | None = None,
        chars_per_token: float = CHARS_PER_TOKEN,
        model: str | None = None,
        limits: str | Path | None = None,
        changed: Callable[[], None] | None = None,
    ) -> None:
        """`model` is the model this count is of: only what was sent to it is
        counted. Without one, everything in the file is. `limits` is the file
        where limits the service stated are kept. `changed` is called whenever
        the count or a limit changes here."""
        self.model = model.replace(" ", "_") if model else None
        self.clock = clock
        self.changed = changed
        self._path = Path(path) if path else None
        self._limits = Path(limits) if limits and model else None
        self._ratio = chars_per_token
        self._memory: list[Entry] = []
        self._heard_at: float | None = None
        stated = self._stated()
        self.confirmed = bool(stated) and not limit
        """Whether the token limit is the service's own figure and not a setting."""
        self.limit = limit or stated.get("tpm") or _from_env("TALKMAN_TPM_LIMIT", DEFAULT_LIMIT)
        self.request_limit = requests or stated.get("rpm") or _from_env("TALKMAN_RPM_LIMIT", DEFAULT_REQUESTS)

    # -- charging -----------------------------------------------------------

    def estimate(self, chars: int) -> int:
        """Roughly how many tokens `chars` characters are."""
        return max(1, round(chars / self._ratio))

    def spend(self, chars: int) -> Spent:
        """A request of `chars` characters is being sent."""
        spent = Spent(self.clock(), self.estimate(chars), chars)
        self._record(spent.at, spent.tokens, 1)
        return spent

    def settle(self, spent: Spent, *, prompt_tokens: int = 0, total_tokens: int = 0, streamed: int = 0) -> None:
        """The request ended. With a report from the service, the real figure
        replaces the estimate. Without one (it was cancelled, or it failed) it
        is charged for the `streamed` characters that had come back."""
        if total_tokens:
            if self._heard_at is not None and self._heard_at >= spent.at:
                # The service gave its own count after this request reached it, and the count
                # here was raised to that. What it had not seen yet is the reply.
                self._record(spent.at, max(0, total_tokens - prompt_tokens), 0)
            else:
                self._record(spent.at, total_tokens - spent.tokens, 0)
            if prompt_tokens and spent.chars >= RATIO_FROM_CHARS:
                seen = spent.chars / prompt_tokens
                self._ratio = min(8.0, max(1.0, self._ratio + RATIO_STEP * (seen - self._ratio)))
        elif streamed:
            self._record(spent.at, self.estimate(streamed), 0)

    def learn(self, refusal: str) -> bool:
        """Take in the error from a request the service turned away.

        Returns whether it was a per-minute refusal. The error says how much the
        service has counted and how much room it had left. With room left, the
        two add up to the limit. With none, it refused at that count, so the
        limit is no higher. Without figures, the minute is taken to be full.
        """
        text = refusal.lower()
        tokens = "token/min" in text or "tpm" in text
        if not tokens and "request/min" not in text and "rpm" not in text:
            return False
        found, left = _USAGE.search(text), _REMAINING.search(text)
        counted = int(found.group(1)) if found else 0
        room = int(left.group(1)) if left else 0
        believed = self.limit if tokens else self.request_limit
        limit = counted + room if counted and room else min(believed, counted or believed)
        if tokens:
            self.told(token_limit=limit, tokens=counted or limit)
        else:
            self.told(request_limit=limit, requests=counted or limit)
        return True

    def told(self, *, token_limit: int = 0, tokens: int = 0, request_limit: int = 0, requests: int = 0) -> None:
        """What the service itself says about the minute. Its limits replace the
        ones believed here, and the count is raised to its count, which may
        include requests that were not sent from this machine. A figure left
        at zero was not given."""
        limits = (token_limit or self.limit, request_limit or self.request_limit)
        if limits != (self.limit, self.request_limit) or (token_limit and not self.confirmed):
            self.limit, self.request_limit = limits
            self.confirmed = self.confirmed or bool(token_limit)
            self._keep_limits()
            self._announce()
        now = self.clock()
        if tokens or requests:
            self._heard_at = now
        if tokens > self.used():
            self._record(now, tokens - self.used(), 0)
        if requests > self.requests():
            self._record(now, 0, requests - self.requests())

    # -- reading ------------------------------------------------------------

    def used(self) -> int:
        """Tokens sent in the last minute."""
        return _totals(self._live(self.clock()))[0]

    def requests(self) -> int:
        """Requests made in the last minute."""
        return _totals(self._live(self.clock()))[1]

    def share(self) -> float:
        """How much of the fuller of the two limits is used, from 0 to 1."""
        tokens, requests, _ = _totals(self._live(self.clock()))
        return min(1.0, max(tokens / self.limit, requests / self.request_limit))

    def heard(self) -> bool:
        """Whether the service itself said how much it has counted, within the last minute."""
        return self._heard_at is not None and self.clock() - self._heard_at < WINDOW_S

    def level(self) -> Level:
        tokens, requests, largest = _totals(self._live(self.clock()))
        if not tokens and not requests:
            return Level.OPEN
        if self._over(tokens, requests, largest):
            return Level.FULL
        share = max(tokens / self.limit, requests / self.request_limit)
        if share >= TIGHT_AT:
            return Level.TIGHT
        return Level.EASED if share >= EASE_AT else Level.OPEN

    def wait(self) -> float:
        """Seconds until another request fits. Zero when one fits now."""
        now = self.clock()
        live = sorted(self._live(now))
        for gone in range(len(live) + 1):
            rest = live[gone:]
            if not rest or not self._over(*_totals(rest)):
                return max(0.0, live[gone - 1][0] + WINDOW_S - now) if gone else 0.0
        return 0.0

    def _over(self, tokens: int, requests: int, largest: int) -> bool:
        """Whether another request as large as the largest this minute would not fit."""
        return tokens + largest > FULL_AT * self.limit or requests + 1 > FULL_AT * self.request_limit

    # -- the ledger -----------------------------------------------------------

    def _record(self, at: float, tokens: int, requests: int) -> None:
        if not tokens and not requests:
            return
        self._write(at, tokens, requests)
        self._announce()

    def _write(self, at: float, tokens: int, requests: int) -> None:
        if self._path:
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                with self._path.open("a") as file:
                    file.write(self._line(at, tokens, requests))
                return
            except OSError as err:
                self._forget_file(err)
        self._memory.append((at, tokens, requests))

    def _line(self, at: float, tokens: int, requests: int, model: str | None = None) -> str:
        """A line of the shared file: when, tokens, requests, and the model when it is known."""
        model = model or self.model
        return f"{at:.3f} {tokens} {requests}{f' {model}' if model else ''}\n"

    def _announce(self) -> None:
        if self.changed:
            try:
                self.changed()
            except Exception:  # noqa: BLE001 - whoever is listening must not stop the count
                log.exception("could not announce a change in the count")

    def _live(self, now: float) -> list[Entry]:
        """Everything recorded in the last minute, by any process."""
        since = now - WINDOW_S
        if not self._path:
            self._memory = [entry for entry in self._memory if entry[0] > since]
            return self._memory
        try:
            text = self._path.read_text()
        except FileNotFoundError:
            return []
        except OSError as err:
            self._forget_file(err)
            return self._live(now)
        entries: list[tuple[float, int, int, str | None]] = []
        for line in text.splitlines():
            try:
                at, tokens, requests, *model = line.split()
                entries.append((float(at), int(tokens), int(requests), model[0] if model else None))
            except ValueError:
                continue  # a line another process was still writing
        live = [entry for entry in entries if entry[0] > since]
        if len(text) > PRUNE_BYTES and len(live) < len(entries):
            self._rewrite(live)
        # Everything, or only what went to this count's model.
        return [entry[:3] for entry in live if not self.model or entry[3] == self.model]

    def _rewrite(self, live: list[tuple[float, int, int, str | None]]) -> None:
        assert self._path
        scratch = self._path.with_name(f"{self._path.name}.{os.getpid()}.tmp")
        try:
            scratch.write_text("".join(self._line(at, tokens, requests, model or "") for at, tokens, requests, model in live))
            os.replace(scratch, self._path)
        except OSError:
            pass  # it stays large for now; the next reader tries again

    # -- the limits the service stated --------------------------------------

    def _stated(self) -> dict[str, int]:
        """What the service last said this model's limits are, if it ever did."""
        if not self._limits:
            return {}
        try:
            entry = json.loads(self._limits.read_text()).get(self.model) or {}
            if self.clock() - float(entry.get("at") or 0) > STATED_FOR_S:
                return {}
            return {key: int(entry[key]) for key in ("tpm", "rpm") if entry.get(key)}
        except (OSError, ValueError, TypeError, AttributeError):
            return {}

    def _keep_limits(self) -> None:
        if not self._limits or not self.confirmed:
            return
        try:
            try:
                everything = json.loads(self._limits.read_text())
            except (OSError, ValueError):
                everything = {}
            everything[self.model] = {"tpm": self.limit, "rpm": self.request_limit, "at": self.clock()}
            self._limits.parent.mkdir(parents=True, exist_ok=True)
            scratch = self._limits.with_name(f"{self._limits.name}.{os.getpid()}.tmp")
            scratch.write_text(json.dumps(everything, indent=1))
            os.replace(scratch, self._limits)
        except OSError as err:
            log.warning("cannot keep the limits in %s (%s)", self._limits, err)

    def _forget_file(self, err: OSError) -> None:
        log.warning("cannot keep the token count in %s (%s), counting in memory instead", self._path, err)
        self._path = None


class Budgets:
    """The budget of each model. The service counts each model by itself, so
    moving a brain to another model moves it to that model's own minute.

    Given a `folder`, the counts and the limits the service stated are shared
    there with every other agent process on this machine."""

    def __init__(
        self,
        folder: str | Path | None = None,
        *,
        clock: Callable[[], float] = time.time,
        changed: Callable[[], None] | None = None,
    ) -> None:
        self.folder = Path(folder) if folder else None
        self.clock = clock
        self.changed = changed
        self._made: dict[str, Budget] = {}

    def of(self, model: str) -> Budget:
        if model not in self._made:
            self._made[model] = Budget(
                clock=self.clock,
                model=model,
                path=self.folder / "tokens.log" if self.folder else None,
                limits=self.folder / "limits.json" if self.folder else None,
                changed=self._changed,
            )
        return self._made[model]

    def _changed(self) -> None:
        if self.changed:
            self.changed()


class Following:
    """A budget that is whichever budget `pick` gives at the moment it is asked.

    The edit loop paces itself by the fast brain's model, and that model can be
    changed while a room is open."""

    def __init__(self, pick: Callable[[], Budget]) -> None:
        self._pick = pick

    def __getattr__(self, name: str):
        return getattr(self._pick(), name)


class QuotaLog(logging.Handler):
    """Hears the SDK say a request was refused.

    The service stamps a refusal with the model's limits and its own counts.
    The SDK passes those on only in the line it logs, as `tpm_limit`,
    `tpm_used`, `rpm_limit` and `rpm_used`, beside the `model`, so that is
    where they are read. `budget` is one budget, or what gives the budget of a
    model by its name.
    """

    def __init__(self, budget: Budget | Callable[[str], Budget]) -> None:
        super().__init__()
        self._of = budget if callable(budget) else (lambda _model: budget)

    def emit(self, record: logging.LogRecord) -> None:
        def figure(name: str) -> int:
            try:
                return int(getattr(record, name, 0) or 0)
            except (TypeError, ValueError):
                return 0

        if figure("tpm_limit") or figure("rpm_limit"):
            self._of(str(getattr(record, "model", "") or "")).told(
                token_limit=figure("tpm_limit"),
                tokens=figure("tpm_used"),
                request_limit=figure("rpm_limit"),
                requests=figure("rpm_used"),
            )
