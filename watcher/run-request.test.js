import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryDb } from "../src/server/db.ts";
import { postUserMessage, requestUndo, updateRequest } from "../src/server/change-chat.ts";
import { allowedPath, planOnlyLambdaCode, sessionFor, makeRunner, agentEnv, claudeArgv, FAILED_CARD, FAILED_CARD_PARTIAL } from "./run-request.ts";
import { findHardlink } from "./ship.ts";
import { execFileSync } from "node:child_process";
import { readSpool } from "./spool.ts";
import { symlinkSync, writeFileSync as wf } from "node:fs";

const now = new Date("2026-12-07T12:00:00+02:00");

describe("allowedPath", () => {
  test("accepts src/ and public/", () => {
    expect(allowedPath("src/routes/x.tsx")).toBe(true);
    expect(allowedPath("public/a.png")).toBe(true);
  });
  test("rejects everything else", () => {
    for (const p of ["infra/main.tf", "watcher/watch.ts", "package.json", "../x", "src/../infra/a", "/src/a", "src//a", "src/.git/x", "src/.gitattributes", "src", "src/", "docs/x.md", "src/a\\b"])
      expect(allowedPath(p)).toBe(false);
  });
});

const plan = (rcs) => JSON.stringify({ format_version: "1.2", resource_changes: rcs });
// Shape of a real `terraform show -json`: address + nested per-element after_unknown placeholders.
const lambdaUpdate = (before, after, unknown = {}, address = "aws_lambda_function.web") => ({
  address, mode: "managed", type: "aws_lambda_function", name: address.split(".")[1],
  change: { actions: ["update"], before, after, after_unknown: { architectures: [false], environment: [{ variables: {} }], vpc_config: [], ...unknown } },
});
describe("planOnlyLambdaCode", () => {
  const b = { function_name: "w", source_code_hash: "a", code_sha256: "a", filename: "x", last_modified: "1", memory_size: 1024, environment: [{ variables: { A: "1" } }] };
  test("real-shaped lambda code update", () => {
    expect(planOnlyLambdaCode(plan([
      lambdaUpdate(b, { ...b, source_code_hash: "b", code_sha256: "b", last_modified: "2" }, { last_modified: true, version: true, code_sha256: true, source_code_size: true }),
      { address: "aws_s3_bucket.web", type: "aws_s3_bucket", change: { actions: ["no-op"] } },
      { address: "data.archive_file.server", type: "archive_file", change: { actions: ["read"] } },
    ]))).toBe(true);
  });
  test("a nested unknown on a real attribute is a change", () => {
    expect(planOnlyLambdaCode(plan([lambdaUpdate(b, b, { environment: [{ variables: { SECRET: true } }] })]))).toBe(false);
  });
  test("another lambda is rejected even with a code-only change", () => {
    expect(planOnlyLambdaCode(plan([lambdaUpdate(b, { ...b, source_code_hash: "b" }, {}, "aws_lambda_function.other")]))).toBe(false);
  });
  test("lambda config change is not code only", () => {
    expect(planOnlyLambdaCode(plan([lambdaUpdate(b, { ...b, memory_size: 2048 })]))).toBe(false);
  });
  test("added resource, iam, delete", () => {
    expect(planOnlyLambdaCode(plan([{ address: "aws_s3_bucket.x", type: "aws_s3_bucket", change: { actions: ["create"] } }]))).toBe(false);
    expect(planOnlyLambdaCode(plan([{ address: "aws_iam_role_policy.x", type: "aws_iam_role_policy", change: { actions: ["update"], before: {}, after: { policy: "x" } } }]))).toBe(false);
    expect(planOnlyLambdaCode(plan([{ address: "aws_lambda_function.web", type: "aws_lambda_function", change: { actions: ["delete", "create"], before: {}, after: {} } }]))).toBe(false);
  });
  test("garbage", () => {
    expect(planOnlyLambdaCode("nope")).toBe(false);
    expect(planOnlyLambdaCode("{}")).toBe(false);
  });
});

describe("sessionFor", () => {
  test("new uuid first, resume after, per conversation", () => {
    const f = join(mkdtempSync(join(tmpdir(), "sess-")), "sessions.json");
    const a = sessionFor("c1", f, () => "u1");
    expect(a).toEqual({ id: "u1", resume: false });
    expect(sessionFor("c1", f, () => "zzz")).toEqual({ id: "u1", resume: true });
    expect(sessionFor("c2", f, () => "u2")).toEqual({ id: "u2", resume: false });
  });
});

