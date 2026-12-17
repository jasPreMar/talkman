#!/bin/sh
# Builds the program that hears what the computer plays, into ~/.talkman/bin, outside the repository.
# macOS only, and it needs Apple's command line tools (xcode-select --install). setup.sh runs this.
set -e
cd "$(dirname "$0")"
bin="${TALKMAN_VOICE_BIN:-$HOME/.talkman/bin}"
mkdir -p "$bin"
swiftc -O tap.swift -o "$bin/tap" -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
echo "Built $bin/tap."
