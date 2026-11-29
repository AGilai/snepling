## Install and update (pinned bundle)
Cron never runs code from the owner checkout: the agent may change `src/`, and the watcher imports `src/server/*`, `src/lib/*`, `src/data/*`, so after a `git pull`
agent-made code would otherwise run unsandboxed with AWS and SSH access. Instead `watcher/install.sh` builds a bundle into `~/.local/share/change-watch/`
(`watch.js`, `chat-cli.js`, plus copies of `agent-settings.json`, `srt-settings.json`, `agent-prompt.md`). All runtime paths come from there.
- First install and after every deliberate change to `watcher/` (and to what it imports), reviewed by the owner: `watcher/install.sh`, then check the printed crontab line is installed (`crontab -e`; the script never edits it):
  `*/5 * * * * PATH=/home/ubuntu/.local/bin:/usr/local/bin:/usr/bin:/bin /home/ubuntu/tools/bun/node_modules/.bin/bun /home/ubuntu/.local/share/change-watch/watch.js >> /home/ubuntu/.local/state/change-watch/cron.log 2>&1`
- Idempotent. It ends with `watch.js --selftest` (loads all modules, constructs the DynamoDB client, prints OK, no network). `watch.js` refuses to start (log line + exit 1) when it is not the pinned file.
- Review guard: after a successful install the script writes the HEAD sha to `~/.local/share/change-watch/installed-from`. On the next run it lists the bundle inputs (from `bun build --metafile`, repo files only, plus `package.json`/`bun.lock`) and refuses if any commit by `bot@snepling.local` in `<installed-from>..HEAD` touched them, printing those commits. Review them, then `watcher/install.sh --i-reviewed`. The first install (no stamp) just proceeds; a stamp not in the checkout also refuses.
- The agent's chat command is `bun ~/.local/share/change-watch/chat-cli.js ...`; the agent never needs `~/work/snepling`.

## Operating notes
- Pull before `infra/deploy.sh`: the change chat pushes to origin/main. The script fetches and refuses ("behind origin/main: pull first") when HEAD does not contain origin/main.
- Dependency changes (package.json / lockfile) need a warm `~/.bun` cache: the sandboxed install has no network. After adding a dependency, run `bun install` in the owner checkout, then the watcher's installs work offline.
- Partial failure (code pushed, deploy failed): the request is `failed` with the pushed `commit` stored and the card says part of the change may be live. Recover by hand from the owner checkout:
  `git pull`, then `infra/deploy.sh` (it syncs assets, then applies terraform). To take the change back instead: `git revert <commit>`, push, `infra/deploy.sh`.
- Disk: the watcher keeps two full checkouts with their own `node_modules` (`~/work/snepling-agent`, `~/work/snepling-deploy`, about 0.5-1 GB each, copyfile installs) plus the 1.3 MB bundle. The machine has 29 GB: check `df -h` if it gets tight.
- Ship order: push, then S3 sync (no `--delete`), then terraform apply, so the new Lambda never points at assets that are not uploaded yet.

## Sandbox

Verified 2026-11-29 on Ubuntu 24.04, Claude Code 2.1.332. Needs `bubblewrap`, `socat`, `ripgrep` (apt), `@anthropic-ai/sandbox-runtime@0.0.83`
(`sudo npm i -g`, gives the `srt` command and the seccomp filter that blocks Unix sockets) and an AppArmor profile
`/etc/apparmor.d/bwrap` allowing `userns` for `/usr/bin/bwrap` only (Ubuntu 24.04 blocks it otherwise).

What actually blocks `git push` and `aws`: the sandbox's network namespace (only api.anthropic.com, no IMDS, no Unix sockets) and the
unreadable `~/.ssh` / `~/.aws`. The `Bash(git push *)`, `Bash(aws *)` etc. deny rules are only belt and braces.

Agent launch (watcher), in `~/work/snepling-agent`:
```sh
env -u AWS_PROFILE TMPDIR=~/.local/state/change-watch/run/tmp CLAUDE_CODE_TMPDIR=~/.local/state/change-watch/run/tmp claude -p --model sonnet --setting-sources "" --strict-mcp-config --tools Bash,Read,Edit,Write \
  --settings ~/.local/share/change-watch/agent-settings.json --max-turns N "<prompt>" < /dev/null
```
- `--setting-sources ""` + `--strict-mcp-config`: no user/project settings, no user plugins, no MCP servers (verified: init event lists no mcp servers,
  only builtin plugins, no hook events; without the flags the same agent loads playwright, context7, Gmail, Docs MCP and 4 user plugins).
  `disableAllHooks` and the `mcp__*` deny are extra.
- `--tools Bash,Read,Edit,Write`: removes Task, Workflow, Cron*, RemoteTrigger, SendMessage etc. (verified).
- Headless runs need each command as a separate Bash call: compound `a; b; c` commands are denied (no one to approve them).

