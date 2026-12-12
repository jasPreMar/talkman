"use client";

import { useEffect, useRef, useState } from "react";

const SRC =
  "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4#t=0.1";

function fmt(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export default function VideoPlayer({ autoplay, src = SRC, tagline, tall }: { autoplay?: boolean; src?: string; tagline?: string; tall?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!autoplay || !v) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) v.play().catch(() => {});
        else v.pause();
      },
      { threshold: 0.6 }
    );
    io.observe(v);
    return () => io.disconnect();
  }, [autoplay]);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [started, setStarted] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState(0);

  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      if (v.ended) v.currentTime = 0;
      v.play();
    } else {
      v.pause();
    }
  };

  return (
    <div className="relative px-2 pb-2">
      <video
        ref={ref}
        src={src}
        muted={muted}
        playsInline
        preload="auto"
        onClick={toggle}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
          setStarted(true);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        className={`${tall ? "h-[336px]" : "h-48"} w-full cursor-pointer rounded-2xl bg-stone-200 object-cover`}
      />
      {!playing && !autoplay && (
        <button
          type="button"
          onClick={toggle}
          className="absolute left-1/2 top-[calc(50%-0.25rem)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 px-4 py-2 text-sm font-bold text-white backdrop-blur-md hover:bg-black/60"
        >
          {ended ? "Watch again" : started ? "Resume" : "Play"}
        </button>
      )}
      <div className="absolute bottom-4 right-4 flex items-center gap-1.5">
        <button
          type="button"
          aria-label={muted ? "Unmute" : "Mute"}
          onClick={() => setMuted((m) => !m)}
          className="flex h-6 w-6 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md hover:bg-black/60"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 6v4h3l4 3V3L5 6z" />
            {muted ? (
              <path d="M2 14L14 2" />
            ) : (
              <path d="M11.5 5.5a3.5 3.5 0 0 1 0 5M13.5 3.5a6.5 6.5 0 0 1 0 9" />
            )}
          </svg>
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-4 left-4 flex items-center gap-0.5 text-white">
      <div className={`flex h-6 items-center justify-center gap-1.5 bg-black/50 px-1.5 backdrop-blur-md ${tagline ? "rounded-l" : "rounded"}`}>
        {!autoplay && (
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-label={playing ? "Pause" : "Play"} role="img">
            {playing ? <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" /> : <path d="M3 1.5v9l7.5-4.5z" />}
          </svg>
        )}
        <span className="text-xs font-normal leading-none">{fmt(time)}</span>
      </div>
        {tagline && (
          <div className="flex h-6 items-center rounded-r bg-black/50 px-1.5 backdrop-blur-md">
            <span className="whitespace-nowrap text-xs font-normal leading-none">{tagline}</span>
          </div>
        )}
      </div>
    </div>
  );
}
