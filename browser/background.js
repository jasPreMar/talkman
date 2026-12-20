// Talkman's extension: the part that reaches pi.
//
// A page of a site on the internet may not ask this machine for anything: its own rules (a Content Security
// Policy) and the browser's (Local Network Access) stop it, or ask the person first. So what the page script
// says to pi, and what it listens for, comes here over a port of the extension, and this asks pi itself.
//
// Two kinds of port: "fetch", one question and its answer, and "events", which listens to pi's channel and
// sends on each thing told, for as long as the port is open. Nothing but pi's channel on this machine is asked.
//
// Each tab of the browser has a Talkman of its own, started for it by Talkman's hub (pi-mode/site/hub.ts). So
// each tab is given a name here: kept through its reloads and wherever it goes, never the same as another
// tab's (a tab copied from another is a new one), and forgotten when the browser ends. The page asks for its
// tab's name before the page script starts, and when a tab is closed the hub is told, to end its Talkman.
//
// `DOOR`, the hub's address, is put before this by build.mjs.
const PI = /^http:\/\/127\.0\.0\.1:\d{1,5}\//;
/** The letters a tab's name is made of, and how many. */
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const NAME_LENGTH = 10;
/** The names being given, by tab, so that two asks at once are given one. */
const naming = new Map();

const keyOf = (tabId) => `tab:${tabId}`;

/** A new name for a tab. */
function newName() {
  const random = crypto.getRandomValues(new Uint8Array(NAME_LENGTH));
  return [...random].map((n) => LETTERS[n % LETTERS.length]).join("");
}

/** A tab's name, given it the first time it is asked for. Kept for as long as the browser runs, even while this part of the extension sleeps. */
function nameOf(tabId) {
  if (!naming.has(tabId)) {
    const named = (async () => {
      const key = keyOf(tabId);
      const kept = (await chrome.storage.session.get(key))[key];
      if (kept) return kept;
      const name = newName();
      await chrome.storage.session.set({ [key]: name });
      return name;
    })();
    naming.set(tabId, named);
    named.finally(() => naming.delete(tabId));
  }
  return naming.get(tabId);
}

/** Sends on a port that may have closed meanwhile. */
function send(port, message) {
  try {
    port.postMessage(message);
  } catch {
    // The page is gone.
  }
}

/** Asks pi one thing, and sends back its answer as words, with its status. */
function answer(port) {
  port.onMessage.addListener(async ({ url, method = "GET", body, headers = {} }) => {
    if (typeof url !== "string" || !PI.test(url)) return send(port, { error: "Only Talkman's pi on this machine is asked." });
    try {
      const response = await fetch(url, { method, body, headers, cache: "no-store" });
      send(port, { status: response.status, body: await response.text() });
    } catch (error) {
      send(port, { error: String(error) });
    }
  });
}

/** Listens to pi's channel and sends on each thing told: its name and its data. When the channel ends, says so and closes. */
function listen(port) {
  const stop = new AbortController();
  port.onDisconnect.addListener(() => stop.abort());
  let started = false;
  port.onMessage.addListener(async ({ url }) => {
    // The page says something now and then so that this stays awake: that is all it is.
    if (started || typeof url !== "string") return;
    started = true;
    if (!PI.test(url)) return void port.disconnect();
    try {
      const response = await fetch(url, { headers: { Accept: "text/event-stream" }, cache: "no-store", signal: stop.signal });
      if (!response.ok || !response.body) throw new Error(`pi answered ${response.status}`);
      send(port, { open: true });
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const part of response.body) {
        buffer += decoder.decode(part, { stream: true }).replace(/\r\n?/g, "\n");
        let end;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end).split("\n");
          buffer = buffer.slice(end + 2);
          const event = block.find((line) => line.startsWith("event:"))?.slice(6).trim() || "message";
          const data = block.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
          if (data) send(port, { event, data });
        }
      }
    } catch {
      // Gone, or closed by the page.
    }
    send(port, { end: true });
    try {
      port.disconnect();
    } catch {}
  });
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.sender?.id !== chrome.runtime.id) return port.disconnect();
  if (port.name === "fetch") answer(port);
  else if (port.name === "events") listen(port);
  else port.disconnect();
});

// A page asks which tab it is in.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.ask !== "tab" || typeof sender.tab?.id !== "number") return;
  nameOf(sender.tab.id).then(
    (tab) => reply({ tab }),
    () => reply({ tab: null }),
  );
  return true;
});

// A closed tab's Talkman is ended. Its files stay.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const key = keyOf(tabId);
  const tab = (await chrome.storage.session.get(key))[key];
  if (!tab) return;
  await chrome.storage.session.remove(key);
  fetch(`${DOOR}/gone`, { method: "POST", body: JSON.stringify({ tab }), cache: "no-store" }).catch(() => {});
});

// The browser may put one tab in another's place, as when it loads a page ahead: the name goes with it.
chrome.tabs.onReplaced.addListener(async (added, removed) => {
  const tab = (await chrome.storage.session.get(keyOf(removed)))[keyOf(removed)];
  if (!tab) return;
  await chrome.storage.session.set({ [keyOf(added)]: tab });
  await chrome.storage.session.remove(keyOf(removed));
});

// The extension's button in Chrome's toolbar: on a site, the X puts Talkman away altogether, and this brings it
// back, or puts it away. The page's own part does it. A page it is not on does not answer, and that is all.
chrome.action.onClicked.addListener((tab) => {
  if (tab?.id !== undefined) chrome.tabs.sendMessage(tab.id, { talkman: "button" }).catch(() => {});
});
