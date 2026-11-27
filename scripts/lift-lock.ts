/**
 * Verify lifted code against a committed, immutable integrity lock: one
 * pinned revision and one digest per file for each upstream.
 *
 * Normal checks are offline: they need neither git nor a neighbouring
 * checkout of any upstream. Local edits, missing files, additions and
 * changed source mappings fail. ``lift-refresh.ts`` is the only writer of
 * the lock, and it fetches the exact published revision and verifies the
 * copied text before writing; nothing here blesses a local edit by hashing
 * it.
 *
 * This checks integrity, not freshness: an upstream moving on does not turn
 * a reproducible release red. Review upstream changes when lifting again.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { requireRecord } from "../src/validation/predicates.js";
import { requireArrayOf, requireString } from "../src/validation/require.js";
import { checkLift, filesAt, homePath, reportLift } from "./lift-check.js";
import type { LiftReport, LiftSource } from "./lift-check.js";
import { UPSTREAMS } from "./lift-manifest.js";
import type { LiftUpstream } from "./lift-manifest.js";
import { streamWriter } from "./report-writer.js";

/** The lock file's name at the repository root. */
export const LIFT_LOCK_FILE = "lift-lock.json";

/** One lifted file or excerpt and the digest of its text. */
export interface LiftEntry {
  readonly path: string;
  readonly source: string;
  readonly start: string | null;
  readonly sha256: string;
}

/** One upstream's pin: the revision every entry was verified against. */
export interface UpstreamLock {
  readonly name: string;
  readonly remote: string;
  readonly revision: string;
  readonly entries: readonly LiftEntry[];
}

/** The whole lock: one pin per upstream. */
export interface LiftLock {
  readonly upstreams: readonly UpstreamLock[];
}

/**
 * Require an immutable commit identifier, never a branch or abbreviated sha.
 *
 * Args:
 *   value: Untrusted revision value.
 *   field: Where it came from, for the message.
 *
 * Returns:
 *   The validated full commit sha.
 *
 * Raises:
 *   Error: LIFT_REVISION if the value is not a lowercase 40-character sha.
 */
export function requireRevision(value: unknown, field: string): string {
  const revision = requireString(value, field);
  if (!/^[a-f0-9]{40}$/.test(revision)) {
    throw new Error(`LIFT_REVISION: ${field} must be a full lowercase 40-character commit sha`);
  }
  return revision;
}

/**
 * Require a safe repository-relative path.
 *
 * Args:
 *   value: Untrusted path.
 *   field: Where it came from, for the message.
 *
 * Returns:
 *   The path.
 *
 * Raises:
 *   Error: LIFT_PATH for anything absolute, empty or climbing out.
 */
export function requireSafePath(value: unknown, field: string): string {
  const path = requireString(value, field);
  if (!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(path)
    || path.split("/").some((part) => part === "." || part === "..")) {
    throw new Error(`LIFT_PATH: ${field} must be a safe repository-relative path`);
  }
  return path;
}

/**
 * Decode one lock entry.
 *
 * Args:
 *   value: Untrusted entry.
 *   field: Its JSON path, for messages.
 *
 * Returns:
 *   The entry.
 *
 * Raises:
 *   Error: LIFT_PATH, or LIFT_ENTRY for an empty excerpt marker or a
 *     malformed digest.
 */
export function decodeLiftEntry(value: unknown, field: string): LiftEntry {
  const entry = requireRecord(value, field);
  const path = requireSafePath(entry["path"], `${field}.path`);
  const source = requireSafePath(entry["source"], `${field}.source`);
  const start = entry["start"] === null ? null : requireString(entry["start"], `${field}.start`);
  const sha256 = requireString(entry["sha256"], `${field}.sha256`);
  if (start === "" || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new Error(`LIFT_ENTRY: ${field} has an empty excerpt marker or a malformed SHA-256`);
  }
  return { path, source, start, sha256 };
}

/**
 * Decode one upstream's pin.
 *
 * Args:
 *   value: Untrusted pin.
 *   field: Its JSON path, for messages.
 *
 * Returns:
 *   The pin.
 *
 * Raises:
 *   Error: LIFT_REVISION, LIFT_PATH or LIFT_ENTRY from the parts, LIFT_EMPTY
 *     for a pin with no entries, LIFT_DUPLICATE for a path listed twice.
 */
export function decodeUpstreamLock(value: unknown, field: string): UpstreamLock {
  const record = requireRecord(value, field);
  const name = requireString(record["name"], `${field}.name`);
  const remote = requireString(record["remote"], `${field}.remote`);
  const revision = requireRevision(record["revision"], `${field}.revision`);
  const entries = requireArrayOf(record["entries"], `${field}.entries`, decodeLiftEntry);
  if (entries.length === 0) {
    throw new Error(`LIFT_EMPTY: ${field} lists no lifted files`);
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.path)) {
      throw new Error(`LIFT_DUPLICATE: ${field} lists ${entry.path} twice`);
    }
    seen.add(entry.path);
  }
  return { name, remote, revision, entries };
}

/**
 * Decode the lock, and hold it to the manifest's upstreams one for one.
 *
 * Args:
 *   value: Parsed JSON whose structure has not been validated.
 *   upstreams: The manifest's upstreams, in order.
 *
 * Returns:
 *   The lock.
 *
 * Raises:
 *   Error: LIFT_UPSTREAMS when the lock's upstreams are not the manifest's,
 *     by name and remote in the same order, and the part decoders' codes.
 */
