"""Model calls through LiveKit Inference.

Each call streams text, which OpParser turns into operations as they
complete. Model ids are configured by environment so they can be swapped
without code changes.

Every request to LiveKit Inference is charged to its model's budget as it
leaves, so the edit loop can tell how close that model is to its per-minute
limit. Either brain can be moved to another model while a room is open.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import AsyncIterator

from livekit.agents import APIConnectOptions, APIError, APIStatusError, inference, llm
from livekit.agents.inference._utils import extract_quota_usage

from .budget import Budget, Budgets, Following
from .director import BrainContext, Try
from .ops import Op, OpParser
from .pointing import render as render_pointed
from .prompts import JUDGE_SYSTEM, render_context, render_judging, systems, turns_text
from .seen import screen as render_screen
from .trace import Trace
from .usage import Credits

log = logging.getLogger("talkman.brains")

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
        self.base_url = base_url or os.getenv("TALKMAN_LOCAL_URL", DEFAULT_LOCAL_URL)
        # Local servers ignore the key, but the client insists on one.
        self._client = AsyncOpenAI(base_url=self.base_url, api_key=os.getenv("TALKMAN_LOCAL_KEY", "local"))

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


def _number(figures: dict[str, str], name: str) -> int:
    try:
        return int(float(figures.get(name) or 0))
    except ValueError:
        return 0


def listen(model: Model, budget: Budget | None, credits: Credits | None = None) -> None:
    """Take in what the service says about the minute with each of `model`'s replies.

    The SDK's own comment says the gateway stamps its limits and counts on
    every chat reply, and the SDK reads them only from a refusal. Here they
    are read from every reply, through the HTTP client the SDK keeps.
    Unverified against a reply that went through: on 2026-12-01 the project
    had no credits, and that refusal carries none of them. If the SDK moves
    its client, or the service sends no figures, nothing is learnt this way
    and Talkman's own count stands.
    """
    if isinstance(model, LocalLLM) or not (budget or credits):
        return

    async def hear(response) -> None:
        figures = extract_quota_usage(response.headers)
        if not figures:
            return
        if budget:
            budget.told(
                token_limit=_number(figures, "tpm_limit"),
                tokens=_number(figures, "tpm_used"),
                request_limit=_number(figures, "rpm_limit"),
                requests=_number(figures, "rpm_used"),
            )
        if credits and _number(figures, "credits_limit"):
            credits.told(used=_number(figures, "credits_used"), limit=_number(figures, "credits_limit"))

    try:
        model._client._client.event_hooks["response"].append(hear)  # noqa: SLF001 - the SDK offers no other way in
    except (AttributeError, KeyError, TypeError):
        log.info("the service's own usage figures cannot be read with this SDK; using Talkman's count")


async def texts(
    model: Model, system: str | None, user: str, budget: Budget | None = None, credits: Credits | None = None
) -> AsyncIterator[str]:
    """The model's reply as it streams, wherever the model runs.

    A model on this machine costs nothing against the project's limit, so only
    a request to LiveKit Inference is charged to `budget`. `credits` hears
    whether the project's monthly credits are used up.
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
            if credits:
                credits.working()
            return
        except APIError as err:
            # A 429 says the project is over a limit. Trying again at once cannot help
            # and adds to the count: the edit loop waits for room and asks again itself.
            over_a_limit = isinstance(err, APIStatusError) and err.status_code == 429
            if credits and over_a_limit and "credit" in f"{err} {getattr(err, 'body', '')}".lower():
                credits.spent()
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
    model: Model,
    system: str,
    user: str,
    tag: str = "",
    budget: Budget | None = None,
    credits: Credits | None = None,
    trace: Trace | None = None,
    ask: int = 0,
) -> AsyncIterator[Op]:
    """The model's reply as operations, each the moment it is complete.

    With a `trace`, the reply is recorded exactly as it came, however it ended:
    `ask` is the number of the event that recorded the question.
    """
    parser = OpParser()
    started = time.monotonic()
    first: float | None = None
    count = 0
    said = ""
    end, error = "done", ""
    try:
        async for text in texts(model, system, user, budget, credits):
            said += text
            for op in parser.feed(text):
                if first is None:
                    first = time.monotonic() - started
                count += 1
                yield op
    except (GeneratorExit, asyncio.CancelledError):
        end = "stopped"  # whoever asked stopped listening: a newer question, or another answer came first
        raise
    except Exception as err:
        end, error = "error", str(err.__cause__ or err)
        raise
    finally:
        if trace:
            trace.event(
                "reply",
                ask=ask,
                end=end,
                ops=count,
                took=round(time.monotonic() - started, 2),
                first=None if first is None else round(first, 2),
                text=said,
                **({"error": error} if error else {}),
            )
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


