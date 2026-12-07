"use client";

// Wires the canvas frame, the LiveKit room and the timeline together.
import { useCallback, useEffect, useRef, useState } from "react";
import { ParticipantKind, Room, RoomEvent, Track, type RemoteTrack } from "livekit-client";
import { createTrier, type Tried } from "./tryout";
import { FrameBridge, type ApplyResult } from "./frame";
import {
  TOPIC_FROM_AGENT,
  TOPIC_TO_AGENT,
  type ActivityStatus,
  type AgentMessage,
  type Cant,
  type ClientMessage,
  type Effect,
  type ModelChange,
  type Models,
  type OpenHint,
  type PointTarget,
  type StateFields,
  type Usage,
} from "./protocol";
import { SCRATCH_KEY, clearSession, loadSession, saveSession } from "./storage";
import { listen, type Meter } from "./micLevel";
import { EMPTY, amend, append, outsideStep, replayDuration, replayFrames, scrubTo, sideFiles, sidesOf, type DesignState, type Timeline } from "./timeline";

export type Connection = "connecting" | "waiting" | "ready" | "offline" | "error";

export type Caption = { key: string; text: string; final: boolean; at: number };

export type LogEntry =
  | { id: number; kind: "user"; text: string; typed: boolean }
  // `side` is the other file the step changed, when the change belonged to a component this file only uses.
  // `effect` is what the step did on screen, once the page has measured it.
  | { id: number; kind: "op"; label: string; stateId: string; stateKind: DesignState["kind"]; side?: string; effect?: Effect }
  // With `open`, Pablo is saying the change belongs to another component. `words` and
  // `about` are what the designer asked and pointed at, to take there.
  | { id: number; kind: "say"; text: string; open?: OpenHint; words?: string; about?: PointTarget }
  | { id: number; kind: "note"; text: string };

export type Activity = { status: ActivityStatus; detail: string };

/** Consecutive states from the same words stay on screen at least this long, so options are legible. */
const DWELL_MS = 300;
/** How long a project's dev server is given to rebuild the page after its files were put back. */
const REBUILD_MS = 850;
const HELLO_RETRY_MS = 1500;
const MIC_KEY = "pablo.mic";
const VIEW_DEBOUNCE_MS = 200;
/** The pointer has to rest this long before the agent hears about it, so sweeps are not sent. */
const POINT_REST_MS = 70;

const stateFields = (s: StateFields): StateFields => ({
  id: s.id,
  parent: s.parent,
  code: s.code,
  label: s.label,
  cause: s.cause,
  kind: s.kind,
  ...(s.side ? { side: s.side } : {}),
  ...(s.sides?.length ? { sides: s.sides } : {}),
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What is being designed. */
export type DesignTarget =
  /** A design made from nothing, compiled in Pablo's own canvas and kept in the browser. */
  | { kind: "scratch" }
  /** A file of a real project, in a session's worktree. The project's own dev server shows it. */
  | {
      kind: "file";
      key: string;
      path: string;
      /** The project's folder on this machine, once it is known. */
      root?: () => string;
      read: () => Promise<string>;
      /** Write the file, only while it still holds `expected` when that is given. `changed` is what it held instead. */
      write: (code: string, expected?: string) => Promise<{ changed?: string }>;
      /** What is wrong with this text as code, were it written to a file of the project. Null when nothing is. */
      check?: (path: string, code: string) => Promise<string | null>;
      /** The project's other files, for a change that belongs to a component this file only uses. */
      others?: OtherFiles;
    }
  /** A session with no file picked: the project is running, and there is nothing to change yet. */
  | { kind: "none" };

export type OtherFiles = {
  /** The file a component is written in, with its text. `from` is the file whose import it is. Null when there is none. */
  find: (from: string, open: OpenHint) => Promise<{ path: string; code: string } | null>;
  /** The file meant by a path or by part of a name, with its text, or the nearest names when there is no one such file. */
  lookup: (asked: string) => Promise<{ path: string; code: string } | { near: string[] }>;
  read: (path: string) => Promise<string>;
  /** As the main file's `write`: never over something changed outside Pablo. */
  write: (path: string, code: string, expected?: string) => Promise<{ changed?: string }>;
};

const SCRATCH: DesignTarget = { kind: "scratch" };
const UNREADABLE = "The change would leave the file unreadable as code, so it was not written:";
const CHANGED_OUTSIDE = "The file changed outside Pablo, so this wasn't written. The change is in the history as its own step.";

/** What the agent is sent in order to write a preview of a component. */
export type PreviewRequest = Omit<Extract<ClientMessage, { t: "preview" }>, "t" | "n">;
/** A preview is one call to the slower model, which can take a while on a large component. */
const PREVIEW_WAIT_MS = 90_000;

let asked = 0;
/** Ask Pablo's layer on a project's page whether the page is showing an error. */
export function askForError(page: Window | null | undefined): Promise<string | null> {
  if (!page) return Promise.resolve(null);
  const n = ++asked;
  return new Promise((resolve) => {
    const finish = (error: string | null) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(error);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source === page && event.data?.type === "checked" && event.data.n === n) finish(event.data.error ?? null);
    };
    window.addEventListener("message", onMessage);
    // No answer means the page is reloading, which is not an error.
    const timer = setTimeout(() => finish(null), 400);
    page.postMessage({ type: "check", n }, "*");
  });
}

