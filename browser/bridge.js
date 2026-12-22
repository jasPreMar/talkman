// What the page script uses in place of `fetch` and `EventSource` on a page of any site: what is for pi goes
// through the extension's own part (background.js), and anything else is fetched as it would be.

/** An address of pi's channel on this machine. */
const PI = /^http:\/\/127\.0\.0\.1:\d{1,5}\//;
const pageFetch = window.fetch.bind(window);

/** What pi answered, with as much of a fetch's answer as the page script uses. */
const answered = ({ status, body }) => ({ ok: status >= 200 && status < 300, status, text: async () => body, json: async () => JSON.parse(body) });

/** `fetch`, with what is for pi asked through the extension. */
function bridgeFetch(url, init = {}) {
  const address = String(url);
  if (!PI.test(address)) return pageFetch(url, init);
  return new Promise((done, fail) => {
    let port;
    try {
      port = chrome.runtime.connect({ name: "fetch" });
    } catch {
      // The extension was reloaded or taken away: this page's part of it is cut off.
      return fail(new TypeError("Talkman's extension is not there."));
    }
    let over = false;
    port.onMessage.addListener((message) => {
      over = true;
      port.disconnect();
      if (message.error) fail(new TypeError(message.error));
      else done(answered(message));
    });
    port.onDisconnect.addListener(() => {
      if (!over) fail(new TypeError("pi did not answer."));
    });
    port.postMessage({ url: address, method: init.method ?? "GET", ...(typeof init.body === "string" ? { body: init.body } : {}), headers: init.headers ?? {} });
  });
}

/** How often a page listening says something to the extension's own part, so that the browser does not put it to sleep, in ms. */
const AWAKE = 20_000;

/** As much of `EventSource` as the page script uses, listening through the extension. It never connects again by itself: the page script asks afresh. */
class BridgeSource {
  constructor(url) {
    this.url = url;
    this.onopen = null;
    this.onmessage = null;
    this.onerror = null;
    this.named = new Map();
    this.closed = false;
    try {
      this.port = chrome.runtime.connect({ name: "events" });
    } catch {
      this.port = null;
      setTimeout(() => this.fail(), 0);
      return;
    }
    this.port.onMessage.addListener((message) => this.heard(message));
    this.port.onDisconnect.addListener(() => this.fail());
    this.port.postMessage({ url });
    this.awake = setInterval(() => {
      try {
        this.port.postMessage({ awake: true });
      } catch {}
    }, AWAKE);
  }

  addEventListener(name, fn) {
    if (!this.named.has(name)) this.named.set(name, new Set());
    this.named.get(name).add(fn);
  }

  removeEventListener(name, fn) {
    this.named.get(name)?.delete(fn);
  }

  heard(message) {
    if (this.closed) return;
    if (message.open) return void this.onopen?.(new Event("open"));
    if (message.end) return this.fail();
    const event = new MessageEvent(message.event, { data: message.data });
    if (message.event === "message") this.onmessage?.(event);
    for (const fn of this.named.get(message.event) ?? []) fn(event);
  }

  /** The channel is gone: said once. */
  fail() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.awake);
    this.onerror?.(new Event("error"));
  }

  close() {
    this.closed = true;
    clearInterval(this.awake);
    try {
      this.port?.disconnect();
    } catch {}
  }
}
