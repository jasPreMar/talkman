// Talks to the sandboxed canvas frame. See frame/runtime.tsx for the other side.

import type { PointTarget, Seen } from "./protocol";

export type ApplyResult = { ok: boolean; error?: string };

type FrameMessage =
  | { type: "ready" }
  | { type: "applied"; id: string; ok: boolean; error?: string }
  | { type: "runtime-error"; id: string | null; error: string }
  | { type: "key"; key: string; shift: boolean }
  | { type: "point"; hover: PointTarget | null; pin: PointTarget | null }
  | { type: "picked" }
  | { type: "cursor"; at: { x: number; y: number } | null }
  | { type: "presence"; pointing: boolean; idle: boolean }
  | { type: "size"; width: number; height: number; page: boolean }
  | ({ type: "seen" } & Seen)
  | { type: "shortcut"; phase: "keydown" | "keyup"; key: string; repeat: boolean; shift?: boolean };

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
  /** The element under the pointer, or the selected element, changed. */
  onPoint: (hover: PointTarget | null, pin: PointTarget | null) => void = () => {};
  /** Selecting ended, by a click on the design or by Escape. */
  onPicked: () => void = () => {};
  /** Where the pointer is over the design, in the frame's own coordinates. Null when it is not over it. */
  onCursor: (at: { x: number; y: number } | null) => void = () => {};
  /** The pointer over the design was put away for not moving (`idle`), or is showing again. */
  onPresence: (state: { pointing: boolean; idle: boolean }) => void = () => {};
  /** The design's own size, and whether it asks for the whole viewport the way a page does. */
  onSize: (size: { width: number; height: number; page: boolean }) => void = () => {};
  /** The canvas read back what it drew for a state, and what changed on screen since the one before. */
  onSeen: (seen: Seen) => void = () => {};
  private pointing = { picking: false, talking: false, sticky: false };
  private stage: { layout: "fill" | "fit"; surface: string } = { layout: "fill", surface: "#ffffff" };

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
      // A frame that reloaded has forgotten how pointing is set.
      this.getWindow()?.postMessage({ type: "pointing", ...this.pointing }, "*");
      this.getWindow()?.postMessage({ type: "stage", ...this.stage }, "*");
      this.onReady();
    } else if (message.type === "size") {
      this.onSize({ width: message.width, height: message.height, page: message.page });
    } else if (message.type === "seen") {
      const seen: Seen & { type?: string } = { ...message };
      delete seen.type;
      this.onSeen(seen);
    } else if (message.type === "cursor") {
      this.onCursor(message.at);
    } else if (message.type === "presence") {
      this.onPresence({ pointing: message.pointing, idle: message.idle });
    } else if (message.type === "point") {
      this.onPoint(message.hover, message.pin);
    } else if (message.type === "shortcut") {
      // One of Talkman's keys, pressed while the focus was inside the design. Replay
      // it here so the page's own handlers deal with it as if it were pressed here.
      window.dispatchEvent(
        new KeyboardEvent(message.phase, {
          key: message.key,
          repeat: message.repeat,
          shiftKey: !!message.shift,
          bubbles: true,
          cancelable: true,
        }),
      );
    } else if (message.type === "picked") {
      this.pointing.picking = false;
      this.onPicked();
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

  /**
   * While `picking`, a click on the design selects an element and does not reach the design.
   * With `sticky` it stays that way after a click, until it is switched off.
   */
  setPointing(next: { picking?: boolean; talking?: boolean; sticky?: boolean }) {
    Object.assign(this.pointing, next);
    this.getWindow()?.postMessage({ type: "pointing", ...this.pointing }, "*");
  }

  /**
   * How the design sits in the frame: filling it, or at its natural size and
   * centred on a surface of the given colour.
   */
  setStage(layout: "fill" | "fit", surface: string) {
    this.stage = { layout, surface };
    this.getWindow()?.postMessage({ type: "stage", ...this.stage }, "*");
  }

  /** Words are being said or typed: a pointer that is showing over the design stays showing for them. */
  keepPointer() {
    this.getWindow()?.postMessage({ type: "keep" }, "*");
  }

  /** The pointer is over Talkman's own controls, so it is not on the design under them. */
  pointerAway() {
    this.getWindow()?.postMessage({ type: "away" }, "*");
  }

  /** Clear the selected element. */
  unpin() {
    this.getWindow()?.postMessage({ type: "unpin" }, "*");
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
