// What Talkman's extension adds to tell the hub that this tab's page is still there.
//
// The hub ends a tab's Talkman when no page of its tab has been heard from for a while (see
// pi-mode/site/hub.ts). So while this page is in view it says so now and then, and as it comes into view.
// A tab left out of view long enough has its Talkman ended, and is given one again when it is in view.
(() => {
  /** How often a page in view says it is there, in ms. */
  const HERE_EVERY = 30_000;
  const tab = window.__talkmanTab;
  if (!tab) return;
  const here = () => {
    if (document.visibilityState !== "visible") return;
    bridgeFetch(`${window.__talkmanDoor}/here`, { method: "POST", body: JSON.stringify({ tab }) }).catch(() => {});
  };
  setInterval(here, HERE_EVERY);
  document.addEventListener("visibilitychange", here);
  here();
})();
