// Shipping a change: carry the agent's diff into a clean deploy checkout, re-check it in the sandbox, then push + terraform + S3.
// Everything runs through an injectable `exec` so tests never touch git, srt, terraform or AWS.
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type ExecOpts = { cwd?: string; env?: Record<string, string | undefined>; timeoutMs?: number; input?: string };
export type ExecResult = { code: number; stdout: string; stderr: string };
export type Exec = (argv: string[], o?: ExecOpts) => Promise<ExecResult>;

export type Paths = {
  state: string;
  run: string;
  clone: string;
  deploy: string;
  lock: string;
  bun: string;
  srtConfig: string;
  agentSettings: string;
  chatCli: string;
  repoUrl: string;
};

/** Where `watcher/install.sh` puts the pinned bundle and config. Everything the watcher runs or reads at runtime lives here, never in the owner checkout. */
export const PINNED_DIR = join(homedir(), ".local/share/change-watch");

export function defaultPaths(pinned: string = PINNED_DIR): Paths {
  const home = homedir();
  const state = join(home, ".local/state/change-watch");
  return {
    state,
    run: join(state, "run"),
    clone: join(home, "work/snepling-agent"),
    deploy: join(home, "work/snepling-deploy"),
    lock: join(state, "deploy.lock"),
    bun: join(home, "tools/bun/node_modules/.bin/bun"),
    srtConfig: join(pinned, "srt-settings.json"),
    agentSettings: join(pinned, "agent-settings.json"),
    chatCli: join(pinned, "chat-cli.js"),
    repoUrl: "git@github-snepling:AGilai/snepling.git",
  };
}

export const BOT = { name: "Snepling change bot", email: "bot@snepling.local" };
export const AWS_ENV = { AWS_PROFILE: "snepling", AWS_REGION: "il-central-1" };

export class ShipError extends Error {
  constructor(message: string, public afterPush = false, public sha?: string) { super(message); }
}

// ---- rules ----

/** Paths the agent may change: under src/ or public/, no odd segments, no git metadata. */
export function allowedPath(p: string): boolean {
  if (typeof p !== "string" || !p || p.includes("\0") || p.includes("\\") || p.startsWith("/")) return false;
  const seg = p.split("/");
  if (seg.length < 2 || (seg[0] !== "src" && seg[0] !== "public")) return false;
  return seg.every((s) => s !== "" && s !== "." && s !== ".." && !s.startsWith(".git") && s !== "node_modules");
}

export const LAMBDA_ADDRESS = "aws_lambda_function.web";
const LAMBDA_OK = new Set(["source_code_hash", "code_sha256", "filename", "last_modified", "source_code_size", "version", "qualified_arn", "qualified_invoke_arn"]);
/** True when a value (terraform's nested after_unknown placeholders) contains a `true` leaf. */
const hasTrue = (v: unknown): boolean => v === true || (Array.isArray(v) ? v.some(hasTrue) : !!v && typeof v === "object" && Object.values(v as object).some(hasTrue));

/** From `terraform show -json <plan>`: true only when nothing changes except the code of the web Lambda (aws_lambda_function.web). */
export function planOnlyLambdaCode(planJson: string): boolean {
  let plan: any;
  try { plan = JSON.parse(planJson); } catch { return false; }
  const rcs = plan?.resource_changes;
  if (!Array.isArray(rcs)) return false;
  for (const rc of rcs) {
    const actions: unknown = rc?.change?.actions;
    if (!Array.isArray(actions)) return false;
    if (actions.every((a) => a === "no-op" || a === "read")) continue;
    if (rc.address !== LAMBDA_ADDRESS || rc.type !== "aws_lambda_function" || actions.length !== 1 || actions[0] !== "update") return false;
    const { before, after, after_unknown } = rc.change;
    if (!before || !after) return false;
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k]) && !LAMBDA_OK.has(k)) return false;
    }
    for (const [k, v] of Object.entries(after_unknown ?? {})) if (hasTrue(v) && !LAMBDA_OK.has(k)) return false;
  }
  return true;
}

// ---- helpers ----

export type Fsx = { lstat: (p: string) => { isFile(): boolean; isDirectory(): boolean; nlink: number } | undefined; readdir: (p: string) => string[] };
const realFsx: Fsx = { lstat: (p) => lstatSync(p, { throwIfNoEntry: false }), readdir: (p) => readdirSync(p) };
export type ShipDeps = { exec: Exec; paths: Paths; now?: () => Date; fsx?: Fsx };

