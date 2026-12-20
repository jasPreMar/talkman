// Asks a model for its fast mode: the same model, typing its reply faster, at a higher price.
//
// The model reasons exactly as before, so nothing of how good a change is can differ: only how quickly it
// arrives once it has begun. What it costs is the model's maker's to say, and it is more.
//
// A model is only asked when it has a fast mode that a request can ask for by itself. One that has none
// refuses a request that asks, so every other request is sent as it is: other models, and the same model
// reached through a host that names it differently. The list is all this knows of any model. A model with
// a fast mode asked for in another way gets a line here and a test, and nothing else changes.

/** The models whose requests may say `speed: "fast"` (Anthropic's API, December 2026), each by its name alone or with a date after it. */
const HAVE_ONE = ["claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-2"];
const DATED = /-\d{8}$/;

/** Whether a model of this name can be asked for its fast mode. */
export function takes(model: string): boolean {
  return HAVE_ONE.includes(model.replace(DATED, ""));
}

/** The model a request is for, or "" when it names none. */
export function modelOf(payload: unknown): string {
  const model = payload && typeof payload === "object" ? (payload as { model?: unknown }).model : undefined;
  return typeof model === "string" ? model : "";
}

/** The request to send in place of `payload`, or undefined when it is to be sent as it is. `payload` is not changed. */
export function fast(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return undefined;
  const { max_tokens, messages, speed } = payload as { max_tokens?: unknown; messages?: unknown; speed?: unknown };
  // Only a request for a reply, as that API has it, and one that does not already say how fast.
  if (typeof max_tokens !== "number" || !Array.isArray(messages) || speed !== undefined) return undefined;
  if (!takes(modelOf(payload))) return undefined;
  return { ...payload, speed: "fast" };
}
