// The person's own microphone, on a page whose pi is on another machine. The one address (proxy.mjs) gives each page
// this script beside the toolbar's. While pi says it is listening, the browser's microphone is open and its sound is
// sent to the one address; while it does not, the microphone is closed, and the browser's sign of it goes out.
//
// The browser asks the person for leave the first time. Where it is refused, or cannot be had, why is said to the
// one address, and through it to pi, which shows its microphone off and says why in the toolbar's panel, opened here.
//
// The same file is run twice: by the page, and where the browser handles the sound itself (an AudioWorklet), where
// it makes what the microphone gives, at whatever rate that is, into pieces of 80 ms at 16 kHz.
(() => {
  /** The rate sent, and how many samples go together. */
  const RATE = 16000;
  const PIECE = 1280;

  if (typeof AudioWorkletProcessor !== "undefined") {
    /** How many waves of the highest tone kept each sample sent is worked out from, to either side. */
    const REACH = 16;
    /** Tones up to this much of the highest there could be are kept: those above would come back as others. */
    const KEPT = 0.92;
    const from = Math.round(sampleRate);
    const shared = (a, b) => (b ? shared(b, a % b) : a);
    const by = shared(from, RATE);
    /** Each sample sent is `down / up` of a sample that came after the one before it. */
    const up = RATE / by;
    const down = from / by;
    const half = Math.ceil(REACH * Math.max(1, from / RATE));
    const pass = KEPT * Math.min(1, RATE / from);

    /** What each sample round a place counts for, when the place is `part / up` past one. */
    const weights = new Map();
    function weightsAt(part) {
      let made = weights.get(part);
      if (made) return made;
      made = new Float32Array(half * 2);
      let sum = 0;
      for (let i = 0; i < made.length; i++) {
        const away = i - half + 1 - part / up;
        const wave = away === 0 ? 1 : Math.sin(Math.PI * pass * away) / (Math.PI * pass * away);
        made[i] = Math.abs(away) >= half ? 0 : wave * (0.5 + 0.5 * Math.cos((Math.PI * away) / half));
        sum += made[i];
      }
      for (let i = 0; i < made.length; i++) made[i] /= sum;
      weights.set(part, made);
      return made;
    }

    registerProcessor(
      "talkman-mic",
      class extends AudioWorkletProcessor {
        /** What came and is still needed, and the place of the next sample to send: the first it is worked out from, and the part past it. */
        kept = new Float32Array(half);
        at = 0;
        part = 0;
        piece = new DataView(new ArrayBuffer(PIECE * 2));
        filled = 0;

        process(inputs) {
          const came = inputs[0];
          // Not yet, or no longer, given any sound.
          if (!came || !came.length) return true;
          const all = new Float32Array(this.kept.length + came[0].length);
          all.set(this.kept);
          for (const one of came) for (let i = 0; i < one.length; i++) all[this.kept.length + i] += one[i] / came.length;
          while (this.at + half * 2 <= all.length) {
            const weight = weightsAt(this.part);
            let sample = 0;
            for (let i = 0; i < weight.length; i++) sample += weight[i] * all[this.at + i];
            this.send(sample);
            this.part += down;
            this.at += Math.floor(this.part / up);
            this.part %= up;
          }
          const done = Math.min(this.at, all.length);
          this.kept = all.slice(done);
          this.at -= done;
          return true;
        }

        send(sample) {
          this.piece.setInt16(this.filled * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
          if (++this.filled < PIECE) return;
          this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
          this.piece = new DataView(new ArrayBuffer(PIECE * 2));
          this.filled = 0;
        }
      },
    );
    return;
  }

  if (window.__talkmanMic) return;
  window.__talkmanMic = true;
  const SCRIPT = document.currentScript.src;
  const DOOR = `${location.origin}/__talkman-mic`;
  /** The one address closes a page's line with this when another page's sound is taken in its place. */
  const ANOTHER = 4001;
  /** How long a page may be out of sight, and pi out of reach, before the microphone is closed, in ms. */
  const HIDDEN_MS = 30_000;
  const LOST_MS = 5000;
  /** How long the browser is given to let sound through, and how long until a line that broke is opened again, in ms. */
  const START_MS = 1500;
  const AGAIN_MS = 1000;
  /** The most that may wait to be sent, in bytes, about five seconds: past this the line is too slow, and sound is let go. */
  const MOST_WAITING = 160_000;

  /** pi listens, as it last said; the page has been out of sight for long; another page is the one heard. */
  let hearing = false;
  let away = false;
  let elsewhere = false;
  /** The microphone, while it is wanted: what closes it. */
  let shut = null;
  let hiding;
  let losing;

  /** Opens or closes the microphone, as things now stand. */
  function look() {
    const wanted = hearing && !away && !elsewhere;
    if (!wanted && shut) {
      shut();
      shut = null;
    }
    // A page out of sight does not open it: the person is at another one.
    if (wanted && !shut && document.visibilityState === "visible") shut = open();
  }

  /** Why the browser gave no microphone, in words that end "Talkman cannot hear: …". */
  function reason(error) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") return "the browser may not use the microphone on this page. Allow it at the left of the address, then press the microphone again.";
    if (error.name === "NotFoundError") return "the browser found no microphone on this computer.";
    if (error.name === "NotReadableError") return "the browser could not open the microphone. Another program may be using it.";
    return `the browser could not open the microphone (${error.message || error.name}).`;
  }

  /** Opens the microphone and sends its sound. Gives what closes it. */
  function open() {
    let over = false;
    let stream = null;
    let context = null;
    let line = null;
    const close = () => {
      over = true;
      for (const track of stream ? stream.getTracks() : []) track.stop();
      if (context) context.close().catch(() => {});
      if (line) line.close();
    };
    /** pi is told, and shows its microphone off: that is what closes this. */
    const fail = (words) => {
      if (over) return;
      close();
      fetch(DOOR, { method: "POST", body: words }).catch(() => {});
      const root = document.querySelector("talkman-overlay")?.shadowRoot;
      const panel = root?.querySelector('[data-tool="status"]');
      if (panel?.getAttribute("aria-expanded") === "false") panel.click();
    };
    const join = () => {
      if (over) return;
      line = new WebSocket(DOOR.replace(/^http/, "ws"));
      line.onclose = (event) => {
        if (over) return;
        if (event.code !== ANOTHER) return void setTimeout(join, AGAIN_MS);
        elsewhere = true;
        look();
      };
    };
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices) return fail("the browser gives a page the microphone only at a secure address. Open this page at its https address.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (over) return close();
      stream.getTracks()[0].onended = () => fail("the microphone was unplugged, or the browser no longer allows it.");
      context = new AudioContext();
      await context.audioWorklet.addModule(SCRIPT);
      if (over) return;
      const sound = new AudioWorkletNode(context, "talkman-mic");
      sound.port.onmessage = ({ data }) => {
        if (line && line.readyState === WebSocket.OPEN && line.bufferedAmount < MOST_WAITING) line.send(data);
      };
      context.createMediaStreamSource(stream).connect(sound);
      // It gives out nothing, and is joined to the speakers only so that the browser keeps it going.
      sound.connect(context.destination);
      join();
      // A page not yet clicked may be let make no sound, and then hears none either.
      await Promise.race([context.resume(), new Promise((done) => setTimeout(done, START_MS))]);
      if (!over && context.state !== "running") fail("the browser gives a page the microphone only once it was clicked. Press the microphone again.");
    })().catch((error) => fail(reason(error)));
    return close;
  }

  document.addEventListener("visibilitychange", () => {
    clearTimeout(hiding);
    if (document.visibilityState === "visible") away = false;
    else
      hiding = setTimeout(() => {
        away = true;
        look();
      }, HIDDEN_MS);
    look();
  });
  // Of several pages, the one turned to is heard.
  const turned = () => {
    if (!elsewhere) return;
    elsewhere = false;
    look();
  };
  addEventListener("focus", turned);
  addEventListener("pointerdown", turned, true);

  /** The toolbar's script comes by itself, before this one or after. */
  function follow() {
    if (!window.__talkman) return void setTimeout(follow, 50);
    window.__talkman.follow((state) => {
      clearTimeout(losing);
      const now = (on) => {
        if (on !== hearing) elsewhere = false;
        hearing = on;
        look();
      };
      // pi out of reach is most often back in a moment, and asking the person for leave again would be in the way.
      if (!state) losing = setTimeout(() => now(false), LOST_MS);
      else now(!state.hearing && !state.resting);
    });
  }
  follow();
})();