/** First regular file under `root` with more than one hard link (an install that shares inodes with a global cache), else null. */
export function findHardlink(root: string, fsx: Fsx = realFsx): string | null {
  const st = fsx.lstat(root);
  if (!st) return null;
  if (st.isFile()) return st.nlink > 1 ? root : null;
  if (!st.isDirectory()) return null;
  for (const n of fsx.readdir(root)) { const r = findHardlink(join(root, n), fsx); if (r) return r; }
  return null;
}
/** First entry under `root` that is neither a regular file nor a directory (symlink, socket, ...), else null. */
export function findNonRegular(root: string, fsx: Fsx = realFsx): string | null {
  const st = fsx.lstat(root);
  if (!st) return null;
  if (st.isDirectory()) {
    for (const n of fsx.readdir(root)) { const r = findNonRegular(join(root, n), fsx); if (r) return r; }
    return null;
  }
  return st.isFile() ? null : root;
}

/** `bun install` with copied files (never hardlinks into the shared bun cache), then proves no node_modules file is shared. */
export const INSTALL_ARGS = ["install", "--frozen-lockfile", "--backend=copyfile"];
export function assertNoHardlinks(d: ShipDeps, dir: string): void {
  const bad = findHardlink(join(dir, "node_modules"), d.fsx);
  if (bad) throw new ShipError(`node_modules shares a file with another place (hardlink): ${bad}`);
}

export function toolEnv(d: ShipDeps, extra: Record<string, string> = {}): Record<string, string | undefined> {
  const home = homedir();
  const path = [dirname(d.paths.bun), join(home, ".local/bin"), "/usr/local/bin", "/usr/bin", "/bin"].join(":");
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("AWS_")) env[k] = v; // sandboxed checks never see AWS vars
  return { ...env, PATH: path, ...extra };
}

async function must(d: ShipDeps, argv: string[], o: ExecOpts, what: string): Promise<ExecResult> {
  const r = await d.exec(argv, { env: toolEnv(d), ...o });
  if (r.code !== 0) throw new ShipError(`${what} failed (exit ${r.code}): ${(r.stderr || r.stdout).trim().slice(-600)}`);
  return r;
}

const split0 = (s: string) => s.split("\0").filter(Boolean);

/** `git fetch && reset --hard origin/main && clean -ffdx`; clones first when the directory does not exist. */
export async function resetCheckout(d: ShipDeps, dir: string): Promise<void> {
  if (!existsSync(join(dir, ".git"))) {
    mkdirSync(dirname(dir), { recursive: true });
    await must(d, ["git", "clone", d.paths.repoUrl, dir], {}, "git clone");
  }
  await must(d, ["git", "fetch", "origin"], { cwd: dir }, "git fetch");
  await must(d, ["git", "reset", "--hard", "origin/main"], { cwd: dir }, "git reset");
  await must(d, ["git", "clean", "-ffdx"], { cwd: dir }, "git clean");
}

/** Run a shell command inside the sandbox runtime (no network, writes only to the clone, deploy checkout and run dir). */
export async function srt(d: ShipDeps, cmd: string, cwd: string, timeoutMs = 10 * 60_000): Promise<ExecResult> {
  return d.exec(["srt", "-s", d.paths.srtConfig, "-c", cmd], { cwd, env: toolEnv(d), timeoutMs });
}

export async function srtMust(d: ShipDeps, cmd: string, cwd: string, what: string): Promise<void> {
  const r = await srt(d, cmd, cwd);
  if (r.code !== 0) throw new ShipError(`${what} failed (exit ${r.code}): ${(r.stderr + r.stdout).trim().slice(-800)}`);
}

export type Changed = { tracked: string[]; untracked: string[]; all: string[] };

/** Files changed against `base` (origin/main for the clone, HEAD for the deploy checkout): tracked diff + untracked non-ignored. */
export async function changedFiles(d: ShipDeps, dir: string, base: string): Promise<Changed> {
  const t = await must(d, ["git", "diff", "--name-only", "-z", "--no-renames", base], { cwd: dir }, "git diff");
  const u = await must(d, ["git", "ls-files", "-z", "--others", "--exclude-standard"], { cwd: dir }, "git ls-files");
  const tracked = split0(t.stdout);
  const untracked = split0(u.stdout).filter((f) => !tracked.includes(f));
  return { tracked, untracked, all: [...tracked, ...untracked] };
}

export function checkAllowed(files: string[]): void {
  const bad = files.filter((f) => !allowedPath(f));
  if (bad.length) throw new ShipError(`שינוי בקבצים לא מותרים: ${bad.slice(0, 5).join(", ")}`);
}

