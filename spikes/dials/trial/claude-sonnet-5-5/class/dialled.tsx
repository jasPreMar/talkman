"use client";
import { useDialKit } from "../talkman-dials";

export function List({ items }: { items: string[] }) {
  const dial = useDialKit("List", { gap: [24, 0, 64, 1] }, { id: "talkman:list-spacing" });
  return (
    <ul className="flex flex-col p-4" style={{ gap: `${dial.gap}px` }}>
      {items.map((item) => (
        <li key={item} className="rounded-md bg-white px-3 py-2 text-sm shadow-sm">
          {item}
        </li>
      ))}
    </ul>
  );
}
