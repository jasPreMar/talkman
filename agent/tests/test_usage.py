"""How close each model is to its limit, as told to the page."""

import pytest

from pablo.budget import Budgets
from pablo.models import Choices
from pablo.usage import Credits, Reporter, Rooms, Usage


class Clock:
    def __init__(self, at: float = 1_000.0) -> None:
        self.at = at

    def __call__(self) -> float:
        return self.at

    def tick(self, seconds: float) -> None:
        self.at += seconds


@pytest.fixture
def clean(monkeypatch):
    """No settings of the person running the tests leak into them."""
    for name in ("STT", "TTS", "FAST", "SLOW"):
        for suffix in ("MODEL", "MODELS", "LIMIT"):
            monkeypatch.delenv(f"PABLO_{name}_{suffix}", raising=False)
    monkeypatch.delenv("PABLO_TPM_LIMIT", raising=False)
    monkeypatch.delenv("PABLO_RPM_LIMIT", raising=False)


def make(tmp_path, pid: int = 100, alive=lambda pid: True) -> tuple[Usage, Clock]:
    clock = Clock()
    usage = Usage(
        Choices(tmp_path / "models.json"),
        Budgets(tmp_path, clock=clock),
        Rooms(tmp_path / "rooms", pid=pid, alive=alive),
        Credits(tmp_path / "credits.json", clock=clock),
        clock=clock,
    )
    return usage, clock


def gauge(snapshot: dict, id: str) -> dict:
    return next(entry for entry in snapshot["gauges"] if entry["id"] == id)


def gauge_ids(snapshot: dict) -> list[str]:
    return [entry["id"] for entry in snapshot["gauges"]]


FAST = "deepseek-ai/deepseek-v4.1-flash"
SLOW = "google/gemma-4-31b-it"


def test_every_limit_of_the_models_in_use_has_a_gauge_the_ones_that_bite_first_first(tmp_path, clean):
    usage, _ = make(tmp_path)
    snapshot = usage.snapshot()
    assert gauge_ids(snapshot) == [
        "fast.requests",
        "fast.tokens",
        "stt.connections",
        "slow.requests",
        "slow.tokens",
        "tts.connections",
    ]
    assert gauge(snapshot, "fast.requests")["label"] == "Fast brain requests"
    assert gauge(snapshot, "stt.connections")["label"] == "Speech to text connections"
    assert all(entry["used"] == 0 for entry in snapshot["gauges"])


def test_a_brain_has_a_gauge_for_requests_and_one_for_tokens(tmp_path, clean):
    usage, _ = make(tmp_path)
    budget = usage.budgets.of(FAST)
    budget.told(token_limit=600_000, request_limit=100)
    for _ in range(90):
        budget.spend(3_500)
    snapshot = usage.snapshot()
    assert gauge(snapshot, "fast.requests") == {
        "id": "fast.requests",
        "label": "Fast brain requests",
        "used": 90,
        "amount": "90 of 100",
        "span": "last minute",
        "own": True,
    }
    tokens = gauge(snapshot, "fast.tokens")
    assert (tokens["used"], tokens["amount"]) == (15, "90,000 of 600,000")
    # The slow brain's model has a minute of its own.
    assert gauge(snapshot, "slow.requests")["used"] == 0


def test_the_gauges_follow_the_model_a_brain_is_moved_to(tmp_path, clean):
    usage, _ = make(tmp_path)
    busy = usage.budgets.of(FAST)
    busy.told(token_limit=1_000)
    busy.settle(busy.spend(10), total_tokens=900)
    assert gauge(usage.snapshot(), "fast.tokens")["used"] == 90
    usage.choices.choose("fast", "google/gemini-3.8-flash")
    assert gauge(usage.snapshot(), "fast.tokens")["used"] == 0


def test_two_brains_on_one_model_share_its_minute_and_its_gauges(tmp_path, clean):
    usage, _ = make(tmp_path)
    usage.choices.choose("fast", SLOW)
    usage.budgets.of(SLOW).told(token_limit=1_000, tokens=500)
    snapshot = usage.snapshot()
    assert gauge_ids(snapshot) == ["brains.requests", "brains.tokens", "stt.connections", "tts.connections"]
    assert (gauge(snapshot, "brains.tokens")["label"], gauge(snapshot, "brains.tokens")["used"]) == ("Both brains tokens", 50)


def test_a_count_is_marked_as_pablos_own_until_the_service_gives_its_figure(tmp_path, clean):
    usage, clock = make(tmp_path)
    budget = usage.budgets.of(SLOW)
    budget.spend(4_000)
    assert gauge(usage.snapshot(), "slow.tokens")["own"] is True
    budget.told(token_limit=200_000, tokens=9_000)
    assert gauge(usage.snapshot(), "slow.tokens")["own"] is False
    clock.tick(61)
    assert gauge(usage.snapshot(), "slow.tokens")["own"] is True


def test_a_model_on_this_machine_has_no_limit_and_so_no_gauge(tmp_path, clean):
    usage, _ = make(tmp_path)
    usage.choices.choose("fast", "local:inkling-2-mini")
    assert gauge_ids(usage.snapshot()) == ["stt.connections", "slow.requests", "slow.tokens", "tts.connections"]


