/**
 * Miniature packages on disk for the effect rules' suites.
 *
 * ``effect-seam-twin`` and ``state-change-verified`` (board task
 * c96e8791) reason about a real directory layout: which file a relative
 * specifier names, which file is test code, which hooks module a bundle
 * belongs to. Their suites write a package to a temporary directory with
 * :func:`packageTree` and read it back through the production index and a
 * real filesystem :class:`GuardIO`, never a hand-built tree.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { buildIndex } from "../../src/guard/effect-modules.js";
import type { PackageIndex } from "../../src/guard/effect-modules.js";
import type { GuardDirEntry, GuardIO } from "../../src/guard/types.js";

/** The scan directories every package's guard reads. */
export const SCAN_DIRS: readonly string[] = ["src", "tests", "scripts"];

/** The guard's filesystem operations, on the real filesystem. */
export const REAL_IO: GuardIO = {
  existsSync: (dir: string): boolean => existsSync(dir),
  readdirSync: (dir: string, _opts: { readonly withFileTypes: true }): readonly GuardDirEntry[] =>
    readdirSync(dir, { withFileTypes: true }).map(
      (entry): GuardDirEntry => ({ name: entry.name, isDirectory: (): boolean => entry.isDirectory() }),
    ),
  readFileSync: (filePath: string, encoding: "utf8"): string => readFileSync(filePath, encoding),
};

/** Every root :func:`packageTree` made and :func:`removeTrees` has not. */
const MADE: string[] = [];

/**
 * Write a miniature package to a new temporary directory.
 *
 * Args:
 *   files: Path relative to the package root to the file's source.
 *
 * Returns:
 *   The package root.
 */
export function packageTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), "effect-tree-"));
  MADE.push(root);
  for (const [relative, source] of Object.entries(files)) {
    const file = join(root, relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source, "utf8");
  }
  return root;
}

/**
 * Write a miniature package and index it as the rules do.
 *
 * Args:
 *   files: Path relative to the package root to the file's source.
 *
 * Returns:
 *   The index over :data:`SCAN_DIRS`.
 */
export function indexTree(files: Readonly<Record<string, string>>): PackageIndex {
  return buildIndex(packageTree(files), SCAN_DIRS, REAL_IO);
}

/** Remove every package :func:`packageTree` wrote; call from ``afterEach``. */
export function removeTrees(): void {
  for (const root of MADE.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
}
