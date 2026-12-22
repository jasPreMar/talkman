// A stand-in for pi's extension API, enough to follow its events without starting pi. Each extension is
// given an API of its own, as pi gives, sharing one bus for what extensions say to each other. An event's
// handlers are run one at a time, each waited for, in the order the extensions were loaded and then the
// order each registered them, as pi runs them.
import { EventEmitter } from "node:events";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type Handler = (event: unknown, ctx: unknown) => unknown;

export interface FakePi {
  /** An API for one more extension, loaded after those before it. */
  extension(): ExtensionAPI;
  /** Runs every handler for this event, in pi's order. */
  fire(type: string, event?: unknown, ctx?: unknown): Promise<void>;
  /** How many handlers are registered for this event. */
  count(type: string): number;
  /** What each extension registered with registerVirtualModel. */
  models: { route: (request: unknown, ctx: unknown) => unknown }[];
  /** What was sent with sendMessage. */
  sent: unknown[];
}

export function fakePi(): FakePi {
  const bus = new EventEmitter();
  const loaded: Map<string, Handler[]>[] = [];
  const models: FakePi["models"] = [];
  const sent: unknown[] = [];
  return {
    models,
    sent,
    extension() {
      const handlers = new Map<string, Handler[]>();
      loaded.push(handlers);
      const api = {
        on(type: string, handler: Handler) {
          handlers.set(type, [...(handlers.get(type) ?? []), handler]);
          return () => handlers.set(type, (handlers.get(type) ?? []).filter((one) => one !== handler));
        },
        // A fresh object for each extension, as pi's is: only what is behind it is shared.
        events: {
          emit: (channel: string, data: unknown) => void bus.emit(channel, data),
          on: (channel: string, handler: (data: unknown) => void) => {
            bus.on(channel, handler);
            return () => void bus.off(channel, handler);
          },
        },
        registerVirtualModel: (model: FakePi["models"][number]) => void models.push(model),
        sendMessage: (message: unknown) => void sent.push(message),
      };
      return api as unknown as ExtensionAPI;
    },
    async fire(type, event = { type }, ctx = {}) {
      for (const handlers of loaded) for (const handler of handlers.get(type) ?? []) await handler(event, ctx);
    },
    count: (type) => loaded.reduce((sum, handlers) => sum + (handlers.get(type)?.length ?? 0), 0),
  };
}