def test_a_speech_gauge_is_the_connections_open_out_of_those_allowed(tmp_path, clean, monkeypatch):
    usage, _ = make(tmp_path, pid=100)
    usage.rooms.hold(stt="deepgram/nova-3", tts=None)
    Rooms(tmp_path / "rooms", pid=101, alive=lambda pid: True).hold(stt="deepgram/nova-3", tts="cartesia/sonic-3")
    snapshot = usage.snapshot()
    hearing = gauge(snapshot, "stt.connections")
    assert (hearing["used"], hearing["amount"], hearing["span"], hearing["own"]) == (40, "2 of 5", "open now", True)
    assert gauge(snapshot, "tts.connections")["used"] == 20
    monkeypatch.setenv("PABLO_STT_LIMIT", "20")
    assert gauge(usage.snapshot(), "stt.connections")["used"] == 10
    # Another speech model has connections of its own.
    usage.choices.choose("stt", "deepgram/flux-general-en")
    assert gauge(usage.snapshot(), "stt.connections")["used"] == 0


def test_a_room_that_has_gone_no_longer_counts(tmp_path, clean):
    Rooms(tmp_path / "rooms", pid=101, alive=lambda pid: True).hold(stt="deepgram/nova-3")
    usage, _ = make(tmp_path, pid=100, alive=lambda pid: pid == 100)
    usage.rooms.hold(stt="deepgram/nova-3")
    assert gauge(usage.snapshot(), "stt.connections")["used"] == 20
    assert [file.name for file in (tmp_path / "rooms").iterdir()] == ["100.json"]
    usage.rooms.leave()
    assert gauge(usage.snapshot(), "stt.connections")["used"] == 0


def test_a_connection_the_service_refused_shows_that_gauge_as_full_for_a_while(tmp_path, clean):
    usage, clock = make(tmp_path)
    usage.rooms.hold(stt="deepgram/nova-3")
    usage.refused("stt", "deepgram/nova-3")
    hearing = gauge(usage.snapshot(), "stt.connections")
    assert (hearing["used"], hearing["amount"], hearing["own"]) == (100, "5 of 5", False)
    assert "refused" in hearing["span"]
    clock.tick(61)
    assert gauge(usage.snapshot(), "stt.connections")["used"] == 20


def test_the_rest_is_on_livekits_own_page_which_a_setting_can_point_elsewhere(tmp_path, clean, monkeypatch):
    usage, _ = make(tmp_path)
    assert usage.snapshot()["link"].startswith("https://cloud.livekit.io/")
    monkeypatch.setenv("PABLO_USAGE_URL", "https://example.test/usage")
    assert usage.snapshot()["link"] == "https://example.test/usage"


def test_used_up_credits_are_told_apart_and_end_when_a_request_goes_through(tmp_path, clean):
    usage, _ = make(tmp_path)
    assert usage.snapshot()["credits"] == {"out": False, "used": None}
    assert "credits" not in gauge_ids(usage.snapshot())  # nothing is known about them yet
    usage.credits.spent()
    # Every room shares the project's credits.
    other = Credits(tmp_path / "credits.json")
    assert other.out() is True
    snapshot = usage.snapshot()
    assert snapshot["credits"]["out"] is True
    # Used-up credits stop every model, so their gauge comes first.
    assert snapshot["gauges"][0] == {
        "id": "credits",
        "label": "Monthly credits",
        "used": 100,
        "amount": "used up",
        "span": "this month",
        "own": False,
    }
    other.working()
    assert usage.snapshot()["credits"]["out"] is False


def test_the_services_own_credit_figures_are_passed_on(tmp_path, clean):
    usage, _ = make(tmp_path)
    usage.credits.told(used=150, limit=200)
    assert usage.snapshot()["credits"] == {"out": False, "used": 75}
    assert (gauge(usage.snapshot(), "credits")["used"], gauge(usage.snapshot(), "credits")["amount"]) == (75, "75% used")
    usage.credits.told(used=200, limit=200)
    assert usage.snapshot()["credits"] == {"out": True, "used": 100}


async def test_the_page_is_told_when_the_figures_change_and_not_otherwise(tmp_path, clean):
    usage, _ = make(tmp_path)
    sent: list[dict] = []

    async def send(message: dict) -> None:
        sent.append(message)

    reporter = Reporter(usage.snapshot, send)
    assert await reporter.look() is True
    assert sent[0]["t"] == "usage" and len(sent[0]["gauges"]) == 6
    assert await reporter.look() is False
    usage.budgets.of("deepseek-ai/deepseek-v4.1-flash").spend(70_000)
    assert await reporter.look() is True
    assert await reporter.look() is False
    assert len(sent) == 2
    # A new page has seen nothing yet.
    assert await reporter.look(again=True) is True


async def test_it_looks_more_often_while_something_is_in_use(tmp_path, clean):
    usage, _ = make(tmp_path)

    async def send(message: dict) -> None:
        pass

    reporter = Reporter(usage.snapshot, send, busy_s=2, quiet_s=10)
    await reporter.look()
    assert reporter.pause() == 10
    usage.budgets.of("google/gemma-4-31b-it").spend(70_000)
    await reporter.look()
    assert reporter.pause() == 2


def test_a_brain_given_to_pi_is_counted_under_the_model_pi_asks(tmp_path, clean):
    usage, _ = make(tmp_path)
    usage.choices.choose("fast", f"pi:{FAST}")
    usage.budgets.of(FAST).spend(4_000)
    assert gauge(usage.snapshot(), "fast.requests")["amount"].startswith("1 of")
