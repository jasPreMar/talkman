#!/bin/sh
# Sets Pablo up on this machine, from a checkout of it. Safe to run again: a step already done is skipped.
#   sh install.sh          set up
#   sh install.sh check    say what is ready and what is not, and change nothing
#   sh install.sh update   fetch the newest Pablo, then set up
here="$(cd "$(dirname "$0")" && pwd)"
what="${1:-install}"
case "$what" in
  install|check|update) ;;
  *) echo "Not a thing this does: $what. It is one of: sh install.sh, sh install.sh check, sh install.sh update."; exit 2 ;;
esac

left=0 # how many things are still not ready
yes() { echo "✓ $1"; }
no() { echo "✗ $1"; left=$((left + 1)); }

if [ "$what" = update ]; then
  echo "Fetching the newest Pablo..."
  git -C "$here" pull --ff-only || { echo "The newest Pablo could not be fetched. Nothing else was done."; exit 1; }
  # The newest installer does the rest, not this one, which was read before the fetch.
  exec sh "$here/install.sh"
fi

# 1. Node, which pi and the hearing both run on.
major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)"
if [ -z "$major" ] || [ "$major" -lt 24 ] 2>/dev/null; then
  no "Pablo needs Node 24 or later${major:+, and this is Node $major}. Get it from https://nodejs.org, then run this again."
  exit 1
fi
yes "Node $major"

# 2. pi, the agent Pablo is a mode of.
if ! command -v pi >/dev/null 2>&1 && [ "$what" = install ]; then
  echo "Installing pi..."
  npm install -g --ignore-scripts @earendil-works/pi-coding-agent
fi
if command -v pi >/dev/null 2>&1; then
  yes "pi"
else
  no "pi is not installed. This installs it: npm install -g --ignore-scripts @earendil-works/pi-coding-agent"
fi

# 3. Hearing: two packages, and the model that turns sound into words.
models="${PABLO_VOICE_MODELS:-$HOME/.pablo/models}"
hears() { [ -d "$here/voice/node_modules" ] && [ -f "$models/nemotron-560/tokens.txt" ]; }
if ! hears && [ "$what" = install ]; then
  echo "Setting up hearing. The first time, this is a 465 MB download."
  sh "$here/voice/setup.sh"
fi
if hears; then
  yes "hearing"
else
  no "Pablo cannot hear yet, and works by typing until it can. This sets hearing up: sh $here/voice/setup.sh"
fi

# 4. The `pablo` command, in the file this shell reads when a terminal opens.
case "${SHELL##*/}" in
  zsh) rc="${ZDOTDIR:-$HOME}/.zshrc" ;;
  bash) rc="$HOME/.bashrc" ;;
  *) rc="$HOME/.profile" ;;
esac
line="alias pablo='$here/pablo'"
if [ -f "$rc" ] && grep -qxF "$line" "$rc"; then
  yes "the pablo command"
elif [ -f "$rc" ] && grep -q '^alias pablo=' "$rc"; then
  yes "there is already a pablo command in $rc, left as it is: $(grep '^alias pablo=' "$rc" | head -1)"
elif [ "$what" = install ]; then
  printf '\n# Pablo: starts it in the folder you are in.\n%s\n' "$line" >> "$rc"
  yes "the pablo command (in $rc: open a new terminal window to have it)"
else
  no "There is no \`pablo\` command yet. Until there is, this starts Pablo: $here/pablo"
fi

# 5. A model to ask. Signing in is yours to do: it cannot be done from here.
if [ ! -s "$HOME/.pi/agent/auth.json" ]; then
  echo "• pi does not look signed in to a model. Start \`pi\`, type /login and follow it. (If you use a key of your own instead, leave this.)"
fi

echo
if [ "$left" -gt 0 ]; then
  echo "Not ready yet: see the ✗ above."
  exit 1
fi
if [ "$what" = install ]; then
  cat <<'EOF'
Pablo is set up. For each app you want to use it on:

  1. Put this tag in the app's page, for development only. It is the same for every app:
       <script src="http://127.0.0.1:3418/pablo.js" async></script>
  2. Start the app's own dev server, and open the app in a browser.
  3. In a new terminal window, in the app's folder:  pablo

SETUP.md, beside this file, says the rest.
EOF
else
  echo "Pablo is ready."
fi
