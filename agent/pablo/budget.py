"""How much has been sent to the model service in the last minute.

LiveKit Inference turns requests away once a project has sent a set number of
tokens, or made a set number of requests, in any 60 seconds. Pablo asks the
fast brain on every word, so a few sentences can reach that. The budget keeps
the count the service keeps, so the edit loop can slow down before it is
refused instead of after.

The service counts a request in full when it is sent, including one that is
cancelled a moment later. So a request is charged an estimate as it leaves,
and the estimate is replaced by the real figure when the reply reports one.

The limit belongs to the project, not to one process, and every room runs in a
process of its own. Given a `path`, the count is kept in a small file that
every agent process on this machine appends to. Keeping count never gets in
the way of an edit: if the file cannot be used, the count stays in memory.
"""

from __future__ import annotations

import enum
import logging
import os
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

log = logging.getLogger("pablo.budget")

WINDOW_S = 60.0
"""The service counts over the last 60 seconds, sliding."""
DEFAULT_LIMIT = 200_000
"""Tokens a minute. Set `PABLO_TPM_LIMIT` to the project's own figure."""
DEFAULT_REQUESTS = 100
"""Requests a minute. Set `PABLO_RPM_LIMIT` to the project's own figure."""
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


def shared_path() -> Path:
    """The count every agent process on this machine shares, in Pablo's own folder."""
    return Path(os.getenv("PABLO_HOME") or Path.home() / ".pablo") / "tokens.log"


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
    ) -> None:
        self.limit = limit or _from_env("PABLO_TPM_LIMIT", DEFAULT_LIMIT)
        self.request_limit = requests or _from_env("PABLO_RPM_LIMIT", DEFAULT_REQUESTS)
        self.clock = clock
        self._path = Path(path) if path else None
        self._ratio = chars_per_token
        self._memory: list[Entry] = []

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
        if token_limit:
            self.limit = token_limit
        if request_limit:
            self.request_limit = request_limit
        now = self.clock()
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
        if self._path:
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                with self._path.open("a") as file:
                    file.write(f"{at:.3f} {tokens} {requests}\n")
                return
            except OSError as err:
                self._forget_file(err)
        self._memory.append((at, tokens, requests))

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
        entries: list[Entry] = []
        for line in text.splitlines():
            try:
                at, tokens, requests = line.split()
                entries.append((float(at), int(tokens), int(requests)))
            except ValueError:
                continue  # a line another process was still writing
        live = [entry for entry in entries if entry[0] > since]
        if len(text) > PRUNE_BYTES and len(live) < len(entries):
            self._rewrite(live)
        return live

    def _rewrite(self, live: list[Entry]) -> None:
        assert self._path
        scratch = self._path.with_name(f"{self._path.name}.{os.getpid()}.tmp")
        try:
            scratch.write_text("".join(f"{at:.3f} {tokens} {requests}\n" for at, tokens, requests in live))
            os.replace(scratch, self._path)
        except OSError:
            pass  # it stays large for now; the next reader tries again

    def _forget_file(self, err: OSError) -> None:
        log.warning("cannot keep the token count in %s (%s), counting in memory instead", self._path, err)
        self._path = None


class QuotaLog(logging.Handler):
    """Hears the SDK say a request was refused.

    The service stamps a refusal with the project's limits and its own counts.
    The SDK passes those on only in the line it logs, as `tpm_limit`,
    `tpm_used`, `rpm_limit` and `rpm_used`, so that is where they are read.
    """

    def __init__(self, budget: Budget) -> None:
        super().__init__()
        self.budget = budget

    def emit(self, record: logging.LogRecord) -> None:
        def figure(name: str) -> int:
            try:
                return int(getattr(record, name, 0) or 0)
            except (TypeError, ValueError):
                return 0

        if figure("tpm_limit") or figure("rpm_limit"):
            self.budget.told(
                token_limit=figure("tpm_limit"),
                tokens=figure("tpm_used"),
                request_limit=figure("rpm_limit"),
                requests=figure("rpm_used"),
            )
