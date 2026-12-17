"""Speak synthesized audio into a room and time what the agent does with it.

    uv run python tools/voice_probe.py --standard --runs 3
    uv run python tools/voice_probe.py --seed "a text box with a send button" \\
        "!should it say send |0.35| !submit |0.35| !create |0.9| !send I guess"

Acts as a headless designer: it creates a room that dispatches the Talkman
agent, publishes the speech as a microphone track, accepts every state, and
measures from the end of each phrase to the change it caused.

Script format: phrases separated by `|seconds|` pauses. A phrase starting
with `!` is expected to change the design; its delay is reported. Add
`--verbose` for the full timeline. Needs macOS `say`.
"""

from __future__ import annotations

import argparse
import asyncio
import difflib
import json
import os
import re
import statistics
import subprocess
import tempfile
import time
import uuid
import wave
from dataclasses import dataclass, field

from dotenv import load_dotenv
from livekit import api, rtc

RATE = 48000

STANDARD_SEED = "a pricing card with a title, a price, a short list of features and a button"
STANDARD_SCRIPT = (
    "!make the button blue |0.8| !now make it green |0.8| !make the title bigger |0.8| "
    "!and center everything |0.8| !should the button say buy now |0.45| !subscribe |0.45| "
    "!get started |0.9| !subscribe I guess |0.8| !make the corners rounder |0.8| "
    "!and give the card a soft shadow"
)


@dataclass
class Phrase:
    text: str
    expects_change: bool
    start: float = 0.0
    end: float = 0.0
    heard_at: float | None = None
    state_at: float | None = None
    heard_transit: float | None = None
    state_transit: float | None = None
    label: str = ""

    @property
    def last_word(self) -> str:
        return re.sub(r"[^a-z']", "", self.text.split()[-1].lower())


@dataclass
class RunResult:
    phrases: list[Phrase] = field(default_factory=list)
    extra_states: int = 0
    before: str = ""
    """The design when the speech began."""
    after: str = ""
    pointed_at: str = ""


def synthesize(script: str, rate: int) -> tuple[bytes, list[Phrase]]:
    parts = re.split(r"\|([\d.]+)\|", script)
    tmp = tempfile.mkdtemp()
    pcm = b""
    phrases: list[Phrase] = []
    for i in range(0, len(parts), 2):
        raw = parts[i].strip()
        gap = float(parts[i + 1]) if i + 1 < len(parts) else 0.3
        phrase = Phrase(text=raw.lstrip("!").strip(), expects_change=raw.startswith("!"))
        path = os.path.join(tmp, f"{i}.wav")
        subprocess.run(
            ["say", "-r", str(rate), "-o", path, f"--data-format=LEI16@{RATE}", phrase.text], check=True
        )
        with wave.open(path, "rb") as wav:
            data = wav.readframes(wav.getnframes())
        # `say` pads the end with silence; trim it so `end` is the real end of speech.
        end = len(data)
        while end > 2 and abs(int.from_bytes(data[end - 2 : end], "little", signed=True)) < 200:
            end -= 2
        phrase.start = len(pcm) / (2 * RATE)
        pcm += data[:end]
        phrase.end = len(pcm) / (2 * RATE)
        pcm += b"\0" * (int(gap * RATE) * 2)
        phrases.append(phrase)
    return pcm, phrases


def point_at(code: str, text: str) -> dict | None:
    """What the browser would report with the pointer on the element showing `text`."""
    lines = code.split("\n")
    # An element whose whole text this is comes before one that merely contains it.
    whole = [i for i, line in enumerate(lines) if f">{text}<" in line or line.strip() == text]
    for index in whole or [i for i, line in enumerate(lines) if text in line]:
        # The element is opened on this line or, when its text sits on a line of its own, above it.
        for number in range(index, -1, -1):
            tag = re.search(r"<([A-Za-z][A-Za-z0-9]*)", lines[number])
            if tag:
                src = lines[number].strip()[:160]
                return {"id": 1, "line": number + 1, "tag": tag.group(1).lower(), "text": text, "src": src, "path": []}
    return None


