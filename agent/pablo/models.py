"""Which model does each kind of work, how it is set, and what can be chosen in its place.

Pablo uses four models: one hears, one speaks, and two write code. The fast
brain is asked on every few words; the slow brain does larger writes. Each
starts from a setting, and the designer can move any of them to another
model from the page while a room is open, set how hard a brain thinks where
its model has that control, and switch the fast brain's asking twice on or
off. What is chosen is kept in Pablo's own folder, so the next room, and
every other open room, uses it too.

What is offered is taken from LiveKit Inference's models page
(https://docs.livekit.io/agents/models/inference/) as read on 2026-12-01:
a few of each kind first, the rest under "more". The service has no list to
ask for (its `/models` answers with none). Models come and go there:
`PABLO_<KIND>_MODELS` adds ids without a code change, and a `local:<name>`
id is a model on this machine.
"""

from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from pathlib import Path

from livekit.agents.inference.llm import min_reasoning_effort

log = logging.getLogger("pablo.models")

KINDS = ("stt", "tts", "fast", "slow")
KIND_NAMES = {"stt": "Speech to text", "tts": "Spoken replies", "fast": "Fast brain", "slow": "Slow brain"}
BRAINS = ("fast", "slow")
LEAD = "fast"
"""The kind whose model stands for them all where there is room to name one.
The fast brain is asked on every few words and makes most of the changes, so
its model sets how quick Pablo feels and how well it follows."""

LOCAL_PREFIX = "local:"
PI_PREFIX = "pi:"
"""Before a fast brain's model id: its work on a project is done by pi, a coding agent that
reads the project's other files itself, asking that model. See pi.py."""
TOP = 4
"""How many models of a kind are shown before the rest go under "more"."""
EFFORTS = ("none", "minimal", "low", "medium", "high")
"""How hard a model can be asked to think, least first."""
DEFAULT_FANOUT = 2
"""Identical fast calls raced per set of words, unless `PABLO_FANOUT` says otherwise."""


@dataclass(frozen=True)
class Offered:
    id: str
    name: str


# The first of each list is the default, and the first `TOP` are shown first.
_CATALOG: dict[str, tuple[tuple[str, str], ...]] = {
    "stt": (
        ("deepgram/nova-3", "Deepgram Nova-3"),
        ("deepgram/flux-general-en", "Deepgram Flux"),
        ("assemblyai/universal-streaming", "AssemblyAI Universal-Streaming"),
        ("cartesia/ink-2", "Cartesia Ink 2"),
        ("deepgram/nova-2", "Deepgram Nova-2"),
        ("assemblyai/universal-3-6-pro", "AssemblyAI Universal-3.6 Pro"),
        ("speechmatics/oak-1", "Speechmatics Oak-1"),
        ("openai/gpt-live-transcribe", "GPT-Live Transcribe"),
        ("google/gemini-3.5-transcribe-live", "Gemini 3.5 Transcribe Live"),
        ("xai/stt-2", "SpaceXAI Speech to Text 2"),
        ("inworld/inworld-stt-1", "Inworld STT 1"),
    ),
    "tts": (
        ("cartesia/sonic-3", "Cartesia Sonic 3"),
        ("cartesia/sonic-3.6", "Cartesia Sonic 3.6"),
        ("deepgram/aura-2", "Deepgram Aura-2"),
        ("inworld/inworld-tts-2-flash", "Inworld Realtime TTS 2.0 Flash"),
        ("cartesia/sonic-3.5", "Cartesia Sonic 3.5"),
        ("deepgram/flux-tts", "Deepgram Flux TTS"),
        ("inworld/inworld-tts-2", "Inworld Realtime TTS 2.0"),
        ("rime/coda", "Rime Coda"),
        ("fishaudio/s2.1-pro", "Fish Audio S2.1 Pro"),
        ("google/gemini-3.8-flash-tts", "Gemini 3.8 Flash TTS"),
        ("xai/tts-1", "SpaceXAI Text to Speech"),
        ("gradium/default", "Gradium TTS"),
    ),
    "fast": (
        ("deepseek-ai/deepseek-v4.1-flash", "DeepSeek-V4.1 Flash"),
        ("google/gemma-4-31b-it", "Gemma 4 31B"),
        ("google/gemini-3.8-flash", "Gemini 3.8 Flash"),
        ("openai/gpt-6-luna", "GPT-6 Luna"),
        ("google/gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite"),
        ("google/gemini-3.1-flash-lite", "Gemini 3.1 Flash Lite"),
        ("openai/gpt-5.6-luna", "GPT-5.6 Luna"),
        ("openai/gpt-5.4-mini", "GPT-5.4 mini"),
        ("xai/grok-4.7", "Grok 4.7"),
        ("moonshotai/kimi-k2.6", "Kimi K2.6"),
        ("meta/muse-spark-1.3", "Muse Spark 1.3"),
    ),
    "slow": (
        ("google/gemma-4-31b-it", "Gemma 4 31B"),
        ("google/gemini-4-hydrogen", "Gemini 4 Hydrogen"),
        ("openai/gpt-6.1-sol", "GPT-6.1 Sol"),
        ("openai/gpt-6-sol", "GPT-6 Sol"),
        ("google/gemini-4-argon", "Gemini 4 Argon"),
        ("google/gemini-4-neon", "Gemini 4 Neon"),
        ("google/gemini-3.8-flash", "Gemini 3.8 Flash"),
        ("openai/gpt-6.2-sol", "GPT-6.2 Sol"),
        ("openai/gpt-6.1-terra", "GPT-6.1 Terra"),
        ("openai/gpt-5.5", "GPT-5.5"),
        ("moonshotai/kimi-k2.6", "Kimi K2.6"),
        ("xai/grok-4.7", "Grok 4.7"),
        ("meta/muse-wonder-1.0", "Muse Wonder 1.0"),
    ),
}
_NAMES = {id: name for models in _CATALOG.values() for id, name in models}


