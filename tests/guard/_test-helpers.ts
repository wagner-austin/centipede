/**
 * Shared fixture utilities for guard tests.
 *
 * Every test file under ``tests/guard/`` consumes the same virtual-
 * filesystem builder + platform-path helper; centralising them here
 * avoids per-file duplication (lift-don't-fork applied to test code
 * the same way it applies to production code).
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

import type { GuardDirEntry, GuardIO } from "../../src/guard/types.js";

// ---------------------------------------------------------------------------
// Provenance fixtures: the two files of ae50df99
// ---------------------------------------------------------------------------

/**
 * Where the byte-for-byte copies of ``ae50df99``'s two files live.
 *
 * Both are what that commit carried on 2026-09-25 (board task 8a11e9d4):
 * the test file prettier had rewrapped to 642 lines after mcp-guard
 * passed it at 537, and migration 555 with no ``-- Consumers:`` line.
 * They are the fixtures the staged-index guard is shown refusing. The
 * test file is stored with a ``.txt`` suffix because a 642-line ``.ts``
 * under ``tests/`` would be refused by the very rule it is evidence for.
 */
export const STAGED_INDEX_FIXTURES = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "fixtures",
  "staged-index",
);

/** The path ``ae50df99`` committed its 642-line test file at. */
export const AE50DF99_TEST_PATH =
  "packages/db/tests/test_migrate_555_transcript_gap_orphans_and_misattributed_links.test.ts";

/** The path ``ae50df99`` committed its undeclared migration at. */
export const AE50DF99_MIGRATION_PATH =
  "packages/db/migrations/555_transcript_gap_orphans_and_misattributed_links.sql";

/** The bytes of ``ae50df99``'s test file, exactly as committed. */
export function readAe50df99TestFile(): string {
  return fs.readFileSync(
    path.join(STAGED_INDEX_FIXTURES, "ae50df99_test_migrate_555.ts.txt"),
    "utf8",
  );
}

/** The bytes of ``ae50df99``'s migration 555, exactly as committed. */
export function readAe50df99Migration(): string {
  return fs.readFileSync(
    path.join(
      STAGED_INDEX_FIXTURES,
      "ae50df99_555_transcript_gap_orphans_and_misattributed_links.sql",
    ),
    "utf8",
  );
}

// ---------------------------------------------------------------------------
// Path helper
// ---------------------------------------------------------------------------

/** Join path segments using the platform separator. */
export function p(...segments: readonly string[]): string {
  return path.join(...segments);
}

// ---------------------------------------------------------------------------
// Content builders
// ---------------------------------------------------------------------------

/**
 * A clean TypeScript file of exactly ``n`` lines, newline-terminated.
 *
 * Args:
 *   n: How many lines.
 *
 * Returns:
 *   ``n`` copies of a harmless statement, each on its own line.
 */
export function fileOfLines(n: number): string {
  return "const x = 1;\n".repeat(n);
}

/**
 * Frame one blob the way ``git cat-file --batch`` does.
 *
 * Args:
 *   content: The blob's text.
 *
 * Returns:
 *   A ``<oid> blob <size>`` header, the content's bytes and the newline
 *   git appends, with the size in BYTES so a multi-byte character is
 *   framed the way git frames it.
 */
export function catFileBlob(content: string): Buffer {
  const body = Buffer.from(content, "utf8");
  return Buffer.concat([
    Buffer.from(
      `0123456789abcdef0123456789abcdef01234567 blob ${String(body.length)}\n`,
      "utf8",
    ),
    body,
    Buffer.from("\n", "utf8"),
  ]);
}

// ---------------------------------------------------------------------------
// Fake filesystem
// ---------------------------------------------------------------------------

/** Leaf node in the virtual file tree. */
export interface FakeFile {
  readonly name: string;
  readonly content: string;
}

/** Branch node in the virtual file tree. */
export interface FakeDir {
  readonly name: string;
  readonly children: readonly (FakeFile | FakeDir)[];
}

/**
 * Predicate that narrows a tree entry to :class:`FakeDir`.
 *
 * Args:
 *   entry: The entry to test.
 *
 * Returns:
 *   ``true`` iff ``entry`` has a ``children`` field (directory
 *   shape), narrowing the type for callers.
 */
export function isFakeDir(entry: FakeFile | FakeDir): entry is FakeDir {
  return "children" in entry;
}

/**
 * Build a fake :class:`GuardIO` from a virtual filesystem tree.
 *
 * Args:
 *   tree: Map of directory absolute path → its direct entries.
 *   files: Map of file absolute path → UTF-8 content.
 *
 * Returns:
 *   A :class:`GuardIO` whose ``readFileSync`` throws when asked
 *   for a path outside ``files`` (matches production behaviour
 *   for the read-only walk).
 */
export function buildFakeIO(
  tree: ReadonlyMap<string, readonly (FakeFile | FakeDir)[]>,
  files: ReadonlyMap<string, string>,
): GuardIO {
  return {
    existsSync: (dir: string): boolean => tree.has(dir),
    readdirSync: (
      dir: string,
      _opts: { readonly withFileTypes: true },
    ): readonly GuardDirEntry[] => {
      const entries = tree.get(dir);
      if (entries === undefined) {
        return [];
      }
      return entries.map((e): GuardDirEntry => ({
        name: e.name,
        isDirectory: (): boolean => isFakeDir(e),
      }));
    },
    readFileSync: (filePath: string, _encoding: "utf8"): string => {
      const content = files.get(filePath);
      if (content === undefined) {
        throw new Error(`File not found: ${filePath}`);
      }
      return content;
    },
  };
}
