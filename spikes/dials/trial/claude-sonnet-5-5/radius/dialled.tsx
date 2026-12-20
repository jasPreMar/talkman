"use client";
import { useDialKit } from "../talkman-dials";
export function Card({ title, body }: { title: string; body: string }) {
  const dial = useDialKit("Card", {
    radius: [20, 0, 48, 1],
    padding: [24, 0, 64, 1],
  }, { id: "talkman:card" });
  return (
    <div style={{ borderRadius: dial.radius, padding: dial.padding, background: "#ffffff", boxShadow: "0 1px 3px rgba(0,0,0,0.12)" }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>{title}</h2>
      <p style={{ color: "#555555" }}>{body}</p>
    </div>
  );
}
