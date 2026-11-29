## Sandbox

Verified 2026-11-29 on Ubuntu 24.04, Claude Code 2.1.332. Needs `bubblewrap`, `socat`, `ripgrep` (apt), `@anthropic-ai/sandbox-runtime@0.0.83`
(`sudo npm i -g`, gives the `srt` command and the seccomp filter that blocks Unix sockets) and an AppArmor profile
`/etc/apparmor.d/bwrap` allowing `userns` for `/usr/bin/bwrap` only (Ubuntu 24.04 blocks it otherwise).

What actually blocks `git push` and `aws`: the sandbox's network namespace (only api.anthropic.com, no IMDS, no Unix sockets) and the
unreadable `~/.ssh` / `~/.aws`. The `Bash(git push *)`, `Bash(aws *)` etc. deny rules are only belt and braces.

Agent launch (watcher), in `~/work/snepling-agent`:
```sh
env -u AWS_PROFILE claude -p --model sonnet --setting-sources "" --strict-mcp-config --tools Bash,Read,Edit,Write \
  --settings ~/work/snepling/watcher/agent-settings.json --max-turns N "<prompt>" < /dev/null
```
- `--setting-sources ""` + `--strict-mcp-config`: no user/project settings, no user plugins, no MCP servers (verified: init event lists no mcp servers,
  only builtin plugins, no hook events; without the flags the same agent loads playwright, context7, Gmail, Docs MCP and 4 user plugins).
  `disableAllHooks` and the `mcp__*` deny are extra.
- `--tools Bash,Read,Edit,Write`: removes Task, Workflow, Cron*, RemoteTrigger, SendMessage etc. (verified).
- Headless runs need each command as a separate Bash call: compound `a; b; c` commands are denied (no one to approve them).

Settings (`agent-settings.json`):
- `permissions.defaultMode: "dontAsk"`: anything not allowed is refused; Bash is still auto-allowed through `autoAllowBashIfSandboxed`.
- Edit/Write allowed only in clone `src/**`, `public/**` and the run dir; denied: `~/work/snepling/**`, `~/.claude/**`, clone `infra/`, `.git/`, `watcher/`.
- Sandbox: writes only in the clone and run dir, with `.git/` and `infra/` read-only (a planted git hook or infra file cannot survive into
  the watcher's unsandboxed steps). `denyRead: ["~/"]` with `allowRead` for the clone, `~/work/snepling/watcher`, run dir, `~/tools/bun`, `~/.bun`, `~/.npm`, `~/.cache`.
- File-tool reads: no broad `Read(~/**)` deny, because deny beats allow and would block the clone. `dontAsk` refuses all reads not allowed,
  plus explicit denies for `~/.aws`, `~/.ssh`, `~/.claude*`, `~/.config`.
- The sandbox leaves empty stub files (`.bashrc`, `.gitconfig`, `.mcp.json`, `.claude/` ...) visible to `git status` inside the clone while it runs;
  they are not on disk afterwards. Do not treat them as agent output; Task 7 diffs against origin/main.

Verified with the agent (headless): `~/` write refused; `~/work/kehilot` not visible; `.git/` and `infra/` writes refused (Bash and Write tool); Write/Edit
work in `src/` and in the run dir; Write refused for `~/x` and `~/work/snepling/...`; Read refused for `~/.aws` and `~/work/kehilot`, allowed in the clone;
curl to example.com 403; IMDS unreachable; `bun test` 54 pass; `git status` and `git diff` work. Not verifiable through the agent: Unix-socket
escapes (the model refuses to run them); they were verified with srt, which uses the same engine (below).

Checks without claude: `srt -s ~/work/snepling/watcher/srt-settings.json -c '<cmd>'` (config: same filesystem rules, no network).
```sh
cd ~/work/snepling-agent
PATH=~/tools/bun/node_modules/.bin:$PATH srt -s ~/work/snepling/watcher/srt-settings.json -c 'bun test && npx tsc --noEmit && bun run build'
```
Verified under srt: tsc, bun test (54 pass), build pass; `.git/x`, `infra/x`, `~/x` writes refused; `~/.ssh`, `~/work/snepling` hidden;
`systemd-run --user --wait touch ~/escape-probe` and `busctl --user list` fail ("Operation not permitted", with XDG_RUNTIME_DIR and the bus address
set; the same command works outside), a raw `connect()` to `/run/user/1000/bus` gets EPERM, `escape-probe` does not exist; IMDS
(169.254.169.254) unreachable. `bun run lint` has 936 existing errors (same outside the sandbox). The `ripgrep` key points at `/usr/bin/rg`.
