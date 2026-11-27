/**
 * Real temporary trees and git repositories for the lift tests: nothing is
 * faked, every comparison reads files a test wrote and commits git made.
 */
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type { LiftUpstream } from "../../scripts/lift-manifest.js";

/** Every directory a test made, removed by :func:`removeMade`. */
const made: string[] = [];

/**
 * Remove every directory the fixtures made; a test file calls it after each case.
 */
export async function removeMade(): Promise<void> {
  for (const dir of made.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Write files under a directory, creating parents.
 *
 * Args:
 *   root: The directory.
 *   files: Path to content.
 */
export async function writeTree(root: string, files: Readonly<Record<string, string>>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

/**
 * A fresh directory holding files.
 *
 * Args:
 *   files: Path to content.
 *
 * Returns:
 *   The directory.
 */
export async function tree(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "idle-lift-"));
  made.push(root);
  await writeTree(root, files);
  return root;
}

/**
 * Run git in a directory with a fixed identity.
 *
 * Args:
 *   root: The repository.
 *   args: Git's arguments.
 *
 * Returns:
 *   Git's trimmed standard output.
 */
export function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, "-c", "user.name=test", "-c", "user.email=test@example.invalid", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/**
 * A fresh git repository with files committed.
 *
 * Args:
 *   files: Path to content.
 *
 * Returns:
 *   The repository's root.
 */
export async function workspace(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await tree(files);
  git(root, "init", "--quiet");
  git(root, "add", "--all");
  git(root, "commit", "--quiet", "--message", "fixture");
  return root;
}

/** A published upstream: its working repository, its bare remote and the published sha. */
export interface PublishedUpstream {
  readonly working: string;
  readonly remote: string;
  readonly revision: string;
}

/**
 * A repository committed and cloned bare, as a published upstream is.
 *
 * Args:
 *   files: Path to content in the upstream.
 *
 * Returns:
 *   The upstream.
 */
export async function published(files: Readonly<Record<string, string>>): Promise<PublishedUpstream> {
  const working = await workspace(files);
  const holder = await tree({});
  const remote = join(holder, "remote.git");
  git(holder, "clone", "--quiet", "--bare", working, remote);
  return { working, remote, revision: git(working, "rev-parse", "HEAD") };
}

/** The excerpt text the fixtures lift, with an upstream and an own header. */
export const HOOKS_UPSTREAM = "/** header */\nexport const a = 1;\n/**\n * Build it\n */\nexport const b = 2;\n";

/** Our copy of the excerpt file: our own header, then the excerpt verbatim. */
export const HOOKS_OURS = "// our own header\n/**\n * Build it\n */\nexport const b = 2;\n";

/**
 * The fixture upstream: a package lifted whole, a root file and an excerpt.
 *
 * Args:
 *   name: The upstream's name.
 *   remote: Its remote.
 *
 * Returns:
 *   The declaration.
 */
export function fixtureUpstream(name: string, remote: string): LiftUpstream {
  return {
    name,
    remote,
    lifted: [
      { home: "pkg", paths: ["src/lifted", "top.css"] },
      { home: ".", paths: ["RULES.md"] },
    ],
    excerpts: [{ ours: "src/hooks.ts", home: "pkg", theirs: "src/hooks.ts", start: "/**\n * Build it" }],
  };
}

/** The upstream's files for :func:`fixtureUpstream`. */
export const UPSTREAM_FILES: Readonly<Record<string, string>> = {
  "pkg/src/lifted/a.ts": "export const a = 1;\n",
  "pkg/src/lifted/deep/b.ts": "export const b = 2;\n",
  "pkg/top.css": "body{}\n",
  "pkg/src/hooks.ts": HOOKS_UPSTREAM,
  "RULES.md": "# rules\n",
};

/** Our files matching :data:`UPSTREAM_FILES` exactly. */
export const OUR_FILES: Readonly<Record<string, string>> = {
  "src/lifted/a.ts": "export const a = 1;\n",
  "src/lifted/deep/b.ts": "export const b = 2;\n",
  "top.css": "body{}\n",
  "src/hooks.ts": HOOKS_OURS,
  "RULES.md": "# rules\n",
};
