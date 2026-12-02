"""Running transcript that separates handled words from new ones.

Speech-to-text sends interim text that it keeps revising, then a final. The
edit loop acts on interim words to feel immediate, so this tracker counts
words: everything before `handled` has been acted on or considered, and
everything after it is new.
"""

from __future__ import annotations

import re

MAX_WORDS = 600
MAX_NEW_WORDS = 90


def _plain(words: list[str]) -> list[str]:
    """Words without case or punctuation, for telling a revision from a refinement."""
    out = [re.sub(r"[^a-z0-9']", "", w.lower()) for w in words]
    return [w for w in out if w]


class Transcript:
    def __init__(self) -> None:
        self._final: list[str] = []
        self._interim: list[str] = []
        self._handled = 0
        # Word index where each finalized segment (roughly a sentence) starts.
        self._starts: list[int] = []
        # Interim words that were acted on before speech-to-text had settled them.
        self._acted: list[str] = []
        self._revision: str | None = None
        # New words that were let go unasked because too many were waiting.
        self._cut: list[str] = []
        # When each word was first heard, alongside the word lists. None for typed words.
        self._final_at: list[float | None] = []
        self._interim_at: list[float | None] = []

    # -- input ------------------------------------------------------------

    def _revised(self, words: list[str]) -> bool:
        """Did speech-to-text change words that were already acted on?"""
        if not self._acted:
            return False
        return _plain(words)[: len(_plain(self._acted))] != _plain(self._acted)

    def take_revision(self) -> str | None:
        """The misheard words, if words already acted on have since been corrected."""
        revision, self._revision = self._revision, None
        return revision

    def take_cut(self) -> str | None:
        """The words that stopped being new unasked, for being more than a question holds."""
        cut, self._cut = self._cut, []
        return " ".join(cut) or None

    def on_interim(self, text: str, at: float | None = None) -> None:
        words = text.split()
        # A word keeps the time it was first heard, however its spelling is revised.
        self._interim_at = (self._interim_at + [at] * len(words))[: len(words)]
        if self._revised(words):
            # What was acted on was never said: the whole segment is new again.
            self._revision = " ".join(self._acted)
            self._acted = []
            self._handled = min(self._handled, len(self._final))
        self._interim = words
        self._cap()

    def on_final(self, text: str, at: float | None = None) -> None:
        words = text.split()
        self._final_at += (self._interim_at + [at] * len(words))[: len(words)]
        self._interim_at = []
        before = len(self._final)
        handled_in_interim = max(0, self._handled - before)
        if self._revised(words):
            self._revision = " ".join(self._acted)
            handled_in_final = 0
        else:
            # Words past the ones acted on are new, even when the interim had been
            # handled in full: "make it blue" may end "... and round".
            handled_in_final = min(handled_in_interim, len(words))
        if words:
            self._starts.append(before)
        self._acted = []
        self._final += words
        self._interim = []
        self._handled = min(before, self._handled) + handled_in_final
        self._cap()

    def add_typed(self, text: str) -> None:
        # Typed text ends whatever was being said.
        if self._interim:
            self._starts.append(len(self._final))
        self._final += self._interim
        self._interim = []
        self._final_at += self._interim_at
        self._interim_at = []
        self._starts.append(len(self._final))
        self._final += text.split()
        self._final_at += [None] * len(text.split())
        self._cap()

    # -- queries ----------------------------------------------------------

    def _words(self) -> list[str]:
        return self._final + self._interim

    def word_count(self) -> int:
        return len(self._final) + len(self._interim)

    def has_interim(self) -> bool:
        return bool(self._interim)

    def new_word_count(self) -> int:
        return self.word_count() - self._handled

    def has_new(self) -> bool:
        return self.new_word_count() > 0

    def new_text(self) -> str:
        return " ".join(self._words()[self._handled :])

    def new_since(self) -> float | None:
        """When the first new word was heard. None when it was typed, or nothing is new."""
        times = (self._final_at + self._interim_at)[self._handled :]
        return times[0] if times else None

    def new_heard(self) -> tuple[float, float] | None:
        """When the first and the last of the new spoken words were heard. None when none was spoken."""
        times = [at for at in (self._final_at + self._interim_at)[self._handled :] if at is not None]
        return (times[0], times[-1]) if times else None

    def sentence_text(self) -> str:
        """The segment the first new word belongs to, including any handled part.

        Empty when the new words start a segment of their own, since then there
        is nothing to add to `new_text()`.
        """
        if not self.has_new():
            return ""
        if self._handled >= len(self._final):
            start = len(self._final)  # inside the interim segment
        else:
            start = max((s for s in self._starts if s <= self._handled), default=0)
        if start == self._handled:
            return ""
        return " ".join(self._words()[start:])

    def handled_text(self, max_chars: int = 600) -> str:
        text = " ".join(self._words()[: self._handled])
        if len(text) <= max_chars:
            return text
        cut = text[-max_chars:]
        # Do not start mid-word.
        return cut[cut.find(" ") + 1 :] if " " in cut else cut

    # -- updates ----------------------------------------------------------

    def mark_handled(self, upto: int | None = None) -> str:
        """Mark words up to `upto` (a word_count() value) as handled.

        Returns the text that was just consumed.
        """
        end = self.word_count() if upto is None else min(upto, self.word_count())
        end = max(end, self._handled)
        consumed = " ".join(self._words()[self._handled : end])
        self._handled = end
        self._acted = self._interim[: max(0, end - len(self._final))]
        return consumed

    def _cap(self) -> None:
        # Old unhandled musing stops being "new" so prompts stay small.
        overflow = self.new_word_count() - MAX_NEW_WORDS
        if overflow > 0:
            self._cut += self._words()[self._handled : self._handled + overflow]
            self._handled += overflow
        drop = len(self._final) - MAX_WORDS
        if drop > 0:
            self._final = self._final[drop:]
            self._final_at = self._final_at[drop:]
            self._handled = max(0, self._handled - drop)
            self._starts = [s - drop for s in self._starts if s - drop >= 0]
