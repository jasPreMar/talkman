# One Talkman for each app: design

Each running Talkman belongs to the app it was started in. A page shows Talkman only when a Talkman is running for that page's app, and its toolbar reaches that Talkman and no other. One Talkman hears at a time.

## Why

Jason runs several sessions at once, each with its own terminal, app, development server and page, and starts Talkman in more than one. Today they behave as one Talkman across every app.

What happens today, checked with two pis and the stand-in:

- Every page's tag names port 3418. The first pi in the mode takes the port. Every page of every app listens to that pi.
- A second pi is told the port is taken and works with no page. Its own app's page is told nothing of what it does. It never takes the port later, even when the first pi is gone.
- End on the second app's page switches the mode off in the first pi. Undo and mute go to the first pi too.
- Each pi opens the microphone itself. Two Talkmans hear the same words and both act on them. Muting one leaves the other listening.

## Goals

- A page finds the pi started for its app. Nothing to pick or set for each app.
- The tag stays the same for every app, and the same as now.
- A page whose app has no Talkman shows nothing, even while a Talkman runs for another app.
- A page's toolbar reaches only its own pi.
- Words said once are acted on once, by one Talkman.
- It works for any app and any development server.

## Not in this part

- A development server whose folder cannot be found from this machine: one in a container, on another machine, or behind a proxy that answers on the page's port. Its page finds no Talkman. Naming the page by hand can come later if it is needed.
- Two Talkmans started in the same folder. The newer one is the folder's Talkman.
- Hearing two people for two Talkmans at once.

## What would make it a failure

- A page showing a Talkman that edits another app.
- A toolbar that mutes, undoes or ends a pi other than the one for its page.
- One sentence changing two apps.
- A page or a footer saying it is listening when it is not.
- The designer being asked which app, which folder or which port.

## How a page finds its pi

Approaches:

1. **By the folder of the page's development server. Picked.** The page's address has a port. The program listening on that port is the app's development server, and it was started in the app's folder. A pi was started in the app's folder too. So the folders match the page to its pi. Nothing is set, and the tag does not change.
2. **A port for each app, written in each tag.** Simple, but someone has to pick a port for each app and keep the tag and Talkman in step. That is the configuring this is meant to remove.
3. **One program that outlives every pi and passes things on.** One more thing to start, stop and go wrong.

How it works:

1. **Each pi has its own channel.** A pi in the mode opens its channel on any free port. It writes a small record in `~/.talkman/running/`: its process, its folder, its port, and when it started. The record is taken away when the mode is switched off or pi ends. A record whose process is gone is ignored.
2. **The tag's address is a front door.** The port in the tag, 3418, is held by whichever pi in the mode has it. Every pi in the mode keeps trying for it, about once a second, so when the holder ends another takes it. The front door serves the script, as now, and answers one new question: `GET /mine`.
3. **`/mine` says which pi is this page's.** The browser says which page is asking (its origin). The front door finds the program listening on that page's port, and the folder it was started in (`lsof`, which macOS and Linux have). The page's pi is the one whose folder is that folder, or holds it, or is inside it. The nearest wins, and of two equally near, the newer. The answer is that pi's port, or none.
4. **The page then talks to its own pi.** `overlay.js` asks `/mine` first, then listens and speaks at the port it is given, exactly as it does now at 3418. With no pi for its app it draws nothing and asks again every two seconds. When its pi goes away it asks again.

Every pi answers `/mine` the same way, so it does not matter which one holds the front door.

The change to `overlay.js` is small and at its top: where its pi's address comes from, and the asking again. Nothing of the toolbar changes.

## What a page shows with no Talkman for its app

Nothing, as a page does today when no pi is running at all. If Talkman's toolbar is on a page, a Talkman is running for that app.

## Voice with more than one Talkman

Every pi can open the microphone, and the microphone hears everyone. So one Talkman hears at a time, and the others let what they hear go.

Which one hears:

- **The Talkman last turned to.** A Talkman takes the hearing when its page is brought to the front or clicked, when something is typed in its terminal, when it is unmuted, and when it starts. So the Talkman that hears is the one whose page or terminal was last used.
- **Mute is that Talkman's own.** Mute on a page mutes the pi for that page. It changes no other Talkman: a muted Talkman keeps its turn, so no other starts to hear because of it. It stays muted when its page is turned to again, until it is unmuted.
- **A Talkman that is not the one hearing shows as muted** on its page, and its footer says `voice · listening elsewhere`. It is not hearing, so it does not say that it is. Turning to its page makes it the one hearing, and the page shows so.
- If the Talkman that hears ends, or leaves the mode, the newest one still running that is not muted hears.

How: one small file in `~/.talkman/running/` names the pi that hears. A pi that is not named tells its listener to pause: the microphone stays open, so taking the hearing back is instant, but no sound is turned into words. The same goes for what the computer plays. Words posted at the door for the tests and the rig are addressed to one pi, and are taken as now.

The other way would be to move the hearing only by hand: unmuting one Talkman mutes the rest. It is plainer, but it means a click each time Jason turns to another app. The first way is picked, and falls back to this one wherever a page cannot say it was turned to.

## What pages are told

Nothing new. A pi that is not the one hearing says `hearing: "off"`, as a muted one does. A page whose pi is not hearing says one new thing to it with `POST /say`: `{ type: "front" }`, when it is brought to the front or clicked.

Jason approved this on 2026-12-15, with the Talkman last turned to as the one that hears.

## What changes for whoever starts Talkman

- The tag is the same. Apps that have it need no change.
- Starting a second Talkman no longer warns that the port is taken.
- `TALKMAN_PAGE_PORT` still names the port in the tag. `TALKMAN_RUNNING` names another folder for the records, for the tests.
- The helper skill `~/.claude/skills/talkman/SKILL.md` treats anything on 3418 as an old Talkman to stop, and says to go back when pi warns the port is in use. Both would be wrong. It is not changed without Jason's say.

## Tests, first

With the stand-in, two folders, and a small program listening on a port in each as its development server:

- Two Talkmans in two apps: each app's page is given its own pi, and they differ.
- A page is told what its own pi does, and nothing of what the other does.
- Undo and End from a page reach only its own pi. The other app's files and mode are untouched.
- A page whose app has no Talkman is given none while one runs for another app. The script is still served.
- When the pi holding the front door ends, another takes it, and its page still finds it.
- A development server started in a folder inside the app's is still that app's.
- The record of a pi that was killed is ignored.
- In a browser: a page with the tag draws the toolbar only when a Talkman runs for its app, and finds one that starts later.
- Voice: of two Talkmans listening, words from the shared microphone reach only the one that hears. A page brought to the front moves the hearing. Mute on one changes nothing on the other. When the one that hears ends, the other hears.

## What cannot be checked here

- Two real microphones' worth of speech into two real pis. The tests say the shared words through a door.
- A real model.
- Development servers other than a plain program on a port: the folder is found the same way for any of them, but only Next.js and Storybook are at hand to try.
