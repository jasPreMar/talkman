"""Speak synthesized audio into a room and time what the agent does with it.

    uv run python tools/voice_probe.py --seed "a text box with a send button" \
        "should it say send |0.35| submit |0.35| create |0.9| send I guess"

`|0.35|` inserts a pause in seconds. Each line of the timeline shows how long
after the end of the most recent phrase it happened.

Acts as a headless designer: it creates a room that dispatches the Pablo
agent, publishes the speech as a microphone track, accepts every state, and
prints a timeline measured from the start of the audio. Needs macOS `say`.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import subprocess
import tempfile
import time
import uuid
import wave

from dotenv import load_dotenv
from livekit import api, rtc

RATE = 48000


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("speech", help="phrases separated by |seconds| pauses")
    parser.add_argument("--seed", help="typed first, to give the agent something to edit")
    parser.add_argument("--rate", type=int, default=175, help="words per minute")
    parser.add_argument("--tail", type=float, default=8.0, help="seconds to listen after the audio ends")
    args = parser.parse_args()

    load_dotenv(".env.local")
    # Build the audio phrase by phrase so the end time of each phrase is known.
    import re

    parts = re.split(r"\|([\d.]+)\|", args.speech)
    phrases = [(parts[i].strip(), float(parts[i + 1]) if i + 1 < len(parts) else 0.3) for i in range(0, len(parts), 2)]
    tmp = tempfile.mkdtemp()
    channels = 1
    pcm = b""
    marks: list[tuple[float, str]] = []
    for i, (phrase, gap) in enumerate(phrases):
        path = os.path.join(tmp, f"{i}.wav")
        subprocess.run(["say", "-r", str(args.rate), "-o", path, f"--data-format=LEI16@{RATE}", phrase], check=True)
        with wave.open(path, "rb") as wav:
            data = wav.readframes(wav.getnframes())
        end = len(data)
        while end > 2 and abs(int.from_bytes(data[end - 2 : end], "little", signed=True)) < 200:
            end -= 2
        pcm += data[:end]
        marks.append((len(pcm) / (2 * RATE), phrase))
        pcm += b"\0" * (int(gap * RATE) * 2)
    duration = len(pcm) / (2 * RATE)

    room_name = f"pablo-probe-{uuid.uuid4().hex[:6]}"
    token = (
        api.AccessToken()
        .with_identity("probe")
        .with_grants(api.VideoGrants(room_join=True, room=room_name))
        .with_room_config(api.RoomConfiguration(agents=[api.RoomAgentDispatch(agent_name="pablo")]))
        .to_jwt()
    )

    room = rtc.Room()
    ready = asyncio.Event()
    t0: list[float] = []
    states = 0
    tasks: set[asyncio.Task] = set()

    def stamp() -> str:
        if not t0:
            return "  seed        "
        now = time.monotonic() - t0[0]
        spoken = [(end, phrase) for end, phrase in marks if end <= now + 0.05]
        if not spoken:
            return f"{now:6.2f}s        "
        end, _ = spoken[-1]
        return f"{now:6.2f}s +{now - end:4.2f}s"

    async def send(msg: dict) -> None:
        await room.local_participant.send_text(json.dumps(msg), topic="pablo.client")

    async def handle(reader: rtc.TextStreamReader) -> None:
        nonlocal states
        msg = json.loads(await reader.read_all())
        kind = msg["t"]
        if kind == "ready":
            ready.set()
        elif kind == "heard":
            print(f"{stamp()}  heard{'.' if msg['final'] else ' '} {msg['text']}")
        elif kind == "state":
            states += 1
            print(f"{stamp()}  STATE  {msg['id']:4} {msg['kind']:6} {msg['label']}")
            await send({"t": "result", "id": msg["id"], "ok": True})
        elif kind in ("say", "replay", "drop"):
            print(f"{stamp()}  {kind.upper()}  {msg.get('text') or msg.get('reason') or ''}")
        elif kind == "activity" and msg["status"] != "idle":
            print(f"{stamp()}  ({msg['status']})")

    def on_stream(reader: rtc.TextStreamReader, _identity: str) -> None:
        task = asyncio.create_task(handle(reader))
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.register_text_stream_handler("pablo.agent", on_stream)
    await room.connect(os.environ["LIVEKIT_URL"], token)

    source = rtc.AudioSource(RATE, channels)
    track = rtc.LocalAudioTrack.create_audio_track("mic", source)
    await room.local_participant.publish_track(
        track, rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
    )

    while not ready.is_set():
        if room.remote_participants:
            await send({"t": "hello", "states": [], "view": None})
        await asyncio.sleep(1.0)

    if args.seed:
        await send({"t": "text", "text": args.seed})
        before = states
        for _ in range(100):
            await asyncio.sleep(0.2)
            if states > before:
                break
        await asyncio.sleep(4.0)

    print(f"--- speaking ({duration:.1f}s). Phrase end times:")
    for end, phrase in marks:
        print(f"      {end:6.2f}s  {phrase}")
    t0.append(time.monotonic())
    frame_bytes = RATE // 100 * 2 * channels  # 10 ms
    for offset in range(0, len(pcm), frame_bytes):
        chunk = pcm[offset : offset + frame_bytes]
        if len(chunk) < frame_bytes:
            chunk += b"\0" * (frame_bytes - len(chunk))
        await source.capture_frame(rtc.AudioFrame(chunk, RATE, channels, RATE // 100))
    silence = b"\0" * frame_bytes
    for _ in range(int(args.tail * 100)):
        await source.capture_frame(rtc.AudioFrame(silence, RATE, channels, RATE // 100))
    print(f"--- audio ended at {duration:.2f}s")
    await room.disconnect()


if __name__ == "__main__":
    asyncio.run(main())
