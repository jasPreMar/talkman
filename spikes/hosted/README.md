# Talkman on another machine, through one address

A trial: the app's development server and pi run on another machine, such as a cloud workspace, and the browser reaches both through one address that is not `localhost`, as a workspace's link to look at the app is. Nothing runs on the person's own machine but the browser, whose microphone is the one heard. No sign-in yet.

```bash
sh ~/talkman/voice/setup.sh     # once, for the hearing
cd my-app
node ~/talkman/spikes/hosted/start.mjs --dev "pnpm dev" --dev-port 3400 --model claude-sonnet-5-5
```

This starts the app's development server with its own command, pi in Talkman mode with no terminal, and the one address on port 8080 (`--port`, or `TALKMAN_HOSTED_PORT`), and says where it is. Whatever else is given goes to pi, such as `--model ID`. Ctrl+C stops all three, and so does any one of them ending. The `AGENTS.md` Next.js writes into the app's folder for coding agents is taken away then, if there was none before and nothing else is in it. A real model needs its key in the environment, and Jason's say.

What is asked is typed into the toolbar's own line (open the panel from the toolbar's light, type, Enter). pi runs as the hub runs each tab's (`pi-mode/site/hub.ts`): in its RPC mode, with anything it asks of whoever drives it let go, as no one is there to answer.

`TALKMAN_HOSTED_KEY=…` before the command keeps everyone out who has not got the key: the address is opened once with `?key=…`, the browser keeps it, and it is taken out of the address. Without a key, anyone who can reach the address can ask pi to change the app. The one address listens on every network of the machine (`--host 127.0.0.1` for this machine only).

## The microphone

The toolbar's microphone is the browser's. Pressed, the browser asks the person for leave, and the sound goes over the one address to this machine, where the same listener and model as at a terminal (`voice/`) turn it into words for pi. No service outside takes part, and the machine needs no microphone.

- `mic-page.js` is put into each page beside the toolbar's script. While pi says it listens, it opens the microphone, makes the sound into 16 kHz pieces of 80 ms from whatever rate the browser has, and sends them over a WebSocket at `/__talkman-mic`, behind the same key as the rest. When pi stops listening, or the page has been out of sight for 30 seconds, it closes the microphone, and the browser's sign of it goes out. In sight again, it opens it.
- `sound.mjs` is the sound door in `proxy.mjs`: it hands what comes to a socket only this machine has (`TALKMAN_HOSTED_SOUND`, or `--sound`). Without one, no page is given the script.
- `mic.mjs` is the program the listener runs for its microphone (`TALKMAN_VOICE_PROGRAM`, in `voice/README.md`). It takes the sound from that socket and writes it to its output, and waits for the door when it is not there. When sound stops coming it writes a second of quiet, so that what was said last is over.
- **One page is heard at a time:** the latest to open its microphone. The one before closes its own, and takes the place back when it is clicked or brought to the front.
- **A browser gives a page the microphone only at `https`, or at `localhost`.** At any other address, or when the person refuses, or there is no microphone, the toolbar's panel opens and says so in words, and the microphone is off again. The words go the way a microphone that fails goes: `mic.mjs` ends with them, and the hearing says them. So they come only once the model is loaded, about three seconds after the first press.
- What is said in those first seconds, while the model loads, is not heard, though the microphone shows as on. At a terminal it is the same.
- pi goes on listening when the page is closed. The next page opened then asks for the microphone by itself.

`start.mjs` keeps pi's record and its listener's in a folder of their own, so that a listener already on the machine, with its own microphone, is not joined.

Measured with `measure-voice.mjs`, on a cloud container with 4 processors (Intel Xeon, 2.1 GHz), Talkman's own model, and the browser, the app's server and pi all on that machine:

| | |
| --- | --- |
| From the last loud piece of sound leaving the browser to the words in pi | 0.6 to 1.1 seconds, most often 0.8. 0.4 of it is the quiet that ends a stretch |
| The listener, while it hears | about one whole processor (92 to 93%), in quiet as in speech |
| Its memory | 980 MB |
| From the first press to hearing | about 3 seconds |

