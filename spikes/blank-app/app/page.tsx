"use client";

import { Toolbar } from "./toolbar";

export default function Page() {
  return (
    <main data-shade="light" className="flex min-h-screen items-center justify-center bg-white dark:bg-neutral-900">
      <Toolbar variant="soft" position="top-[calc(50%-2.5rem)] -translate-y-1/2" />
    </main>
  );
}
