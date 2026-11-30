"""Model calls through LiveKit Inference.

Each call streams text, which OpParser turns into operations as they
complete. Model ids are configured by environment so they can be swapped
without code changes.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator

from livekit.agents import inference, llm

from .director import BrainContext
from .ops import Op, OpParser
from .prompts import (
    FAST_PROJECT,
    FAST_SYSTEM,
    REPAIR_PROJECT,
    REPAIR_SYSTEM,
    SLOW_PROJECT,
    SLOW_SYSTEM,
    render_context,
)

log = logging.getLogger("pablo.brains")

DEFAULT_FAST_MODEL = "deepseek-ai/deepseek-v4.1-flash"
DEFAULT_SLOW_MODEL = "google/gemma-4-31b-it"


LOCAL_PREFIX = "local:"
DEFAULT_LOCAL_URL = "http://localhost:1234/v1"


class LocalLLM:
    """A model served on this machine by anything that speaks the OpenAI chat API
    (LM Studio, llama.cpp's llama-server, Ollama, an MLX server). It costs no
    LiveKit Inference credits."""

    def __init__(self, model: str, base_url: str | None = None) -> None:
        from openai import AsyncOpenAI

        self.model = model
        self.base_url = base_url or os.getenv("PABLO_LOCAL_URL", DEFAULT_LOCAL_URL)
        # Local servers ignore the key, but the client insists on one.
        self._client = AsyncOpenAI(base_url=self.base_url, api_key=os.getenv("PABLO_LOCAL_KEY", "local"))

    async def texts(self, system: str, user: str) -> AsyncIterator[str]:
        stream = await self._client.chat.completions.create(
            model=self.model,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
            stream=True,
        )
        try:
            async for chunk in stream:
                text = chunk.choices[0].delta.content if chunk.choices else None
                if text:
                    yield text
        finally:
            await stream.close()


Model = inference.LLM | LocalLLM


def make_llm(model: str, reasoning: str | None) -> Model:
    """`local:<name>` is a model on this machine; anything else is a LiveKit Inference id."""
    if model.startswith(LOCAL_PREFIX):
        return LocalLLM(model[len(LOCAL_PREFIX) :])
    if reasoning:
        return inference.LLM(model=model, reasoning=reasoning)  # type: ignore[arg-type]
    return inference.LLM(model=model)


async def texts(model: Model, system: str | None, user: str) -> AsyncIterator[str]:
    """The model's reply as it streams, wherever the model runs."""
    if isinstance(model, LocalLLM):
        async for text in model.texts(system or "", user):
            yield text
        return
    ctx = llm.ChatContext()
    if system:
        ctx.add_message(role="system", content=system)
    ctx.add_message(role="user", content=user)
    async with model.chat(chat_ctx=ctx) as stream:
        async for chunk in stream:
            text = chunk.delta.content if chunk.delta else None
            if text:
                yield text


async def stream_ops(model: Model, system: str, user: str, tag: str = "") -> AsyncIterator[Op]:
    parser = OpParser()
    started = time.monotonic()
    first: float | None = None
    count = 0
    said = ""
    async for text in texts(model, system, user):
        said += text
        for op in parser.feed(text):
            if first is None:
                first = time.monotonic() - started
            count += 1
            yield op
    log.info(
        "%s: %d ops, first after %s, done in %.2fs",
        tag,
        count,
        f"{first:.2f}s" if first is not None else "n/a",
        time.monotonic() - started,
    )
    if count == 0 and said.strip() != "<wait/>":
        # Something other than a plain "nothing to do": worth seeing when tuning prompts.
        log.info("%s said, with no operation in it: %r", tag, said[:300])


class InferenceBrain:
    def __init__(
        self,
        fast_model: str | None = None,
        slow_model: str | None = None,
        fast_reasoning: str | None = None,
        slow_reasoning: str | None = None,
    ) -> None:
        fast_model = fast_model or os.getenv("PABLO_FAST_MODEL", DEFAULT_FAST_MODEL)
        slow_model = slow_model or os.getenv("PABLO_SLOW_MODEL", DEFAULT_SLOW_MODEL)
        fast_reasoning = fast_reasoning or os.getenv("PABLO_FAST_REASONING") or None
        slow_reasoning = slow_reasoning or os.getenv("PABLO_SLOW_REASONING") or None
        self.fast_model = fast_model
        self.slow_model = slow_model
        self._fast = make_llm(fast_model, fast_reasoning)
        self._slow = make_llm(slow_model, slow_reasoning)

    async def warm(self) -> None:
        """Open connections to both models so the first real edit is not a cold start."""

        async def ping(model: Model) -> None:
            try:
                async for _ in texts(model, None, "Reply with the single word: ok"):
                    pass
            except Exception:  # noqa: BLE001 - warming is best effort
                log.debug("warm-up call failed", exc_info=True)

        await asyncio.gather(ping(self._fast), ping(self._slow))

    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]:
        system = FAST_PROJECT if ctx.project else FAST_SYSTEM
        return stream_ops(self._fast, system, render_context(ctx, numbered=True), "fast")

    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]:
        system = SLOW_PROJECT if ctx.project else SLOW_SYSTEM
        return stream_ops(self._slow, system, render_context(ctx, brief=brief), "slow")

    def retry(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        """Re-issue an edit that did not match the file. Stays on the fast model."""
        system = FAST_PROJECT if ctx.project else FAST_SYSTEM
        return stream_ops(self._fast, system, render_context(ctx, error=error, numbered=True), "retry")

    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        system = REPAIR_PROJECT if ctx.project else REPAIR_SYSTEM
        return stream_ops(self._slow, system, render_context(ctx, error=error), "repair")