async def run_once(
    script: str, seed: str | None, speech_rate: int, tail: float, verbose: bool, point: str | None = None
) -> RunResult:
    pcm, phrases = synthesize(script, speech_rate)
    result = RunResult(phrases=phrases)

    room_name = f"talkman-probe-{uuid.uuid4().hex[:6]}"
    token = (
        api.AccessToken()
        .with_identity("probe")
        .with_grants(api.VideoGrants(room_join=True, room=room_name))
        .with_room_config(api.RoomConfiguration(agents=[api.RoomAgentDispatch(agent_name="talkman")]))
        .to_jwt()
    )

    room = rtc.Room()
    ready = asyncio.Event()
    t0: list[float] = []
    seed_states = 0
    tasks: set[asyncio.Task] = set()

    def now() -> float:
        return time.monotonic() - t0[0]

    def say(line: str) -> None:
        if verbose:
            stamp = f"{now():6.2f}s" if t0 else "  seed "
            print(f"  {stamp}  {line}")

    async def send(msg: dict) -> None:
        await room.local_participant.send_text(json.dumps(msg), topic="talkman.client")

    async def handle(reader: rtc.TextStreamReader) -> None:
        nonlocal seed_states
        msg = json.loads(await reader.read_all())
        kind = msg["t"]
        if kind == "ready":
            ready.set()
        elif kind == "heard":
            say(f"heard{'.' if msg['final'] else ' '} {msg['text']}")
            if t0:
                words = set(re.findall(r"[a-z']+", msg["text"].lower()))
                at = now()
                for phrase in phrases:
                    if phrase.heard_at is None and phrase.start <= at and phrase.last_word in words:
                        phrase.heard_at = at
                        if "at" in msg:
                            phrase.heard_transit = time.time() - msg["at"]
                        break
        elif kind == "state":
            say(f"STATE  {msg['id']:4} {msg['kind']:6} {msg['label']}")
            result.after = msg["code"]
            if point and t0:
                # A browser describes the element again after each change to the design.
                again = point_at(msg["code"], point)
                await send({"t": "point", "n": int(now() * 1000) + 2, "hover": again, "pin": None})
            await send({"t": "result", "id": msg["id"], "ok": True})
            if not t0:
                seed_states += 1
                return
            at = now()
            # Credit the state to the phrase whose words caused it. The agent reports
            # the words behind every state, so this does not depend on timing.
            cause = set(re.findall(r"[a-z']+", msg.get("cause", "").lower()))
            best: Phrase | None = None
            best_score = 0.0
            for phrase in phrases:
                if not phrase.expects_change or phrase.state_at is not None or phrase.start > at:
                    continue
                words = set(re.findall(r"[a-z']+", phrase.text.lower()))
                score = len(words & cause) / len(words)
                if score >= best_score and score >= 0.3:
                    best, best_score = phrase, score
            if msg.get("replaces"):
                return  # more of a step that was already counted
            if best:
                best.state_at = at
                best.label = msg["label"]
                if "at" in msg:
                    best.state_transit = time.time() - msg["at"]
            else:
                result.extra_states += 1
                say(f"       (not credited: cause was {msg.get('cause', '')!r})")
        elif kind in ("say", "replay", "drop"):
            say(f"{kind.upper()}  {msg.get('text') or msg.get('reason') or ''}")
        elif kind == "activity" and msg["status"] != "idle":
            say(f"({msg['status']})")

    def on_stream(reader: rtc.TextStreamReader, _identity: str) -> None:
        task = asyncio.create_task(handle(reader))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.register_text_stream_handler("talkman.agent", on_stream)
    await room.connect(os.environ["LIVEKIT_URL"], token)

    # A small queue and explicit pacing below keep the probe's clock equal to the
    # audio's: with the default one-second queue, frames are accepted well before
    # they are sent, which makes every delay look longer than it is.
    source = rtc.AudioSource(RATE, 1, queue_size_ms=60)
    track = rtc.LocalAudioTrack.create_audio_track("mic", source)
    await room.local_participant.publish_track(
        track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
    )

    while not ready.is_set():
        if room.remote_participants:
            await send({"t": "hello", "states": [], "view": None})
        await asyncio.sleep(1.0)

    if seed:
        await send({"t": "text", "text": seed})
        # Wait for the seed design to arrive and settle before speaking.
        quiet = 0
        last = seed_states
        for _ in range(200):
            await asyncio.sleep(0.25)
            quiet = quiet + 1 if seed_states == last and seed_states > 1 else 0
            last = seed_states
            if quiet >= 16:
                break

    result.before = result.after
    if point:
        # Rest the pointer on an element, as a designer would while saying "this".
        target = point_at(result.before, point)
        if target is None:
            raise SystemExit(f"nothing in the design shows {point!r}")
        result.pointed_at = f"line {target['line']}: {target['src']}"
        await send({"t": "point", "n": 1, "hover": target, "pin": None})
        await asyncio.sleep(0.5)

    frame_bytes = RATE // 100 * 2  # 10 ms
    silence = b"\0" * frame_bytes
    total = len(pcm) + int(tail * 100) * frame_bytes
    t0.append(time.monotonic())
    for i, offset in enumerate(range(0, total, frame_bytes)):
        chunk = pcm[offset : offset + frame_bytes] if offset < len(pcm) else silence
        if len(chunk) < frame_bytes:
            chunk += b"\0" * (frame_bytes - len(chunk))
        # Send each 10 ms frame at its own time.
        delay = t0[0] + i * 0.01 - time.monotonic()
        if delay > 0:
            await asyncio.sleep(delay)
        await source.capture_frame(rtc.AudioFrame(chunk, RATE, 1, RATE // 100))
    await room.disconnect()
    return result


def report(results: list[RunResult]) -> None:
    rows = len(results[0].phrases)
    totals: list[float] = []
    hears: list[float] = []
    thinks: list[float] = []
    missed = 0
    expected = 0
    print(f"\n{'phrase':34} " + " ".join(f"run{i + 1:<4}" for i in range(len(results))) + "  (end of phrase to change)")
    for row in range(rows):
        first = results[0].phrases[row]
        if not first.expects_change:
            continue
        cells = []
        for result in results:
            phrase = result.phrases[row]
            expected += 1
            if phrase.state_at is None:
                missed += 1
                cells.append("  --   ")
                continue
            total = phrase.state_at - phrase.end
            totals.append(total)
            if phrase.heard_at is not None:
                hears.append(phrase.heard_at - phrase.end)
                thinks.append(phrase.state_at - phrase.heard_at)
            cells.append(f"{total:5.2f}s ")
        print(f"{first.text[:34]:34} " + " ".join(cells))
    if not totals:
        print("no changes were observed")
        return
    totals.sort()

    def pct(values: list[float], q: float) -> float:
        values = sorted(values)
        return values[min(len(values) - 1, int(q * len(values)))]

    print(
        f"\nend of phrase to change:  median {statistics.median(totals):.2f}s   "
        f"p90 {pct(totals, 0.9):.2f}s   worst {totals[-1]:.2f}s   ({len(totals)} of {expected} phrases changed the design)"
    )
    if hears:
        print(
            f"  of which hearing it:    median {statistics.median(hears):.2f}s   p90 {pct(hears, 0.9):.2f}s\n"
            f"  of which acting on it:  median {statistics.median(thinks):.2f}s   p90 {pct(thinks, 0.9):.2f}s   worst {max(thinks):.2f}s"
        )
    transits = [
        t
        for r in results
        for p in r.phrases
        for t in (p.heard_transit, p.state_transit)
        if t is not None
    ]
    if transits:
        print(f"  message transit back:   median {statistics.median(transits) * 1000:.0f} ms   worst {max(transits) * 1000:.0f} ms")
    extra = sum(r.extra_states for r in results)
    if extra:
        print(f"  unexpected extra states: {extra}")


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("speech", nargs="?", help="phrases separated by |seconds| pauses; ! marks an expected change")
    parser.add_argument("--seed", help="typed first, to give the agent something to edit")
    parser.add_argument("--standard", action="store_true", help="use the built-in benchmark script")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument("--rate", type=int, default=175, help="words per minute")
    parser.add_argument("--tail", type=float, default=6.0, help="seconds to listen after the audio ends")
    parser.add_argument("--verbose", action="store_true")
    parser.add_argument("--point", help="rest the pointer on the element showing this text while speaking")
    args = parser.parse_args()

    load_dotenv(".env.local")
    script = STANDARD_SCRIPT if args.standard else args.speech
    seed = STANDARD_SEED if args.standard else args.seed
    if not script:
        parser.error("give a script or --standard")

    results = []
    for i in range(args.runs):
        if args.verbose:
            print(f"--- run {i + 1}")
        results.append(await run_once(script, seed, args.rate, args.tail, args.verbose, args.point))
    report(results)
    if args.point:
        # Show what changed, to check the change landed on what was pointed at.
        for result in results:
            print(f"\npointer on {result.pointed_at}")
            diff = difflib.unified_diff(result.before.split("\n"), result.after.split("\n"), lineterm="", n=0)
            print("\n".join(line for line in diff if not line.startswith(("---", "+++"))) or "(no change)")


if __name__ == "__main__":
    asyncio.run(main())
