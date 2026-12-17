"""Telling the designer when their voice is not being heard."""

from talkman.speech import hearing, limit_hit, speech_problem


def test_used_up_credits_are_named_as_such():
    text = speech_problem("APIStatusError('STT credit quota exhausted. Wait for the next billing cycle or upgrade your plan. (429 Too Many Requests)')")
    assert "credits are used up" in text and "429" not in text


def test_too_many_open_connections_is_told_apart_from_credits():
    text = speech_problem("STT concurrent connection limit reached. Reduce parallel STT sessions or upgrade your plan. (429)")
    assert "too many" in text.lower() and "credits" not in text


def test_any_other_speech_failure_still_says_speech_is_not_heard():
    assert speech_problem("connection reset by peer").startswith("Your voice is not being heard")


def test_each_speech_to_text_model_is_asked_in_english_with_only_the_options_it_knows():
    nova = hearing("deepgram/nova-3")
    assert nova["model"] == "deepgram/nova-3" and nova["language"] == "en"
    assert nova["extra_kwargs"]["interim_results"] is True
    # Those options are Deepgram Nova's own. Another provider's model is not sent them.
    assert hearing("assemblyai/universal-streaming")["extra_kwargs"] == {}
    assert hearing("deepgram/flux-general-en")["extra_kwargs"] == {}


def test_a_speech_failure_says_which_limit_it_was():
    assert limit_hit("STT concurrent connection limit reached. Reduce parallel STT sessions (429)") == "connections"
    assert limit_hit("TTS credit quota exhausted. Wait for the next billing cycle or upgrade your plan.") == "credits"
    assert limit_hit("connection reset by peer") is None
