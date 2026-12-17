# A sample Storybook

A small Storybook (React, built by Vite) with Talkman's tag in it, for trying the mode on a story and for
testing the page layer there. A story is drawn in a frame inside Storybook's own page, and the tag is in
`.storybook/preview-head.html`, which Storybook puts in the head of that frame.

```bash
pnpm install
pnpm storybook        # http://localhost:6002
../../talkman           # in another terminal, from this folder: pi in the mode
```

pi's footer says `page · localhost:6002` once the story's frame has found it.

`node --test` here runs `storybook.test.mjs` on Storybook's own server (port 6017, and the channel's port
3418 must be free): the layer is in the frame, every element is on its true line through several edits,
the key held to point works while the keyboard is with Storybook's page, an edit is outlined, a story that
fails is told to pi, and a change is drawn while it is typed. No model is asked.
