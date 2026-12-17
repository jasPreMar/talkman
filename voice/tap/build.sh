#!/bin/sh
# Builds the program that hears what the computer plays, into ~/.talkman/bin, outside the repository.
# macOS only, and it needs Apple's command line tools (xcode-select --install). setup.sh runs this.
set -e
cd "$(dirname "$0")"
# Talkman was called Pablo once and kept its things in ~/.pablo: where that folder is there and ~/.talkman is not, it is used.
kept="$HOME/.talkman"
[ ! -d "$kept" ] && [ -d "$HOME/.pablo" ] && kept="$HOME/.pablo"
bin="${TALKMAN_VOICE_BIN:-$kept/bin}"
mkdir -p "$bin"
swiftc -O tap.swift -o "$bin/tap" -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker Info.plist
echo "Built $bin/tap."
