export type Feature = { title: string; text: string };
export type Plan = { name: string; price: string; points: string[]; action: string };

export const features: Feature[] = [
  { title: "Write anywhere", text: "Notes sync across your phone, tablet and laptop." },
  { title: "Works offline", text: "Keep writing on a plane. It syncs when you land." },
  { title: "Share a page", text: "Send a link. Anyone can read it without an account." },
];

export const plans: Plan[] = [
  { name: "Free", price: "$0", points: ["100 notes", "One device"], action: "Start free" },
  { name: "Pro", price: "$8", points: ["Unlimited notes", "All your devices", "Shared pages"], action: "Go Pro" },
];
