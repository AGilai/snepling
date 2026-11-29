#!/usr/bin/env bash
# Builds the pinned change-chat watcher into ~/.local/share/change-watch and prints the crontab line.
# Run it by hand (never from cron) after reviewing the watcher/ code; re-run after every deliberate update of watcher/.
# Cron runs only the files in the pinned dir, so a later `git pull` of agent-made changes cannot change what runs.
# It does not edit the crontab.
set -euo pipefail
cd "$(dirname "$0")/.."
BUN="${BUN:-$HOME/tools/bun/node_modules/.bin/bun}"
DEST="${CHANGE_WATCH_DIR:-$HOME/.local/share/change-watch}"
STATE="${CHANGE_WATCH_STATE:-$HOME/.local/state/change-watch}"

mkdir -p "$DEST" "$STATE"
# the demo spots import photos the watcher never uses; load them as text so the bundle is a single file
"$BUN" build watcher/watch.ts --target=bun --loader .jpg:text --outfile "$DEST/watch.js"
"$BUN" build watcher/chat-cli.ts --target=bun --outfile "$DEST/chat-cli.js"
for f in agent-settings.json srt-settings.json agent-prompt.md; do cp "watcher/$f" "$DEST/$f"; done
"$BUN" "$DEST/watch.js" --selftest

echo
echo "Installed into $DEST. Cron line (add with crontab -e if it is not there yet):"
echo "*/5 * * * * PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin $BUN $DEST/watch.js >> $STATE/cron.log 2>&1"