export function decodeLiftLock(value: unknown, upstreams: readonly LiftUpstream[]): LiftLock {
  const record = requireRecord(value, "lift-lock");
  const pins = requireArrayOf(record["upstreams"], "lift-lock.upstreams", decodeUpstreamLock);
  const declared = upstreams.map((upstream) => `${upstream.name} ${upstream.remote}`).join(", ");
  const locked = pins.map((pin) => `${pin.name} ${pin.remote}`).join(", ");
  if (declared !== locked) {
    throw new Error(`LIFT_UPSTREAMS: the lock pins [${locked}] but the manifest lifts from [${declared}]`);
  }
  return { upstreams: pins };
}

/**
 * Encode the lock.
 *
 * Args:
 *   lock: The lock.
 *
 * Returns:
 *   Indented JSON with a trailing newline.
 */
export function encodeLiftLock(lock: LiftLock): string {
  const upstreams = lock.upstreams.map((pin) => ({
    name: pin.name,
    remote: pin.remote,
    revision: pin.revision,
    entries: pin.entries.map((entry) => ({
      path: entry.path,
      source: entry.source,
      start: entry.start,
      sha256: entry.sha256,
    })),
  }));
  return `${JSON.stringify({ upstreams }, null, 2)}\n`;
}

/**
 * Hash lifted text.
 *
 * Args:
 *   content: A whole file or an excerpt.
 *
 * Returns:
 *   Lowercase SHA-256 of the UTF-8 text.
 */
export function liftDigest(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Bind one upstream's pin to the files on disk and the manifest's mappings.
 *
 * Args:
 *   root: Repository root.
 *   pin: The upstream's pin.
 *   upstream: The manifest's declarations for it.
 *
 * Returns:
 *   A source the shared comparison reads in place of the upstream itself.
 *
 * Raises:
 *   Error: LIFT_INVENTORY when a file, entry or mapping is missing or extra.
 */
export async function lockedSource(root: string, pin: UpstreamLock, upstream: LiftUpstream): Promise<LiftSource> {
  const entries = new Map(pin.entries.map((entry) => [entry.path, entry]));
  const remaining = new Set(entries.keys());
  const requireEntry = (path: string, source: string, start: string | null): void => {
    const entry = entries.get(path);
    if (entry === undefined || entry.source !== source || entry.start !== start || !remaining.delete(path)) {
      throw new Error(`LIFT_INVENTORY: ${pin.name} has a missing, duplicate or changed mapping for ${path}`);
    }
  };
  for (const pkg of upstream.lifted) {
    for (const declared of pkg.paths) {
      for (const path of await filesAt(root, declared)) {
        requireEntry(path, homePath(pkg.home, path), null);
      }
    }
  }
  for (const excerpt of upstream.excerpts) {
    requireEntry(excerpt.ours, homePath(excerpt.home, excerpt.theirs), excerpt.start);
  }
  if (remaining.size !== 0) {
    throw new Error(`LIFT_INVENTORY: ${pin.name} pins files absent here or no longer declared: ${[...remaining].join(", ")}`);
  }
  const sources = new Set(pin.entries.map((entry) => entry.source));
  return {
    has: (source) => sources.has(source),
    matches: (path, source, content, start): boolean => {
      const entry = entries.get(path);
      return entry !== undefined && entry.source === source && entry.start === start && entry.sha256 === liftDigest(content);
    },
  };
}

/**
 * Compare every upstream's lifted files against the lock.
 *
 * Args:
 *   root: Repository root.
 *   lock: The decoded lock, already held to ``upstreams``.
 *   upstreams: The manifest's upstreams, in the lock's order.
 *
 * Returns:
 *   One report per upstream, by name.
 */
export async function checkLock(
  root: string,
  lock: LiftLock,
  upstreams: readonly LiftUpstream[],
): Promise<ReadonlyMap<string, LiftReport>> {
  const reports = new Map<string, LiftReport>();
  for (const [index, upstream] of upstreams.entries()) {
    const pin = lock.upstreams[index];
    if (pin === undefined) {
      throw new Error(`LIFT_UPSTREAMS: the lock has no pin for ${upstream.name}`);
    }
    reports.set(upstream.name, await checkLift(root, await lockedSource(root, pin, upstream), upstream));
  }
  return reports;
}

/**
 * Read the committed lock.
 *
 * Args:
 *   root: Repository root.
 *   upstreams: The manifest's upstreams.
 *
 * Returns:
 *   The decoded lock.
 *
 * Raises:
 *   Error: Filesystem, JSON and decode failures propagate.
 */
export async function readLiftLock(root: string, upstreams: readonly LiftUpstream[]): Promise<LiftLock> {
  const value: unknown = JSON.parse(await readFile(join(root, LIFT_LOCK_FILE), "utf8"));
  return decodeLiftLock(value, upstreams);
}

/**
 * Run the offline release gate, as ``make lint`` does.
 *
 * Args:
 *   root: Repository root holding the committed lock and the lifted files.
 *
 * Returns:
 *   Zero for agreement, one for drift.
 *
 * Raises:
 *   Error: Filesystem, JSON, provenance and inventory failures propagate.
 */
export async function main(root: string): Promise<number> {
  const lock = await readLiftLock(root, UPSTREAMS);
  return reportLift(await checkLock(root, lock, UPSTREAMS), streamWriter(process.stdout, process.stderr));
}
