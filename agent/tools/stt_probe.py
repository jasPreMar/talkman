"""Measure how quickly each speech-to-text model surfaces a word after it is spoken.

    uv run python tools/stt_probe.py deepgram/nova-3 assemblyai/universal-streaming

Builds audio from phrases with known end times, streams it in real time, and
reports the delay between the end of each phrase and the first transcript
(interim or final) that contains its last word. Needs macOS `say`.
"""

from __future__ import annotations

import asyncio
import os
import re
import statistics
import subprocess
import sys
import tempfile
import time
import wave

import aiohttp
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import inference, stt

RATE = 16000
PHRASES = [
    ("Okay so now the button", 0.25),
    ("should it say send", 0.35),
    ("submit", 0.35),
    ("create", 0.35),
    ("talk", 0.9),
    ("they all work", 0.3),
    ("so send I guess", 0.9),
    ("now make the corners of the box way rounder", 0.5),
    ("and add a soft shadow", 2.5),
]


def synth() -> tuple[bytes, list[tuple[str, float]]]:
    """Returns PCM and (last word, end time in seconds) for each phrase."""
    tmp = tempfile.mkdtemp()
    pcm = b""
    marks: list[tuple[str, float]] = []
    for i, (phrase, gap) in enumerate(PHRASES):
        path = os.path.join(tmp, f"{i}.wav")
        subprocess.run(["say", "-r", "175", "-o", path, f"--data-format=LEI16@{RATE}", phrase], check=True)
        with wave.open(path, "rb") as wav:
            data = wav.readframes(wav.getnframes())
        # `say` pads the end with silence; trim it so the mark is the real end of speech.
        end = len(data)
        while end > 2 and abs(int.from_bytes(data[end - 2 : end], "little", signed=True)) < 200:
            end -= 2
        pcm += data[:end]
        marks.append((phrase.split()[-1].lower(), len(pcm) / (2 * RATE)))
        pcm += b"\0" * (int(gap * RATE) * 2)
    return pcm, marks


async def probe(model: str, pcm: bytes, marks: list[tuple[str, float]], session: aiohttp.ClientSession) -> None:
    # "model+smart" turns on Deepgram smart formatting, to measure what it costs.
    model, _, flag = model.partition("+")
    extra = {"smart_format": True, "punctuate": True, "interim_results": True} if flag == "smart" else None
    engine = (
        inference.STT(model=model, language="en", http_session=session, extra_kwargs=extra)
        if extra
        else inference.STT(model=model, language="en", http_session=session)
    )
    model = f"{model}{'+' + flag if flag else ''}"
    stream = engine.stream()
    seen: dict[str, float] = {}
    events = 0
    started = time.monotonic()

    async def read() -> None:
        nonlocal events
        async for ev in stream:
            if ev.type not in (stt.SpeechEventType.INTERIM_TRANSCRIPT, stt.SpeechEventType.FINAL_TRANSCRIPT):
                continue
            if not ev.alternatives:
                continue
            events += 1
            now = time.monotonic() - started
            words = set(re.findall(r"[a-z']+", ev.alternatives[0].text.lower()))
            for word, _ in marks:
                if word in words and word not in seen:
                    seen[word] = now

    reader = asyncio.create_task(read())
    step = RATE // 50  # 20 ms
    try:
        for i, offset in enumerate(range(0, len(pcm), step * 2)):
            chunk = pcm[offset : offset + step * 2]
            if len(chunk) < step * 2:
                chunk += b"\0" * (step * 2 - len(chunk))
            stream.push_frame(rtc.AudioFrame(chunk, RATE, 1, step))
            target = started + (i + 1) * 0.02
            await asyncio.sleep(max(0, target - time.monotonic()))
        stream.end_input()
        await asyncio.wait_for(reader, timeout=6)
    except Exception as err:  # noqa: BLE001 - report and move on
        reader.cancel()
        if not seen:
            print(f"{model:44} ERROR {type(err).__name__}: {str(err)[:90]}")
            return
    finally:
        await stream.aclose()

    delays = [seen[w] - end for w, end in marks if w in seen]
    missed = [w for w, _ in marks if w not in seen]
    if not delays:
        print(f"{model:44} heard nothing")
        return
    detail = " ".join(f"{w}:{seen[w] - end:.2f}" if w in seen else f"{w}:--" for w, end in marks)
    print(
        f"{model:44} median {statistics.median(delays):.2f}s  worst {max(delays):.2f}s  "
        f"events {events:3}  missed {len(missed)}\n    {detail}"
    )


async def main() -> None:
    load_dotenv(".env.local")
    models = sys.argv[1:] or [
        "deepgram/nova-3",
        "deepgram/flux-general-en",
        "assemblyai/universal-streaming",
        "assemblyai/assemblyai-stt-3-7-realtime-agent",
        "cartesia/ink-2",
        "openai/gpt-live-transcribe",
        "google/gemini-3.5-transcribe-live",
        "xai/stt-2",
        "speechmatics/linden-1",
        "inworld/inworld-stt-1",
    ]
    pcm, marks = synth()
    async with aiohttp.ClientSession() as session:
        for model in models:
            await probe(model, pcm, marks, session)


if __name__ == "__main__":
    asyncio.run(main())
