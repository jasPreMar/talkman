// Talks to the sandboxed canvas frame. See frame/runtime.tsx for the other side.

export type ApplyResult = { ok: boolean; error?: string };

type FrameMessage =
  | { type: "ready" }
  | { type: "applied"; id: string; ok: boolean; error?: string }
  | { type: "runtime-error"; id: string | null; error: string }
  | { type: "key"; key: string; shift: boolean };

export class FrameBridge {
  private ready = false;
  private readyWaiters: (() => void)[] = [];
  private pending = new Map<string, ((result: ApplyResult) => void)[]>();
  private pinger: ReturnType<typeof setInterval> | null = null;
  onRuntimeError: (id: string | null, error: string) => void = () => {};
  /** Called every time the frame announces itself, including after it reloads. */
  onReady: () => void = () => {};
  /** Undo or redo pressed while the keyboard focus was inside the design. */
  onHistoryKey: (direction: -1 | 1) => void = () => {};

  constructor(private getWindow: () => Window | null | undefined) {
    window.addEventListener("message", this.onMessage);
    // The frame may have announced itself before we were listening.
    this.pinger = setInterval(() => {
      if (this.ready) this.stopPinging();
      else this.getWindow()?.postMessage({ type: "ping" }, "*");
    }, 150);
  }

  dispose() {
    window.removeEventListener("message", this.onMessage);
    this.stopPinging();
  }

  private stopPinging() {
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
  }

  private onMessage = (event: MessageEvent) => {
    if (event.source !== this.getWindow()) return;
    const message = event.data as FrameMessage | undefined;
    if (!message) return;
    if (message.type === "ready") {
      this.ready = true;
      this.readyWaiters.splice(0).forEach((resolve) => resolve());
      this.onReady();
    } else if (message.type === "applied") {
      this.pending.get(message.id)?.shift()?.({ ok: message.ok, error: message.error });
    } else if (message.type === "runtime-error") {
      this.onRuntimeError(message.id, message.error);
    } else if (message.type === "key") {
      const redo = message.key === "y" || (message.key === "z" && message.shift);
      this.onHistoryKey(redo ? 1 : -1);
    }
  };

  private whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push(resolve));
  }

  /** Show a state. With `validate`, it is rendered off-screen first and only shown if that works. */
  async apply(id: string, code: string, validate: boolean): Promise<ApplyResult> {
    await this.whenReady();
    return new Promise((resolve) => {
      const waiters = this.pending.get(id) ?? [];
      waiters.push(resolve);
      this.pending.set(id, waiters);
      this.getWindow()?.postMessage({ type: "apply", id, code, validate }, "*");
    });
  }
}
