---
name: talkman
description: Starts Talkman (voice, pointing and a toolbar on a running app, so the page changes as the designer talks) on whatever app this session is working in, a Storybook, a Next.js or Vite app, or a bare HTML page, and installs it first if it is not on this machine. Works in any coding agent that has a terminal and a browser. Use when the user says "talkman", "start talkman", "set up talkman", "get talkman working here", or wants to talk to or point at a page and have it change.
---

# Talkman

The instructions for this skill are kept in one place, a page in Notion, so that everyone has the same ones. This file only says where. Load them, then follow them as this skill.

## Load the instructions

The page is the skill named `talkman` in Notion, in Design Home / Runbooks / Skill Files:

- Page id: `4383c490-1a42-819d-9f08-ea57edca3e3f`
- https://app.notion.com/p/4383c4901a42819d9f08ea57edca3e3f

With the Notion connector, call its `notion-download-skill` tool with that page id. The `markdown` it returns is the whole skill. Say in one line that you are loading the skill from Notion, then do what it says, from its first step. If that tool is not there, fetch the page with the connector's `notion-fetch` tool instead and follow the page's content.

Load it afresh each time the skill is used. Do not work from a copy remembered from earlier, and do not save one over this file.

## If Notion cannot be reached

Say so, and say that the instructions could not be loaded. Then, only if the user wants to go on without them:

- With Talkman already on this machine, `TALKMAN_HOME/SETUP.md` says how to start it by hand, where `TALKMAN_HOME` is the folder of the launcher that `zsh -ic 'alias talkman'` names.
- Otherwise ask the user to connect Notion to this tool, or to open the page above and paste what it says.

## Changing the skill

Change the Notion page, not this file. This file changes only if the page moves.