/** Carries the clone's changes into the (reset) deploy checkout: tracked diff as a patch on stdin, untracked files copied. */
export async function carryChanges(d: ShipDeps, ch: Changed): Promise<void> {
  const { clone, deploy } = d.paths;
  for (const f of ch.untracked) {
    const st = lstatSync(join(clone, f), { throwIfNoEntry: false });
    if (!st || !st.isFile()) throw new ShipError(`קובץ לא רגיל: ${f}`);
  }
  if (ch.tracked.length) {
    const p = await must(d, ["git", "--literal-pathspecs", "diff", "--binary", "--no-renames", "--no-ext-diff", "--no-textconv", "origin/main", "--", ...ch.tracked], { cwd: clone }, "git diff");
    if (/^(new file mode|new mode|old mode|deleted file mode) 120000/m.test(p.stdout) || /^(new|old) mode 160000/m.test(p.stdout)) throw new ShipError("symlink in change");
    await must(d, ["git", "apply", "--whitespace=nowarn", "-"], { cwd: deploy, input: p.stdout }, "git apply");
  }
  for (const f of ch.untracked) {
    const to = join(deploy, f);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(join(clone, f), to);
  }
}

/** Fresh trusted install in the deploy checkout, then typecheck, tests, build — all inside the sandbox. */
export async function prepareDeploy(d: ShipDeps): Promise<void> {
  await resetCheckout(d, d.paths.deploy);
  await must(d, [d.paths.bun, ...INSTALL_ARGS], { cwd: d.paths.deploy, timeoutMs: 10 * 60_000 }, "bun install");
  assertNoHardlinks(d, d.paths.deploy);
}

export async function runChecks(d: ShipDeps, onStep?: (s: "test") => Promise<void>): Promise<void> {
  await onStep?.("test");
  const cwd = d.paths.deploy;
  await srtMust(d, "bun test", cwd, "bun test");
  await srtMust(d, "npx tsc --noEmit", cwd, "tsc");
  await srtMust(d, "bun run build", cwd, "build");
}

