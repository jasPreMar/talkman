"""Running transcript that separates handled words from new ones.

Speech-to-text sends interim text that it keeps revising, then a final. The
edit loop acts on interim words to feel immediate, so this tracker counts
words: everything before `handled` has been acted on or considered, and
everything after it is new.
"""

from __future__ import annotations

MAX_WORDS = 600
MAX_NEW_WORDS = 90


class Transcript:
    def __init__(self) -> None:
        self._final: list[str] = []
        self._interim: list[str] = []
        self._handled = 0

    # -- input ------------------------------------------------------------

    def on_interim(self, text: str) -> None:
        self._interim = text.split()
        self._cap()

    def on_final(self, text: str) -> None:
        words = text.split()
        before = len(self._final)
        handled_in_interim = max(0, self._handled - before)
        if self._interim and handled_in_interim >= len(self._interim):
            # The whole interim had been handled: the final is the same speech.
            handled_in_final = len(words)
        else:
            handled_in_final = min(handled_in_interim, len(words))
        self._final += words
        self._interim = []
        self._handled = min(before, self._handled) + handled_in_final
        self._cap()

    def add_typed(self, text: str) -> None:
        # Typed text ends whatever was being said.
        self._final += self._interim
        self._interim = []
        self._final += text.split()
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
        return consumed

    def _cap(self) -> None:
        # Old unhandled musing stops being "new" so prompts stay small.
        overflow = self.new_word_count() - MAX_NEW_WORDS
        if overflow > 0:
            self._handled += overflow
        drop = len(self._final) - MAX_WORDS
        if drop > 0:
            self._final = self._final[drop:]
            self._handled = max(0, self._handled - drop)
