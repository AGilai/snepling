
## Sandbox

Verified 2026-11-29 on Ubuntu 24.04, Claude Code 2.1.332. Needs `bubblewrap` + `socat` (apt) and an AppArmor profile
`/etc/apparmor.d/bwrap` allowing `userns` for `/usr/bin/bwrap` only (Ubuntu 24.04 blocks it otherwise).

Agent: `claude -p --model sonnet --settings watcher/agent-settings.json` run in `~/work/snepling-agent`. Verified:
- write to `~/` refused (read-only file system); write in the clone works
- `~/.aws` unreadable (denyRead); `curl https://example.com` gets 403 from the sandbox proxy (only api.anthropic.com allowed)
- `bun test` runs
- Headless runs need each command as a separate Bash call: compound `a; b; c` commands are denied (no one to approve them).
- `Read` tool is not sandboxed: that is what the `Read(...)` deny rules are for. WebFetch/WebSearch are denied by permissions.

Checks without claude (Anthropic's `srt`, same bubblewrap engine): config `watcher/srt-settings.json`.
```sh
npm i @anthropic-ai/sandbox-runtime   # in a scratch dir, e.g. ~/.local/state/change-watch/srt
cd ~/work/snepling-agent
PATH=~/tools/bun/node_modules/.bin:$PATH srt -s ~/work/snepling/watcher/srt-settings.json -c 'bun test && npx tsc --noEmit && bun run build'
```
No network at all, writes only in the clone, run dir and /tmp, same denyRead. Verified: tsc, bun test (54 pass) and build run inside it
(~22 s); home write, `~/.aws` read and network are refused. `bun run lint` fails with 936 existing errors (same outside the sandbox).
srt needs ripgrep: not installed, so the config points `ripgrep` at the claude binary as multicall (`argv0: rg`); that path
contains the version (2.1.332) and must be updated after a Claude Code upgrade, or `apt install ripgrep` and drop the key.
