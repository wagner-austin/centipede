/**
 * The comparison shared by the offline lock check and the upstream refresh:
 * every lifted file and excerpt against one upstream's committed text.
 *
 * The shape is slime's ``scripts/lift-check.ts`` generalised to several
 * upstreams; the declarations it compares live in ``lift-manifest.ts``.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";

import type { ReportWriter } from "./_test_hooks.js";
import type { LiftUpstream } from "./lift-manifest.js";

/** Read access to one upstream's committed tree, as the comparison needs it. */
export interface LiftSource {
  /**
   * Whether the upstream revision holds a file.
   *
   * Args:
   *   path: Path from the upstream's root.
   *
   * Returns:
   *   True when the committed tree has it.
   */
  has(path: string): boolean;

  /**
   * Whether our text is the upstream's.
   *
   * Args:
   *   path: Our repository-relative path.
   *   source: The upstream path it is lifted from.
   *   content: Our text.
   *   start: Null for a whole file, or the excerpt's first characters.
   *
   * Returns:
   *   True when a whole file is identical, or an excerpt appears verbatim.
   */
  matches(path: string, source: string, content: string, start: string | null): boolean;
}

/** A committed tree that can also hand back a file's text. */
export interface CommittedTree extends LiftSource {
  /**
   * A committed file's text.
   *
   * Args:
   *   path: Path from the upstream's root.
   *
   * Returns:
   *   The text.
   *
   * Raises:
   *   Error: If the revision has no such file.
   */
  read(path: string): string;
}

/** The outcome of comparing one upstream's lifted files. */
export interface LiftReport {
  /** How many files and excerpts were compared. */
  readonly checked: number;
  /** One line per problem; empty when everything matches. */
  readonly failures: readonly string[];
}

/**
 * The committed tree of a git checkout at one revision, read through ``git``.
 *
 * Args:
 *   workspace: The checkout's root directory.
 *   revision: The exact commit to read, independent of the checkout's HEAD.
 *
 * Returns:
 *   Read access to the selected revision.
 *
 * Raises:
 *   Error: LIFT_NO_CHECKOUT if ``workspace`` is not a git checkout, since a
 *     check that could not read the upstream would examine nothing.
 */
export function gitCommittedTree(workspace: string, revision: string): CommittedTree {
  if (!existsSync(join(workspace, ".git"))) {
    throw new Error(`LIFT_NO_CHECKOUT: no git checkout at ${workspace}; the lifted code cannot be verified`);
  }
  const read = (path: string): string => execFileSync("git", ["-C", workspace, "show", `${revision}:${path}`], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    has: (path: string): boolean =>
      execFileSync("git", ["-C", workspace, "ls-tree", "--name-only", revision, "--", path], {
        encoding: "utf8",
      }).trim().length > 0,
    read,
    matches: (_path, source, content, start) => start === null
      ? read(source) === content
      : read(source).includes(content),
  };
}

/**
 * The upstream path of a home package's file.
 *
 * Args:
 *   home: Home package directory, or ``"."`` for the upstream's root.
 *   path: Path inside that package.
 *
 * Returns:
 *   The path from the upstream's root.
 */
export function homePath(home: string, path: string): string {
  return home === "." ? path : `${home}/${path}`;
}

/**
 * The one directory whose contents are not code: the bytecode cache the
 * interpreter writes beside a lifted Python module when it is imported.
 */
export const BYTECODE_CACHE_DIR = "__pycache__";

/**
 * Every file at a repository-relative path: the file itself, or everything
 * under the directory, the bytecode cache left out.
 *
 * Args:
 *   root: The repository root.
 *   path: Repository-relative file or directory.
 *
 * Returns:
 *   Repository-relative file paths with forward slashes, sorted; empty if
 *   nothing is there.
 */
export async function filesAt(root: string, path: string): Promise<string[]> {
  const full = join(root, path);
  if (!existsSync(full)) {
    return [];
  }
  if (!(await stat(full)).isDirectory()) {
    return [path];
  }
  const entries = await readdir(full, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .filter((file) => !file.split("/").includes(BYTECODE_CACHE_DIR))
    .sort();
}

/**
 * Compare every file and excerpt one upstream lifts.
 *
 * Args:
 *   root: This repository's root.
 *   tree: The upstream's committed tree, or the lock standing in for it.
 *   upstream: What is lifted from it.
 *
 * Returns:
 *   The report.
 */
export async function checkLift(root: string, tree: LiftSource, upstream: LiftUpstream): Promise<LiftReport> {
  const failures: string[] = [];
  let checked = 0;
  for (const pkg of upstream.lifted) {
    for (const declared of pkg.paths) {
      const files = await filesAt(root, declared);
      if (files.length === 0) {
        failures.push(`${declared}: declared as lifted from ${upstream.name} ${pkg.home} but absent here`);
      }
      for (const path of files) {
        checked += 1;
        const home = homePath(pkg.home, path);
        if (!tree.has(home)) {
          failures.push(`${path}: lifted from ${upstream.name}, which has no committed ${home}; code of this game's own belongs outside the lifted paths`);
        } else if (!tree.matches(path, home, await readFile(join(root, path), "utf8"), null)) {
          failures.push(`${path}: differs from ${upstream.name}'s committed ${home}; copy it again from there, or make the change there first`);
        }
      }
    }
  }
  for (const excerpt of upstream.excerpts) {
    checked += 1;
    const content = await readFile(join(root, excerpt.ours), "utf8");
    const at = content.indexOf(excerpt.start);
    const home = homePath(excerpt.home, excerpt.theirs);
    if (at === -1) {
      failures.push(`${excerpt.ours}: the lifted excerpt's first line was not found`);
    } else if (!tree.matches(excerpt.ours, home, content.slice(at), excerpt.start)) {
      failures.push(`${excerpt.ours}: the excerpt from its first line to the end is not verbatim in ${upstream.name}'s committed ${home}`);
    }
  }
  return { checked, failures };
}

/**
 * Report a set of per-upstream comparisons.
 *
 * Args:
 *   reports: One report per upstream, keyed by the upstream's name.
 *   writer: Where the report goes.
 *
 * Returns:
 *   The process exit code: 0 when every upstream matches, 1 otherwise. A
 *   pass states how many files it compared, per upstream.
 */
export function reportLift(reports: ReadonlyMap<string, LiftReport>, writer: ReportWriter): number {
  const failures = [...reports.values()].flatMap((report) => report.failures);
  if (failures.length > 0) {
    writer.err(`lift check: ${String(failures.length)} problem(s) with lifted code:`);
    for (const failure of failures) {
      writer.err(`  ${failure}`);
    }
    return 1;
  }
  const counts = [...reports.entries()].map(([name, report]) => `${String(report.checked)} from ${name}`);
  writer.out(`lift check: ${counts.join(", ")} lifted file(s) match their pinned upstream source`);
  return 0;
}
