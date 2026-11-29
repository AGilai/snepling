#!/usr/bin/env bash
# Builds the pinned change-chat watcher into ~/.local/share/change-watch and prints the crontab line.
# Run it by hand (never from cron) after reviewing the watcher/ code; re-run after every deliberate update of watcher/.
# Cron runs only the files in the pinned dir, so a later `git pull` of agent-made changes cannot change what runs.
# Guard: refuses when bot commits since the last install touched bundle inputs; review them, then pass --i-reviewed.
# It does not edit the crontab.
set -euo pipefail
cd "$(dirname "$0")/.."
BUN="${BUN:-$HOME/tools/bun/node_modules/.bin/bun}"
DEST="${CHANGE_WATCH_DIR:-$HOME/.local/share/change-watch}"
STATE="${CHANGE_WATCH_STATE:-$HOME/.local/state/change-watch}"

mkdir -p "$DEST" "$STATE"
STAMP="$DEST/installed-from"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
REVIEWED=0; [ "${1:-}" = "--i-reviewed" ] && REVIEWED=1

# the demo spots import photos the watcher never uses; load them as text so the bundle is a single file
"$BUN" build watcher/watch.ts --target=bun --loader .jpg:text --outfile "$STAGE/watch.js" --metafile="$STAGE/watch.meta.json" >/dev/null
"$BUN" build watcher/chat-cli.ts --target=bun --outfile "$STAGE/chat-cli.js" --metafile="$STAGE/chat.meta.json" >/dev/null

# Guard: the bundle is built from this checkout, and the change bot (bot@snepling.local) pushes commits to it.
# If such a commit since the last install touched a file that goes into the bundle, make the owner look first.
if [ -f "$STAMP" ] && [ "$REVIEWED" = 0 ]; then
  FROM="$(cat "$STAMP")"
  if git cat-file -e "$FROM^{commit}" 2>/dev/null; then
    "$BUN" -e '
      const fs = require("fs");
      const files = new Set(["package.json", "bun.lock"]);
      for (const f of process.argv.slice(1)) for (const k of Object.keys(JSON.parse(fs.readFileSync(f, "utf8")).inputs)) if (!k.includes("node_modules/")) files.add(k);
      console.log([...files].join("\n"));
    ' "$STAGE/watch.meta.json" "$STAGE/chat.meta.json" > "$STAGE/inputs.txt"
    BOT="$(git log --author='bot@snepling.local' --format='%h %an %s' "$FROM..HEAD" -- $(cat "$STAGE/inputs.txt") || true)"
    if [ -n "$BOT" ]; then
      echo "Refusing to install: commits by bot@snepling.local since the last install touch files that go into the bundle:" >&2
      echo "$BOT" >&2
      echo "Review these changes, then re-run with --i-reviewed." >&2
      exit 1
    fi
  else
    echo "Refusing to install: last installed commit $FROM is not in this checkout. Review the history, then re-run with --i-reviewed." >&2
    exit 1
  fi
fi
cp "$STAGE/watch.js" "$STAGE/chat-cli.js" "$DEST/"
for f in agent-settings.json srt-settings.json agent-prompt.md; do cp "watcher/$f" "$DEST/$f"; done
"$BUN" "$DEST/watch.js" --selftest
git rev-parse HEAD > "$STAMP"

echo
echo "Installed into $DEST. Cron line (add with crontab -e if it is not there yet):"
echo "*/5 * * * * PATH=$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin $BUN $DEST/watch.js >> $STATE/cron.log 2>&1"
