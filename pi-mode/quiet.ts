// Asks the model for no written summary of its reasoning.
//
// pi asks for one, and the model's reply is then held back while the summary is written: an edit begins
// later, and its text arrives in a burst and not as it is typed, so there is nothing to draw of it until it
// is nearly whole. The model reasons exactly as before and is billed the same. The mode shows no reasoning,
// so nothing on screen is lost.
//
// Only a request that names its reasoning as Anthropic's API has it named for a model that reasons as it sees
// fit (`thinking: { type: "adaptive" }`) is changed: that is the one this was measured on. Any other is sent
// as it is.

/** The request to send in place of `payload`, or undefined when it is to be sent as it is. `payload` is not changed. */
export function quiet(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return undefined;
  const thinking = (payload as { thinking?: unknown }).thinking;
  if (!thinking || typeof thinking !== "object") return undefined;
  const { type, display } = thinking as { type?: unknown; display?: unknown };
  if (type !== "adaptive" || display === "omitted") return undefined;
  return { ...payload, thinking: { ...thinking, display: "omitted" } };
}
