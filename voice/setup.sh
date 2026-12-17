#!/bin/sh
# Once, before Talkman can hear: fetches the two packages, and the model that turns sound into words
# (a 465 MB download, 660 MB kept in ~/.talkman/models, outside the repository). On a Mac it also builds the
# program that hears what the computer plays (tap/), into ~/.talkman/bin.
#   sh setup.sh          the model Talkman uses
#   sh setup.sh small    also a small, poor model (70 MB), which the tests can use in its place
set -e
cd "$(dirname "$0")"
npm install --no-audit --no-fund
# Talkman was called Pablo once and kept its things in ~/.pablo: where that folder is there and ~/.talkman is not, it is used.
kept="$HOME/.talkman"
[ ! -d "$kept" ] && [ -d "$HOME/.pablo" ] && kept="$HOME/.pablo"
models="${TALKMAN_VOICE_MODELS:-$kept/models}"
base=https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models

fetch() { # folder, archive name, then the files to keep
  folder=$1; name=$2; shift 2
  [ -f "$models/$folder/tokens.txt" ] && return 0
  echo "Fetching the model $folder..."
  mkdir -p "$models/$folder"
  curl -fL --progress-bar -o "$models/$folder/m.tar.bz2" "$base/$name.tar.bz2"
  keep=""
  for f in "$@"; do keep="$keep $name/$f"; done
  tar xjf "$models/$folder/m.tar.bz2" -C "$models/$folder" --strip-components 1 $keep
  rm "$models/$folder/m.tar.bz2"
}

fetch nemotron-560 sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25 tokens.txt test_wavs encoder.int8.onnx decoder.int8.onnx joiner.int8.onnx
if [ "$1" = "small" ]; then
  fetch zipformer-2023 sherpa-onnx-streaming-zipformer-en-2023-06-26 tokens.txt test_wavs \
    encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx
fi
# What the computer plays can be heard too, on a Mac that can build the program for it.
if [ "$(uname)" = "Darwin" ]; then
  if command -v swiftc >/dev/null 2>&1; then
    sh tap/build.sh || echo "The computer's own sound will not be heard: the program for it did not build."
  else
    echo "The computer's own sound will not be heard until Apple's command line tools are here: xcode-select --install, then sh setup.sh again."
  fi
fi
echo "Ready. Talkman can hear."
