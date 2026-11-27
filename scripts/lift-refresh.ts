/**
 * The lock's one writer: fetch each upstream's exact published revision,
 * verify every lifted file against it, and only then write the lock.
 *
 * Every upstream is named with its revision on every refresh
 * (``make lift-refresh REVISIONS=mcps=<sha>,slime=<sha>``), so one code path
 * writes a first lock and a later one, and a refresh never carries forward a
 * pin it did not verify.
 */
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkLift, gitCommittedTree } from "./lift-check.js";
import type { LiftUpstream } from "./lift-manifest.js";
import { LIFT_LOCK_FILE, encodeLiftLock, liftDigest, requireRevision } from "./lift-lock.js";
import type { LiftEntry, LiftLock, UpstreamLock } from "./lift-lock.js";

/**
 * Parse ``name=sha,name=sha`` into one revision per upstream.
 *
 * Args:
 *   spec: The ``REVISIONS`` value.
 *   upstreams: The manifest's upstreams; every one must be named, once.
 *
 * Returns:
 *   The revision for each upstream name.
 *
 * Raises:
 *   Error: LIFT_REVISIONS for a malformed pair, an unknown or repeated name,
 *     or an upstream left unnamed; LIFT_REVISION for a malformed sha.
 */
export function parseRevisions(spec: string, upstreams: readonly LiftUpstream[]): ReadonlyMap<string, string> {
  const known = new Set(upstreams.map((upstream) => upstream.name));
  const revisions = new Map<string, string>();
  for (const pair of spec.split(",")) {
    const match = /^([a-z0-9-]+)=(.*)$/.exec(pair.trim());
    if (match === null) {
      throw new Error(`LIFT_REVISIONS: "${pair}" is not name=sha`);
    }
    const [, name, sha] = match;
    if (name === undefined || sha === undefined || !known.has(name) || revisions.has(name)) {
      throw new Error(`LIFT_REVISIONS: "${pair}" names an unknown or repeated upstream; expected each of ${[...known].join(", ")} once`);
    }
    revisions.set(name, requireRevision(sha, `REVISIONS.${name}`));
  }
  const missing = [...known].filter((name) => !revisions.has(name));
  if (missing.length !== 0) {
    throw new Error(`LIFT_REVISIONS: no revision named for ${missing.join(", ")}`);
  }
  return revisions;
}

/**
 * Fetch one upstream's exact revision and verify every lifted file against it.
 *
 * Args:
 *   root: Repository holding the lifted files.
 *   upstream: What is lifted from it; its remote is fetched.
 *   revision: A full published commit sha.
 *
 * Returns:
 *   The upstream's pin, entries sorted by path.
 *
 * Raises:
 *   Error: A failed fetch, or LIFT_UPSTREAM_DRIFT naming every file that
 *     differs from the fetched revision; nothing is written.
 */
export async function acquireUpstreamLock(root: string, upstream: LiftUpstream, revision: string): Promise<UpstreamLock> {
  const checkout = await mkdtemp(join(tmpdir(), "idle-upstream-"));
  try {
    execFileSync("git", ["init", "--quiet", checkout], { stdio: "pipe" });
    execFileSync("git", ["-C", checkout, "fetch", "--quiet", "--depth=1", "--no-tags", upstream.remote, revision], {
      stdio: "pipe",
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    const tree = gitCommittedTree(checkout, revision);
    const entries: LiftEntry[] = [];
    const report = await checkLift(root, {
      has: tree.has,
      matches: (path, source, content, start) => {
        const matches = tree.matches(path, source, content, start);
        if (matches) {
          entries.push({ path, source, start, sha256: liftDigest(content) });
        }
        return matches;
      },
    }, upstream);
    if (report.failures.length !== 0) {
      throw new Error(`LIFT_UPSTREAM_DRIFT: ${upstream.name}:\n${report.failures.join("\n")}`);
    }
    return {
      name: upstream.name,
      remote: upstream.remote,
      revision,
      entries: entries.sort((left, right) => left.path.localeCompare(right.path)),
    };
  } finally {
    await rm(checkout, { recursive: true, force: true });
  }
}

/**
 * Verify every upstream at its named revision.
 *
 * Args:
 *   root: Repository holding the lifted files.
 *   upstreams: The manifest's upstreams, in lock order.
 *   revisions: One revision per upstream name.
 *
 * Returns:
 *   The complete lock.
 *
 * Raises:
 *   Error: The first upstream's fetch or drift failure; nothing is written.
 */
export async function acquireLiftLock(
  root: string,
  upstreams: readonly LiftUpstream[],
  revisions: ReadonlyMap<string, string>,
): Promise<LiftLock> {
  const pins: UpstreamLock[] = [];
  for (const upstream of upstreams) {
    const revision = revisions.get(upstream.name);
    if (revision === undefined) {
      throw new Error(`LIFT_REVISIONS: no revision named for ${upstream.name}`);
    }
    pins.push(await acquireUpstreamLock(root, upstream, revision));
  }
  return { upstreams: pins };
}

/**
 * Replace the lock after every upstream verifies.
 *
 * Args:
 *   root: Repository root the lock is written to.
 *   spec: ``name=sha,name=sha`` naming every upstream.
 *   upstreams: The manifest's upstreams; ``make lift-refresh`` passes
 *     ``lift-manifest.ts``'s ``UPSTREAMS``, tests pass upstreams whose
 *     remotes are temporary repositories.
 *
 * Returns:
 *   Zero after writing the verified lock.
 *
 * Raises:
 *   Error: Parse, fetch, drift and write failures propagate, and every one
 *     before the write leaves the previous lock untouched.
 */
export async function main(root: string, spec: string, upstreams: readonly LiftUpstream[]): Promise<number> {
  const lock = await acquireLiftLock(root, upstreams, parseRevisions(spec, upstreams));
  await writeFile(join(root, LIFT_LOCK_FILE), encodeLiftLock(lock));
  return 0;
}
