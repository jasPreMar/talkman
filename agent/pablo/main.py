"""LiveKit entrypoint: joins the designer's room, listens, and drives the edit loop.

The session runs speech-to-text and text-to-speech only. There is no
turn-taking LLM: the Director reads the transcript as it streams and decides
for itself when to act.

The four models in use (hearing, speaking, and the two that write code) can
each be changed from the page while the room is open, and the page is told
how close each is to its limit.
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

from .brains import BRAINS, InferenceBrain
from .budget import Budgets, QuotaLog, home
from .director import Director
from .models import Choices, chosen_path, describe, split
from .pi import PiBrain
from .pointing import parse_target
from .preview import answer as answer_preview
from .speech import hearing, limit_hit, speech_problem
from .prompts import STARTER_CODE
from .trace import open_trace
from .usage import Credits, Reporter, Rooms, Usage

load_dotenv(".env.local")

log = logging.getLogger("pablo")

# A second copy can run beside the designer's own under another name, for trying changes out.
AGENT_NAME = os.getenv("PABLO_AGENT_NAME", "pablo")
TOPIC_OUT = "pablo.agent"
TOPIC_IN = "pablo.client"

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

    # Which model does each kind of work: the designer's choice, else the setting, else the default.
    choices = Choices(chosen_path())
    using = choices.all()

    # What is heard, asked, answered and done in this room, kept for finding out why something went wrong.
    trace = open_trace(home(), room.name)
    if trace.path:
        log.info("recording this session in %s", trace.path)

    session = AgentSession(stt=inference.STT(**hearing(using["stt"])), tts=using["tts"])
    agent = Agent(instructions="You transcribe a designer who is thinking out loud.")

    voice = {"on": False}

    async def speak(text: str) -> None:
        if voice["on"]:
            try:
                session.say(text, add_to_chat_ctx=False)
            except Exception:
                log.exception("say failed")

    def changed() -> None:
        reporter.poke()

    # The service counts each model by itself. The brain charges every request to its
    # model's count, and the director slows down by the fast brain's.
    budgets = Budgets(home(), changed=changed)
    credits = Credits(home() / "credits.json", changed=changed)
    rooms = Rooms(home() / "rooms", changed=changed)
    usage = Usage(choices, budgets, rooms, credits)
    # The SDK logs the limits the service stamps on a refusal, beside the model it refused.
    logging.getLogger("livekit.agents").addHandler(QuotaLog(budgets.of))
    # How hard each brain is asked to think: the designer's choice, else the setting, else the model's own.
    effort = {kind: choices.reasoning(kind) for kind in BRAINS}
    # The fast brain's work on a project can be given to pi, a coding agent, asking the same model.
    with_pi, fast_model = split(using["fast"])
    brain = PiBrain(
        InferenceBrain(
            fast_model=fast_model,
            slow_model=using["slow"],
            fast_reasoning=effort["fast"],
            slow_reasoning=effort["slow"],
            budgets=budgets,
            credits=credits,
            trace=trace,
        ),
        on=with_pi,
        trace=trace,
    )
    director = Director(brain, send, speak, starter=STARTER_CODE, budget=brain.budget, trace=trace)
    brain.doing = director.working

    def fanout() -> int:
        # Fast mode asks the fast brain twice over and takes whichever answers first.
        # pi is asked once: two agents at work on the same files would cost twice and gain nothing.
        return 1 if brain.own_loop else choices.fanout()

    director.fanout = fanout()
    warming: set[asyncio.Task] = set()

    def warm_pi() -> None:
        # Started ahead of the first words, so they do not wait for it. Nothing happens where pi is not in use.
        task = asyncio.create_task(brain.ready(), name="pablo-pi-warm")
        warming.add(task)
        task.add_done_callback(warming.discard)

    # Every edit is drawn out of sight before it is shown, unless that is switched off.
    director.check_first = (os.getenv("PABLO_CHECK_FIRST") or "1").strip().lower() not in ("0", "false", "no", "off")
    log.info(
        "models: %s, fast brain asked %d times over",
        " ".join(f"{kind}={model}{f':{effort[kind]}' if effort.get(kind) else ''}" for kind, model in using.items()),
        director.fanout,
    )
    trace.event("start", room=room.name, models=dict(using), effort=dict(effort), fanout=director.fanout)
    warm_task = asyncio.create_task(brain.warm(), name="pablo-warm")

    # The speech session stops for good when the service will not have it, and then holds nothing.
    speech = {"open": True}

    def connections() -> None:
        # Hearing holds a connection for as long as the session runs. Speaking holds one once it is on.
        live = speech["open"]
        rooms.hold(stt=using["stt"] if live else None, tts=using["tts"] if live and voice["on"] else None)

    def follow() -> None:
        """Use what is chosen now, whether it was chosen on this room's page or another's."""
        for kind, model in choices.all().items():
            wanted = choices.reasoning(kind)
            if model == using[kind] and (kind not in BRAINS or wanted == effort[kind]):
                continue
            try:
                if kind in BRAINS:
                    brain.use(kind, model, reasoning=wanted)
                    effort[kind] = wanted
                elif kind == "stt":
                    agent.update_options(stt=inference.STT(**hearing(model)))
                else:
                    agent.update_options(tts=inference.TTS.from_model_string(model))
            except Exception as err:  # noqa: BLE001 - a model that cannot be used must not take the room down
                log.exception("cannot use %s for %s", model, kind)
                # Back to the one that works, so the page does not show a model that is not in use.
                choices.choose(kind, using[kind])
                outbox.put_nowait(
                    {"t": "problem", "text": f"Pablo could not switch to {model}: {str(err)[:120]}", "at": time.time()}
                )
                continue
            if model == using[kind]:
                log.info("%s now thinks at %s effort", kind, wanted or "its own")
            else:
                log.info("%s now uses %s (was %s)", kind, model, using[kind])
            using[kind] = model
            trace.event("models", kind=kind, model=model, effort=effort.get(kind))
        if director.fanout != fanout():
            director.fanout = fanout()
            warm_pi()
            trace.event("models", fanout=director.fanout)
            log.info("the fast brain is now asked %d times over", director.fanout)
        connections()

    # What the page was last told about the models, so it is told again only when that changes.
    described: dict = {}

    def tell_models(again: bool = False) -> None:
        now = describe(choices)
        if again or now != described.get("now"):
            described["now"] = now
            outbox.put_nowait({"t": "models", **now, "at": time.time()})

    def figures() -> dict:
        follow()
        tell_models()
        return usage.snapshot()

    reporter = Reporter(figures, send)
    connections()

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
            credits.working()  # words were heard, so the service is taking requests
            director.on_final(text)
        else:
            director.on_interim(text)

    heard_problem = {"text": "", "at": 0.0}

    def on_speech_failure(ev) -> None:
        # Speech-to-text failing looks, to the designer, like Pablo ignoring them.
        error = getattr(ev, "error", None)
        if error is None:
            return
        what = f"{getattr(error, 'type', '')} {type(error).__name__}".lower()
        kind = "stt" if "stt" in what else "tts" if "tts" in what else None
        detail = str(getattr(error, "error", error))
        # Which limit it was shows on the page's usage readout as well.
        hit = limit_hit(detail) if kind else None
        if hit == "credits":
            credits.spent()
        elif hit == "connections" and kind:
            usage.refused(kind, using[kind])
            reporter.poke()
        if kind != "stt":
            return
        text = speech_problem(detail)
        now = time.monotonic()
        if text == heard_problem["text"] and now - heard_problem["at"] < 30:
            return
        heard_problem.update(text=text, at=now)
        trace.event("problem", what="speech", text=text, detail=detail[:300])
        outbox.put_nowait({"t": "problem", "text": text, "at": time.time()})

    def on_speech_closed(ev) -> None:
        speech["open"] = False
        connections()

    session.on("error", on_speech_failure)
    session.on("close", on_speech_failure)
    session.on("close", on_speech_closed)

    async def handle(reader: rtc.TextStreamReader) -> None:
        try:
            msg = json.loads(await reader.read_all())
        except Exception:
            log.exception("bad client message")
            return
        kind = msg.get("t")
        if kind == "hello":
            # The project's folder on this machine, when the page works on one: pi reads and searches it.
            root = str(msg.get("root") or "")
            brain.root = root if root and os.path.isabs(root) and os.path.isdir(root) else ""
            director.fanout = fanout()
            warm_pi()
            await director.on_hello(
                msg.get("states") or [],
                msg.get("view"),
                str(msg.get("project") or ""),
                bool(msg.get("fetch")),
                bool(msg.get("try")),
            )
            # A page that has just arrived has seen neither the models nor the figures yet.
            tell_models(again=True)
            await reporter.look(again=True)
        elif kind == "result":
            director.on_result(str(msg.get("id")), bool(msg.get("ok")), msg.get("error"))
        elif kind == "text":
            text = str(msg.get("text", "")).strip()
            if text:
                # With typed words comes what the pointer was on when they were sent.
                director.on_typed(text, parse_target(msg.get("hover")), slower=bool(msg.get("slower")))
        elif kind == "file":
            # Another file of the project, which the agent asked the page for.
            director.on_file(msg.get("n"), msg.get("path"), msg.get("code"), msg.get("near"))
        elif kind == "measured":
            # What the page drew for the element on a line, which the slower model asked to know.
            director.on_measured(msg)
        elif kind == "talk":
            # The talk key went down or came up. What is said while it is held is one message.
            director.on_talk(bool(msg.get("on")), slower=bool(msg.get("slower")), levels=msg.get("levels"))
        elif kind == "again":
            # The designer took up an offer made when nothing came of a message.
            director.on_again(msg.get("turn"), msg.get("how"))
        elif kind == "tried":
            # What an edit would change on screen, drawn out of sight for a second look.
            director.on_tried(msg)
        elif kind == "seen":
            # What the page drew for a state, and what changed on screen since the one before.
            await director.on_seen(msg)
        elif kind == "view":
            director.on_view(str(msg.get("id")))
        elif kind == "outside":
            # The file changed outside Pablo, and the page made that a step.
            director.on_outside(str(msg.get("id") or ""), msg.get("parent"), str(msg.get("code") or ""))
        elif kind == "point":
            seq = msg.get("n")
            director.on_point(
                parse_target(msg.get("hover")),
                parse_target(msg.get("pin")),
                seq if isinstance(seq, int) else None,
            )
        elif kind == "config":
            voice["on"] = bool(msg.get("voice"))
            connections()
        elif kind == "model":
            # The designer changed something about one kind of work: its model, how hard it
            # thinks, whether it is asked twice, or back to the default. It is kept for the next room too.
            which = str(msg.get("kind") or "")
            done = True
            if msg.get("reset"):
                choices.reset(which)
            if "id" in msg:
                done = choices.choose(which, str(msg.get("id") or "")) and done
            if "effort" in msg:
                value = msg.get("effort")
                done = choices.set_effort(which, str(value) if value else None) and done
            if "fast" in msg and which == "fast":
                choices.set_fast_mode(bool(msg.get("fast")))
            if not done:
                log.warning("part of a change to the models made no sense and was left out: %r", msg)
            # The answer is what the models now are, and the figures for them.
            tell_models(again=True)
            await reporter.look(again=True)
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
    report_task = asyncio.create_task(reporter.run(), name="pablo-usage")
    director.start()

    async def shutdown() -> None:
        await director.aclose()
        await brain.runner.aclose()
        report_task.cancel()
        rooms.leave()
        pump_task.cancel()
        warm_task.cancel()
        trace.event("end")
        trace.close()

    ctx.add_shutdown_callback(shutdown)

    await session.start(
        agent=agent,
        room=room,
        room_options=room_io.RoomOptions(
            text_input=False,
            # Smaller frames reach speech-to-text sooner than the 50 ms default.
            audio_input=room_io.AudioInputOptions(frame_size_ms=20),
        ),
    )
