"""Model calls through LiveKit Inference.

Each call streams text, which OpParser turns into operations as they
complete. Model ids are configured by environment so they can be swapped
without code changes.

Every request to LiveKit Inference is charged to the budget as it leaves, so
the edit loop can tell how close the project is to its per-minute limit.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator

from livekit.agents import APIConnectOptions, APIError, APIStatusError, inference, llm

from .budget import Budget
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


ONCE = APIConnectOptions(max_retry=0)
"""Left to itself the SDK sends a failed request again, up to four times in
all, and that includes one the service refused for being over its per-minute
limit: each of those only adds to a full minute, and none was counted. So the
SDK sends each request once, and `texts` decides what is worth sending again."""
RETRY_AFTER_S = (0.1, 2.0, 2.0)
"""How long to wait before each further try of a request that failed before
anything came back. The same number of tries and waits the SDK used."""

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


async def texts(
    model: Model, system: str | None, user: str, budget: Budget | None = None
) -> AsyncIterator[str]:
    """The model's reply as it streams, wherever the model runs.

    A model on this machine costs nothing against the project's limit, so only
    a request to LiveKit Inference is charged to `budget`.
    """
    if isinstance(model, LocalLLM):
        async for text in model.texts(system or "", user):
            yield text
        return
    ctx = llm.ChatContext()
    if system:
        ctx.add_message(role="system", content=system)
    ctx.add_message(role="user", content=user)
    for wait in (*RETRY_AFTER_S, None):
        # Every try is a request the service counts, so every try is charged.
        spent = budget.spend(len(system or "") + len(user)) if budget else None
        usage: llm.CompletionUsage | None = None
        streamed = 0
        try:
            async with model.chat(chat_ctx=ctx, conn_options=ONCE) as stream:
                async for chunk in stream:
                    usage = chunk.usage or usage
                    text = chunk.delta.content if chunk.delta else None
                    if text:
                        streamed += len(text)
                        yield text
            return
        except APIError as err:
            # A 429 says the project is over a limit. Trying again at once cannot help
            # and adds to the count: the edit loop waits for room and asks again itself.
            over_a_limit = isinstance(err, APIStatusError) and err.status_code == 429
            if wait is None or streamed or over_a_limit or not err.retryable:
                raise
            log.warning("model call failed (%s), trying again in %.1fs", err, wait)
        finally:
            # Also reached when the caller drops the call part way: it was counted all the same.
            if budget and spent:
                if usage:
                    budget.settle(spent, prompt_tokens=usage.prompt_tokens, total_tokens=usage.total_tokens)
                else:
                    budget.settle(spent, streamed=streamed)
        await asyncio.sleep(wait)


async def stream_ops(
    model: Model, system: str, user: str, tag: str = "", budget: Budget | None = None
) -> AsyncIterator[Op]:
    parser = OpParser()
    started = time.monotonic()
    first: float | None = None
    count = 0
    said = ""
    async for text in texts(model, system, user, budget):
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
        budget: Budget | None = None,
    ) -> None:
        fast_model = fast_model or os.getenv("PABLO_FAST_MODEL", DEFAULT_FAST_MODEL)
        slow_model = slow_model or os.getenv("PABLO_SLOW_MODEL", DEFAULT_SLOW_MODEL)
        fast_reasoning = fast_reasoning or os.getenv("PABLO_FAST_REASONING") or None
        slow_reasoning = slow_reasoning or os.getenv("PABLO_SLOW_REASONING") or None
        self.fast_model = fast_model
        self.slow_model = slow_model
        self._fast = make_llm(fast_model, fast_reasoning)
        self._slow = make_llm(slow_model, slow_reasoning)
        self.budget = budget

    async def warm(self) -> None:
        """Open connections to both models so the first real edit is not a cold start."""

        async def ping(model: Model) -> None:
            try:
                async for _ in texts(model, None, "Reply with the single word: ok", self.budget):
                    pass
            except Exception:  # noqa: BLE001 - warming is best effort
                log.debug("warm-up call failed", exc_info=True)

        await asyncio.gather(ping(self._fast), ping(self._slow))

    async def write(self, system: str, user: str) -> str:
        """A whole reply from the slower model, for work that is not an edit, such as
        writing a preview of a component. It is charged to the budget like any other call."""
        started = time.monotonic()
        text = "".join([piece async for piece in texts(self._slow, system, user, self.budget)])
        log.info("write: %d characters in %.2fs", len(text), time.monotonic() - started)
        return text

    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]:
        system = FAST_PROJECT if ctx.project else FAST_SYSTEM
        return stream_ops(self._fast, system, render_context(ctx, numbered=True), "fast", self.budget)

    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]:
        system = SLOW_PROJECT if ctx.project else SLOW_SYSTEM
        return stream_ops(self._slow, system, render_context(ctx, brief=brief), "slow", self.budget)

    def retry(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        """Re-issue an edit that did not match the file. Stays on the fast model."""
        system = FAST_PROJECT if ctx.project else FAST_SYSTEM
        return stream_ops(self._fast, system, render_context(ctx, error=error, numbered=True), "retry", self.budget)

    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        system = REPAIR_PROJECT if ctx.project else REPAIR_SYSTEM
        return stream_ops(self._slow, system, render_context(ctx, error=error), "repair", self.budget)
