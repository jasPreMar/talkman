"use client";

import { motion } from "motion/react";

export function Drawer({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <motion.aside
      animate={{ x: open ? 0 : 320 }}
      transition={{ type: "spring", stiffness: 260, damping: 14 }}
      style={{ position: "fixed", top: 0, right: 0, width: 320, height: "100%", background: "#111827" }}
    >
      {children}
    </motion.aside>
  );
}
