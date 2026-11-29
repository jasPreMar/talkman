#!/bin/bash
# Runs the agent and the web app together. Stop both with Ctrl-C.
cd "$(dirname "$0")"
trap 'kill 0' EXIT
(cd agent && uv run agent.py dev) &
(cd web && pnpm dev) &
wait
