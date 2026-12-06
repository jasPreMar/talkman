"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { CornerDownLeft, PanelLeft } from "lucide-react";
import { Captions } from "@/components/Captions";
import { Dock } from "@/components/Dock";
import { FilePicker } from "@/components/FilePicker";
import { GitButton } from "@/components/GitButton";
import { Scrubber } from "@/components/Scrubber";
import { SidePanel } from "@/components/SidePanel";
import { ViewControls } from "@/components/ViewControls";
import { componentNames } from "@/lib/components";
import { usePreview } from "@/lib/usePreview";
import { ComponentStart } from "@/components/ComponentStart";
import { NewComponentDialog } from "@/components/NewComponentDialog";
import { CursorWords } from "@/components/CursorWords";
import { CURSORS } from "../../frame/cursors";
import { changedElsewhere, enterOpens, offerIn, offerToOpen, resolveComponent } from "@/lib/elsewhere";
import { pickPath } from "@/lib/search";
import { useHost, useWhere, type Host } from "@/lib/host";
import { saveStopped, takeStopped, topFile, useEmbedHost, useTopOfScreen } from "@/lib/embed";
import type { Effect, PointTarget } from "@/lib/protocol";
import { createZen } from "@/lib/zen";
import { usePablo, type Caption, type Connection, type DesignTarget } from "@/lib/usePablo";
import type { Size, View } from "@/lib/view";

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting",
  waiting: "Starting the agent",
  ready: "",
  offline: "Reconnecting",
  error: "Could not connect",
};

const SAY_VISIBLE_MS = 7000;
/** Command held this long by itself is "hold to talk"; released sooner, it is a tap. */
const HOLD_MS = 180;
/** Two taps of Command this close together switch continuous listening on or off. */
const DOUBLE_TAP_MS = 350;
/** After Command is released the microphone stays open this long, so the last word is not clipped. */
const RELEASE_TAIL_MS = 250;
/** Pablo's controls fade away once the pointer has rested this long: as long as the pointer itself takes to be put away. */
const ZEN_IDLE_MS = 4000;
/** After Command and full stop, a movement of the pointer this soon is the hand settling. */
const ZEN_SETTLE_MS = 500;
/** Where the browser keeps whether pointing is on. It is, until it is switched off. */
const POINTING_KEY = "pablo.pointing";
/** Quick edits just appear. Only work that takes longer than this is shown as work. */
const SLOW_WORK_MS = 700;
/** How long the name of a change stays up after it lands. */
const LANDED_MS = 1800;
/** How long a change's name stays once what it did on screen has been measured and shows with it. */
const MEASURED_MS = 4500;
/** How long it stays when the change did nothing that can be seen. */
const NOTHING_MS = 7000;
/** Inside another app: this long after Done, the voice room is let go until the next screen is opened. */
const SLEEP_MS = 10 * 60_000;

// The design runs model-written code, so it lives on a different origin from
// the tool. Locally that is the other loopback name; anywhere else it falls
// back to an opaque sandboxed origin.
type CanvasFrame = { src: string; sandbox: string };
let cachedCanvas: CanvasFrame | null = null;

function canvasFrame(): CanvasFrame {
  if (cachedCanvas) return cachedCanvas;
  const { protocol, hostname, port } = window.location;
  const other = hostname === "localhost" ? "127.0.0.1" : hostname === "127.0.0.1" ? "localhost" : null;
  cachedCanvas = other
    ? {
        src: `${protocol}//${other}${port ? `:${port}` : ""}/frame/index.html`,
        sandbox: "allow-scripts allow-forms allow-same-origin",
      }
    : { src: "/frame/index.html", sandbox: "allow-scripts allow-forms" };
  return cachedCanvas;
}

const noSubscription = () => () => {};

// Pablo's own surfaces follow the system's light or dark setting.
const DARK = "(prefers-color-scheme: dark)";
const watchTheme = (onChange: () => void) => {
  const query = window.matchMedia(DARK);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const isDark = () => window.matchMedia(DARK).matches;

/**
 * Where this tab is decides what the workbench is about: the scratch design, a
 * session, or one component inside a session. Each gets a workbench of its
 * own, started clean, so nothing of one leaks into another.
 */
export default function Page() {
  const host = useHost();
  const where = useWhere();
  const [chatOpen, setChatOpen] = useState(false);
  // What the designer asked for when a change turned out to belong to another
  // component, kept while that component opens so it can be asked for there.
  const [carry, setCarry] = useState<Carry | null>(null);
  const { openFrom } = where;
  const openComponent = useCallback(
    (next: Carry) => {
      setCarry(next.text ? next : null);
      openFrom(next.file);
    },
    [openFrom],
  );
  const carried = useCallback(() => setCarry(null), []);

  // Inside another app, which shows this page and says which address to open (see lib/embed.ts).
  const embed = useEmbedHost();
  const [shownAt, setShownAt] = useState(0);
  const [size, setSize] = useState<Size | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  // The change running on the screen shown now, if any: opening another screen stops it.
  const busy = useRef<Busy | null>(null);
  const sleepTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { attach } = host;
  const { setPlace } = where;
  useEffect(() => {
    if (!embed) return;
    const off = embed.onOpen(async (message) => {
      if (sleepTimer.current) clearTimeout(sleepTimer.current);
      sleepTimer.current = null;
      setAsleep(false);
      try {
        const opened = await attach(message.address);
        const running = busy.current;
        if (running && running.key !== `${opened.sessionId}:${opened.file ?? ""}`) saveStopped(running.key, running.words);
        setOpenError(null);
        setSize(message.size ?? null);
        setPlace(opened.sessionId, opened.file);
        setShownAt(Date.now());
      } catch (error) {
        setOpenError(error instanceof Error ? error.message : String(error));
        setShownAt(Date.now());
      }
    });
    embed.ready();
    return off;
  }, [embed, attach, setPlace]);
  const onBusy = useCallback((now: Busy | null) => {
    busy.current = now;
  }, []);
  const done = useCallback(() => {
    embed?.done();
    if (sleepTimer.current) clearTimeout(sleepTimer.current);
    sleepTimer.current = setTimeout(() => setAsleep(true), SLEEP_MS);
  }, [embed]);
  useEffect(() => () => {
    if (sleepTimer.current) clearTimeout(sleepTimer.current);
  }, []);

  if (embed && (asleep || openError || !shownAt || !where.sessionId)) {
    return <Waiting error={openError} onDone={done} />;
  }
  return (
    <Workbench
      key={`${where.sessionId ?? ""}|${where.file ?? ""}`}
      host={host}
      currentId={where.sessionId}
      file={where.file}
      setCurrent={where.setSession}
      setFile={where.setFile}
      cameFrom={where.cameFrom}
      onBack={where.goBack}
      onOpenComponent={openComponent}
      carry={carry && carry.file === where.file ? carry : null}
      onCarried={carried}
      chatOpen={chatOpen}
      setChatOpen={setChatOpen}
      embedded={!!embed}
      onDone={done}
      shownAt={shownAt}
      size={size}
      onBusy={onBusy}
    />
  );
}

/** Inside another app, before a screen is opened, after Done for a while, or when one could not be. */
function Waiting({ error, onDone }: { error: string | null; onDone: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDone]);
  return (
    <main className="fixed inset-0 grid place-items-center bg-white px-6 dark:bg-neutral-950">
      {error && (
        <div className="w-full max-w-md text-sm" role="alert">
          <p className="font-medium text-neutral-900 dark:text-neutral-100">Pablo could not open this screen.</p>
          <p className="mt-1 text-neutral-600 dark:text-neutral-300">{error}</p>
          <button
            type="button"
            onClick={onDone}
            className="mt-3 h-9 rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 dark:focus-visible:outline-white"
          >
            Done
          </button>
        </div>
      )}
    </main>
  );
}

