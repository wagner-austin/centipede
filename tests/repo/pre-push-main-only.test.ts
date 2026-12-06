/**
 * Real-remote push gate tests for ``.githooks/pre-push`` (MCPs board task a9bfa92f).
 *
 * Exercises the tracked hook over a real bare remote and a real clone:
 * creating or moving any branch other than main is refused naming the branch,
 * while pushing main and deleting a branch pass.
 */

import { spawnSync } from "node:child_process";
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const HOOK_SOURCE = join(REPO_ROOT, ".githooks", "pre-push");
const created: string[] = [];

/** Process execution outcome. */
interface Outcome {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Run a child process and return its exit status and streams.
 *
 * Args:
 *   command: Executable name.
 *   args: Arguments.
 *   cwd: Working directory.
 *
 * Returns:
 *   Process status, stdout and stderr.
 */
function run(command: string, args: readonly string[], cwd: string): Outcome {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error !== undefined) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * Run git with a fixed identity and assert exit status 0.
 *
 * Args:
 *   cwd: Repository root.
 *   args: Git arguments.
 *
 * Returns:
 *   Trimmed stdout.
 */
function gitOk(cwd: string, args: readonly string[]): string {
  const outcome = run("git", ["-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args], cwd);
  expect(outcome.status, outcome.stderr).toBe(0);
  return outcome.stdout.trim();
}

/**
 * Create a real bare remote and a clone wired to centipede's tracked pre-push hook.
 *
 * Returns:
 *   Paths to the bare remote and the clone.
 */
async function makeRemoteLayout(): Promise<{ readonly remote: string; readonly clone: string }> {
  const root = await mkdtemp(join(tmpdir(), "centipede-pre-push-"));
  created.push(root);
  const remote = join(root, "origin.git");
  const clone = join(root, "centipede");

  await mkdir(remote, { recursive: true });
  gitOk(remote, ["init", "--bare", "--quiet", "--initial-branch=main"]);
  gitOk(root, ["clone", "--quiet", remote, clone]);

  await mkdir(join(clone, ".githooks"), { recursive: true });
  const hook = join(clone, ".githooks", "pre-push");
  await copyFile(HOOK_SOURCE, hook);
  await chmod(hook, 0o755);

  await writeFile(join(clone, "seed.txt"), "seed\n");
  gitOk(clone, ["add", "."]);
  gitOk(clone, ["commit", "--quiet", "-m", "initial commit"]);
  gitOk(clone, ["push", "--quiet", "-u", "origin", "main"]);
  gitOk(clone, ["config", "core.hooksPath", ".githooks"]);

  return { remote, clone };
}

afterEach(async () => {
  for (const dir of created.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("centipede main-only pre-push hook over a real remote", () => {
  it("installs the tracked hooks directory from make check", async () => {
    const makefile = await readFile(join(REPO_ROOT, "Makefile"), "utf8");
    expect(makefile).toContain("hooks:\n\tgit config core.hooksPath .githooks\n");
    expect(makefile).toContain("\n_check-unbudgeted: hooks lint test\n");
  });

  it("refuses creating a branch other than main, naming the branch", async () => {
    const { remote, clone } = await makeRemoteLayout();
    gitOk(clone, ["checkout", "--quiet", "-b", "stray-feature"]);
    await writeFile(join(clone, "work.txt"), "branch\n");
    gitOk(clone, ["add", "work.txt"]);
    gitOk(clone, ["commit", "--quiet", "-m", "stray commit"]);

    const pushed = run("git", ["push", "origin", "stray-feature"], clone);
    expect(pushed.status).not.toBe(0);
    expect(pushed.stderr).toContain("CENTIPEDE_PUSH_BRANCH_REFUSED");
    expect(pushed.stderr).toContain("stray-feature");
    expect(gitOk(remote, ["branch", "--list", "stray-feature"])).toBe("");
  });

  it("refuses moving an existing branch other than main, naming the branch", async () => {
    const { remote, clone } = await makeRemoteLayout();
    const initial = gitOk(remote, ["rev-parse", "refs/heads/main"]);
    gitOk(remote, ["update-ref", "refs/heads/existing-side", initial]);

    await writeFile(join(clone, "work.txt"), "move side\n");
    gitOk(clone, ["add", "work.txt"]);
    gitOk(clone, ["commit", "--quiet", "-m", "advance side branch"]);

    const pushed = run("git", ["push", "origin", "HEAD:refs/heads/existing-side"], clone);
    expect(pushed.status).not.toBe(0);
    expect(pushed.stderr).toContain("CENTIPEDE_PUSH_BRANCH_REFUSED");
    expect(pushed.stderr).toContain("existing-side");
    expect(gitOk(remote, ["rev-parse", "refs/heads/existing-side"])).toBe(initial);
  });

  it("allows pushing main to the remote", async () => {
    const { remote, clone } = await makeRemoteLayout();
    await writeFile(join(clone, "main.txt"), "main\n");
    gitOk(clone, ["add", "main.txt"]);
    gitOk(clone, ["commit", "--quiet", "-m", "advance main"]);
    const tip = gitOk(clone, ["rev-parse", "HEAD"]);

    const pushed = run("git", ["push", "origin", "main"], clone);
    expect(pushed.status, pushed.stderr).toBe(0);
    expect(gitOk(remote, ["rev-parse", "refs/heads/main"])).toBe(tip);
  });

  it("allows deleting a non-main branch on the remote", async () => {
    const { remote, clone } = await makeRemoteLayout();
    const initial = gitOk(remote, ["rev-parse", "refs/heads/main"]);
    gitOk(remote, ["update-ref", "refs/heads/stale-branch", initial]);

    const deleted = run("git", ["push", "origin", "--delete", "stale-branch"], clone);
    expect(deleted.status, deleted.stderr).toBe(0);
    expect(gitOk(remote, ["branch", "--list", "stale-branch"])).toBe("");
  });
});