BRAINS = ("fast", "slow")
KEEP = "keep"
"""Leave a brain's effort as it is."""


class InferenceBrain:
    def __init__(
        self,
        fast_model: str | None = None,
        slow_model: str | None = None,
        fast_reasoning: str | None = None,
        slow_reasoning: str | None = None,
        budget: Budget | None = None,
        budgets: Budgets | None = None,
        credits: Credits | None = None,
        trace: Trace | None = None,
    ) -> None:
        """With `budgets`, each model is charged to its own count, as the service
        counts them. With one `budget`, everything is charged to it."""
        self._ids = {
            "fast": fast_model or os.getenv("TALKMAN_FAST_MODEL", DEFAULT_FAST_MODEL),
            "slow": slow_model or os.getenv("TALKMAN_SLOW_MODEL", DEFAULT_SLOW_MODEL),
        }
        self._reasoning = {
            "fast": fast_reasoning or os.getenv("TALKMAN_FAST_REASONING") or None,
            "slow": slow_reasoning or os.getenv("TALKMAN_SLOW_REASONING") or None,
        }
        self._one = budget
        self._budgets = budgets
        self.credits = credits
        self.trace = trace or Trace(None)
        """The session's record: every question to a model, and its answer."""
        self._models: dict[str, Model] = {}
        self._retired: set[asyncio.Task] = set()
        for brain in BRAINS:
            self._make(brain)
        # What the edit loop paces itself by: the fast brain's model, whichever that is now.
        self.budget: Budget | Following | None = Following(lambda: self._budget("fast")) if budgets else budget

    @property
    def fast_model(self) -> str:
        return self._ids["fast"]

    @property
    def slow_model(self) -> str:
        return self._ids["slow"]

    def _budget(self, brain: str) -> Budget | None:
        return self._budgets.of(self._ids[brain]) if self._budgets else self._one

    def _make(self, brain: str) -> None:
        model = make_llm(self._ids[brain], self._reasoning[brain])
        listen(model, self._budget(brain), self.credits)
        self._models[brain] = model

    def use(self, brain: str, model: str, reasoning: str | None = KEEP) -> bool:
        """Move a brain to another model, or ask its model to think at another
        effort (None leaves the effort to the model). Its next request goes by
        that: one already on its way finishes as it was sent. Returns whether
        anything changed."""
        if brain not in BRAINS or not model:
            return False
        effort = self._reasoning[brain] if reasoning == KEEP else reasoning
        if (model, effort) == (self._ids[brain], self._reasoning[brain]):
            return False
        old = self._models[brain]
        self._ids[brain] = model
        self._reasoning[brain] = effort
        self._make(brain)
        log.info("the %s brain now asks %s%s", brain, model, f" at {effort} effort" if effort else "")
        if isinstance(old, inference.LLM):
            # Its connections are closed once whatever is still streaming has had time to end.
            try:
                task = asyncio.get_running_loop().create_task(_retire(old))
                self._retired.add(task)
                task.add_done_callback(self._retired.discard)
            except RuntimeError:
                pass  # no loop running: nothing was open yet
        return True

    async def warm(self) -> None:
        """Open connections to both models so the first real edit is not a cold start."""

        async def ping(brain: str) -> None:
            try:
                async for _ in texts(
                    self._models[brain], None, "Reply with the single word: ok", self._budget(brain), self.credits
                ):
                    pass
            except Exception:  # noqa: BLE001 - warming is best effort
                log.debug("warm-up call failed", exc_info=True)

        await asyncio.gather(*(ping(brain) for brain in BRAINS))

    async def write(self, system: str, user: str) -> str:
        """A whole reply from the slower model, for work that is not an edit, such as
        writing a preview of a component. It is charged to the budget like any other call."""
        started = time.monotonic()
        stream = texts(self._models["slow"], system, user, self._budget("slow"), self.credits)
        text = "".join([piece async for piece in stream])
        log.info("write by %s: %d characters in %.2fs", self.slow_model, len(text), time.monotonic() - started)
        return text

    def _ops(
        self, brain: str, system: str, user: str, tag: str, ctx: BrainContext, **about: object
    ) -> AsyncIterator[Op]:
        # What the model was asked, in the parts it was made from. The file and the
        # instructions are named by hash, since most questions share them.
        pointed = "\n".join(render_pointed(ctx.pointed, ctx.code, ctx.project))
        ask = self.trace.event(
            "ask",
            brain=tag,
            model=self._ids[brain],
            head=ctx.head_id,
            new=ctx.new,
            sentence=ctx.sentence,
            turns=turns_text(ctx),
            file=self.trace.file(ctx.code),
            system=self.trace.file(system),
            # What was on screen is long and the same from one question to the next: named by hash.
            **({"screen": self.trace.file(render_screen(ctx.screen))} if ctx.screen else {}),
            **({"path": ctx.project} if ctx.project else {}),
            **({"pointed": pointed} if pointed else {}),
            **about,
        )
        # The tag names the model, so the log shows where each request went.
        tag = f"{tag} by {self._ids[brain]}"
        return stream_ops(
            self._models[brain], system, user, tag, self._budget(brain), self.credits, self.trace, ask
        )

    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]:
        return self._ops("fast", systems(ctx).fast, render_context(ctx, numbered=True), "fast", ctx)

    def slow(self, ctx: BrainContext, brief: str) -> AsyncIterator[Op]:
        return self._ops("slow", systems(ctx).slow, render_context(ctx, brief=brief), "slow", ctx, brief=brief)

    def retry(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        """Re-issue an edit that did not match the file. Stays on the fast model."""
        return self._ops(
            "fast", systems(ctx).fast, render_context(ctx, error=error, numbered=True), "retry", ctx, error=error
        )

    def rethink(self, ctx: BrainContext, trouble: str, tries: list[Try]) -> AsyncIterator[Op]:
        """Go over a change that went wrong, with what was tried since and what the page measured of it."""
        return self._ops(
            "slow",
            systems(ctx).rethink,
            render_context(ctx, trouble=trouble, tries=tries),
            "rethink",
            ctx,
            trouble=trouble,
            tries=[{"label": tried.label, "text": tried.text} for tried in tries],
        )

    def judge(self, ctx: BrainContext, measured: list[tuple[str, str, str]]) -> AsyncIterator[Op]:
        """Is what a turn was measured to do what the designer asked? The slower model says,
        so that it is not the model that made the change that vouches for it."""
        return self._ops(
            "slow",
            JUDGE_SYSTEM,
            render_judging(ctx, measured),
            "judge",
            ctx,
            measured=[{"id": id, "label": label, "text": text} for id, label, text in measured],
        )

    def repair(self, ctx: BrainContext, error: str) -> AsyncIterator[Op]:
        return self._ops("slow", systems(ctx).repair, render_context(ctx, error=error), "repair", ctx, error=error)


RETIRE_AFTER_S = 120.0
"""How long a model that was moved away from keeps its connections, for replies still streaming."""


async def _retire(model: inference.LLM) -> None:
    await asyncio.sleep(RETIRE_AFTER_S)
    try:
        await model.aclose()
    except Exception:  # noqa: BLE001 - it is being thrown away either way
        log.debug("closing a model that is no longer used failed", exc_info=True)