/** Words to say again in a component that was opened because the change belongs to it. */
type Carry = { file: string; text: string; about: PointTarget | null };

/** A change under way, by the file it is in and the words that asked for it. */
type Busy = { key: string; words: string };

type WorkbenchProps = {
  host: Host;
  /** The session this tab is in. Null is the scratch design. */
  currentId: string | null;
  /** The component being worked on in that session. Null when none is picked. */
  file: string | null;
  setCurrent: (id: string | null) => void;
  setFile: (file: string | null) => void;
  /** The component this one was opened from, for the way back. */
  cameFrom: string | null;
  onBack: () => void;
  /** Open another component because a change belongs to it, taking the designer's words along. */
  onOpenComponent: (carry: Carry) => void;
  /** What was asked for in the component this one was opened from. */
  carry: Carry | null;
  onCarried: () => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  /** Running inside another app: no projects, sessions or branches, and Done goes back to it. */
  embedded: boolean;
  onDone: () => void;
  /** When the screen was last opened, so the file is read again in case it changed meanwhile. */
  shownAt: number;
  /** The size the other app showed the screen at, when it said. */
  size: Size | null;
  /** Says what change is under way, so opening another screen can keep it to try again. */
  onBusy: (busy: Busy | null) => void;
};

const NO_CAPTIONS: Caption[] = [];

