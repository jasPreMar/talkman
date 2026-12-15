"use client";

import { Toolbar } from "./toolbar";

export default function Page() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-black">
      <Toolbar position="top-[calc(50%-2.5rem)] -translate-y-1/2" />
    </main>
  );
}
