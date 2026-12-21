# Talkman on another machine, through one address

A trial: the app's development server and pi run on another machine, such as a cloud workspace, and the browser reaches both through one address that is not `localhost`, as a workspace's link to look at the app is. Nothing runs on the person's own machine but the browser. No sign-in and no voice yet.

```bash
cd my-app
node ~/talkman/spikes/hosted/start.mjs --dev "pnpm dev" --dev-port 3400 --model claude-sonnet-5-5
```

This starts the app's development server with its own command, pi in Talkman mode with no terminal, and the one address on port 8080 (`--port`, or `TALKMAN_HOSTED_PORT`), and says where it is. Whatever else is given goes to pi, such as `--model ID`. Ctrl+C stops all three, and so does any one of them ending. A real model needs its key in the environment, and Jason's say.

What is asked is typed into the toolbar's own line (open the panel from the toolbar's light, type, Enter). pi runs as the hub runs each tab's (`pi-mode/site/hub.ts`): in its RPC mode, with anything it asks of whoever drives it let go, as no one is there to answer.

`TALKMAN_HOSTED_KEY=…` before the command keeps everyone out who has not got the key: the address is opened once with `?key=…`, the browser keeps it, and it is taken out of the address. Without a key, anyone who can reach the address can ask pi to change the app. The one address listens on every network of the machine (`--host 127.0.0.1` for this machine only).

## What the one address does

`proxy.mjs`, which can also be run by itself (`node spikes/hosted/proxy.mjs --app 3400 --pi 3418`):

- `/__talkman/…` goes to pi's channel, with the path's start taken off. It is asked as a page of the app on that machine would ask it: by the name `127.0.0.1`, and from the app's own address. So the channel's checks that only that machine's pages are answered, and its way of finding which pi is a page's (by the port of the page's address), work as they are. A browser gives no origin for what it asks of its own page's address, so the one address always gives one.
- Everything else goes to the app's development server, the hot reload's open line too, as asked at `localhost:<port>`. Next.js lets no other name in to its own addresses (`allowedDevOrigins`) without being told, `127.0.0.1` included, so it is `localhost` and not `127.0.0.1`.
- Every page on the way out has the toolbar put in right after its head's tag: a line that says Talkman is at this one address, under `/__talkman`, and the script from there. Pages are asked for unpacked and afresh so that it can be. What comes in pieces, as Next.js streams a page, goes on as it comes once the head's tag has passed. Anything that is not a page passes byte for byte.

The page script (`pi-mode/overlay.js`) has one change for it: where the page says Talkman is at one address (`window.__talkmanOneAddress`), it speaks to pi there, path and all, and not at the address's own machine with pi's port. It still asks there whether a pi is there for it.

## Tests

```bash
cd spikes/hosted && node --test
```

`proxy.test.mjs` tries the one address against a small app and channel of its own. `hosted.test.mjs` runs it all, free: a copy of the blank app on port 3416, pi with the scripted stand-in, `start.mjs`, and a real browser that reaches it as `preview.test`, a name that is not this machine's. The page draws the toolbar and finds its pi, what is asked is made by the stand-in and drawn by the hot reload without the page being loaded again (a count clicked up before it is still there after), the outline over the changed title says "Changing…", Inspect boxes the title and pi is told where it is written, and the panel's typed line reaches pi. It needs pi, the blank app's packages and Playwright, as `spikes/rig` does.

## Found on the way

- Linux cuts a program's name to 15 letters, and a Next.js 16 development server's (`next-server (v16.4.6)`) comes out as `next-server (v1`, with a bracket not closed. The `lsof` here (4.95) then says nothing of that program, so no page of a Next.js app could find its pi on Linux at all. `pi-mode/running.ts` now reads `/proc` where `lsof` has no answer.
- In a cloud container with a proxy for the web set in the environment, Chromium sends the hot reload's open line to that proxy for a name that is not this machine's, though the page itself comes straight. The test gives the browser no proxy. A person's own browser is not in that container.
- "✓ Changed" is not seen with the stand-in, here or at an address of this machine's: the run is over a few milliseconds after the edit, and the outline goes before the page is looked at again.

## What it does not do yet

- Voice: the microphone would be the other machine's. The toolbar still shows its button.
- An app whose own layout has the usual tag (`http://127.0.0.1:3418/talkman.js`, as the blank app has) gets both. In the person's browser that address is their own machine: it fails, or finds a Talkman of their own, which then also takes the one address from the page. Only one script runs.
- Sign-in, and more than one person at once: everyone with the address shares the one pi.
- Next.js writes `AGENTS.md` into the app's folder when its development server starts. It is left there.