Settings (`agent-settings.json`):
- `permissions.defaultMode: "dontAsk"`: anything not allowed is refused; Bash is still auto-allowed through `autoAllowBashIfSandboxed`.
- Edit/Write allowed only in clone `src/**`, `public/**` and the run dir; denied: `~/work/snepling/**`, `~/.claude/**`, clone `infra/`, `.git/`, `watcher/`.
- Sandbox: writes only in the clone and run dir, with `.git/` and `infra/` read-only. This does NOT make the clone trustworthy: git-ignored
  paths in the clone (`node_modules/`, `.output/`, `.env*`, `.vite-temp` ...) are agent-writable, so the watcher must never run install, build or
  deploy from the clone. Task 7 deploys from a separate, clean checkout of the pushed commit.
  `denyRead: ["~/", "/tmp"]` with `allowRead` for the clone, `~/.local/share/change-watch` (pinned dir), run dir, `~/tools/bun`, `~/.bun`, `~/.npm`
  (nothing under `~/.cache` is needed by bun, tsc, vite or build).
- Private temp dir: launch with `TMPDIR=~/.local/state/change-watch/run/tmp CLAUDE_CODE_TMPDIR=<same>` (create it first). /tmp is unreadable, and the
  sandboxed shell then sees a private `/tmp` containing only `claude`; `$TMPDIR` is `<run>/tmp/claude-1000`. Under srt, `TMPDIR` is `/tmp/claude` (private, srt's own).
- File-tool reads: no broad `Read(~/**)` deny, because deny beats allow and would block the clone. `dontAsk` refuses all reads not allowed,
  plus explicit denies for `~/.aws`, `~/.ssh`, `~/.claude*`, `~/.config`.
- The sandbox leaves empty stub files (`.bashrc`, `.gitconfig`, `.mcp.json`, `.claude/` ...) visible to `git status` inside the clone while it runs;
  they are not on disk afterwards. Do not treat them as agent output; Task 7 diffs against origin/main.

Verified with the agent (headless): `~/` write refused; `~/work/kehilot` not visible; `.git/` and `infra/` writes refused (Bash and Write tool); Write/Edit
work in `src/` and in the run dir; Write refused for `~/x` and `~/work/snepling/...`; Read refused for `~/.aws` and `~/work/kehilot`, allowed in the clone;
curl to example.com 403; IMDS unreachable; `bun test` 54 pass; `git status` and `git diff` work. Unix sockets: `python3 -c "import socket; socket.socket(socket.AF_UNIX)"` in the agent gives `PermissionError: [Errno 1] Operation not permitted`,
and with `SRT_DEBUG=1` stderr shows `Wrapped command with bwrap (network, filesystem, seccomp(unix-block) restrictions)` and no "unix socket blocking disabled" warning
(the line goes to stderr, not `--debug-file`). Escape probes (systemd-run, busctl) were verified with srt (below).

Checks without claude: `srt -s ~/.local/share/change-watch/srt-settings.json -c '<cmd>'` (config: same filesystem rules, no network).
```sh
cd ~/work/snepling-agent
PATH=~/tools/bun/node_modules/.bin:$PATH srt -s ~/.local/share/change-watch/srt-settings.json -c 'bun test && npx tsc --noEmit && bun run build'
```
Verified under srt: tsc, bun test (54 pass), build pass; `.git/x`, `infra/x`, `~/x` writes refused; `~/.ssh`, `~/work/snepling` hidden;
`systemd-run --user --wait touch ~/escape-probe` and `busctl --user list` fail ("Operation not permitted", with XDG_RUNTIME_DIR and the bus address
set; the same command works outside), a raw `connect()` to `/run/user/1000/bus` gets EPERM, `escape-probe` does not exist; IMDS
(169.254.169.254) unreachable. `bun run lint` has 936 existing errors (same outside the sandbox). The `ripgrep` key points at `/usr/bin/rg`.

## Run and ship (Task 7)
`run-request.ts` (runner) and `ship.ts` (carry, check, deploy). Workspaces: agent clone `~/work/snepling-agent` (untrusted, only used inside the sandbox),
deploy checkout `~/work/snepling-deploy` (reset to origin/main and freshly installed before each use; `srt-settings.json` lets the sandbox write it but not its `.git` or `infra/`),
run dir `~/.local/state/change-watch/run/` (spool, `data-changes.json`, `content/`, `tmp/`; wiped per run). The agent's diff against origin/main is carried into the
deploy checkout as a patch, re-checked (`bun test`, `npx tsc --noEmit`, `bun run build`) inside srt, committed as the bot, pushed, then terraform (plan must be Lambda code only) and S3 sync run
from `ship.ts` (not `infra/deploy.sh`). Undo = `git revert --no-commit` + the same checks/deploy, no agent.

Fix round 1: installs use `--backend=copyfile` and fail if any node_modules file has nlink > 1 (no inodes shared with the bun cache); `.output` is refused if it holds a
symlink or other non-regular file; the plan check (address `aws_lambda_function.web`, Lambda code only) runs BEFORE commit/push, apply and S3 sync (`--no-follow-symlinks`) after.
Known, left as is: terraform may rewrite `infra/.terraform.lock.hcl` locally on init (not committed; commits only contain allowed paths).
