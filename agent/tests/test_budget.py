"""The count of what was sent to the model service in the last minute."""

import logging

import pytest

from pablo.budget import Budget, Level, QuotaLog, shared_path

# What the SDK raises when the service turns a request away, as logged on 2026-11-30.
REFUSAL = (
    "failed to generate LLM completion after 4 attempts (caused by APIStatusError: message='Error code: 429', "
    "status_code=429, retryable=True, body=LLM token/min rate limit exceeded, category: MaxConcurrentGatewayLLMTpm, "
    "remaining_limit: 0, current_usage: 218232, session_id: masked, project_id: p_masked, status: QuotaStatusExceeded)"
)


class Clock:
    def __init__(self, at: float = 1_000.0) -> None:
        self.at = at

    def __call__(self) -> float:
        return self.at

    def tick(self, seconds: float) -> None:
        self.at += seconds


def make(limit: int = 1_000, **kwargs) -> tuple[Budget, Clock]:
    """A budget where one character is one token, so tests can count in tokens."""
    clock = Clock()
    return Budget(limit, clock=clock, chars_per_token=1.0, **kwargs), clock


def fill(budget: Budget, tokens: int, each: int = 10) -> None:
    """Spend `tokens` in small requests, so no single one is large against the limit."""
    for _ in range(tokens // each):
        budget.spend(each)


def test_what_was_sent_counts_for_a_minute_then_expires():
    budget, clock = make()
    budget.spend(300)
    clock.tick(59)
    assert budget.used() == 300
    clock.tick(2)
    assert budget.used() == 0


def test_the_level_rises_as_the_minute_fills():
    budget, _ = make(1_000)
    assert budget.level() is Level.OPEN
    fill(budget, 490)
    assert budget.level() is Level.OPEN
    fill(budget, 10)
    assert budget.level() is Level.EASED  # half the limit
    fill(budget, 250)
    assert budget.level() is Level.TIGHT  # three quarters
    fill(budget, 140)
    assert budget.level() is Level.TIGHT  # 890: one more request of 10 still fits under nine tenths
    fill(budget, 10)
    assert budget.level() is Level.FULL


def test_it_is_full_when_another_request_as_large_as_the_largest_would_not_fit():
    budget, _ = make(1_000)
    budget.spend(400)
    assert budget.level() is Level.OPEN  # 400 used, another 400 fits
    budget.spend(300)
    assert budget.level() is Level.FULL  # 700 used, another 400 would pass 900


def test_an_empty_minute_is_never_full_however_large_the_last_request():
    budget, clock = make(1_000)
    budget.spend(2_000)
    clock.tick(61)
    assert (budget.level(), budget.wait()) == (Level.OPEN, 0)


def test_the_wait_is_until_enough_has_expired():
    budget, clock = make(1_000)
    budget.spend(500)
    clock.tick(20)
    budget.spend(300)
    assert budget.level() is Level.FULL
    # The 500 leaves the minute 40 seconds from now. Then 300 is used and another 300 fits.
    assert budget.wait() == pytest.approx(40, abs=0.5)
    clock.tick(41)
    assert (budget.level(), budget.wait()) == (Level.OPEN, 0)


def test_what_the_service_reports_replaces_the_estimate():
    clock = Clock()
    budget = Budget(100_000, clock=clock, chars_per_token=4.0)
    spent = budget.spend(4_000)
    assert budget.used() == 1_000  # estimated from the characters
    budget.settle(spent, prompt_tokens=1_600, total_tokens=1_650)
    assert budget.used() == 1_650
    assert budget.requests() == 1


def test_a_report_corrects_later_estimates():
    budget = Budget(100_000, chars_per_token=4.0)
    assert budget.estimate(4_000) == 1_000
    spent = budget.spend(4_000)
    budget.settle(spent, prompt_tokens=1_600, total_tokens=1_650)
    # This text is denser in tokens than assumed, so the next estimate is larger.
    assert 1_000 < budget.estimate(4_000) <= 1_600


def test_a_tiny_request_says_nothing_about_the_ratio():
    # The warm-up ping, as the service really reported it: 30 characters came to 13 tokens,
    # nearly all of them the fixed wrapping every request carries.
    budget = Budget(100_000, chars_per_token=4.0)
    spent = budget.spend(30)
    budget.settle(spent, prompt_tokens=13, total_tokens=14)
    assert budget.used() == 14
    assert budget.estimate(4_000) == 1_000


def test_a_correction_expires_with_the_request_it_corrects():
    clock = Clock()
    budget = Budget(100_000, clock=clock, chars_per_token=4.0)
    spent = budget.spend(4_000)
    clock.tick(30)
    budget.settle(spent, prompt_tokens=1_600, total_tokens=1_650)
    clock.tick(31)
    assert budget.used() == 0


def test_a_request_that_ends_without_a_report_is_charged_for_what_it_streamed():
    budget, _ = make(100_000)
    spent = budget.spend(1_000)
    budget.settle(spent, streamed=200)
    assert budget.used() == 1_200


def test_requests_per_minute_count_too():
    budget, _ = make(1_000_000, requests=10)
    fill(budget, 4, each=1)
    assert budget.level() is Level.OPEN
    budget.spend(1)
    assert budget.level() is Level.EASED  # 5 of 10 requests
    fill(budget, 3, each=1)
    assert budget.level() is Level.TIGHT  # 8 of 10
    budget.spend(1)
    assert budget.level() is Level.FULL  # a tenth request would pass nine tenths


def test_a_refusal_says_how_full_the_minute_is():
    budget, clock = make(200_000)
    budget.spend(5_000)
    assert budget.learn(REFUSAL) is True
    assert budget.used() == 218_232
    assert budget.limit == 200_000
    assert budget.level() is Level.FULL
    clock.tick(61)
    assert budget.level() is Level.OPEN


def test_a_refusal_below_the_believed_limit_lowers_it():
    budget, _ = make(600_000)
    budget.learn(REFUSAL)
    assert budget.limit == 218_232  # refused at this much, so the limit is no higher


def test_a_refusal_with_room_left_gives_the_limit_exactly():
    budget, _ = make(600_000)
    budget.learn(
        "body=LLM token/min rate limit exceeded, category: MaxConcurrentGatewayLLMTpm, "
        "remaining_limit: 1500, current_usage: 198500, status: QuotaStatusExceeded"
    )
    assert (budget.limit, budget.used()) == (200_000, 198_500)


def test_the_services_own_figures_replace_what_was_believed():
    budget, _ = make(600_000)
    budget.spend(5_000)
    budget.told(token_limit=200_000, tokens=218_232, request_limit=80, requests=41)
    assert (budget.limit, budget.used()) == (200_000, 218_232)
    assert (budget.request_limit, budget.requests()) == (80, 41)


def test_figures_the_service_left_out_change_nothing():
    budget, _ = make(1_000)
    budget.spend(10)
    budget.told()
    assert (budget.limit, budget.request_limit, budget.used(), budget.requests()) == (1_000, 100, 10, 1)


def test_the_sdks_log_line_about_a_refusal_carries_the_limits():
    budget, _ = make(600_000)
    logger = logging.getLogger("pablo.tests.quota")
    logger.addHandler(QuotaLog(budget))
    # The fields the SDK logs with a refusal, as it logged them on 2026-11-30.
    logger.warning(
        "LLM request rate limited by inference gateway",
        extra={"model": "deepseek-ai/deepseek-v4.1-flash", "request_id": None, "tpm_limit": "200000", "tpm_used": "218232"},
    )
    assert (budget.limit, budget.used()) == (200_000, 218_232)
    logger.warning("some other line", extra={"model": "m", "tpm_limit": "not a number"})
    assert budget.limit == 200_000


def test_other_failures_teach_nothing():
    budget, _ = make()
    assert budget.learn("Connection error.") is False
    assert budget.learn("Error code: 402, body=out of credits, category: MaxGatewayCredits") is False
    assert budget.used() == 0


def test_the_limit_can_be_set_in_the_environment(monkeypatch):
    monkeypatch.setenv("PABLO_TPM_LIMIT", "50000")
    monkeypatch.setenv("PABLO_RPM_LIMIT", "40")
    budget = Budget()
    assert (budget.limit, budget.request_limit) == (50_000, 40)


def test_two_budgets_on_one_file_see_what_the_other_sent(tmp_path):
    clock = Clock()
    path = tmp_path / "pablo" / "tokens.log"
    one = Budget(1_000, clock=clock, chars_per_token=1.0, path=path)
    two = Budget(1_000, clock=clock, chars_per_token=1.0, path=path)
    one.spend(300)
    assert two.used() == 300
    spent = two.spend(200)
    two.settle(spent, prompt_tokens=240, total_tokens=250)
    assert one.used() == 550
    assert one.requests() == 2


def test_a_file_that_cannot_be_written_still_counts_in_memory(tmp_path):
    in_the_way = tmp_path / "not-a-folder"
    in_the_way.write_text("x")
    budget = Budget(1_000, chars_per_token=1.0, path=in_the_way / "tokens.log")
    budget.spend(300)
    budget.spend(300)
    assert budget.used() == 600


def test_the_shared_file_drops_what_has_expired(tmp_path, monkeypatch):
    monkeypatch.setattr("pablo.budget.PRUNE_BYTES", 200)
    clock = Clock()
    path = tmp_path / "tokens.log"
    budget = Budget(1_000_000, clock=clock, chars_per_token=1.0, path=path)
    fill(budget, 50, each=1)
    clock.tick(61)
    budget.spend(7)
    assert budget.used() == 7
    assert len(path.read_text().splitlines()) == 1


def test_the_shared_count_lives_in_pablos_own_folder(tmp_path, monkeypatch):
    monkeypatch.setenv("PABLO_HOME", str(tmp_path))
    assert shared_path() == tmp_path / "tokens.log"
    monkeypatch.delenv("PABLO_HOME")
    assert shared_path().parent.name == ".pablo"