def default(kind: str) -> str:
    return _CATALOG[kind][0][0]


def split(model: str) -> tuple[bool, str]:
    """Whether a fast brain's choice gives its work to pi, and the model that is asked."""
    return (True, model[len(PI_PREFIX) :]) if model.startswith(PI_PREFIX) else (False, model)


def is_local(model: str) -> bool:
    """Whether the model runs on this machine, where no limit of the service applies."""
    return split(model)[1].startswith(LOCAL_PREFIX)


def name_of(model: str) -> str:
    """What to call a model. One the list does not name is called by the last part of its id."""
    with_pi, model = split(model)
    if with_pi:
        return f"{name_of(model)} with pi"
    if model in _NAMES:
        return _NAMES[model]
    if is_local(model):
        return f"{model[len(LOCAL_PREFIX):]} (this machine)"
    return model.rsplit("/", 1)[-1]


def _all(kind: str) -> list[str]:
    """Every model that can be chosen for `kind`: the list, then what the settings add."""
    ids = [id for id, _ in _CATALOG[kind]]
    if kind == LEAD:
        # The models shown first can each be asked by pi as well. Any other can by its id.
        ids += [f"{PI_PREFIX}{id}" for id in ids[:TOP]]
    extra = os.getenv(f"PABLO_{kind.upper()}_MODELS") or ""
    ids += [id.strip() for id in extra.split(",") if id.strip()]
    return list(dict.fromkeys(ids))


def top(kind: str, using: str | None = None) -> list[Offered]:
    """The models shown first for `kind`. The one in use is always among them."""
    ids = _all(kind)[:TOP]
    if using and using not in ids:
        ids.append(using)
    return [Offered(id, name_of(id)) for id in ids]


def more(kind: str, using: str | None = None) -> list[Offered]:
    """The rest of the models that can be chosen for `kind`."""
    shown = {model.id for model in top(kind, using)}
    return [Offered(id, name_of(id)) for id in _all(kind) if id not in shown]


def efforts(model: str) -> tuple[str, ...]:
    """The efforts `model` can be asked to think at, least first. None when it has no
    such control. The SDK knows which models have one, and the least each takes."""
    if is_local(model):
        return ()
    lowest = min_reasoning_effort(split(model)[1])
    return EFFORTS[EFFORTS.index(lowest) :] if lowest in EFFORTS else ()


def chosen_path() -> Path:
    """Where the designer's choices are kept, in Pablo's own folder."""
    return Path(os.getenv("PABLO_HOME") or Path.home() / ".pablo") / "models.json"


DEFAULT_EFFORT = "default"
"""Kept when the designer chose to leave the effort to the model, which is not the same as not having chosen."""