/** Ask the page what it drew for the elements written on a line of the file. None when it does not say. */
export function askToMeasure(page: Window | null | undefined, line: number): Promise<unknown[]> {
  if (!page) return Promise.resolve([]);
  const n = ++asked;
  return new Promise((resolve) => {
    const finish = (elements: unknown[]) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(elements);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source === page && event.data?.type === "measured" && event.data.n === n) {
        finish(Array.isArray(event.data.elements) ? event.data.elements : []);
      }
    };
    window.addEventListener("message", onMessage);
    const timer = setTimeout(() => finish([]), 1500);
    page.postMessage({ type: "measure", n, line }, "*");
  });
}

/**
 * @param target What is being designed. It must not change for the life of the
 *   component: remount (with a `key`) to switch to something else.
 */
export function usePablo(
  getFrameWindow: () => Window | null | undefined,
  target: DesignTarget = SCRATCH,
  /** A second canvas, hidden, where an edit can be drawn and measured before the designer sees it. */
  getTrialWindow?: () => Window | null | undefined,
  /** When the page was last shown. Each new value has the file read again, in case it changed while out of sight. */
  shownAt = 0,
) {
  const targetRef = useRef(target);
  const storageKey = target.kind === "file" ? `pablo.file:${target.key}` : SCRATCH_KEY;
  const [timeline, setTimeline] = useState<Timeline>(EMPTY);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [activity, setActivity] = useState<Activity>({ status: "idle", detail: "" });
  const [log, setLog] = useState<LogEntry[]>([]);
  const [mic, setMicState] = useState(false);
  // The live microphone track, for showing its level.
  const [micTrack, setMicTrack] = useState<MediaStreamTrack | null>(null);
  // When the designer last moved through history, and the newest state to arrive.
  const [scrubbedAt, setScrubbedAt] = useState(0);
  const [landed, setLanded] = useState<{ id: string; label: string; at: number; effect?: Effect } | null>(null);
  // States the agent sent that were put on screen as they arrived. What the canvas reads back
  // for one of these is the agent's to hear; what it reads while the designer scrubs is not.
  const arrived = useRef(new Set<string>());
  const [voice, setVoiceState] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // How close Pablo is to the model service's limits, and which model does what, as the agent last said.
  const [usage, setUsage] = useState<Usage | null>(null);
  const [models, setModels] = useState<Models | null>(null);
  // The element the designer selected, and whether the next click selects one.
  const [selection, setSelection] = useState<PointTarget | null>(null);
  const [picking, setPickingState] = useState(false);
  // Kept beside the state, for the canvas bridge that is made again when the connection is.
  const pickingRef = useRef(false);
  // Nothing came of the last message: what Pablo says of it and what it offers.
  const [cant, setCant] = useState<Cant | null>(null);
  // The pointer over the design has been put away for not moving.
  const [pointerIdle, setPointerIdle] = useState(false);
  // The design's own size as the canvas measures it, and whether it is a page.
  const [content, setContent] = useState({ width: 0, height: 0, page: false });
  const stage = useRef<{ layout: "fill" | "fit"; surface: string }>({ layout: "fill", surface: "#ffffff" });
  // Bumping this reconnects: a fresh room and agent, rebuilt from the saved session.
  const [attempt, setAttempt] = useState(0);

  const tl = useRef<Timeline>(EMPTY);
  const bridge = useRef<FrameBridge | null>(null);
  // Draws an edit out of sight and says what it would change. Only a design made from nothing has one.
  const trier = useRef<ReturnType<typeof createTrier> | null>(null);
  const room = useRef<Room | null>(null);
  const stateQueue = useRef<Promise<void>>(Promise.resolve());
  const lastShown = useRef({ at: 0, cause: "" });
  const replayTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const viewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logId = useRef(0);
  const typedCount = useRef(0);
  const wanted = useRef({ mic: false, voice: false });
  const readyRef = useRef(false);
  // Previews the agent is writing, by the number of the request.
  const previewAsks = useRef(new Map<number, (result: { code?: string; error?: string }) => void>());
  const previewSeq = useRef(0);
  const queued = useRef<{ text: string; hover: PointTarget | null }[]>([]);
  const autoRetries = useRef(0);
  // What this page last wrote: the file being worked on, and each other file a step changed.
  const written = useRef<{ main: string | null; others: Map<string, string> }>({ main: null, others: new Map() });
  // Writes under way: the file is between texts, so it is not compared with what was written.
  const writing = useRef(0);
  const sideQueue = useRef<Promise<void>>(Promise.resolve());
  const point = useRef<{ hover: PointTarget | null; pin: PointTarget | null }>({ hover: null, pin: null });
  const pointSeq = useRef(0);
  const pointTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // For drawing spoken words leaving the pointer: where it is, how many words of
  // each stretch of speech have been seen, and who wants to hear about new ones.
  const onCursor = useRef<(at: { x: number; y: number } | null) => void>(() => {});
  // Called whenever the pointer moves over the design, which this page cannot see for itself.
  const onMoved = useRef<() => void>(() => {});
  // Who wants to know what the pointer is on, as it changes.
  const onPointed = useRef<(hover: PointTarget | null) => void>(() => {});

  const update = useCallback((next: Timeline) => {
    tl.current = next;
    setTimeline(next);
  }, []);

  const addLog = useCallback((entry: Record<string, unknown>) => {
    const id = ++logId.current;
    setLog((entries) => [...entries.slice(-400), { ...entry, id } as LogEntry]);
  }, []);

  const send = useCallback((message: ClientMessage) => {
    const local = room.current?.localParticipant;
    if (!local || room.current?.state !== "connected") return;
    local.sendText(JSON.stringify(message), { topic: TOPIC_TO_AGENT }).catch(() => {});
  }, []);

  /** Have the agent write a preview of a component. Resolves with the text of the preview's file. */
  const writePreview = useCallback(
    (request: PreviewRequest) =>
      new Promise<string>((resolve, reject) => {
        if (!readyRef.current) {
          reject(new Error("The agent is not connected, so the preview could not be written."));
          return;
        }
        const n = ++previewSeq.current;
        const timer = setTimeout(() => {
          previewAsks.current.delete(n);
          reject(new Error("Writing the preview took too long."));
        }, PREVIEW_WAIT_MS);
        previewAsks.current.set(n, (result) => {
          clearTimeout(timer);
          if (result.code) resolve(result.code);
          else reject(new Error(result.error || "The preview could not be written."));
        });
        send({ t: "preview", n, ...request });
      }),
    [send],
  );

  // Tell the agent what the pointer is on and what is selected.
  const sendPoint = useCallback(() => {
    if (pointTimer.current) clearTimeout(pointTimer.current);
    pointTimer.current = null;
    send({ t: "point", n: ++pointSeq.current, hover: point.current.hover, pin: point.current.pin });
  }, [send]);

  const sendView = useCallback(
    (id: string) => {
      if (viewTimer.current) clearTimeout(viewTimer.current);
      viewTimer.current = setTimeout(() => send({ t: "view", id }), VIEW_DEBOUNCE_MS);
    },
    [send],
  );

  /**
   * The file being worked on changed outside Pablo. What it holds now becomes a step of its
   * own, so undo can step back over it. The agent, once it has joined, keeps the same step;
   * an agent joining later gets it with the rest of the history.
   */
  const recordOutside = useCallback(
    (code: string) => {
      written.current.main = code;
      const next = outsideStep(tl.current, code, Date.now());
      update(next);
      void saveSession({ states: next.states, view: next.view }, storageKey);
      const step = next.states[next.view];
      addLog({ kind: "op", label: step.label, stateId: step.id, stateKind: step.kind });
      if (readyRef.current) send({ t: "outside", id: step.id, parent: step.parent, code });
    },
    [addLog, send, storageKey, update],
  );

  // Shown again after a while out of sight: the file may have been changed meanwhile.
  useEffect(() => {
    if (!shownAt) return;
    void (async () => {
      const where = targetRef.current;
      if (where.kind !== "file" || written.current.main === null || writing.current) return;
      const now = await where.read().catch(() => null);
      if (now === null || writing.current || now === written.current.main) return;
      recordOutside(now);
    })();
  }, [shownAt, recordOutside]);

  /** Write the file being worked on, unless it changed outside Pablo since. False when it had. */
  const writeMain = useCallback(
    async (where: Extract<DesignTarget, { kind: "file" }>, code: string): Promise<boolean> => {
      writing.current++;
      try {
        const { changed } = await where.write(code, written.current.main ?? undefined);
        if (changed !== undefined) {
          recordOutside(changed);
          return false;
        }
        written.current.main = code;
        return true;
      } finally {
        writing.current--;
      }
    },
    [recordOutside],
  );

  /**
   * Put a state on screen. The scratch design is compiled in Pablo's canvas,
   * which checks it out of sight first. A project file is written to disk and
   * the project's own dev server rebuilds the page: if the page then shows an
   * error, the previous content goes back and the change is reported as failed.
   */
  const put = useCallback(async (id: string, code: string, validate: boolean): Promise<ApplyResult> => {
    const where = targetRef.current;
    if (where.kind !== "file") {
      return bridge.current ? bridge.current.apply(id, code, validate) : { ok: false, error: "The canvas is not ready." };
    }
    // Going through history, a step that changed another file leaves this one as it was:
    // writing the same text again would only make the project rebuild for nothing.
    if (!validate && written.current.main === code) return { ok: true };
    if (validate) {
      // A change that does not read as code is never written: the project would show it, broken, at once.
      const problem = await where.check?.(where.path, code);
      if (problem) return { ok: false, error: `${UNREADABLE} ${problem}` };
    }
    // What is on screen before the write, by the name of its state: a change is measured from it.
    getFrameWindow()?.postMessage({ type: "mark", id: tl.current.states[tl.current.view]?.id }, "*");
    if (!(await writeMain(where, code))) return { ok: false, error: CHANGED_OUTSIDE };
    if (!validate) return { ok: true };
    // Give the dev server time to rebuild, looking twice for an error.
    for (const wait of [350, 500]) {
      await sleep(wait);
      const error = await askForError(getFrameWindow());
      if (error) {
        const working = tl.current.states[tl.current.view];
        if (working) await writeMain(where, working.code);
        return { ok: false, error };
      }
    }
    return { ok: true };
    // The frame window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [writeMain]);

  /**
   * A step that changed another file of the project: write that file, and put it
   * back if the page then shows an error.
   */
  const putSide = useCallback(async (side: NonNullable<StateFields["side"]>): Promise<ApplyResult> => {
    const where = targetRef.current;
    if (where.kind !== "file" || !where.others) return { ok: false, error: "This page cannot change other files." };
    const problem = await where.check?.(side.path, side.code);
    if (problem) return { ok: false, error: `${UNREADABLE} ${problem}` };
    getFrameWindow()?.postMessage({ type: "mark" }, "*");
    const known = written.current.others;
    // What this page last left there; or, the first time, the file as the agent read it.
    const { changed } = await where.others.write(side.path, side.code, known.get(side.path) ?? side.before);
    if (changed !== undefined) {
      known.set(side.path, changed);
      return { ok: false, error: `${side.path} changed outside Pablo, so this change was not made there.` };
    }
    known.set(side.path, side.code);
    for (const wait of [350, 500]) {
      await sleep(wait);
      const error = await askForError(getFrameWindow());
      if (error) {
        const back = await where.others.write(side.path, side.before, side.code);
        known.set(side.path, back.changed ?? side.before);
        return { ok: false, error };
      }
    }
    return { ok: true };
    // The frame window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Make the project's other files what the state on screen says they are. A file
   * this history changed is only touched while it still holds something this
   * history put there: if it was changed since (by diving into it, or by hand),
   * it is left alone.
   */
  const syncSides = useCallback(async (t: Timeline) => {
    const where = targetRef.current;
    if (where.kind !== "file" || !where.others) return;
    for (const [path, code] of Object.entries(sideFiles(t))) {
      const known = written.current.others;
      try {
        if (!known.has(path)) {
          const now = await where.others.read(path);
          const ours = t.states.some((s) => sidesOf(s).some((change) => change.path === path && (change.before === now || change.code === now)));
          if (!ours) continue;
          known.set(path, now);
        }
        if (known.get(path) === code) continue;
        const { changed } = await where.others.write(path, code, known.get(path));
        if (changed !== undefined) {
          known.set(path, changed);
          addLog({ kind: "note", text: `${path} changed outside Pablo, so it was left as it is.` });
          continue;
        }
        known.set(path, code);
      } catch (error) {
        console.warn("[pablo] could not restore", path, error);
      }
    }
  }, [addLog]);

  const show = useCallback(
    (index: number) => {
      const next = scrubTo(tl.current, index);
      update(next);
      const state = next.states[next.view];
      if (state) {
        // Shown again by hand: what differs from the screen before says nothing about what this state did.
        arrived.current.delete(state.id);
        void put(state.id, state.code, false);
        // One at a time, and always to what is on screen by then: scrubbing passes many states quickly.
        sideQueue.current = sideQueue.current.then(() => syncSides(tl.current));
      }
      return state ?? null;
    },
    [put, syncSides, update],
  );

  const stopReplay = useCallback(() => {
    replayTimers.current.splice(0).forEach(clearTimeout);
    setReplaying(false);
  }, []);

  const scrub = useCallback(
    (index: number) => {
      stopReplay();
      const state = show(index);
      if (state) sendView(state.id);
      setScrubbedAt(Date.now());
    },
    [show, sendView, stopReplay],
  );

  // Turn the microphone on or off and keep the track for the waveform.
  //
  // Requests are run one at a time and each acts on the latest wish. Holding a
  // key to talk asks for "on" and then "off" within a moment, and the first time
  // "on" has to open the microphone, which takes a while. Overlapping calls
  // left the track half published: shown locally, but never reaching the agent.
  const micMeter = useRef<Meter | null>(null);
  useEffect(() => {
    if (!micTrack) return;
    const meter = listen(micTrack);
    micMeter.current = meter;
    return () => {
      meter?.stop();
      if (micMeter.current === meter) micMeter.current = null;
    };
  }, [micTrack]);

  const micWish = useRef(false);
  const micQueue = useRef<Promise<void>>(Promise.resolve());
  const applyMic = useCallback((on: boolean) => {
    micWish.current = on;
    const step = micQueue.current.then(async () => {
      const want = micWish.current;
      const local = room.current?.localParticipant;
      if (!local) return;
      if (local.isMicrophoneEnabled !== want) await local.setMicrophoneEnabled(want);
      const track = want ? local.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack : null;
      setMicTrack(track ?? null);
      setMicState(want);
    });
    micQueue.current = step.catch(() => {});
    return step;
  }, []);

  const replay = useCallback(() => {
    stopReplay();
    const frames = replayFrames(tl.current);
    if (frames.length < 2) return;
    setReplaying(true);
    for (const frame of frames) {
      replayTimers.current.push(setTimeout(() => show(frame.index), frame.atMs));
    }
    replayTimers.current.push(
      setTimeout(() => {
        setReplaying(false);
        const last = tl.current.states.at(-1);
        if (last) sendView(last.id);
      }, replayDuration(frames.length) + 60),
    );
  }, [show, sendView, stopReplay]);

  // A new state from the agent: validate off-screen, then show and record it.
  const receiveState = useCallback(
    async (message: Extract<AgentMessage, { t: "state" }>) => {
      if (tl.current.states.some((s) => s.id === message.id)) return;
      stopReplay();
      const sameWords = message.cause !== "" && message.cause === lastShown.current.cause;
      if (sameWords) {
        const wait = lastShown.current.at + DWELL_MS - performance.now();
        if (wait > 0) await sleep(wait);
      }
      const validate = message.kind !== "jump";
      // A change that belonged to another component is made in that component's file.
      const result = message.side ? await putSide(message.side) : await put(message.id, message.code, validate);
      if (!result.ok) {
        send({ t: "result", id: message.id, ok: false, error: result.error });
        return;
      }
      lastShown.current = { at: performance.now(), cause: message.cause };
      if (message.kind !== "start") setLanded({ id: message.id, label: message.label, at: Date.now() });
      setProblem(null);
      const state = { ...stateFields(message), at: Date.now() };
      const next = message.replaces ? amend(tl.current, state, message.replaces) : append(tl.current, state);
      update(next);
      // Going back in words ("undo that") takes the other files back too. They are back before
      // the page is asked what changed, or it would look too soon and say that nothing did.
      if (message.kind === "jump") {
        sideQueue.current = sideQueue.current.then(() => syncSides(tl.current));
        await sideQueue.current;
        // A project's dev server then rebuilds the page, as after any change to its files.
        if (targetRef.current.kind === "file") await sleep(REBUILD_MS);
      }
      void saveSession({ states: next.states, view: next.view }, storageKey);
      send({ t: "result", id: message.id, ok: true });
      if (arrived.current.size > 200) arrived.current.clear();
      arrived.current.add(message.id);
      // A project's page is rebuilt by its own dev server, so it is asked to look once that has happened.
      if (targetRef.current.kind === "file") {
        getFrameWindow()?.postMessage({ type: "look", id: message.id, since: message.since }, "*");
      }
      if (message.kind !== "start") {
        const replaced = message.replaces;
        if (replaced) setLog((entries) => entries.filter((e) => !(e.kind === "op" && e.stateId === replaced)));
        addLog({ kind: "op", label: message.label, stateId: message.id, stateKind: message.kind, side: message.side?.path });
      }
    },
    [addLog, getFrameWindow, put, putSide, send, stopReplay, storageKey, syncSides, update],
  );

  const onAgentMessage = useCallback(
    (message: AgentMessage, helloDone: () => void) => {
      switch (message.t) {
        case "ready":
          helloDone();
          setConnection("ready");
          readyRef.current = true;
          autoRetries.current = 0;
          // A new agent does not know what is selected or pointed at.
          sendPoint();
          for (const typed of queued.current.splice(0)) send({ t: "text", ...typed });
          // Restore what the designer had switched on before a reconnect.
          if (wanted.current.voice) send({ t: "config", voice: true });
          if (wanted.current.mic) {
            applyMic(true).catch(() => {
              setMicState(false);
              setMicTrack(null);
            });
          }
          break;
        case "state":
          // A change has arrived, so what was said about nothing having come of a message is
          // over, unless it was said of an earlier message than the one this change answers.
          setCant((now) => (now?.keep ? now : null));
          stateQueue.current = stateQueue.current.then(() => receiveState(message)).catch(console.error);
          break;
        case "try": {
          // The agent is going over a change again and wants to know what an edit would do.
          // How long the page took over it goes back too: the designer waits for this before a change shows.
          const began = performance.now();
          const answer = (tried: Tried) => {
            const took = Math.round(performance.now() - began);
            send(
              tried.ok
                ? { t: "tried", n: message.n, took, ok: true, ...tried.seen }
                : { t: "tried", n: message.n, took, ok: false, error: tried.error, ...(tried.broken ? { broken: true } : {}) },
            );
          };
          if (!trier.current) answer({ ok: false, broken: true, error: "There is no hidden canvas to try it in." });
          else void trier.current(message.base, message.code, stage.current).then(answer);
          break;
        }
        case "cant":
          setCant({ turn: message.turn, words: message.words, text: message.text, options: message.options, keep: message.keep });
          addLog({ kind: "note", text: message.text });
          break;
        case "need": {
          // The agent wants the file a component is written in, to make a change there.
          const where = targetRef.current;
          const none = () => send({ t: "file", n: message.n, path: null });
          if (where.kind !== "file" || !where.others) none();
          else if (message.read !== undefined) {
            // The slower model wants to read a file, named by its path or part of its name.
            where.others.lookup(message.read).then(
              (found) => send({ t: "file", n: message.n, ...("path" in found ? found : { path: null, near: found.near }) }),
              none,
            );
          } else if (!message.open) none();
          else {
            where.others.find(message.from, message.open).then(
              (found) => (found ? send({ t: "file", n: message.n, ...found }) : none()),
              none,
            );
          }
          break;
        }
        case "measure":
          // The slower model wants to know what the page drew for the element on a line.
          void askToMeasure(getFrameWindow(), message.line).then((elements) =>
            send({ t: "measured", n: message.n, elements }),
          );
          break;
        case "replay":
          stateQueue.current = stateQueue.current.then(() => replay());
          break;
        case "heard": {
          const key = `v${message.seg}`;
          setCaptions((list) => {
            const caption = { key, text: message.text, final: message.final, at: Date.now() };
            const rest = list.filter((c) => c.key !== key);
            return [...rest, caption].slice(-4);
          });
          if (message.final) addLog({ kind: "user", text: message.text, typed: false });
          // While words are being heard, a pointer that is showing stays showing.
          bridge.current?.keepPointer();
          break;
        }
        case "say":
          addLog({ kind: "say", text: message.text, open: message.open, words: message.words, about: message.about });
          break;
        case "effect": {
          // What a step did on screen, as measured. It belongs to the step wherever the step is shown.
          const effect: Effect = { changed: message.changed, text: message.text };
          setLog((entries) =>
            entries.map((entry) => (entry.kind === "op" && entry.stateId === message.id ? { ...entry, effect } : entry)),
          );
          setLanded((now) => (now && now.id === message.id ? { ...now, effect, at: Date.now() } : now));
          if (tl.current.states.some((state) => state.id === message.id)) {
            const next = {
              ...tl.current,
              states: tl.current.states.map((state) => (state.id === message.id ? { ...state, effect } : state)),
            };
            update(next);
            void saveSession({ states: next.states, view: next.view }, storageKey);
          }
          break;
        }
        case "activity":
          setActivity({ status: message.status, detail: message.detail });
          break;
        case "problem":
          setProblem(message.text);
          addLog({ kind: "note", text: message.text });
          break;
        case "preview":
          previewAsks.current.get(message.n)?.(message);
          previewAsks.current.delete(message.n);
          break;
        case "usage":
          // An agent started before the limits had gauges sends something else under this name.
          if (Array.isArray(message.gauges)) setUsage({ gauges: message.gauges, credits: message.credits, link: message.link });
          break;
        case "models":
          setModels({ lead: message.lead, kinds: message.kinds });
          break;
        case "drop": {
          // A change that was taken back must not just vanish: say so where the designer is looking.
          const what = message.label ? `"${message.label}"` : "That change";
          // With no state it never reached the project. With one, it did, and broke it.
          const text = message.id ? `${what} did not work, so it was taken back.` : `${what} could not be made. Try saying it again.`;
          setProblem(text);
          addLog({ kind: "note", text: message.reason ? `${text} ${message.reason.slice(0, 200)}` : text });
          break;
        }
      }
    },
    // The frame window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addLog, applyMic, receiveState, replay, send, sendPoint, storageKey, update],
  );

  const scrubRef = useRef(scrub);
  useEffect(() => {
    scrubRef.current = scrub;
  }, [scrub]);

  // Latest handler without re-running the connection effect.
  const handlerRef = useRef(onAgentMessage);
  useEffect(() => {
    handlerRef.current = onAgentMessage;
  }, [onAgentMessage]);

  useEffect(() => {
    let cancelled = false;
    let helloTimer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // A page always starts not listening. Opening the microphone on load, before
    // the designer has done anything, left it looking on while nothing was heard.
    try {
      window.localStorage.removeItem(MIC_KEY);
    } catch {
      /* storage unavailable */
    }

    // The agent went away (a restart, a dropped connection). Come back on our own a few times.
    const lost = () => {
      if (cancelled) return;
      readyRef.current = false;
      setConnection("offline");
      setMicState(false);
      setMicTrack(null);
      setActivity({ status: "idle", detail: "" });
      if (autoRetries.current >= 4 || retryTimer) return;
      autoRetries.current += 1;
      retryTimer = setTimeout(() => setAttempt((n) => n + 1), 1200 * autoRetries.current);
    };

    const where = targetRef.current;
    // A session with nothing picked has nothing to change, so no agent is called in.
    if (where.kind === "none") return;

    const frame = new FrameBridge(getFrameWindow);
    bridge.current = frame;
    const trial = where.kind === "scratch" && getTrialWindow ? new FrameBridge(getTrialWindow) : null;
    trier.current = trial ? createTrier(trial) : null;
    frame.onRuntimeError = (_id, error) => console.warn("[pablo] design error:", error);
    frame.onHistoryKey = (direction) => scrubRef.current(tl.current.view + direction);
    frame.onPicked = () => setPickingState(false);
    frame.setPointing({ picking: pickingRef.current, sticky: true });
    frame.setStage(stage.current.layout, stage.current.surface);
    frame.onSize = (size) =>
      setContent((now) =>
        now.width === size.width && now.height === size.height && now.page === size.page ? now : size,
      );
    frame.onCursor = (at) => {
      onCursor.current(at);
      if (at) onMoved.current();
    };
    frame.onSeen = (seen) => {
      // A state the designer went to by hand is measured too, so that Pablo knows what is on
      // screen. It is marked: what differs from the screen before says nothing about what it did.
      send({ t: "seen", ...seen, ...(arrived.current.has(seen.id) ? {} : { hand: true }) });
    };
    // Pablo's toolbar and other controls float over the design. A pointer on them is
    // on this page, which hears it move, and so it is not pointing at what lies under them.
    let onDesign = false;
    frame.onPresence = (state) => {
      onDesign = state.pointing || state.idle;
      setPointerIdle(state.idle);
    };
    const onOwnControls = () => {
      if (!onDesign) return;
      onDesign = false;
      frame.pointerAway();
    };
    window.addEventListener("pointermove", onOwnControls, { capture: true, passive: true });
    frame.onPoint = (hover, pin) => {
      const pinChanged = JSON.stringify(pin) !== JSON.stringify(point.current.pin);
      if (JSON.stringify(hover) !== JSON.stringify(point.current.hover)) onPointed.current(hover);
      point.current = { hover, pin };
      if (pinChanged) {
        setSelection(pin);
        sendPoint();
      } else {
        if (pointTimer.current) clearTimeout(pointTimer.current);
        pointTimer.current = setTimeout(sendPoint, POINT_REST_MS);
      }
    };
    // A frame that has just loaded (or reloaded) is empty: give it the state on screen.
    frame.onReady = () => {
      // Only Pablo's own canvas loads empty. A project's page is drawn by its own dev server.
      if (where.kind !== "scratch") return;
      const state = tl.current.states[tl.current.view];
      if (state) void frame.apply(state.id, state.code, false);
    };

    const lk = new Room();

    const stopHello = () => {
      if (helloTimer) clearInterval(helloTimer);
      helloTimer = null;
    };

    const sendHello = () => {
      const hasAgent = [...lk.remoteParticipants.values()].some((p) => p.kind === ParticipantKind.AGENT);
      if (!hasAgent || lk.state !== "connected") return;
      const t = tl.current;
      // With what each state was measured to do, so an agent that joins a session under way
      // knows how the conversation went and not only what was said.
      const states = t.states.map((s) => ({ ...stateFields(s), ...(s.effect ? { effect: s.effect } : {}) }));
      const hello: ClientMessage = {
        t: "hello",
        states,
        view: t.states[t.view]?.id ?? null,
        ...(where.kind === "file" ? { project: where.path, fetch: !!where.others } : {}),
        ...(where.kind === "file" && where.root?.() ? { root: where.root() } : {}),
        // An edit can be tried out of sight here.
        ...(trial ? { try: true } : {}),
      };
      lk.localParticipant.sendText(JSON.stringify(hello), { topic: TOPIC_TO_AGENT }).catch(() => {});
    };

    (async () => {
      let saved = await loadSession(storageKey);
      if (where.kind === "file") {
        let onDisk: string;
        try {
          onDisk = await where.read();
          written.current.main = onDisk;
        } catch (error) {
          if (cancelled) return;
          setErrorText(error instanceof Error ? error.message : String(error));
          setConnection("error");
          return;
        }
        // A first visit starts from the file. When the file was changed elsewhere since this
        // page last left it, what it holds now is a step of its own, on top of the history.
        const shown = saved?.states[saved.view];
        if (!saved || !shown) {
          const start = { id: "s1", parent: null, code: onDisk, label: "Start", cause: "", kind: "start" as const, at: Date.now() };
          saved = { states: [start], view: 0 };
          void saveSession(saved, storageKey);
        } else if (shown.code !== onDisk) {
          const next = outsideStep({ states: saved.states, view: saved.view, following: false }, onDisk, Date.now());
          saved = { states: next.states, view: next.view };
          void saveSession(saved, storageKey);
        }
      }
      if (cancelled) return;
      if (saved?.states.length) {
        const restored = scrubTo({ states: saved.states, view: 0, following: false }, saved.view);
        tl.current = restored;
        setTimeline(restored);
        // Rebuild the session log from the recording, once per page load.
        if (logId.current === 0) {
          const entries: LogEntry[] = [];
          let lastCause = "";
          for (const saved of restored.states) {
            if (saved.kind === "start") continue;
            if (saved.cause && saved.cause !== lastCause) {
              entries.push({ id: ++logId.current, kind: "user", text: saved.cause, typed: false });
              lastCause = saved.cause;
            }
            entries.push({
              id: ++logId.current,
              kind: "op",
              label: saved.label,
              stateId: saved.id,
              stateKind: saved.kind,
              side: saved.side?.path,
              effect: saved.effect,
            });
          }
          setLog(entries.slice(-400));
        }
        const state = restored.states[restored.view];
        if (where.kind === "scratch") void frame.apply(state.id, state.code, false);
      }

      try {
        const response = await fetch("/api/token", { method: "POST" });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not get a token");
        if (cancelled) return;

        lk.registerTextStreamHandler(TOPIC_FROM_AGENT, async (reader) => {
          try {
            const message = JSON.parse(await reader.readAll()) as AgentMessage;
            handlerRef.current(message, stopHello);
          } catch (error) {
            console.warn("[pablo] bad agent message", error);
          }
        });
        lk.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
          if (track.kind === Track.Kind.Audio) {
            const element = track.attach();
            element.style.display = "none";
            document.body.appendChild(element);
          }
        });
        lk.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach().forEach((element) => element.remove());
        });
        lk.on(RoomEvent.ParticipantDisconnected, (participant) => {
          if (participant.kind === ParticipantKind.AGENT) lost();
        });
        lk.on(RoomEvent.Disconnected, lost);

        await lk.connect(body.url, body.token);
        if (cancelled) {
          await lk.disconnect();
          return;
        }
        room.current = lk;
        setConnection("waiting");
        sendHello();
        helloTimer = setInterval(sendHello, HELLO_RETRY_MS);
      } catch (error) {
        if (cancelled) return;
        setErrorText(error instanceof Error ? error.message : String(error));
        setConnection("error");
      }
    })();

    return () => {
      cancelled = true;
      stopHello();
      if (retryTimer) clearTimeout(retryTimer);
      window.removeEventListener("pointermove", onOwnControls, { capture: true });
      frame.dispose();
      trial?.dispose();
      trier.current = null;
      void lk.disconnect();
      if (room.current === lk) room.current = null;
    };
    // The frame window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  /**
   * Send typed words. What the pointer is on goes with them, so "this" needs no
   * click: the frame reports an element only while the pointer is showing over
   * the design, and nothing once it is hidden or over Pablo's own controls.
   * `about` stands in for it when the words were first said somewhere else.
   */
  const sendText = useCallback(
    (text: string, about?: PointTarget | null, slower = false) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const typed = { text: trimmed, hover: about === undefined ? point.current.hover : about, ...(slower ? { slower } : {}) };
      setCant(null);
      // Typed before the agent is ready: keep it and send it the moment it is.
      if (readyRef.current) send({ t: "text", ...typed });
      else queued.current.push(typed);
      const key = `t${++typedCount.current}`;
      setCaptions((list) => [...list, { key, text: trimmed, final: true, at: Date.now() }].slice(-4));
      addLog({ kind: "user", text: trimmed, typed: true });
    },
    [addLog, send],
  );

  const setMic = useCallback(
    async (on: boolean, remember = true, slower = false) => {
      // Continuous listening comes back after a dropped connection. A momentary
      // hold does not: by then the key has been let go.
      if (remember) wanted.current.mic = on;
      // A hold is one message: the agent keeps what is said until the key is let go.
      // Let go with Shift held as well, it is for the slower model.
      else {
        // How loud the microphone was as the key came up goes with it: see micLevel.ts.
        const levels = on ? [] : (micMeter.current?.recent() ?? []);
        send({ t: "talk", on, ...(slower && !on ? { slower } : {}), ...(levels.length ? { levels } : {}) });
      }
      if (on) setCant(null);
      // Before the agent is there, nobody is listening. Do not pretend to: the
      // talk button says it is still connecting.
      if (!readyRef.current) return;
      try {
        await applyMic(on);
      } catch {
        wanted.current.mic = false;
        setMicState(false);
        setMicTrack(null);
        addLog({ kind: "note", text: "The microphone is not available. Check the browser's permission." });
      }
    },
    [addLog, applyMic, send],
  );

  const setVoice = useCallback(
    (on: boolean) => {
      wanted.current.voice = on;
      setVoiceState(on);
      send({ t: "config", voice: on });
      if (on) void room.current?.startAudio();
    },
    [send],
  );

  /** Called with where the pointer is inside the design's frame, as it moves there. Null when it leaves. */
  const setMovedHandler = useCallback((handler: () => void) => {
    onMoved.current = handler;
  }, []);
  const setCursorHandler = useCallback((handler: (at: { x: number; y: number } | null) => void) => {
    onCursor.current = handler;
  }, []);

  /** Called with the element the pointer is on, as it changes. Null when it is not pointing at one. */
  const setPointedHandler = useCallback((handler: (hover: PointTarget | null) => void) => {
    onPointed.current = handler;
    handler(point.current.hover);
  }, []);

  /** Words are being typed: a pointer that is showing over the design stays showing for them. */
  const keepPointer = useCallback(() => bridge.current?.keepPointer(), []);

  /** How the design sits in the canvas: filling it, or centred at its natural size. */
  const setStage = useCallback((layout: "fill" | "fit", surface: string) => {
    stage.current = { layout, surface };
    bridge.current?.setStage(layout, surface);
  }, []);

  // While the microphone is open the pointer over the design shows it.
  useEffect(() => {
    bridge.current?.setPointing({ talking: mic });
  }, [mic]);

  /** Pointing is a mode: while it is on, a click on the design selects what is under it. */
  const setPicking = useCallback((on: boolean) => {
    pickingRef.current = on;
    setPickingState(on);
    bridge.current?.setPointing({ picking: on, sticky: true });
  }, []);

  /** Take up what Pablo offered when nothing came of a message: the option's id. */
  // An offer is taken once. The answer is sent from here and not from inside the state update,
  // which React may run twice: every offer taken was then sent twice over.
  const answered = useRef<number | null>(null);
  const again = useCallback(
    (how: string) => {
      if (!cant || answered.current === cant.turn) return;
      answered.current = cant.turn;
      send({ t: "again", turn: cant.turn, how });
      setCant(null);
    },
    [cant, send],
  );
  const dismissCant = useCallback(() => setCant(null), []);

  const clearSelection = useCallback(() => bridge.current?.unpin(), []);

  // The agent answers with the models as they now are.
  const setModel = useCallback((change: ModelChange) => send({ t: "model", ...change }), [send]);

  const reconnect = useCallback(() => {
    autoRetries.current = 0;
    setAttempt((n) => n + 1);
  }, []);

  const newSession = useCallback(async () => {
    await clearSession(SCRATCH_KEY);
    window.location.reload();
  }, []);

  return {
    timeline,
    connection,
    errorText,
    captions,
    activity,
    log,
    mic,
    micTrack,
    voice,
    replaying,
    problem,
    usage,
    models,
    setModel,
    scrubbedAt,
    landed,
    selection,
    picking,
    cant,
    again,
    dismissCant,
    pointerIdle,
    content,
    setStage,
    setCursorHandler,
    setMovedHandler,
    setPointedHandler,
    keepPointer,
    setPicking,
    clearSelection,
    scrub,
    replay,
    stopReplay,
    sendText,
    writePreview,
    setMic,
    setVoice,
    reconnect,
    newSession,
  };
}
