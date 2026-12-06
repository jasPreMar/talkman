"""Which model does each kind of work, how it is set, and what can be chosen in its place."""

import json

import pytest

from pablo.models import KINDS, LEAD, Choices, describe, efforts, more, name_of, top


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    """No settings of the person running the tests leak into them."""
    for kind in KINDS:
        for suffix in ("MODEL", "MODELS", "REASONING"):
            monkeypatch.delenv(f"PABLO_{kind.upper()}_{suffix}", raising=False)
    monkeypatch.delenv("PABLO_FANOUT", raising=False)


def ids(models) -> list[str]:
    return [model.id for model in models]


def test_there_are_four_kinds_of_work_and_the_fast_brain_leads():
    assert KINDS == ("stt", "tts", "fast", "slow")
    # The one whose model the toolbar names: asked on every few words, it sets how Pablo feels.
    assert LEAD == "fast"


# -- the model of each kind ---------------------------------------------------------


def test_with_nothing_chosen_each_kind_uses_its_setting_then_its_default(tmp_path, monkeypatch):
    choices = Choices(tmp_path / "models.json")
    assert choices.of("stt") == top("stt")[0].id
    monkeypatch.setenv("PABLO_FAST_MODEL", "local:inkling-2-mini")
    assert choices.of("fast") == "local:inkling-2-mini"


def test_a_choice_is_kept_for_the_next_room_and_wins_over_the_setting(tmp_path, monkeypatch):
    monkeypatch.setenv("PABLO_SLOW_MODEL", "x/from-settings")
    Choices(tmp_path / "models.json").choose("slow", "y/picked")
    again = Choices(tmp_path / "models.json")
    assert again.of("slow") == "y/picked"
    assert json.loads((tmp_path / "models.json").read_text()) == {"slow": "y/picked"}


def test_a_choice_made_in_another_room_is_seen_here(tmp_path):
    here, there = Choices(tmp_path / "models.json"), Choices(tmp_path / "models.json")
    before = here.of("tts")
    there.choose("tts", "z/other-voice")
    assert before != "z/other-voice" and here.of("tts") == "z/other-voice"


def test_a_kind_that_does_not_exist_or_an_empty_choice_is_refused(tmp_path):
    choices = Choices(tmp_path / "models.json")
    assert choices.choose("llm", "a/b") is False
    assert choices.choose("fast", "  ") is False
    assert not (tmp_path / "models.json").exists()


def test_a_file_that_cannot_be_kept_still_holds_the_choice_for_this_room(tmp_path):
    in_the_way = tmp_path / "not-a-folder"
    in_the_way.write_text("x")
    choices = Choices(in_the_way / "models.json")
    assert choices.choose("fast", "a/quick") is True
    assert choices.of("fast") == "a/quick"


# -- what is offered ------------------------------------------------------------------


def test_a_few_models_are_shown_first_and_the_rest_are_under_more():
    for kind in KINDS:
        first, rest = ids(top(kind)), ids(more(kind))
        assert 2 <= len(first) <= 4
        assert rest and not set(first) & set(rest)
        assert len(set(first + rest)) == len(first + rest)
        assert all(model.name for model in [*top(kind), *more(kind)])


def test_settings_add_models_under_more(monkeypatch):
    monkeypatch.setenv("PABLO_FAST_MODELS", "local:inkling-2-mini, acme/quick-9")
    assert ids(more("fast"))[-2:] == ["local:inkling-2-mini", "acme/quick-9"]


def test_the_model_in_use_is_always_among_the_first_shown():
    # One from further down the list, and one the list does not have at all.
    further = ids(more("slow"))[0]
    assert further in ids(top("slow", using=further)) and further not in ids(more("slow", using=further))
    assert "acme/thinker-2" in ids(top("slow", using="acme/thinker-2"))


def test_a_model_with_no_given_name_is_named_from_its_id():
    assert name_of("acme/quick-9") == "quick-9"
    assert name_of("local:inkling-2-mini") == "inkling-2-mini (this machine)"
    assert name_of("deepgram/nova-3") == "Deepgram Nova-3"


# -- how hard a brain thinks ----------------------------------------------------------


def test_only_a_model_with_a_reasoning_control_offers_efforts_from_its_lowest_up():
    # The SDK knows which models have the control and the least each takes.
    assert efforts("openai/gpt-6-luna") == ("none", "minimal", "low", "medium", "high")
    assert efforts("openai/gpt-6.1-sol") == ("low", "medium", "high")
    assert efforts("google/gemma-4-31b-it") == ()
    assert efforts("local:inkling-2-mini") == ()


def test_an_effort_is_kept_and_applies_while_the_model_takes_it(tmp_path, monkeypatch):
    choices = Choices(tmp_path / "models.json")
    choices.choose("slow", "openai/gpt-6.1-sol")
    assert choices.reasoning("slow") is None
    assert choices.set_effort("slow", "high") is True
    assert Choices(tmp_path / "models.json").reasoning("slow") == "high"
    # An effort the model does not take is refused, and nothing changes.
    assert choices.set_effort("slow", "none") is False
    assert choices.set_effort("stt", "high") is False
    assert choices.reasoning("slow") == "high"
    # Moved to a model with no such control, nothing is sent.
    choices.choose("slow", "google/gemma-4-31b-it")
    assert choices.reasoning("slow") is None


