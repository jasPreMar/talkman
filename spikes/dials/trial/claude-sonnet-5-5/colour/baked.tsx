"use client";

import { useState } from "react";

export function Buy({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      onClick={() => setBusy(true)}
      disabled={busy}
      style={{ background: "#16a34a", color: "#ffffff", padding: `${10}px ${18}px`, borderRadius: 10, border: "none" }}
    >
      {busy ? "One moment" : label}
    </button>
  );
}
