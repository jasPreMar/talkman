"""When speech-to-text fails the designer talks and nothing happens. Say why."""

from __future__ import annotations


def speech_problem(detail: str) -> str:
    """A speech-to-text failure, in words for the designer."""
    lowered = detail.lower()
    if "credit" in lowered:
        return "Your voice is not being heard: the LiveKit Inference speech-to-text credits are used up. Typing still reaches Talkman."
    if "concurrent" in lowered:
        return "Your voice is not being heard: too many Talkman pages are listening at once. Close the others, then turn the microphone on again."
    return f"Your voice is not being heard: {detail[:140]}"


def limit_hit(detail: str) -> str | None:
    """Which of the service's limits a speech failure was: "credits" (the project's
    monthly sum), "connections" (too many open to that model at once), or neither."""
    lowered = detail.lower()
    if "credit" in lowered:
        return "credits"
    if "concurrent" in lowered:
        return "connections"
    return None


NOVA_OPTIONS = {"interim_results": True, "smart_format": True, "punctuate": True}
"""Deepgram Nova's own options: words as they are heard, with numbers and punctuation written out."""


def hearing(model: str) -> dict:
    """How to ask LiveKit Inference for speech-to-text from `model`.

    Talkman acts on words as they are heard, which Nova is asked for by name.
    Another provider's model is left to its defaults, since Nova's options
    are not its own."""
    extra = dict(NOVA_OPTIONS) if model.startswith("deepgram/nova") else {}
    return {"model": model, "language": "en", "extra_kwargs": extra}