The network between a person and a workspace comes on top, and so does the tenth of a second or so the browser holds the sound before it sends it.

## What the one address does

`proxy.mjs`, which can also be run by itself (`node spikes/hosted/proxy.mjs --app 3400 --pi 3418`):

- `/__talkman/…` goes to pi's channel, with the path's start taken off. It is asked as a page of the app on that machine would ask it: by the name `127.0.0.1`, and from the app's own address. So the channel's checks that only that machine's pages are answered, and its way of finding which pi is a page's (by the port of the page's address), work as they are. A browser gives no origin for what it asks of its own page's address, so the one address always gives one.
- Everything else goes to the app's development server, the hot reload's open line too, as asked at `localhost:<port>`. Next.js lets no other name in to its own addresses (`allowedDevOrigins`) without being told, `127.0.0.1` included, so it is `localhost` and not `127.0.0.1`.
- An app whose own layout has the usual tag (`http://127.0.0.1:3418/talkman.js`, or the older `/pablo.js`), as the blank app has, has it made to do nothing, by saying it is plain text: in the person's browser that address is their own machine. It is not taken out. Next.js also sends its layout as data for React, the tag with it, and React adds a script it does not find on the page: taken out, it was back a moment later, and asked for.
- Every page on the way out has the toolbar put in right after its head's tag: a line that says Talkman is at this one address, under `/__talkman`, and the script from there. Pages are asked for unpacked and afresh so that it can be. What comes in pieces, as Next.js streams a page, goes on as it comes once the head's tag has passed. Anything that is not a page passes byte for byte.

The page script (`pi-mode/overlay.js`) has one change for it: where the page says Talkman is at one address (`window.__talkmanOneAddress`), it speaks to pi there, path and all, and not at the address's own machine with pi's port. It still asks there whether a pi is there for it.

## Tests

```bash
cd spikes/hosted && node --test
```

`voice.test.mjs` is the microphone end to end: a real browser with a recording for its microphone, the toolbar's microphone clicked, and the words reaching pi and changing the page; then the microphone refused, and an address that is not secure. It needs `sh voice/setup.sh` run (`small` is quicker), and the whole Chromium, not only Playwright's smaller one. `sound.test.mjs` tries the sound door, `mic.mjs` and the page's script with no pi and no browser. `start.test.mjs` is what is left in the app's folder.

`proxy.test.mjs` tries the one address against a small app and channel of its own. `hosted.test.mjs` runs it all, free: a copy of the blank app on port 3416, pi with the scripted stand-in, `start.mjs`, and a real browser that reaches it as `preview.test`, a name that is not this machine's. The page draws the toolbar and finds its pi, what is asked is made by the stand-in and drawn by the hot reload without the page being loaded again (a count clicked up before it is still there after), the outline over the changed title says "Changing…", Inspect boxes the title and pi is told where it is written, and the panel's typed line reaches pi. It needs pi, the blank app's packages and Playwright, as `spikes/rig` does.

## Found on the way

- Linux cuts a program's name to 15 letters, and a Next.js 16 development server's (`next-server (v16.4.6)`) comes out as `next-server (v1`, with a bracket not closed. The `lsof` here (4.95) then says nothing of that program, so no page of a Next.js app could find its pi on Linux at all. `pi-mode/running.ts` now reads `/proc` where `lsof` has no answer.
- In a cloud container with a proxy for the web set in the environment, Chromium sends the hot reload's open line to that proxy for a name that is not this machine's, though the page itself comes straight. The test gives the browser no proxy. A person's own browser is not in that container.
- "✓ Changed" is not seen with the stand-in, here or at an address of this machine's: the run is over a few milliseconds after the edit, and the outline goes before the page is looked at again.

## What it does not do yet

- Any browser but Chromium has not been tried with the microphone, nor a real microphone, nor a real workspace's link.
- Without a key, any page the person opens could send sound or words to an address it knows.
- Sign-in, and more than one person at once: everyone with the address shares the one pi.