describe("agent launch", () => {
  test("env has no AWS_*, argv matches the sandbox README", () => {
    const paths = { run: "/r", bun: "/b/bun", agentSettings: "/w/agent-settings.json" };
    const env = agentEnv(paths, { AWS_PROFILE: "x", AWS_REGION: "y", AWS_SECRET_ACCESS_KEY: "z", HOME: "/h", SSH_AUTH_SOCK: "/s" });
    expect(Object.keys(env).some((k) => k.startsWith("AWS_"))).toBe(false);
    expect(env.SSH_AUTH_SOCK).toBeUndefined();
    expect(env.CHANGE_SPOOL).toBe("/r/spool.jsonl");
    expect(env.TMPDIR).toBe("/r/tmp");
    expect(env.CLAUDE_CODE_TMPDIR).toBe("/r/tmp");
    const a = claudeArgv(paths, { id: "S", resume: true }, "P");
    expect(a.slice(0, 3)).toEqual(["claude", "-p", "--model"]);
    expect(a).toContain("--strict-mcp-config");
    expect(a[a.indexOf("--setting-sources") + 1]).toBe("");
    expect(a[a.indexOf("--tools") + 1]).toBe("Bash,Read,Edit,Write");
    expect(a[a.indexOf("--settings") + 1]).toBe("/w/agent-settings.json");
    expect(a[a.indexOf("--max-turns") + 1]).toBe("60");
    expect(a.slice(-3)).toEqual(["--resume", "S", "P"]);
  });
});

// ---- runner with fakes ----

const nul = (xs) => xs.map((x) => x + "\0").join("");