def test_the_setting_gives_the_effort_until_one_is_chosen_and_default_turns_it_off(tmp_path, monkeypatch):
    monkeypatch.setenv("PABLO_FAST_REASONING", "none")
    choices = Choices(tmp_path / "models.json")
    choices.choose("fast", "openai/gpt-6-luna")
    assert choices.reasoning("fast") == "none"
    choices.set_effort("fast", "low")
    assert choices.reasoning("fast") == "low"
    # Leaving it to the model is a choice too, and comes before the setting.
    assert choices.set_effort("fast", None) is True
    assert choices.reasoning("fast") is None


# -- asking twice ---------------------------------------------------------------------


def test_fast_mode_follows_the_setting_until_it_is_switched(tmp_path, monkeypatch):
    choices = Choices(tmp_path / "models.json")
    assert choices.fanout() == 2  # the default races two calls
    monkeypatch.setenv("PABLO_FANOUT", "1")
    assert (choices.fast_mode(), choices.fanout()) == (False, 1)
    choices.set_fast_mode(True)
    assert (Choices(tmp_path / "models.json").fast_mode(), choices.fanout()) == (True, 2)
    monkeypatch.setenv("PABLO_FANOUT", "3")
    assert choices.fanout() == 3
    choices.set_fast_mode(False)
    assert choices.fanout() == 1


# -- back to the default ----------------------------------------------------------------


def test_resetting_a_kind_forgets_what_was_chosen_for_it_and_nothing_else(tmp_path):
    choices = Choices(tmp_path / "models.json")
    choices.choose("fast", "openai/gpt-6-luna")
    choices.set_effort("fast", "low")
    choices.set_fast_mode(False)
    choices.choose("slow", "y/picked")
    assert choices.changed("fast") is True
    assert choices.reset("fast") is True
    assert (choices.of("fast"), choices.reasoning("fast"), choices.fast_mode()) == (top("fast")[0].id, None, True)
    assert choices.changed("fast") is False
    assert choices.of("slow") == "y/picked"
    assert choices.reset("fast") is False  # nothing left to forget


# -- what the page is told ----------------------------------------------------------------


def test_the_page_is_told_each_kind_its_model_and_what_can_be_set(tmp_path):
    choices = Choices(tmp_path / "models.json")
    choices.choose("slow", "openai/gpt-6.1-sol")
    choices.set_effort("slow", "medium")
    told = describe(choices)
    assert told["lead"] == "fast"
    assert [kind["kind"] for kind in told["kinds"]] == ["stt", "tts", "fast", "slow"]
    by = {kind["kind"]: kind for kind in told["kinds"]}
    assert by["stt"]["name"] == "Speech to text"
    assert (by["stt"]["model"], by["stt"]["model_name"]) == ("deepgram/nova-3", "Deepgram Nova-3")
    assert by["stt"]["top"][0] == {"id": "deepgram/nova-3", "name": "Deepgram Nova-3"}
    assert by["stt"]["more"] and by["stt"]["effort"] is None and by["stt"]["fast"] is None
    # Only the fast brain is asked twice, so only it has fast mode.
    assert by["fast"]["fast"] is True and by["slow"]["fast"] is None
    assert by["slow"]["effort"] == {"value": "medium", "options": ["low", "medium", "high"]}
    assert by["fast"]["effort"] is None  # its default model has no reasoning control
    assert (by["slow"]["changed"], by["fast"]["changed"]) == (True, False)


# -- a coding agent in the fast brain's place -------------------------------------------


def test_the_fast_brain_can_be_given_to_pi_with_any_of_its_first_models():
    from pablo.models import TOP, split

    offered = ids(more("fast"))
    with_pi = [id for id in offered if id.startswith("pi:")]
    assert [split(id) for id in with_pi] == [(True, id) for id in ids(top("fast"))[:TOP]]
    # It is the fast brain's work that pi does: no other kind is offered it.
    assert not [id for kind in ("slow", "stt", "tts") for id in ids([*top(kind), *more(kind)]) if id.startswith("pi:")]


def test_a_model_with_pi_is_named_for_both_and_thinks_as_the_model_does():
    from pablo.models import is_local

    assert name_of("pi:openai/gpt-6-luna") == "GPT-6 Luna with pi"
    assert efforts("pi:openai/gpt-6-luna") == efforts("openai/gpt-6-luna")
    assert is_local("pi:local:inkling-2-mini") and not is_local("pi:openai/gpt-6-luna")


def test_choosing_pi_is_kept_like_any_other_choice(tmp_path):
    choices = Choices(tmp_path / "models.json")
    assert choices.choose("fast", "pi:openai/gpt-6-luna")
    assert Choices(tmp_path / "models.json").of("fast") == "pi:openai/gpt-6-luna"
    fast = next(kind for kind in describe(choices)["kinds"] if kind["kind"] == "fast")
    assert fast["model_name"] == "GPT-6 Luna with pi" and "pi:openai/gpt-6-luna" in [m["id"] for m in fast["top"]]
