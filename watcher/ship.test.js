import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANGELOG, revertInDeploy } from "./ship.ts";
import { realExec } from "./run-request.ts";

const git = (dir, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8" }).trim();

function commitChange(dir, file, line, id) {
  appendFileSync(join(dir, file), line + "\n");
  mkdirSync(join(dir, "docs"), { recursive: true });
  appendFileSync(join(dir, CHANGELOG), `- ${id}\n`);
  git(dir, "add", "-A");
  git(dir, "commit", "-m", id);
  return git(dir, "rev-parse", "HEAD");
}

describe("revertInDeploy with a real repo", () => {
  test("undo B then undo A succeeds although the change log grew after A", async () => {
    const dir = mkdtempSync(join(tmpdir(), "revert-"));
    git(dir, "init", "-q", "-b", "main");
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src/a.txt"), "base\n");
    writeFileSync(join(dir, "src/b.txt"), "base\n");
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, CHANGELOG), "# Agent changes\n\n");
    git(dir, "add", "-A"); git(dir, "commit", "-m", "init");
    const a = commitChange(dir, "src/a.txt", "A", "A");
    const b = commitChange(dir, "src/b.txt", "B", "B");
    const d = { exec: realExec, paths: { deploy: dir, bun: "/bin/bun" } };

    await revertInDeploy(d, b);
    appendFileSync(join(dir, CHANGELOG), "- undo B\n");
    git(dir, "add", "-A"); git(dir, "commit", "-m", "undo B");
    expect(readFileSync(join(dir, "src/b.txt"), "utf8")).toBe("base\n");

    await revertInDeploy(d, a);
    expect(readFileSync(join(dir, "src/a.txt"), "utf8")).toBe("base\n");
    expect(readFileSync(join(dir, CHANGELOG), "utf8")).toContain("- undo B");
    expect(readFileSync(join(dir, CHANGELOG), "utf8")).toContain("- A");
  });

  test("a conflict in a code file still fails", async () => {
    const dir = mkdtempSync(join(tmpdir(), "revert-"));
    git(dir, "init", "-q", "-b", "main");
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src/a.txt"), "base\n");
    git(dir, "add", "-A"); git(dir, "commit", "-m", "init");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    const a = commitChange(dir, "src/a.txt", "A", "A");
    writeFileSync(join(dir, "src/a.txt"), "base\nA changed later\n");
    git(dir, "add", "-A"); git(dir, "commit", "-m", "later");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    await expect(revertInDeploy({ exec: realExec, paths: { deploy: dir, bun: "/bin/bun" } }, a)).rejects.toThrow(/conflict/);
  });
});
