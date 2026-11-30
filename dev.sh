#!/bin/bash
# Runs the agent, the web app and the local host together. Stop them all with Ctrl-C.
cd "$(dirname "$0")"
trap 'kill 0' EXIT
(cd agent && uv run agent.py dev) &
(cd web && pnpm dev) &
# The host opens project folders, manages each session's git worktree, and runs its dev server.
node host/server.mjs &
wait
