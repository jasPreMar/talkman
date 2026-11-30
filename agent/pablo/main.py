"""LiveKit entrypoint: joins the designer's room, listens, and drives the edit loop.

The session runs speech-to-text and text-to-speech only. There is no
turn-taking LLM: the Director reads the transcript as it streams and decides
for itself when to act.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import time

from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, inference
from livekit.agents.voice import room_io

from .brains import InferenceBrain
from .budget import Budget, QuotaLog, shared_path
from .director import Director
from .pointing import parse_target
from .preview import answer as answer_preview
from .speech import speech_problem
from .prompts import STARTER_CODE

load_dotenv(".env.local")

log = logging.getLogger("pablo")

AGENT_NAME = "pablo"
TOPIC_OUT = "pablo.agent"
TOPIC_IN = "pablo.client"

STT_MODEL = os.getenv("PABLO_STT_MODEL", "deepgram/nova-3")
TTS_MODEL = os.getenv("PABLO_TTS_MODEL", "cartesia/sonic-3")

server = AgentServer()


@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    ctx.log_context_fields = {"room": ctx.room.name}
    await ctx.connect()
    room = ctx.room

    # One outbound queue keeps messages in order without blocking the edit loop.
    outbox: asyncio.Queue[dict] = asyncio.Queue()

    async def pump() -> None:
        while True:
            msg = await outbox.get()
            try:
                started = time.monotonic()
                await room.local_participant.send_text(json.dumps(msg), topic=TOPIC_OUT)
                log.debug("sent %s in %.0f ms", msg.get("t"), (time.monotonic() - started) * 1000)
            except Exception:
                log.exception("failed to send %s", msg.get("t"))

    async def send(msg: dict) -> None:
        # Stamped when queued, so latency tools can separate thinking from transit.
        outbox.put_nowait({**msg, "at": time.time()})

    session = AgentSession(
        stt=inference.STT(
            model=STT_MODEL,
            language="en",
            extra_kwargs={"interim_results": True, "smart_format": True, "punctuate": True},
        ),
        tts=TTS_MODEL,
    )

    voice = {"on": False}

    async def speak(text: str) -> None:
        if voice["on"]:
            try:
                session.say(text, add_to_chat_ctx=False)
            except Exception:
                log.exception("say failed")

    # One count for both: the brain charges every request, the director slows down by it.
    budget = Budget(path=shared_path())
    # The SDK logs the limits the service stamps on a refusal, and nothing else carries them.
    logging.getLogger("livekit.agents").addHandler(QuotaLog(budget))
    brain = InferenceBrain(budget=budget)
    director = Director(brain, send, speak, starter=STARTER_CODE, budget=budget)
    director.fanout = int(os.getenv("PABLO_FANOUT", str(director.fanout)))
    log.info("brains: fast=%s slow=%s", brain.fast_model, brain.slow_model)
    warm_task = asyncio.create_task(brain.warm(), name="pablo-warm")

    seg = {"n": 0}

    @session.on("user_input_transcribed")
    def on_transcribed(ev) -> None:
        text = ev.transcript.strip()
        if not text:
            return
        outbox.put_nowait(
            {"t": "heard", "seg": seg["n"], "text": text, "final": ev.is_final, "at": time.time()}
        )
        if ev.is_final:
            seg["n"] += 1
            director.on_final(text)
        else:
            director.on_interim(text)

    heard_problem = {"text": "", "at": 0.0}

    def on_speech_failure(ev) -> None:
        # Speech-to-text failing looks, to the designer, like Pablo ignoring them.
        error = getattr(ev, "error", None)
        if error is None or "stt" not in f"{getattr(error, 'type', '')} {type(error).__name__}".lower():
            return
        text = speech_problem(str(getattr(error, "error", error)))
        now = time.monotonic()
        if text == heard_problem["text"] and now - heard_problem["at"] < 30:
            return
        heard_problem.update(text=text, at=now)
        outbox.put_nowait({"t": "problem", "text": text, "at": time.time()})

    session.on("error", on_speech_failure)
    session.on("close", on_speech_failure)

    async def handle(reader: rtc.TextStreamReader) -> None:
        try:
            msg = json.loads(await reader.read_all())
        except Exception:
            log.exception("bad client message")
            return
        kind = msg.get("t")
        if kind == "hello":
            await director.on_hello(msg.get("states") or [], msg.get("view"), str(msg.get("project") or ""))
        elif kind == "result":
            director.on_result(str(msg.get("id")), bool(msg.get("ok")), msg.get("error"))
        elif kind == "text":
            text = str(msg.get("text", "")).strip()
            if text:
                director.on_typed(text)
        elif kind == "view":
            director.on_view(str(msg.get("id")))
        elif kind == "point":
            seq = msg.get("n")
            director.on_point(
                parse_target(msg.get("hover")),
                parse_target(msg.get("pin")),
                seq if isinstance(seq, int) else None,
            )
        elif kind == "config":
            voice["on"] = bool(msg.get("voice"))
        elif kind == "preview":
            # A page of the project that draws one component by itself. The slower model writes it.
            await send(await answer_preview(msg, brain.write))

    tasks: set[asyncio.Task] = set()

    def on_stream(reader: rtc.TextStreamReader, participant_identity: str) -> None:
        task = asyncio.create_task(handle(reader))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.register_text_stream_handler(TOPIC_IN, on_stream)
    pump_task = asyncio.create_task(pump(), name="pablo-outbox")
    director.start()

    async def shutdown() -> None:
        await director.aclose()
        pump_task.cancel()
        warm_task.cancel()

    ctx.add_shutdown_callback(shutdown)

    await session.start(
        agent=Agent(instructions="You transcribe a designer who is thinking out loud."),
        room=room,
        room_options=room_io.RoomOptions(
            text_input=False,
            # Smaller frames reach speech-to-text sooner than the 50 ms default.
            audio_input=room_io.AudioInputOptions(frame_size_ms=20),
        ),
    )