class Choices:
    """What the designer chose for each kind. A choice made from the page comes
    first, then the `PABLO_…` setting, then the default.

    The file holds a model id for each kind that has one chosen, the efforts
    chosen under `effort`, and whether the fast brain asks twice under `fast_mode`."""

    def __init__(self, path: str | Path | None = None) -> None:
        self._path = Path(path) if path else None
        self._here: dict = {}

    # -- the model ----------------------------------------------------------

    def of(self, kind: str) -> str:
        kept = self._kept().get(kind)
        return (kept if isinstance(kept, str) else "") or os.getenv(f"PABLO_{kind.upper()}_MODEL") or default(kind)

    def all(self) -> dict[str, str]:
        return {kind: self.of(kind) for kind in KINDS}

    def choose(self, kind: str, model: str) -> bool:
        """Use `model` for `kind` from now on. Returns whether that was a choice that can be made."""
        model = model.strip() if isinstance(model, str) else ""
        if kind not in KINDS or not model:
            return False
        self._keep({**self._kept(), kind: model})
        return True

    # -- how hard a brain thinks ----------------------------------------------

    def reasoning(self, kind: str) -> str | None:
        """The effort to ask `kind`'s model for, or None to leave it to the model."""
        if kind not in BRAINS:
            return None
        chosen = self._efforts().get(kind)
        if chosen == DEFAULT_EFFORT:
            return None
        if chosen and chosen in efforts(self.of(kind)):
            return chosen
        return os.getenv(f"PABLO_{kind.upper()}_REASONING") or None

    def set_effort(self, kind: str, effort: str | None) -> bool:
        """Ask `kind`'s model to think this hard from now on, or leave it to the model
        with None. Returns whether its model takes that effort."""
        if kind not in BRAINS or (effort is not None and effort not in efforts(self.of(kind))):
            return False
        self._keep({**self._kept(), "effort": {**self._efforts(), kind: effort or DEFAULT_EFFORT}})
        return True

    def _efforts(self) -> dict[str, str]:
        kept = self._kept().get("effort")
        return {k: v for k, v in kept.items() if isinstance(v, str)} if isinstance(kept, dict) else {}

    # -- asking twice -----------------------------------------------------------

    def fast_mode(self) -> bool:
        """Whether the fast brain is asked twice over, taking whichever answers first."""
        kept = self._kept().get("fast_mode")
        return kept if isinstance(kept, bool) else self._set_fanout() > 1

    def set_fast_mode(self, on: bool) -> None:
        self._keep({**self._kept(), "fast_mode": bool(on)})

    def fanout(self) -> int:
        """How many identical fast calls to race."""
        return max(2, self._set_fanout()) if self.fast_mode() else 1

    @staticmethod
    def _set_fanout() -> int:
        try:
            return max(1, int(os.getenv("PABLO_FANOUT") or DEFAULT_FANOUT))
        except ValueError:
            return DEFAULT_FANOUT

    # -- back to the default ----------------------------------------------------

    def changed(self, kind: str) -> bool:
        """Whether anything is chosen for `kind` that a reset would forget."""
        kept = self._kept()
        return kind in kept or kind in self._efforts() or (kind == "fast" and "fast_mode" in kept)

    def reset(self, kind: str) -> bool:
        """Forget what was chosen for `kind`, so it goes by its settings again."""
        if kind not in KINDS or not self.changed(kind):
            return False
        kept = {key: value for key, value in self._kept().items() if key != kind}
        kept["effort"] = {k: v for k, v in self._efforts().items() if k != kind}
        if not kept["effort"]:
            del kept["effort"]
        if kind == "fast":
            kept.pop("fast_mode", None)
        self._keep(kept)
        return True

    # -- the file ---------------------------------------------------------------

    def _keep(self, kept: dict) -> None:
        self._here = kept
        if self._path:
            try:
                self._path.parent.mkdir(parents=True, exist_ok=True)
                scratch = self._path.with_name(f"{self._path.name}.{os.getpid()}.tmp")
                scratch.write_text(json.dumps(kept, indent=1))
                os.replace(scratch, self._path)
            except OSError as err:
                log.warning("cannot keep what was chosen in %s (%s), it holds for this room only", self._path, err)
                self._path = None

    def _kept(self) -> dict:
        """What has been chosen, by this room or any other."""
        if not self._path:
            return self._here
        try:
            kept = json.loads(self._path.read_text())
        except (OSError, ValueError):
            return self._here
        return kept if isinstance(kept, dict) else self._here


def describe(choices: Choices) -> dict:
    """What the page needs to show the models and let the designer change them."""
    kinds = []
    for kind in KINDS:
        using = choices.of(kind)
        options = efforts(using) if kind in BRAINS else ()
        kinds.append(
            {
                "kind": kind,
                "name": KIND_NAMES[kind],
                "model": using,
                "model_name": name_of(using),
                "top": [{"id": model.id, "name": model.name} for model in top(kind, using)],
                "more": [{"id": model.id, "name": model.name} for model in more(kind, using)],
                # None where the model has no such control, so the page shows none.
                "effort": {"value": choices.reasoning(kind), "options": list(options)} if options else None,
                "fast": choices.fast_mode() if kind == "fast" else None,
                "changed": choices.changed(kind),
            }
        )
    return {"lead": LEAD, "kinds": kinds}