function setup(opt = {}) {
  const root = mkdtempSync(join(tmpdir(), "rr-"));
  const paths = {
    state: join(root, "state"), run: join(root, "state/run"), clone: join(root, "clone"), deploy: join(root, "deploy"),
    lock: join(root, "state/deploy.lock"), bun: "/bin/bun", srtConfig: "/w/srt.json", agentSettings: "/w/agent-settings.json",
    chatCli: "/w/chat-cli.ts", repoUrl: "x",
  };
  for (const d of [paths.run, join(paths.clone, ".git"), join(paths.deploy, ".git"), join(paths.clone, "src")]) mkdirSync(d, { recursive: true });
  const watcherDir = join(root, "w");
  mkdirSync(watcherDir);
  writeFileSync(join(watcherDir, "agent-prompt.md"), "PROMPT __BUN__ __CHATCLI__ __RUN__\n");
  const calls = [];
  const cfg = {
    tracked: [], untracked: [], patch: "diff --git a/src/a.ts b/src/a.ts\n", deployChanged: undefined,
    plan: plan([lambdaUpdate({ source_code_hash: "a" }, { source_code_hash: "b" }, { last_modified: true })]),
    fail: (argv) => false, // return {code, stderr} to make a call fail
    ...opt.cfg,
  };
  const exec = async (argv, o = {}) => {
    calls.push({ argv, cwd: o.cwd, input: o.input, env: o.env });
    const line = argv.join(" ");
    const f = cfg.fail(argv, o);
    if (f) return { code: f.code ?? 1, stdout: "", stderr: f.stderr ?? "boom" };
    if (argv[0] === "git" && argv.includes("--name-only") && o.cwd === paths.clone) return { code: 0, stdout: nul(cfg.tracked), stderr: "" };
    if (argv[0] === "git" && argv.includes("--cached")) return { code: 0, stdout: "", stderr: "" };
    if (argv[0] === "git" && argv.includes("--name-only")) return { code: 0, stdout: nul(cfg.deployChanged ?? [...cfg.tracked, ...cfg.untracked]), stderr: "" };
    if (argv[0] === "git" && argv.includes("ls-files")) return { code: 0, stdout: o.cwd === paths.clone ? nul(cfg.untracked) : "", stderr: "" };
    if (argv.includes("--binary")) return { code: 0, stdout: cfg.patch, stderr: "" };
    if (argv[1] === "ls-remote") return { code: 0, stdout: cfg.lsRemote ?? "", stderr: "" };
    if (argv[1] === "rev-parse") return { code: 0, stdout: "abcdef1234567890\n", stderr: "" };
    if (argv[0] === "terraform" && argv.includes("show")) return { code: 0, stdout: cfg.plan, stderr: "" };
    if (argv[0] === "terraform" && argv.includes("output")) return { code: 0, stdout: "bucket-1\n", stderr: "" };
    if (argv[0] === "git" && argv[1] === "show") return { code: 128, stdout: "", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  const agentRuns = [];
  const spawnAgent = (argv, o) => {
    agentRuns.push({ argv, o });
    const out = opt.agent?.({ argv, paths }) ?? {};
    return { pid: 999999, exited: Promise.resolve({ code: out.code ?? 0 }), kill: () => { agentRuns.killed = true; } };
  };
  const runner = makeRunner({ exec, spawnAgent, paths, watcherDir, relayEveryMs: 5, uuid: () => "sess-1" });
  return { root, paths, calls, runner, agentRuns, cfg };
}

async function mkReq(db, text = "שנה את הכותרת") {
  const { request } = await postUserMessage(db, { text, userId: "u1", now });
  await updateRequest(db, request.id, { status: "working", step: "understand", started_at: now.toISOString() });
  return (await db.get("CHANGE", request.id));
}
const ctxFor = (db, paths) => ({ db, now: () => now, log: () => {}, spoolPath: join(paths.run, "spool.jsonl"), heartbeat: async () => {} });
const spoolWrite = (paths, ...ops) => writeFileSync(join(paths.run, "spool.jsonl"), ops.map((o) => JSON.stringify(o)).join("\n") + "\n");
const has = (calls, pred) => calls.some((c) => pred(c.argv.join(" ")));
const messages = async (db) => await db.list("CHAT");
const contact = async (db) => await db.list("MESSAGE");

async function expectFailedCleanly(db, req, s, errorPart) {
  const cur = await db.get("CHANGE", req.id);
  expect(cur.status).toBe("failed");
  if (errorPart) expect(cur.error).toContain(errorPart);
  expect((await messages(db)).some((m) => m.kind === "failed" && m.text === FAILED_CARD)).toBe(true);
  const c = await contact(db);
  expect(c.length).toBe(1);
  expect(c[0].name).toBe("בוט שינויים");
  expect(c[0].email).toBe("bot@snepling.local");
  expect(c[0].message).toContain(req.text);
  // both checkouts were reset to origin/main
  expect(s.calls.filter((c) => c.argv.join(" ") === "git reset --hard origin/main").length).toBeGreaterThanOrEqual(2);
}

describe("runRequest (change)", () => {
  test("no diff and no data: failed 'לא בוצע שינוי', nothing shipped", async () => {
    const s = setup();
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "לא בוצע שינוי");
    expect(has(s.calls, (l) => l.startsWith("git push") || l.startsWith("terraform"))).toBe(false);
    expect(has(s.calls, (l) => l.includes("bun test"))).toBe(false);
  });

  test("agent launch: env, cmdline, prompt, run.pid cleaned", async () => {
    const s = setup();
    const db = memoryDb();
    const req = await mkReq(db, "הוסף כפתור");
    await s.runner(req, ctxFor(db, s.paths));
    expect(s.agentRuns.length).toBe(1);
    const { argv, o } = s.agentRuns[0];
    expect(o.cwd).toBe(s.paths.clone);
    expect(Object.keys(o.env).some((k) => k.startsWith("AWS_"))).toBe(false);
    expect(o.env.CHANGE_SPOOL).toBe(join(s.paths.run, "spool.jsonl"));
    expect(argv).toContain("--session-id");
    const prompt = argv.at(-1);
    expect(prompt).toContain("PROMPT /bin/bun /w/chat-cli.ts " + s.paths.run);
    expect(prompt).toContain("הוסף כפתור");
    expect(existsSync(join(s.paths.state, "run.pid"))).toBe(false);
    for (const t of ["CONTENT", "SPOT", "PRODUCT", "COURSE"]) expect(existsSync(join(s.paths.run, "content", t + ".json"))).toBe(true);
    // the clone install ran in the sandbox
    expect(has(s.calls, (l) => l.startsWith("srt -s /w/srt.json -c /bin/bun install --frozen-lockfile"))).toBe(true);
  });

  test("agent asked a question: waiting_reply, nothing else runs", async () => {
    const s = setup({ agent: ({ paths }) => { spoolWrite(paths, { op: "ask", text: "איזה כפתור?" }); } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("waiting_reply");
    expect((await db.get("CHANGE", req.id)).status).toBe("waiting_reply");
    expect((await messages(db)).some((m) => m.kind === "question")).toBe(true);
    expect(has(s.calls, (l) => l.includes("bun test"))).toBe(false);
    expect((await contact(db)).length).toBe(0);
  });

  test("answered between the question and the agent's exit: stays queued for the continuation, not a failure", async () => {
    const s = setup({ agent: ({ paths }) => { spoolWrite(paths, { op: "ask", text: "איזה כפתור?" }); } });
    const db = memoryDb();
    const realPut = db.put.bind(db);
    db.put = async (t, id, item, ...r) => {
      const out = await realPut(t, id, item, ...r);
      if (t === "CHANGE" && item.status === "waiting_reply") await realPut(t, id, { ...item, status: "queued" }); // his reply requeues it
      return out;
    };
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("waiting_reply");
    expect((await db.get("CHANGE", req.id)).status).toBe("queued");
    expect((await messages(db)).some((m) => m.kind === "failed")).toBe(false);
    expect((await contact(db)).length).toBe(0);
  });

  test("content change whose snapshots exceed 300 KB fails before anything is written", async () => {
    const big = { key: "home", content: { t: "x".repeat(400_000) }, updated_by: "u", updated_at: now.toISOString() };
    const s = setup({ agent: ({ paths }) => {
      writeFileSync(join(paths.run, "data-changes.json"), JSON.stringify([{ type: "CONTENT", id: "home", item: { key: "home", content: { t: "new" } } }]));
    } });
    const db = memoryDb();
    await db.put("CONTENT", "home", big);
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).error).toContain("גדול מדי");
    expect((await db.get("CONTENT", "home")).content.t.length).toBe(400_000);
    expect((await db.get("CHANGE", req.id)).snapshots).toBeUndefined();
  });

  test("Hebrew snapshot under 300K chars but over 300 KB bytes fails before anything is written", async () => {
    const t = "א".repeat(200_000); // 200K UTF-16 units, 400 KB UTF-8
    const s = setup({ agent: ({ paths }) => {
      writeFileSync(join(paths.run, "data-changes.json"), JSON.stringify([{ type: "CONTENT", id: "home", item: { key: "home", content: { t: "new" } } }]));
    } });
    const db = memoryDb();
    await db.put("CONTENT", "home", { key: "home", content: { t }, updated_by: "u", updated_at: now.toISOString() });
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).error).toContain("גדול מדי");
    expect((await db.get("CONTENT", "home")).content.t).toBe(t);
    expect((await db.get("CHANGE", req.id)).snapshots).toBeUndefined();
  });

  test("resumed request: --resume and the answer is in the prompt", async () => {
    const s = setup({ agent: ({ paths }) => { spoolWrite(paths, { op: "ask", text: "איזה כפתור?" }); } });
    const db = memoryDb();
    const req = await mkReq(db);
    await s.runner(req, ctxFor(db, s.paths));
    await postUserMessage(db, { text: "הכפתור העליון", userId: "u1", now: new Date(now.getTime() + 60000) });
    const again = await db.get("CHANGE", req.id);
    await updateRequest(db, req.id, { status: "working" });
    await s.runner(again, ctxFor(db, s.paths));
    const second = s.agentRuns[1].argv;
    expect(second).toContain("--resume");
    expect(second.at(-1)).toContain("איזה כפתור?");
    expect(second.at(-1)).toContain("הכפתור העליון");
  });

  test("data-only: applyChanges runs, no deploy steps", async () => {
    const item = { key: "home", content: { title: "שלום" } };
    const s = setup({ agent: ({ paths }) => {
      writeFileSync(join(paths.run, "data-changes.json"), JSON.stringify([{ type: "CONTENT", id: "home", item }]));
      spoolWrite(paths, { op: "done", summary: "שיניתי את הכותרת" });
    } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("done");
    const cur = await db.get("CHANGE", req.id);
    expect(cur.status).toBe("done");
    expect(cur.snapshots).toEqual([{ type: "CONTENT", id: "home", before: null }]);
    expect(cur.commit).toBeUndefined();
    expect((await db.get("CONTENT", "home")).content.title).toBe("שלום");
    expect((await messages(db)).find((m) => m.kind === "done").text).toBe("שיניתי את הכותרת");
    expect(has(s.calls, (l) => l.startsWith("git push") || l.startsWith("terraform") || l.includes("bun test") || l.startsWith("git apply"))).toBe(false);
  });

  test("invalid data-changes.json: failed", async () => {
    const s = setup({ agent: ({ paths }) => { writeFileSync(join(paths.run, "data-changes.json"), JSON.stringify([{ type: "USER", id: "x", item: {} }])); } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "not allowed");
  });

  test("code change ships: patch to deploy, checks in srt, push, terraform, s3, done with sha", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], untracked: ["src/new.ts"] }, agent: ({ paths }) => {
      writeFileSync(join(paths.clone, "src/new.ts"), "export const x = 1;\n");
      spoolWrite(paths, { op: "done", summary: "הוספתי קובץ" });
    } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("done");
    const cur = await db.get("CHANGE", req.id);
    expect(cur.commit).toBe("abcdef1234567890");
    expect(cur.status).toBe("done");
    const lines = s.calls.map((c) => c.argv.join(" "));
    // diff against origin/main in the clone, patch fed to git apply in the deploy checkout
    expect(lines.some((l) => l.startsWith("git diff --name-only -z --no-renames origin/main"))).toBe(true);
    const apply = s.calls.find((c) => c.argv[1] === "apply");
    expect(apply.cwd).toBe(s.paths.deploy);
    expect(apply.input).toContain("diff --git");
    expect(readFileSync(join(s.paths.deploy, "src/new.ts"), "utf8")).toContain("x = 1");
    const idx = (pred) => lines.findIndex(pred);
    const test = idx((l) => l.endsWith("-c bun test")), tsc = idx((l) => l.endsWith("npx tsc --noEmit")), build = idx((l) => l.endsWith("bun run build"));
    const commit = idx((l) => l.includes(" commit ")), push = idx((l) => l.startsWith("git push origin HEAD:main"));
    const init = idx((l) => l.includes("terraform") && l.includes(" init ")), plan = idx((l) => l.includes("terraform") && l.includes(" plan ")), show = idx((l) => l.includes("terraform") && l.includes(" show ")), apl = idx((l) => l.includes("terraform") && l.includes(" apply ")), sync = idx((l) => l.startsWith("aws s3 sync"));
    expect(test).toBeGreaterThan(-1);
    expect(lines[sync]).toContain("--no-follow-symlinks");
    expect([test, tsc, build, init, plan, show, commit, push, sync, apl].every((v, i, a) => i === 0 || v > a[i - 1])).toBe(true);
    expect(s.calls[commit].argv.join(" ")).toContain("user.name=Snepling change bot");
    expect(s.calls[commit].argv.join(" ")).toContain(`Change chat: הוספתי קובץ (${req.id})`);
    expect(s.calls[sync].env.AWS_PROFILE).toBe("snepling");
    expect(lines.some((l) => l.startsWith("bash") || l.includes("deploy.sh"))).toBe(false);
    expect(readFileSync(join(s.paths.deploy, "docs/agent-changes.md"), "utf8")).toContain(req.id);
    // srt checks run in the deploy checkout and never see AWS vars
    expect(s.calls[test].cwd).toBe(s.paths.deploy);
    expect(Object.keys(s.calls[test].env).some((k) => k.startsWith("AWS_"))).toBe(false);
  });

  test("agent's local commit is still checked: diff is against origin/main", async () => {
    const s = setup({ cfg: { tracked: ["infra/main.tf"] } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    const diff = s.calls.find((c) => c.cwd === s.paths.clone && c.argv.includes("--name-only"));
    expect(diff.argv.at(-1)).toBe("origin/main");
    await expectFailedCleanly(db, req, s, "infra/main.tf");
  });

  for (const bad of ["infra/main.tf", "watcher/watch.ts", "package.json"]) {
    test(`changed ${bad}: failed and nothing pushed`, async () => {
      const s = setup({ cfg: { tracked: ["src/a.ts"], untracked: [bad] } });
      const db = memoryDb();
      const req = await mkReq(db);
      expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
      await expectFailedCleanly(db, req, s, bad);
      expect(has(s.calls, (l) => l.startsWith("git push") || l.startsWith("terraform") || l.startsWith("git apply"))).toBe(false);
    });
  }

  test("checks fail: no push, no terraform, no s3", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], fail: (argv) => argv.join(" ").endsWith("npx tsc --noEmit") ? { stderr: "TS2322" } : false } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "TS2322");
    expect(has(s.calls, (l) => l.startsWith("git push") || l.startsWith("terraform") || l.startsWith("aws"))).toBe(false);
  });

  test("build touched a file outside the allowed paths: failed before commit", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], deployChanged: ["src/a.ts", "package.json"] } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "package.json");
    expect(has(s.calls, (l) => l.includes(" commit ") || l.startsWith("git push"))).toBe(false);
  });

  test("push rejected: failed 'try again', no apply, no s3, no commit stored", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], fail: (argv) => argv[1] === "push" ? { stderr: "rejected" } : false } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "try again");
    expect(has(s.calls, (l) => (l.startsWith("terraform") && l.includes(" apply ")) || l.startsWith("aws"))).toBe(false);
    expect((await db.get("CHANGE", req.id)).commit).toBeUndefined();
  });

  test("plan changes more than the Lambda code: failed before commit and push", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], plan: plan([{ address: "aws_s3_bucket.x", type: "aws_s3_bucket", change: { actions: ["create"] } }]) } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, "Lambda code");
    expect(has(s.calls, (l) => l.includes(" commit ") || l.startsWith("git push") || (l.includes("terraform") && l.includes(" apply ")) || l.startsWith("aws"))).toBe(false);
    expect((await messages(db)).find((m) => m.kind === "failed").text).toBe(FAILED_CARD);
  });

  test("apply fails after the push: commit stored, partial text, says git is ahead", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], fail: (argv) => argv[0] === "terraform" && argv.includes("apply") ? { stderr: "denied" } : false } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    const cur = await db.get("CHANGE", req.id);
    expect(cur.commit).toBe("abcdef1234567890");
    expect(cur.error).toContain("לא מסונכרנים");
    expect((await messages(db)).find((m) => m.kind === "failed").text).toBe(FAILED_CARD_PARTIAL);
    expect((await contact(db)).length).toBe(1);
  });

  test("data apply fails after a deploy: commit stored, partial text", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"] }, agent: ({ paths }) => {
      // valid shape but a SPOT whose save will throw is hard to build; use a PRODUCT delete-free path: break db instead
      wf(join(paths.run, "data-changes.json"), JSON.stringify([{ type: "CONTENT", id: "home", item: { key: "home", content: { t: "x" } } }]));
    } });
    const db = memoryDb();
    const realPut = db.put.bind(db);
    db.put = async (t, ...r) => { if (t === "CONTENT") throw new Error("db down"); return realPut(t, ...r); };
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).commit).toBe("abcdef1234567890");
    expect((await messages(db)).find((m) => m.kind === "failed").text).toBe(FAILED_CARD_PARTIAL);
  });

  test("bun install uses copyfile, in the clone and the deploy checkout", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"] } });
    const db = memoryDb();
    await s.runner(await mkReq(db), ctxFor(db, s.paths));
    const installs = s.calls.filter((c) => c.argv.join(" ").includes("install --frozen-lockfile"));
    expect(installs.length).toBe(2);
    for (const c of installs) expect(c.argv.join(" ")).toContain("--backend=copyfile");
  });

  test("hardlinked node_modules file: failed before the agent runs", async () => {
    const s = setup();
    s.paths; // fake fs: node_modules has a file with nlink 2
    const runner = makeRunner({
      exec: async () => ({ code: 0, stdout: "", stderr: "" }), paths: s.paths, watcherDir: join(s.root, "w"), relayEveryMs: 5,
      spawnAgent: () => { throw new Error("must not run"); },
      fsx: { lstat: (p) => (p.endsWith("node_modules") ? { isFile: () => true, isDirectory: () => false, nlink: 2 } : undefined), readdir: () => [] },
    });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).error).toContain("hardlink");
  });

  test("findHardlink walks directories", () => {
    const tree = { "/n": ["a", "b"], "/n/a": null, "/n/b": null };
    const fsx = {
      lstat: (p) => (p in tree ? { isFile: () => tree[p] === null, isDirectory: () => tree[p] !== null, nlink: p === "/n/b" ? 3 : 1 } : undefined),
      readdir: (p) => tree[p],
    };
    expect(findHardlink("/n", fsx)).toBe("/n/b");
    expect(findHardlink("/missing", fsx)).toBeNull();
  });

  test("symlink in .output: failed before commit and push", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"] } });
    mkdirSync(join(s.paths.deploy, ".output/public"), { recursive: true });
    symlinkSync("/etc/passwd", join(s.paths.deploy, ".output/public/leak.txt"));
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    await expectFailedCleanly(db, req, s, ".output");
    expect(has(s.calls, (l) => l.includes(" commit ") || l.startsWith("git push") || l.startsWith("terraform") || l.startsWith("aws"))).toBe(false);
  });

  test("push times out but origin/main already has the commit: carried on to apply and done", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], lsRemote: "abcdef1234567890\trefs/heads/main\n", fail: (argv) => argv[1] === "push" ? { stderr: "timeout" } : false } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("done");
    expect(has(s.calls, (l) => l.includes("terraform") && l.includes(" apply "))).toBe(true);
    expect((await db.get("CHANGE", req.id)).commit).toBe("abcdef1234567890");
  });

  test("ls-remote with another ref first: only refs/heads/main counts", async () => {
    const mk = (out) => setup({ cfg: { tracked: ["src/a.ts"], lsRemote: out, fail: (argv) => argv[1] === "push" ? { stderr: "x" } : false } });
    const wrong = mk("abcdef1234567890\trefs/tags/main\n0000000\trefs/heads/main\n");
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await wrong.runner(req, ctxFor(db, wrong.paths))).toBe("failed");
    expect(has(wrong.calls, (l) => l === "git ls-remote origin refs/heads/main")).toBe(true);
    const right = mk("1111111\trefs/heads/x/main\nabcdef1234567890\trefs/heads/main\n");
    const db2 = memoryDb();
    expect(await right.runner(await mkReq(db2), ctxFor(db2, right.paths))).toBe("done");
  });

  test("push fails and origin/main is not our commit: failed 'try again'", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], lsRemote: "0000000\trefs/heads/main\n", fail: (argv) => argv[1] === "push" ? { stderr: "x" } : false } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).error).toContain("try again");
  });

  test("spool path swapped for a FIFO or symlink returns fast and is refused", () => {
    const dir = mkdtempSync(join(tmpdir(), "fifo-"));
    const fifo = join(dir, "fifo");
    execFileSync("mkfifo", [fifo]);
    const t = Date.now();
    expect(() => readSpool(fifo, 0)).toThrow("regular");
    expect(Date.now() - t).toBeLessThan(1000);
    const link = join(dir, "link");
    symlinkSync("/etc/passwd", link);
    expect(() => readSpool(link, 0)).toThrow();
  });

  test("a bad spool is logged once, not every drain", async () => {
    const logs = [];
    const s = setup({ agent: ({ paths }) => { symlinkSync("/etc/passwd", join(paths.run, "spool.jsonl")); } });
    const db = memoryDb();
    const req = await mkReq(db);
    await s.runner(req, { ...ctxFor(db, s.paths), log: (l) => logs.push(l) });
    expect(logs.filter((l) => l.includes("relay error")).length).toBe(1);
  });

  test("data-changes.json as a FIFO does not block", async () => {
    const s = setup({ agent: ({ paths }) => { execFileSync("mkfifo", [join(paths.run, "data-changes.json")]); } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
  });

  test("data-changes.json as a symlink or over 1 MB is refused", async () => {
    for (const mk of [(p) => symlinkSync("/etc/passwd", p), (p) => wf(p, "[" + " ".repeat(1_100_000) + "]")]) {
      const s = setup({ agent: ({ paths }) => { mk(join(paths.run, "data-changes.json")); } });
      const db = memoryDb();
      const req = await mkReq(db);
      expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    }
  });

  test("a spool that is a symlink does not kill the agent; run ends failed afterwards", async () => {
    const logs = [];
    const s = setup({ agent: ({ paths }) => { symlinkSync("/etc/passwd", join(paths.run, "spool.jsonl")); } });
    const db = memoryDb();
    const req = await mkReq(db);
    const ctx = { ...ctxFor(db, s.paths), log: (l) => logs.push(l) };
    expect(await s.runner(req, ctx)).toBe("failed");
    expect(logs.some((l) => l.includes("relay error"))).toBe(true);
  });

  test("symlink in the patch is refused", async () => {
    const s = setup({ cfg: { tracked: ["src/a.ts"], patch: "diff --git a/src/l b/src/l\nnew file mode 120000\n" } });
    const db = memoryDb();
    const req = await mkReq(db);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect(has(s.calls, (l) => l.startsWith("git apply"))).toBe(false);
  });

  test("agent killed on timeout: failed", async () => {
    const s = setup();
    const db = memoryDb();
    const req = await mkReq(db);
    const runner = makeRunner({
      exec: async () => ({ code: 0, stdout: "", stderr: "" }), paths: s.paths, watcherDir: join(s.root, "w"), relayEveryMs: 5, agentTimeoutMs: 20,
      spawnAgent: () => { let res; const exited = new Promise((r) => { res = r; }); return { pid: 1, exited, kill: () => res({ code: null }) }; },
    });
    expect(await runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", req.id)).error).toContain("20");
  });
});

describe("runRequest (undo)", () => {
  async function doneChange(db, over = {}) {
    const { request } = await postUserMessage(db, { text: "שנה", userId: "u1", now });
    await updateRequest(db, request.id, { status: "done", commit: "abc1234", summary: "שיניתי", ...over });
    return request.id;
  }

  test("code undo: revert, checks, deploy, restore, original undone", async () => {
    const s = setup();
    const db = memoryDb();
    await db.put("CONTENT", "home", { key: "home", content: { title: "חדש" } });
    const orig = await doneChange(db, { snapshots: [{ type: "CONTENT", id: "home", before: { key: "home", content: { title: "ישן" } } }] });
    const undo = await requestUndo(db, { userId: "u1", now });
    await updateRequest(db, undo.id, { status: "working" });
    s.cfg.deployChanged = ["src/a.ts"];
    expect(await s.runner(await db.get("CHANGE", undo.id), ctxFor(db, s.paths))).toBe("done");
    expect(s.agentRuns.length).toBe(0);
    expect(has(s.calls, (l) => l === "git revert --no-edit --no-commit abc1234")).toBe(true);
    expect(has(s.calls, (l) => l.startsWith("git push origin HEAD:main"))).toBe(true);
    expect((await db.get("CHANGE", orig)).status).toBe("undone");
    expect((await db.get("CHANGE", undo.id)).status).toBe("done");
    expect((await db.get("CONTENT", "home")).content.title).toBe("ישן");
    expect((await messages(db)).find((m) => m.kind === "done").text).toBe("בוטל. רענן את הדף.");
  });

  test("revert conflict: failed, original stays done, nothing pushed", async () => {
    const s = setup({ cfg: { fail: (argv) => argv[1] === "revert" && argv.includes("--no-commit") ? { stderr: "CONFLICT" } : false } });
    const db = memoryDb();
    const orig = await doneChange(db);
    const undo = await requestUndo(db, { userId: "u1", now });
    await updateRequest(db, undo.id, { status: "working" });
    const req = await db.get("CHANGE", undo.id);
    expect(await s.runner(req, ctxFor(db, s.paths))).toBe("failed");
    expect((await db.get("CHANGE", orig)).status).toBe("done");
    await expectFailedCleanly(db, req, s, "conflict");
    expect(has(s.calls, (l) => l.startsWith("git push") || l.startsWith("terraform"))).toBe(false);
  });

  test("data-only undo restores snapshots, no deploy", async () => {
    const s = setup();
    const db = memoryDb();
    await db.put("CONTENT", "home", { key: "home", content: { title: "חדש" } });
    const orig = await doneChange(db, { commit: undefined, snapshots: [{ type: "CONTENT", id: "home", before: null }] });
    const undo = await requestUndo(db, { userId: "u1", now });
    await updateRequest(db, undo.id, { status: "working" });
    expect(await s.runner(await db.get("CHANGE", undo.id), ctxFor(db, s.paths))).toBe("done");
    expect(await db.get("CONTENT", "home")).toBeNull();
    expect((await db.get("CHANGE", orig)).status).toBe("undone");
    expect(has(s.calls, (l) => l.startsWith("git push"))).toBe(false);
  });
});
