// An extension that refuses every call of the write tool before it runs, for the tests. It stands for
// anything beside the mode that stops a call: the mode's own tool is then never reached.
export default function refuses(pi: { on(event: "tool_call", handler: (event: { toolName: string }) => unknown): void }): void {
  pi.on("tool_call", (event) => (event.toolName === "write" ? { block: true, reason: "Making a file is not allowed here." } : undefined));
}
