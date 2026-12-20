"use client";

import { motion } from "motion/react";
import { useDialKit } from "../talkman-dials";

export function Drawer({ open, children }: { open: boolean; children: React.ReactNode }) {
  const dial = useDialKit("Drawer", { stiffness: [260, 50, 800, 1], damping: [14, 1, 60, 1], offset: [320, 0, 640, 1] }, { id: "talkman:drawer" });
  return (
    <motion.aside
      animate={{ x: open ? 0 : dial.offset }}
      transition={{ type: "spring", stiffness: dial.stiffness, damping: dial.damping }}
      style={{ position: "fixed", top: 0, right: 0, width: 320, height: "100%", background: "#111827" }}
    >
      {children}
    </motion.aside>
  );
}
