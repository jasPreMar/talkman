"""When speech-to-text fails the designer talks and nothing happens. Say why."""

from __future__ import annotations


def speech_problem(detail: str) -> str:
    """A speech-to-text failure, in words for the designer."""
    lowered = detail.lower()
    if "credit" in lowered:
        return "Your voice is not being heard: the LiveKit Inference speech-to-text credits are used up. Typing still reaches Pablo."
    if "concurrent" in lowered:
        return "Your voice is not being heard: too many Pablo pages are listening at once. Close the others, then turn the microphone on again."
    return f"Your voice is not being heard: {detail[:140]}"