const israelDate = (n: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" }).format(n);
const oneLine = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

export const CHANGELOG = "docs/agent-changes.md";

/** `git revert --no-commit` in the (reset) deploy checkout; a conflict aborts and throws. The change log is kept as it was. */
export async function revertInDeploy(d: ShipDeps, sha: string): Promise<void> {
  if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new ShipError("bad commit id");
  const env = toolEnv(d);
  let r = await d.exec(["git", "revert", "--no-edit", "--no-commit", sha], { cwd: d.paths.deploy, env });
  if (r.code !== 0) {
    // The change log is append-only and every change touches its tail, so reverting an older change conflicts there. Keep it as it was.
    const un = await d.exec(["git", "diff", "--name-only", "--diff-filter=U"], { cwd: d.paths.deploy, env });
    const conflicted = un.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
    if (un.code === 0 && conflicted.length === 1 && conflicted[0] === CHANGELOG) {
      const co = await d.exec(["git", "checkout", "HEAD", "--", CHANGELOG], { cwd: d.paths.deploy, env });
      if (co.code === 0) r = { code: 0, stdout: "", stderr: "" };
    }
  }
  if (r.code !== 0) {
    await d.exec(["git", "revert", "--abort"], { cwd: d.paths.deploy, env: toolEnv(d) });
    await d.exec(["git", "reset", "--hard", "origin/main"], { cwd: d.paths.deploy, env: toolEnv(d) });
    throw new ShipError(`git revert failed (conflict): ${(r.stderr || r.stdout).trim().slice(-400)}`);
  }
  await d.exec(["git", "checkout", "HEAD", "--", CHANGELOG], { cwd: d.paths.deploy, env: toolEnv(d) }); // ignore: absent is fine
}

/**
 * Commit (as the bot), push, then terraform (plan must be Lambda-code only) and the S3 sync.
 * `files` = the paths the commit may contain; the checkout is re-checked first because the sandboxed build could have touched it.
 * Errors after the push say so: the site and git then differ.
 */
export async function deployCommit(
  d: ShipDeps,
  o: { summary: string; requestId: string; requestText: string; onStep?: (s: "deploy") => Promise<void> },
): Promise<{ sha: string }> {
  const dir = d.paths.deploy;
  const cur = await changedFiles(d, dir, "HEAD");
  const staged = split0((await must(d, ["git", "diff", "--name-only", "-z", "--no-renames", "--cached", "HEAD"], { cwd: dir }, "git diff")).stdout);
  const files = [...new Set([...cur.all, ...staged])];
  checkAllowed(files);
  if (!files.length) throw new ShipError("אין שינוי בקוד לפרוס");

  // Nothing the sandboxed build left behind may reach S3 as a link to a host file.
  const odd = findNonRegular(join(dir, ".output"), d.fsx);
  if (odd) throw new ShipError(`.output contains a non-regular file: ${odd}`);

  await o.onStep?.("deploy");
  // Plan first: only after it is known to be Lambda-code-only do we commit and push.
  const env = toolEnv(d, AWS_ENV);
  const tf = (args: string[], timeoutMs = 15 * 60_000) => must(d, ["terraform", "-chdir=infra", ...args], { cwd: dir, env, timeoutMs }, `terraform ${args[0]}`);
  await tf(["init", "-input=false"]);
  const planFile = join(dir, "infra", "change.tfplan");
  await tf(["plan", "-input=false", `-out=${planFile}`]);
  const shown = await tf(["show", "-json", planFile]);
  if (!planOnlyLambdaCode(shown.stdout)) throw new ShipError("terraform plan changes more than the Lambda code");

  const day = israelDate((d.now ?? (() => new Date()))());
  const logPath = join(dir, CHANGELOG);
  mkdirSync(dirname(logPath), { recursive: true });
  if (!existsSync(logPath)) writeFileSync(logPath, "# Agent changes\n\nOne line per change shipped by the change chat.\n\n");
  appendFileSync(logPath, `- ${day} | ${o.requestId} | ${oneLine(o.requestText, 80)} | ${oneLine(o.summary, 120)}\n`);

  await must(d, ["git", "add", "-A", "--", ...files, CHANGELOG], { cwd: dir }, "git add");
  await must(d, ["git", "-c", `user.name=${BOT.name}`, "-c", `user.email=${BOT.email}`, "commit", "--no-verify", "-m", `Change chat: ${oneLine(o.summary, 100)} (${o.requestId})`], { cwd: dir }, "git commit");
  const sha = (await must(d, ["git", "rev-parse", "HEAD"], { cwd: dir }, "git rev-parse")).stdout.trim();

  const push = await d.exec(["git", "push", "origin", "HEAD:main"], { cwd: dir, env: toolEnv(d), timeoutMs: 120_000 });
  let pushedAnyway = false;
  if (push.code !== 0) {
    // A timeout or dropped connection may still have landed: if origin/main is already our commit, the push is done.
    const remote = await d.exec(["git", "ls-remote", "origin", "refs/heads/main"], { cwd: dir, env: toolEnv(d), timeoutMs: 60_000 });
    pushedAnyway = remote.code === 0 && remote.stdout.split("\n").some((l) => {
      const [h, ref] = l.trim().split(/\s+/);
      return ref === "refs/heads/main" && h === sha;
    });
    if (!pushedAnyway) throw new ShipError(`הדחיפה ל-git נדחתה, נסה שוב (push rejected, try again): ${(push.stderr || push.stdout).trim().slice(-300)}`);
  }

  try {
    // Assets first (no --delete: old hashed files stay for open tabs), so the new Lambda never references an asset that is not uploaded yet.
    const bucket = (await tf(["output", "-raw", "web_bucket"])).stdout.trim();
    await must(d, ["aws", "s3", "sync", ".output/public", `s3://${bucket}`, "--no-follow-symlinks", "--cache-control", "public,max-age=31536000,immutable", "--only-show-errors"], { cwd: dir, env, timeoutMs: 15 * 60_000 }, "s3 sync");
    await tf(["apply", "-input=false", planFile]);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ShipError(`הקוד כבר נדחף ל-git (commit ${sha.slice(0, 8)}) אבל הפריסה נכשלה: ${msg}. האתר וה-git לא מסונכרנים.`, true, sha);
  }
  return { sha };
}

/** Used on failure: put both checkouts back on origin/main (errors ignored, this is cleanup). */
export async function resetBoth(d: ShipDeps): Promise<void> {
  for (const dir of [d.paths.deploy, d.paths.clone]) {
    if (!existsSync(join(dir, ".git"))) continue;
    try { await resetCheckout(d, dir); } catch {}
  }
}

export function rmrf(p: string) { rmSync(p, { recursive: true, force: true }); }
export function readText(p: string): string | null { try { return readFileSync(p, "utf8"); } catch { return null; } }
