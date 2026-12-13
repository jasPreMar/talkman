// A trial: ask the model not to send back a written summary of its reasoning.
//
// The model reasons exactly as before, and is billed the same. What changes is that nothing readable of
// the reasoning is streamed, so the reply is not held back while a summary of it is written.
// Pablo never shows the reasoning, so nothing on screen is lost.
//
//   pablo -e ~/code/pablo/spikes/latency/quiet-thinking.ts
//   node spikes/rig/run.mjs --model … --with spikes/latency/quiet-thinking.ts
export default function quietThinking(pi: any) {
  pi.on("before_provider_request", (event: any) => {
    const thinking = event.payload?.thinking;
    if (!thinking || thinking.type !== "adaptive" || thinking.display === "omitted") return undefined;
    return { ...event.payload, thinking: { ...thinking, display: "omitted" } };
  });
}
