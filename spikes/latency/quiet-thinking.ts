// A trial: ask the model not to send back a written summary of its reasoning.
//
// The mode now does this itself while it is on (pi-mode/quiet.ts; TALKMAN_QUIET=0 switches it off there).
// This file is the trial it was measured with, kept for a run that is to be compared with that one.
// Loaded beside the mode it changes nothing more.
//
// The model reasons exactly as before, and is billed the same. What changes is that nothing readable of
// the reasoning is streamed, so the reply is not held back while a summary of it is written.
// Talkman never shows the reasoning, so nothing on screen is lost.
//
//   talkman -e ~/code/talkman/spikes/latency/quiet-thinking.ts
//   node spikes/rig/run.mjs --model … --with spikes/latency/quiet-thinking.ts
export default function quietThinking(pi: any) {
  pi.on("before_provider_request", (event: any) => {
    const thinking = event.payload?.thinking;
    if (!thinking || thinking.type !== "adaptive" || thinking.display === "omitted") return undefined;
    return { ...event.payload, thinking: { ...thinking, display: "omitted" } };
  });
}
