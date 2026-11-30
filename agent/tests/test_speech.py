"""Telling the designer when their voice is not being heard."""

from pablo.speech import speech_problem


def test_used_up_credits_are_named_as_such():
    text = speech_problem("APIStatusError('STT credit quota exhausted. Wait for the next billing cycle or upgrade your plan. (429 Too Many Requests)')")
    assert "credits are used up" in text and "429" not in text


def test_too_many_open_connections_is_told_apart_from_credits():
    text = speech_problem("STT concurrent connection limit reached. Reduce parallel STT sessions or upgrade your plan. (429)")
    assert "too many" in text.lower() and "credits" not in text


def test_any_other_speech_failure_still_says_speech_is_not_heard():
    assert speech_problem("connection reset by peer").startswith("Your voice is not being heard")