function Workbench({
  host,
  currentId,
  file,
  setCurrent,
  setFile,
  cameFrom,
  onBack,
  onOpenComponent,
  carry,
  onCarried,
  chatOpen,
  setChatOpen,
  embedded,
  onDone,
  shownAt,
  size,
  onBusy,
}: WorkbenchProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  // A session's project, running. Pablo's layer on that page talks to this window.
  const running = useRef<HTMLIFrameElement>(null);
  // A second canvas, hidden behind the stage, where Pablo tries an edit before showing it.
  const trial = useRef<HTMLIFrameElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // The talk key's state: whether Command is down, held long enough to talk, and when it was last tapped.
  const space = useRef({
    down: false,
    holding: false,
    /** Shift was held with the talk key at some point: what is said is for the slower model. */
    slower: false,
    tappedAt: 0,
    timer: null as ReturnType<typeof setTimeout> | null,
  });
  const { readFile, writeFile, files: listFiles, defines: findDefines, check: checkFile } = host;
  // The folder the session's project is in, for the agent: kept current, since the sessions load after this is made.
  const rootOnDisk = useRef("");
  const sessions = host.state.sessions;
  useEffect(() => {
    rootOnDisk.current = sessions.find((s) => s.id === currentId)?.worktree ?? "";
  }, [sessions, currentId]);
  // What this workbench designs. Fixed for its whole life: the page gives a new one to anything else.
  const [target] = useState<DesignTarget>(() =>
    !currentId
      ? { kind: "scratch" }
      : file
        ? {
            kind: "file",
            key: `${currentId}:${file}`,
            path: file,
            root: () => rootOnDisk.current,
            read: () => readFile(currentId, file),
            write: (code, expected) => writeFile(currentId, file, code, expected),
            check: (path, code) => checkFile(currentId, path, code),
            // A change that belongs to a component this file only uses is made in that component's file.
            others: {
              find: async (from, open) => {
                const [files, defines] = await Promise.all([
                  listFiles(currentId),
                  findDefines(currentId, [open.component, ...open.others]),
                ]);
                const path = resolveComponent(files, from, open, defines);
                return path ? { path, code: await readFile(currentId, path) } : null;
              },
              lookup: async (asked) => {
                const found = pickPath(await listFiles(currentId), asked);
                return "path" in found ? { path: found.path, code: await readFile(currentId, found.path) } : found;
              },
              read: (path) => readFile(currentId, path),
              write: (path, code, expected) => writeFile(currentId, path, code, expected),
            },
          }
        : { kind: "none" },
  );
  const pablo = usePablo(
    () => (currentId ? running.current : frame.current)?.contentWindow,
    target,
    () => trial.current?.contentWindow,
    shownAt,
  );
  // The designer's words show beside their pointer, which over the design belongs to the design's frame.
  const canvasRect = useCallback(
    () => (currentId ? running.current : frame.current)?.getBoundingClientRect(),
    [currentId],
  );
  // Holding Option measures, and the pointer says so.
  const session = host.state.sessions.find((s) => s.id === currentId && !s.archived) ?? null;
  // Whether there is something here that words can change: the scratch design, or a picked component.
  const designing = target.kind !== "none";
  const preview = session?.preview ?? null;
  const { start } = host;
  const sessionId = session?.id;
  const previewStatus = preview?.status;
  const stopped = previewStatus === "stopped";
  // A picked file that is itself a page is looked at the way a page is: filling the canvas, in its app.
  const wholePage = file !== null && (preview?.file ?? null) === file && !!preview?.whole;
  useEffect(() => {
    // Opening a session runs its project, and picking a file runs the app that owns it: a
    // project may hold several. The host keeps what is running when that is already the one.
    if (sessionId) void start(sessionId, file).catch(() => {});
  }, [sessionId, file, stopped, start]);
  // The project's page is opened where the picked file's page is, once the host has said where
  // that is. Until then the frame waits, so it does not load one page and then another.
  // (A host started before it reported this says nothing: the frame then loads as it always did.)
  const aimed = preview?.file === undefined || (preview.file ?? null) === file;
  const route = aimed ? (preview?.route ?? null) : null;
  /** The picked file's page has an address with a part that changes, so it could not be opened. */
  const pattern = aimed ? (preview?.pattern ?? null) : null;

  // How the design is looked at. Until the designer chooses, a page fills the
  // window and anything smaller is shown at its own size, centred.
  const [chosenView, setChosenView] = useState<View | null>(null);
  // The other app said what size the screen was: show it at that size, as the size menu would.
  // Each new size it gives is applied once; the designer can choose another after that.
  const sizeKey = size && size.width > 0 && size.height > 0 ? `${size.width}x${size.height}` : "";
  const [appliedSize, setAppliedSize] = useState("");
  if (sizeKey !== appliedSize) {
    setAppliedSize(sizeKey);
    if (size && sizeKey) setChosenView({ kind: "size", width: size.width, height: size.height });
  }
  // Until one is chosen: a picked component is shown on its own, a project with
  // nothing picked fills the canvas, and a scratch design depends on whether it is a page.
  const auto: View = currentId
    ? { kind: file && !wholePage ? "fit" : "fill" }
    : { kind: pablo.content.page ? "fill" : "fit" };
  // A whole project page has no size of its own to centre: only a picked component does.
  const view: View = !chosenView || (currentId && !file && chosenView.kind === "fit") ? auto : chosenView;
  const dark = useSyncExternalStore(watchTheme, isDark, () => false);
  const { setStage } = pablo;
  useEffect(() => {
    // The surface around a centred design matches Pablo's own: white, or near black.
    setStage(view.kind === "fit" ? "fit" : "fill", dark ? "#0a0a0a" : "#ffffff");
  }, [setStage, view.kind, dark]);
  // The window's own size, for the readout when the design fills it.
  const stage = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // A picked component on its own: 100% asks the project's page to hide everything
  // else and centre it. Fill, or a device size, shows it where the app uses it.
  const code = pablo.timeline.states[pablo.timeline.view]?.code ?? "";
  const names = useMemo(() => (file ? componentNames(code, file) : []), [code, file]).join(",");
  const alone = file !== null && view.kind === "fit";
  const [solo, setSolo] = useState<{ found: boolean; width: number; height: number } | null>(null);
  const previewReady = session?.preview.status === "ready";
  useEffect(() => {
    if (!file || !previewReady) return;
    const page = () => running.current?.contentWindow;
    const send = () =>
      page()?.postMessage(
        alone
          ? { type: "solo", names: names ? names.split(",") : [], file, surface: dark ? "#0a0a0a" : "#ffffff" }
          : { type: "unsolo" },
        "*",
      );
    send();
    const onMessage = (event: MessageEvent) => {
      if (event.source !== page()) return;
      // The page announces itself when it loads, and again after a full reload.
      if (event.data?.type === "ready") send();
      else if (event.data?.type === "soloed") {
        setSolo({ found: !!event.data.found, width: event.data.width ?? 0, height: event.data.height ?? 0 });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [file, previewReady, alone, names, dark]);
  // Working in the designer's own folder, Pablo writes no preview pages into it.
  const previewsOff = !!session?.inPlace;
  // When the app is not drawing the picked component, a page of the project that
  // draws just it takes the app's place. The agent writes that page the first time.
  const componentPreview = usePreview({
    host,
    sessionId: currentId,
    file,
    names,
    code,
    // A file with no component in it yet has nothing to preview.
    alone: alone && names !== "" && !previewsOff,
    found: solo ? solo.found : null,
    agentReady: pablo.connection === "ready",
    write: pablo.writePreview,
    page: () => running.current?.contentWindow,
  });
  const missing = alone && solo !== null && !solo.found;
  /** There will be no preview either, so the whole app shows and a note says why. */
  const noPreview = previewsOff || componentPreview.status === "failed" || componentPreview.status === "unsupported";
  const notOnPage = missing && noPreview;
  /** Until the component is there to show on its own, the stage is a plain surface, not the whole app. */
  const awaitingPreview = missing && !noPreview;
  const fileName = file ? file.slice(file.lastIndexOf("/") + 1) : "";
  const componentName = names.split(",")[0] || fileName;
  // The dialog that names a new component, opened from the start screen or the component menu.
  const [creating, setCreating] = useState(false);
  /** A component that was just created: its file is there and has nothing in it yet. */
  const blank = file !== null && pablo.timeline.states.length > 0 && code.trim() === "";

  const natural = file ? (solo?.found ? solo : null) : pablo.content.width > 0 ? pablo.content : null;
  const readout = view.kind === "size" ? view : view.kind === "fit" && natural ? natural : stageSize;
  const sized = view.kind === "size";

  // Speaking is the default way in. Text mode swaps the talk button for a composer.
  const [textMode, setTextMode] = useState(false);
  const [hiddenSay, setHiddenSay] = useState(0);
  // Null while rendering on the server, where there is no location to read.
  const canvas = useSyncExternalStore(noSubscription, canvasFrame, () => null);

  const { timeline, scrub } = pablo;
  const count = timeline.states.length;
  const state = timeline.states[timeline.view];
  // Looking at the past shows the words behind that state, until the designer speaks again.
  const lastWordsAt = pablo.captions.at(-1)?.at ?? 0;
  const reviewing = pablo.replaying || (!timeline.following && lastWordsAt <= pablo.scrubbedAt);

  const { mic, setMic, picking, setPicking, selection, clearSelection, cant, again, dismissCant } = pablo;

  // With the hands off the mouse, Pablo's own controls get out of the way (see lib/zen.ts). Moving
  // the mouse brings them back, and Command with full stop hides or shows them on purpose.
  const [zen, setZen] = useState(false);
  const { setMovedHandler } = pablo;
  useEffect(() => {
    const typing = () => {
      const active = document.activeElement;
      return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement;
    };
    const controls = createZen(setZen, { idleMs: ZEN_IDLE_MS, settleMs: ZEN_SETTLE_MS, busy: typing });
    const onMove = () => controls.moved();
    const onKey = (event: KeyboardEvent) => {
      // The second form is the same keys pressed inside the design, passed up from its frame.
      if (!((event.metaKey && event.key === ".") || event.key === "Meta.")) return;
      event.preventDefault();
      controls.toggle();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("keydown", onKey);
    setMovedHandler(onMove);
    return () => {
      controls.dispose();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
      setMovedHandler(() => {});
    };
  }, [setMovedHandler]);

  // Pointing is on until it is switched off, and stays as it was left.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(POINTING_KEY);
    } catch {
      /* no storage: it starts on */
    }
    setPicking(stored !== "off");
  }, [setPicking]);
  const togglePointing = useCallback(() => {
    const on = !picking;
    setPicking(on);
    try {
      window.localStorage.setItem(POINTING_KEY, on ? "on" : "off");
    } catch {
      /* it still switches for this visit */
    }
  }, [picking, setPicking]);

  // Return takes the first thing Pablo offers when nothing came of a message, unless the
  // designer is typing or is inside the design, where Return is theirs.
  useEffect(() => {
    if (!cant) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const field = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (field && (target as HTMLInputElement).value !== "") return;
      event.preventDefault();
      again(cant.options[0]?.id ?? "again");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cant, again]);

  // A component opened because a change belongs to it starts with that change: the
  // designer's words are put to it as if typed here, with what they had pointed at.
  const { sendText } = pablo;
  const carriedOver = useRef(false);
  useEffect(() => {
    if (!carry || carriedOver.current) return;
    carriedOver.current = true;
    sendText(carry.text, carry.about);
    onCarried();
  }, [carry, sendText, onCarried]);

  // Inside another app, a screen opened with no file of its own: Pablo opens on the
  // component the screen is written from, and a change to what another component
  // draws is made in that component's file from there. When none is found, the
  // component list is offered instead.
  const [listing, setListing] = useState(false);
  const [noTop, setNoTop] = useState(false);
  const findingTop = embedded && !!session && !file && preview?.status === "ready";
  const sessionRoot = session?.worktree ?? "";
  useTopOfScreen(() => running.current?.contentWindow, findingTop, (owners) => {
    if (!sessionId) return;
    const named = owners.map((owner) => owner.name).filter((name): name is string => !!name);
    void Promise.all([listFiles(sessionId), named.length ? findDefines(sessionId, named) : Promise.resolve({})]).then(
      ([files, defines]) => {
        const found = topFile(owners, files, sessionRoot, defines);
        if (found) setFile(found);
        else setNoTop(true);
      },
      () => setNoTop(true),
    );
  });

  // A change that was still running when another screen was opened, offered again here.
  const [stoppedWords, setStoppedWords] = useState<string | null>(null);
  const tookStopped = useRef(false);
  useEffect(() => {
    if (tookStopped.current || !embedded || !currentId || !file) return;
    tookStopped.current = true;
    setStoppedWords(takeStopped(`${currentId}:${file}`));
  }, [embedded, currentId, file]);
  const retryStopped = useCallback(() => {
    if (!stoppedWords) return;
    sendText(stoppedWords);
    setStoppedWords(null);
  }, [stoppedWords, sendText]);
  useEffect(() => {
    if (!stoppedWords || cant) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const field = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (field && (target as HTMLInputElement).value !== "") return;
      event.preventDefault();
      retryStopped();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stoppedWords, cant, retryStopped]);

  // A change that belongs to another component is made in that component's file,
  // and the component is then offered to open: a button, and Enter. When the
  // change could not be made from here, Pablo says where it belongs and the
  // offer carries the words along instead. Either way it stands while it is the
  // last thing that happened.
  // Gone back past it, the change is not there to open.
  const changedIn = pablo.timeline.following ? changedElsewhere(pablo.log) : null;
  const offered = offerIn(pablo.log);
  const offeredId = pablo.log.at(-1)?.id ?? 0;
  const [found, setFound] = useState<{ id: number; file: string | null } | null>(null);
  const [declined, setDeclined] = useState(0);
  useEffect(() => {
    if (!offered || !currentId || !file) return;
    let stale = false;
    const { open } = offered;
    // A component is often not in a file of its own name, so the host is asked what defines it.
    Promise.all([listFiles(currentId), findDefines(currentId, [open.component, ...open.others])]).then(
      ([files, defines]) => !stale && setFound({ id: offered.id, file: resolveComponent(files, file, open, defines) }),
      () => !stale && setFound({ id: offered.id, file: null }),
    );
    return () => {
      stale = true;
    };
    // The offer is the same one for as long as its id is.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offeredId, currentId, file, listFiles, findDefines]);
  const waiting = offered && found?.id === offered.id ? found.file : null;
  const offerFile = offerToOpen(changedIn ?? waiting, { embedded, declined: declined === offeredId });
  const offerName = offerFile ? offerFile.slice(offerFile.lastIndexOf("/") + 1) : "";
  const takeOffer = useCallback(() => {
    if (!offerFile) return;
    // Already changed there: only the component is opened. Otherwise the words go along, to be asked there.
    if (changedIn) onOpenComponent({ file: offerFile, text: "", about: null });
    else if (offered) onOpenComponent({ file: offerFile, text: offered.words ?? "", about: offered.about ?? null });
  }, [changedIn, offered, offerFile, onOpenComponent]);
  const openButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!offerFile) return;
    // Enter presses whatever has the focus, so the offer takes it, unless the designer
    // is in a text box or inside the design, where Enter is theirs.
    const active = document.activeElement;
    const busy = active instanceof HTMLElement && (active.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "IFRAME"].includes(active.tagName));
    if (!busy) openButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const focus = target && {
        tag: target.tagName,
        value: target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target.value : "",
        composer: target === input.current,
        editable: target.isContentEditable,
      };
      if (!enterOpens(event, focus)) return;
      event.preventDefault();
      takeOffer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [offerFile, takeOffer]);

  // Keyboard: history is undo and redo, and the transport works like a video's.
  // Keys pressed inside the design go to the design, since it is a separate frame.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const field = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      const typingText = field && (target as HTMLInputElement).value !== "";
      const key = event.key.toLowerCase();

      if (event.metaKey || event.ctrlKey) {
        const undo = key === "z" && !event.shiftKey;
        const redo = (key === "z" && event.shiftKey) || key === "y";
        // A field with text in it keeps its own undo.
        if ((undo || redo) && !typingText) {
          event.preventDefault();
          scrub(timeline.view + (undo ? -1 : 1));
        }
        return;
      }
      if (event.altKey) return;

      if (field) {
        // Escape leaves the composer and goes back to speaking. In the component list's
        // search, inside another app, it closes the list.
        if (event.key === "Escape") {
          if (embedded && listing && target !== input.current) setListing(false);
          else setTextMode(false);
        }
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        // The text box only exists in text mode, and takes the focus as it appears.
        setTextMode(true);
        input.current?.focus();
      } else if (event.key === "ArrowLeft") scrub(timeline.view - 1);
      else if (event.key === "ArrowRight") scrub(timeline.view + 1);
      else if (event.key === "Home") scrub(0);
      else if (event.key === "End") scrub(count - 1);
      else if (key === "m") void setMic(!mic);
      else if (key === "s") togglePointing();
      else if (key === "t") {
        // T opens the composer. It only turns text mode on: once the box has the
        // focus, T is just a letter.
        event.preventDefault();
        setTextMode(true);
      }
      else if (event.key === "Escape") {
        // Escape turns down an offer to open another component, then backs out of
        // selecting, then lets go of the selection. Inside another app, once there is
        // nothing left to back out of, it goes back to that app.
        if (cant) dismissCant();
        else if (stoppedWords) setStoppedWords(null);
        else if (offerFile) setDeclined(offeredId);
        else if (textMode) setTextMode(false);
        else if (selection) clearSelection();
        else if (embedded && listing) setListing(false);
        else if (embedded) onDone();
      }
    };
    // Command is the talk key: hold it by itself to talk, tap it twice to keep listening.
    // Held with another key it is a shortcut, of the browser's or the design's, and not talk.
    const onTalkKey = (event: KeyboardEvent) => {
      const talk = space.current;
      if (event.key === "Shift") {
        // Shift held with it does not make a shortcut. It sends what is said to the slower model.
        if (talk.down) talk.slower = true;
        return;
      }
      if (event.key !== "Meta") {
        if ((event.metaKey || event.key === "MetaChord") && talk.down) endTalk(true);
        return;
      }
      if (event.repeat || talk.down) return;
      talk.down = true;
      talk.slower = event.shiftKey;
      talk.timer = setTimeout(() => {
        talk.timer = null;
        // Already listening continuously: holding adds nothing.
        if (mic) return;
        talk.holding = true;
        void setMic(true, false);
      }, HOLD_MS);
    };
    /** The key came up, or stopped being the talk key because another was pressed with it. */
    const endTalk = (chord: boolean) => {
      const talk = space.current;
      if (!talk.down) return;
      talk.down = false;
      if (talk.holding) {
        talk.holding = false;
        const slower = talk.slower && !chord;
        setTimeout(() => void setMic(false, false, slower), RELEASE_TAIL_MS);
        return;
      }
      if (!talk.timer) return;
      clearTimeout(talk.timer);
      talk.timer = null;
      if (chord) return;
      const now = performance.now();
      if (now - talk.tappedAt < DOUBLE_TAP_MS) {
        talk.tappedAt = 0;
        void setMic(!mic);
      } else talk.tappedAt = now;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Meta") endTalk(false);
    };
    // Switching to another app with Command down: its release is never heard here.
    const onBlur = () => endTalk(true);
    window.addEventListener("keydown", onTalkKey);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("keydown", onTalkKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [scrub, timeline.view, count, mic, setMic, togglePointing, selection, clearSelection, textMode, offerFile, offeredId, cant, dismissCant, stoppedWords, embedded, listing, onDone]);

  // Work is only worth showing once it has gone on for a moment.
  const working = pablo.activity.status !== "idle";
  // What is under way, for the page around this one: opening another screen stops it, and keeps it to try again.
  const lastWords = [...pablo.log].reverse().find((entry) => entry.kind === "user");
  const busyWords = working && lastWords?.kind === "user" ? lastWords.text : "";
  useEffect(() => {
    onBusy(embedded && currentId && file && busyWords ? { key: `${currentId}:${file}`, words: busyWords } : null);
  }, [onBusy, embedded, currentId, file, busyWords]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(working), working ? SLOW_WORK_MS : 0);
    return () => clearTimeout(timer);
  }, [working]);

  // The name of each change shows briefly as it lands.
  const { landed } = pablo;
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!landed) return;
    const show = setTimeout(() => setFlash(landed.id), 0);
    // A measurement takes longer to read than a name, and a change that did nothing must not be missed.
    const stay = !landed.effect ? LANDED_MS : landed.effect.changed ? MEASURED_MS : NOTHING_MS;
    const hide = setTimeout(() => setFlash(null), stay);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [landed]);

  // The latest reply floats above the dock for a few seconds.
  const lastSay = [...pablo.log].reverse().find((entry) => entry.kind === "say");
  useEffect(() => {
    if (!lastSay) return;
    const timer = setTimeout(() => setHiddenSay(lastSay.id), SAY_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [lastSay]);
  const sayText = lastSay && lastSay.kind === "say" && lastSay.id !== hiddenSay && !chatOpen ? lastSay.text : null;

  // What the words became: the state being looked at, the work under way, or the change that just landed.
  const LONG_WORK = { building: "Building", fixing: "Fixing", checking: "Looking again" } as const;
  const longWork = pablo.activity.status in LONG_WORK;
  let result: { text: string; working: boolean; detail?: string; effect?: Effect } | null = null;
  if (reviewing) result = state ? { text: state.label, working: false, effect: state.effect } : null;
  else if (longWork) {
    result = {
      text: LONG_WORK[pablo.activity.status as keyof typeof LONG_WORK],
      working: true,
      detail: pablo.activity.detail,
    };
  } else if (landed && flash === landed.id) result = { text: landed.label, working: false, effect: landed.effect };

  const status = CONNECTION_TEXT[pablo.connection];
  const showHint = count <= 1 && pablo.captions.length === 0 && pablo.connection !== "error";

  const failed = pablo.connection === "offline" || pablo.connection === "error";

  return (
    <main
      data-zen={zen}
      className="pablo-pointer fixed inset-0 flex flex-col bg-white dark:bg-neutral-900"
      style={{ "--pablo-cursor": CURSORS[pablo.picking ? "measure" : pablo.mic ? "talk" : "arrow"] } as CSSProperties}
    >
      {/* The design owns the whole window. Pablo's own interface floats over it. */}
      <div className="relative min-h-0 flex-1">
        {/* The stage. A viewport of a chosen size sits centred on it and scrolls when it
            is larger than the window. Otherwise the canvas takes all of it. The markup
            keeps one shape so that changing the view never reloads the canvas. */}
        {/* Where an edit is drawn and measured before it is shown. It is the same canvas at the
            same size, so that what it measures is what the designer would see, and it sits
            behind the stage: in the window, so the browser keeps it drawing, and never in view. */}
        {canvas && !currentId && (
          <iframe
            ref={trial}
            src={canvas.src}
            title=""
            aria-hidden="true"
            tabIndex={-1}
            sandbox={canvas.sandbox}
            style={sized ? { width: view.width, height: view.height } : undefined}
            className={`pointer-events-none absolute left-0 top-0 -z-10 border-0 ${sized ? "" : "size-full"}`}
          />
        )}
        <div ref={stage} className="absolute inset-0 overflow-auto bg-white dark:bg-neutral-950">
          <div className={sized ? "grid min-h-full w-max min-w-full place-items-center px-6 pb-24 pt-16" : "size-full"}>
            {/* The scratch design's canvas stays loaded while a project is shown, so it is
                there, unchanged, on coming back. */}
            {canvas && (
              <iframe
                ref={frame}
                src={canvas.src}
                title="Design canvas"
                sandbox={canvas.sandbox}
                style={sized ? { width: view.width, height: view.height } : undefined}
                className={`${currentId ? "hidden" : "block"} ${
                  sized ? "shrink-0 border border-black/10 bg-white dark:border-white/15" : "size-full border-0"
                }`}
              />
            )}
            {/* A session shows its project, run by the project's own dev server. */}
            {session && preview?.status === "ready" && preview.url && aimed && (
              <iframe
                key={session.id}
                ref={running}
                src={preview.url.replace(/\/$/, "") + (componentPreview.path ?? route ?? "/")}
                title={`${session.name} running`}
                allow="clipboard-read; clipboard-write; microphone; camera"
                style={sized ? { width: view.width, height: view.height } : undefined}
                className={`block bg-white ${
                  sized ? "shrink-0 border border-black/10 dark:border-white/15" : "size-full border-0"
                }`}
              />
            )}
          </div>
        </div>

        {/* Before anything is designed, the canvas is Pablo's own empty page and follows the
            system theme. Once there is a design, its own colours show instead. */}
        {!currentId && count <= 1 && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-white px-6 text-center text-neutral-400 dark:bg-neutral-950 dark:text-neutral-500">
            {showHint && <p>Hold ⌘ and say what you want, then let go. Or type it.</p>}
          </div>
        )}

        {/* A picked component the app is not drawing: a plain surface while its preview opens or is written. */}
        {session && preview?.status === "ready" && awaitingPreview && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-white px-6 dark:bg-neutral-950">
            {(componentPreview.status === "opening" || componentPreview.status === "making") && (
              <p className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400" role="status">
                <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                {componentPreview.status === "opening" ? `Opening ${fileName}` : `Making a preview of ${fileName}`}…
              </p>
            )}
          </div>
        )}

        {/* A new component is a blank file: the same invitation as a design made from nothing. */}
        {session && blank && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-white px-6 text-center text-neutral-400 dark:bg-neutral-950 dark:text-neutral-500">
            {pablo.captions.length === 0 && <p>Hold ⌘ and say what you want, then let go. Or type it.</p>}
          </div>
        )}

        {/* A session that is not showing yet says where it has got to, or what went wrong. */}
        {session && preview && preview.status !== "ready" && (
          <div className="absolute inset-0 z-10 grid place-items-center bg-white px-6 dark:bg-neutral-950">
            {preview.status === "failed" ? (
              <div className="w-full max-w-lg text-sm" role="alert">
                <p className="font-medium text-neutral-900 dark:text-neutral-100">{session.name} could not be run.</p>
                <p className="mt-1 text-neutral-600 dark:text-neutral-300">{preview.error}</p>
                {preview.log.length > 0 && (
                  <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-black/5 p-3 text-xs leading-5 text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                    {preview.log.join("\n")}
                  </pre>
                )}
                <button
                  type="button"
                  onClick={() => void host.start(session.id, file).catch(() => {})}
                  className="mt-3 h-9 rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 dark:focus-visible:outline-white"
                >
                  Try again
                </button>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400" role="status">
                <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
                {preview.step || "Starting"}…
              </p>
            )}
          </div>
        )}

        {/* Opens the session log. It gives way to the panel, which has its own close button. */}
        {!chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            aria-label={embedded ? "Show the session log" : "Show sessions"}
            title={embedded ? "Session log" : "Sessions"}
            // A plain secondary button: its own surface, so it reads on any design.
            className="pablo-chrome absolute left-3 top-3 z-20 grid size-9 place-items-center rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
          >
            <PanelLeft size={18} />
          </button>
        )}

        {(session ? preview?.status === "ready" && file !== null : count > 1) && (
          <div className={`pablo-chrome absolute top-3 z-20 ${chatOpen ? "left-[364px]" : "left-14"}`}>
            <ViewControls view={view} readout={readout} canFit={!currentId || file !== null} onChange={setChosenView} />
          </div>
        )}

        {notOnPage && file && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center px-3" role="status">
            <div className="pointer-events-auto max-w-md rounded-lg border border-black/10 bg-white px-3 py-2 text-center text-xs leading-5 text-neutral-600 shadow-sm dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-300">
              {previewsOff ? (
                <p>The app isn&apos;t drawing {componentName} right now.</p>
              ) : componentPreview.status === "failed" ? (
                <>
                  <p>
                    Pablo could not make a preview of {fileName}, so the whole app is showing. Anything you say
                    still changes {fileName}.
                  </p>
                  <button
                    type="button"
                    onClick={componentPreview.retry}
                    className="mt-1.5 h-7 rounded-md bg-black/5 px-2.5 font-medium text-neutral-900 hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 dark:focus-visible:outline-white"
                  >
                    Try again
                  </button>
                  {componentPreview.detail && (
                    <details className="mt-1.5 text-left">
                      <summary className="cursor-pointer text-center">What went wrong</summary>
                      <p className="mt-1 max-h-32 overflow-y-auto break-words">{componentPreview.detail}</p>
                    </details>
                  )}
                </>
              ) : (
                <p>
                  {fileName} is not on screen in your app right now, and Pablo cannot make a preview page in this
                  kind of project yet, so the whole app is showing. Use the app until it appears and it will be
                  pulled out on its own. Anything you say still changes {fileName}.
                </p>
              )}
              {pattern && (
                <p className="mt-1.5">
                  Its page is at <code className="break-all">{pattern}</code>, which has a part that changes, so Pablo
                  could not open it for you. Go to one in the app.
                </p>
              )}
            </div>
          </div>
        )}

        {/* A page whose address could not be opened: the app shows, and a note says where the page is. */}
        {session && preview?.status === "ready" && file && pattern && !alone && (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center px-3" role="status">
            <p className="pointer-events-auto max-w-md rounded-lg border border-black/10 bg-white px-3 py-2 text-center text-xs leading-5 text-neutral-600 shadow-sm dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-300">
              {fileName} {wholePage ? "is the page at" : "belongs to the page at"} <code className="break-all">{pattern}</code>.
              Part of that address changes, so Pablo
              could not open it for you and the app&apos;s first page is showing. Go to one in the app. Anything you say
              still changes {fileName}.
            </p>
          </div>
        )}

        {/* Which component to work on, and the next step in getting the work back into the project. */}
        {/* A session begins with its components in the middle of the stage. Nothing else is
            there to work on until one is picked, so the toolbar and the menu wait until then. */}
        {session && !file && (!embedded || listing) && (
          <div className="absolute inset-0 z-10 overflow-y-auto bg-white dark:bg-neutral-950">
            <div className="grid min-h-full place-items-center px-6 py-20">
              <ComponentStart host={host} sessionId={session.id} onPick={setFile} onCreate={() => setCreating(true)} />
            </div>
          </div>
        )}
        {/* Inside another app, a screen whose component Pablo could not find: the component list is the way in. */}
        {findingTop && noTop && !listing && (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3" role="status">
            <div className="pablo-chrome pointer-events-auto flex max-w-lg items-center gap-2 rounded-full border border-black/10 bg-white py-1 pl-4 pr-1 text-sm text-neutral-700 shadow-sm dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-300">
              <span className="min-w-0">Pablo can&apos;t tell which file draws this screen.</span>
              <button
                type="button"
                onClick={() => setListing(true)}
                className="h-7 shrink-0 rounded-full bg-black/5 px-3 text-xs font-medium text-neutral-900 hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 dark:focus-visible:outline-white"
              >
                Component list
              </button>
            </div>
          </div>
        )}
        {session && creating && (
          <NewComponentDialog
            host={host}
            sessionId={session.id}
            onClose={() => setCreating(false)}
            onCreated={(created) => {
              setCreating(false);
              setFile(created);
            }}
          />
        )}

        {session && (
          <div className="pablo-chrome absolute right-3 top-3 z-20 flex items-start gap-2">
            {file && (
              <FilePicker
                host={host}
                sessionId={session.id}
                file={file}
                onPick={setFile}
                onCreate={() => setCreating(true)}
                cameFrom={cameFrom}
                onBack={onBack}
              />
            )}
            {embedded ? (
              <button
                type="button"
                onClick={onDone}
                title="Done (Escape)"
                className="h-9 rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white shadow-sm hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 dark:focus-visible:outline-white"
              >
                Done
              </button>
            ) : (
              <GitButton session={session} host={host} />
            )}
          </div>
        )}

        <SidePanel
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          host={host}
          current={session}
          onSelect={setCurrent}
          file={file}
          onLeaveFile={() => setFile(null)}
          log={pablo.log}
          timeline={timeline}
          onJump={scrub}
          embedded={embedded}
        />

        {/* Always there, so it knows where the pointer is: while looking at the past it shows no words. */}
        <CursorWords
          captions={reviewing ? NO_CAPTIONS : pablo.captions}
          canvas={canvasRect}
          onFrameCursor={pablo.setCursorHandler}
          talking={pablo.mic}
          idle={pablo.pointerIdle}
        />

        {/* Pablo's own interface floats over the bottom of the design: what was said, then the toolbar. */}
        {/* With no component picked there is nothing for words to change, so the toolbar is not shown. */}
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-3 z-20 flex-col items-center gap-2 px-3 ${
            designing ? "flex" : "hidden"
          }`}
        >
          {pablo.problem && (
            <p className="max-w-lg rounded-2xl bg-red-600 px-4 py-2 text-sm text-white shadow-lg" role="alert">
              {pablo.problem}
            </p>
          )}
          {/* A change stopped when another screen was opened: offered again, on Return. */}
          {stoppedWords && !cant && !pablo.problem && (
            <div
              role="alert"
              className="pointer-events-auto flex max-w-lg flex-wrap items-center justify-end gap-x-2 gap-y-1 rounded-2xl bg-neutral-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg dark:bg-white dark:text-neutral-900"
            >
              <span className="min-w-40 flex-1 pr-1">Stopped on &ldquo;{stoppedWords}&rdquo; when you opened another screen.</span>
              <button
                type="button"
                onClick={retryStopped}
                title="Try again (Return). Escape dismisses."
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-white pl-3 pr-2 font-medium text-neutral-900 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
              >
                Try again
                <span className="grid h-5 w-6 place-items-center rounded-md bg-black/10 dark:bg-white/15" aria-hidden="true">
                  <CornerDownLeft size={13} />
                </span>
              </button>
            </div>
          )}
          {/* Nothing came of a message: Pablo says so and offers what can be done, the first on Return. */}
          {cant && !pablo.problem && (
            <div
              role="alert"
              className="pointer-events-auto flex max-w-lg flex-wrap items-center justify-end gap-x-2 gap-y-1 rounded-2xl bg-neutral-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg dark:bg-white dark:text-neutral-900"
            >
              {/* What Pablo offers may be its own words for something to do instead, and longer than "Try again". */}
              <span className="min-w-40 flex-1 pr-1">{cant.text}</span>
              {cant.options.map((option, index) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => again(option.id)}
                  title={index === 0 ? `${option.label} (Return). Escape dismisses.` : option.label}
                  className={
                    index === 0
                      ? "flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-white pl-3 pr-2 font-medium text-neutral-900 hover:bg-neutral-200 dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800"
                      : "h-8 shrink-0 rounded-xl px-3 text-white/80 hover:bg-white/10 hover:text-white dark:text-neutral-700 dark:hover:bg-black/5 dark:hover:text-neutral-900"
                  }
                >
                  {option.label}
                  {index === 0 && (
                    <span className="grid h-5 w-6 place-items-center rounded-md bg-black/10 dark:bg-white/15" aria-hidden="true">
                      <CornerDownLeft size={13} />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
          {/* A change that belongs to another component: Pablo says so, and offers to open it. */}
          {offerFile && !pablo.problem ? (
            <div
              role="status"
              className="pointer-events-auto flex max-w-lg items-center gap-3 rounded-2xl bg-neutral-900 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg dark:bg-white dark:text-neutral-900"
            >
              <span className="min-w-0">{changedIn ? `Changed in ${offerName}.` : offered?.text}</span>
              <button
                ref={openButton}
                type="button"
                onClick={takeOffer}
                title={`Open ${offerFile} (Enter). Escape dismisses.`}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-white pl-3 pr-2 font-medium text-neutral-900 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white dark:bg-neutral-900 dark:text-white dark:hover:bg-neutral-800 dark:focus-visible:outline-neutral-900"
              >
                Open
                <span className="sr-only"> {offerName}</span>
                {/* The Enter key, which does the same. */}
                <span className="grid h-5 w-6 place-items-center rounded-md bg-black/10 dark:bg-white/15" aria-hidden="true">
                  <CornerDownLeft size={13} />
                </span>
              </button>
            </div>
          ) : (
            sayText &&
            !pablo.problem && (
              <p className="max-w-md rounded-2xl bg-neutral-900 dark:bg-white px-4 py-2 text-sm text-white dark:text-neutral-900 shadow-lg" role="status">
                {sayText}
              </p>
            )
          )}
          <Captions cause={reviewing ? (state?.cause ?? "") : null} result={result} />

          {status && (
            <span
              className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-3 py-1 text-xs text-neutral-600 dark:text-neutral-300 shadow-sm"
              role="status"
            >
              <span className={`size-1.5 shrink-0 rounded-full ${failed ? "bg-red-500" : "animate-pulse bg-amber-500"}`} />
              <span className="truncate">
                {pablo.connection === "error" && pablo.errorText ? pablo.errorText : status}
              </span>
              {failed && (
                <button
                  type="button"
                  onClick={pablo.reconnect}
                  className="shrink-0 font-medium text-neutral-900 dark:text-neutral-100 underline underline-offset-2"
                >
                  Retry
                </button>
              )}
            </span>
          )}

          <div className="pablo-chrome pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 p-1.5 shadow-lg">
            <div className="min-w-0">
              <Dock
                mic={pablo.mic}
                micTrack={pablo.micTrack}
                voice={pablo.voice}
                disabled={pablo.connection === "error"}
                picking={picking}
                selection={selection}
                inputRef={input}
                connecting={pablo.connection !== "ready" && pablo.connection !== "error"}
                textMode={textMode}
                onTextMode={setTextMode}
                onSend={(text, slower) => pablo.sendText(text, undefined, slower)}
                onMic={pablo.setMic}
                onVoice={pablo.setVoice}
                onPick={togglePointing}
                onClearSelection={clearSelection}
                onPointed={pablo.setPointedHandler}
                onTyping={pablo.keepPointer}
                usage={pablo.usage}
                models={pablo.models}
                onModel={pablo.setModel}
                rewound={count > 0 && !timeline.following && !pablo.replaying}
                history={
                  count > 0 ? (
                    <Scrubber
                      timeline={timeline}
                      replaying={pablo.replaying}
                      busy={longWork || slow}
                      onScrub={scrub}
                      onReplay={pablo.replay}
                      onStopReplay={pablo.stopReplay}
                      onNew={target.kind === "scratch" ? () => void pablo.newSession() : undefined}
                    />
                  ) : null
                }
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
