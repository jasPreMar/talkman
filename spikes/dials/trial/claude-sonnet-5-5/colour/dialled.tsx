"use client";

import { useState } from "react";
import { useDialKit } from "../talkman-dials";

export function Buy({ label }: { label: string }) {
  const dials = useDialKit("Buy Button", {
    background: "#16a34a",
    color: "#ffffff",
    paddingY: [10, 0, 40],
    paddingX: [18, 0, 60],
    radius: [10, 0, 40],
  }, { id: "talkman:buy-button" });
  const [busy, setBusy] = useState(false);
  return (
    <button
      onClick={() => setBusy(true)}
      disabled={busy}
      style={{ background: dials.background, color: dials.color, padding: `${dials.paddingY}px ${dials.paddingX}px`, borderRadius: dials.radius, border: "none" }}
    >
      {busy ? "One moment" : label}
    </button>
  );
}
