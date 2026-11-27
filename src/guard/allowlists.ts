/**
 * Static analysis guard — path-scope helpers.
 *
 * This module used to hold three allow-list tables naming 53 source
 * files exempt from one guard rule or another. All three are gone,
 * and none of them were replaced by a smaller list — each was
 * replaced by a property the code already had:
 *
 *   * ``TRY_CATCH_ALLOWED_BASENAMES`` (40 entries) → the block-aware
 *     :func:`checkSilentCatches` analyzer in ``catch-arms.ts``, which
 *     asks what a catch arm does with the error rather than whether
 *     its file was on a list.
 *   * ``CROSS_TENANT_ALLOWED_BASENAMES`` (5 entries) → the
 *     ``CrossTenantPurpose`` type in
 *     ``packages/db/src/cross-tenant-purpose.ts``, whose private
 *     constructor makes the reviewed purposes the only ones any
 *     caller can name.
 *   * ``NO_FAKE_DB_EXEMPT_BASENAMES`` (8 entries) → the canonical
 *     database doubles in ``packages/db/src/testing.ts``, so tests
 *     compose a reviewed construct instead of hand-rolling a literal.
 *
 * The common thread: a rule that needs a file-by-file exemption table
 * is asking a question about identity when it should be asking one
 * about behaviour. Reach for that reframing before re-introducing a
 * table here.
 *
 * The no-fake-db list also demonstrated the failure mode concretely.
 * Entries matched on *basename*, so the row added for one
 * wiki-check-mcp file silently exempted all 27 files named
 * ``_test-hooks.ts`` across the workspace. A list of names cannot
 * express "this file", only "any file called this".
 */

// ---------------------------------------------------------------------------
// Basename helper
// ---------------------------------------------------------------------------

/**
 * Why a basename table names what it names.
 *
 * The 2026-08-27 split sweep found 21 exemptions keyed on a bare
 * filename, every one of them silently wrong, and the obvious fix —
 * "ban basenames" — is also wrong. Two different things were being
 * spelled the same way:
 *
 *   * ``"identity"`` — the entry means ONE file. ``event_poster.py``,
 *     ``ui-page.ts``, ``provision.ts``. A basename cannot express
 *     that: it exempts every same-named file in the workspace, and it
 *     stops matching entirely the day its target becomes a directory.
 *     Both failures are silent, because an exemption's job is to make
 *     something NOT fire.
 *   * ``"role"`` — the entry means ANY file playing this role.
 *     ``__main__.py`` really is a process entry in all three packages
 *     that have one. Multiplicity is the intent, not a leak.
 *
 * No check can tell them apart by looking, so the caller declares it,
 * and :file:`guard-exemptions-resolve.test.ts` then evaluates every
 * declaration against the filesystem.
 */
export enum BasenameIntent {
  Identity = "identity",
  Role = "role",
}

/** One recorded call to :func:`buildAllowedBasenamesRegex`. */
export interface RecordedBasenames {
  readonly names: readonly string[];
  readonly intent: BasenameIntent;
  /** Rule or scope this table belongs to, for the failure message. */
  readonly owner: string;
}

const RECORDED: RecordedBasenames[] = [];

/**
 * Every basename table built so far, in call order.
 *
 * Populated as a side effect of :func:`buildAllowedBasenamesRegex`,
 * so importing the rule modules is what fills it. That is the point:
 * a registry the mechanism writes cannot fall out of step with the
 * tables the way a second hand-maintained list would — which is the
 * failure this whole exercise is about.
 *
 * Returns:
 *   The recorded tables. Order is module-load order and carries no
 *   meaning beyond reproducibility.
 */
export function recordedBasenameTables(): readonly RecordedBasenames[] {
  return RECORDED;
}

/**
 * Build a path-suffix regex from a table of basenames.
 *
 * Matches ``basename`` at the tail of a path with either a leading
 * separator (``src/audit.ts``) or the bare-basename case
 * (``audit.ts``) — so the same regex works whether the guard sees
 * package-relative or fully-qualified paths.
 *
 * Every call is recorded (see :func:`recordedBasenameTables`) and
 * checked against the filesystem by an architecture test: a name
 * matching ZERO files is a dead entry, and a name matching several is
 * only allowed when the caller declared ``"role"``.
 *
 * Args:
 *   names: The literal basenames to match. Dots in each basename are
 *     regex-escaped; no other characters are treated specially.
 *   intent: Whether these names mean one file each
 *     (``"identity"``) or any file playing a role (``"role"``).
 *     See :type:`BasenameIntent`.
 *   owner: The rule or scope this table belongs to, so a failure
 *     names the thing to go fix.
 *
 * Returns:
 *   A ``RegExp`` that matches any path whose tail is one of
 *   ``names``.
 */
export function buildAllowedBasenamesRegex(
  names: readonly string[],
  intent: BasenameIntent,
  owner: string,
): RegExp {
  RECORDED.push({ names, intent, owner });
  const escaped = names
    .map((n) => n.replace(/[.]/g, "\\."))
    .join("|");
  return new RegExp(`(?:^|[/\\\\])(?:${escaped})$`);
}

// ---------------------------------------------------------------------------
// Guard-module self-exemption
// ---------------------------------------------------------------------------

/**
 * Directory-based path exemption for the guard subsystem itself.
 *
 * Every rule whose comments, message text, or test fixtures
 * unavoidably contain the pattern it bans (the docstring documents
 * the pattern by example, the ``message`` string embeds the banned
 * literal, or the tests exercise the rule with fixture strings)
 * uses this exemption to suppress the rule on ``src/guard/**`` and
 * ``tests/guard/**``. The directory is the canonical scope; every
 * file under it is guard-subsystem source or its tests.
 *
 * This is a scope, not an allow-list: it names a directory whose
 * membership is structural and cannot go stale, rather than files
 * that can be renamed, moved, or coincidentally matched.
 */
export const GUARD_MODULE_PATH_EXEMPT: RegExp = /(?:^|[/\\])guard[/\\]/;

/**
 * The canonical test-fixture library at ``packages/db/src/testing/``.
 *
 * Several database rules scope themselves around this library because
 * its whole job is the thing they ban elsewhere: it owns the owner
 * pool, it seeds ``tenants`` / ``accounts`` / ``tenant_memberships``
 * for every package's per-test fixtures, and its ``mtg_*`` seeders
 * write through the chokepoint on behalf of tests. Those rules are
 * literally named "outside-library"; the library has to be nameable.
 *
 * This replaces a basename match on ``testing.ts``, which broke the
 * moment that 2,220-line file became a directory. Same shape the
 * sibling ``handrolled-mtg-sql`` rule already uses for the canonical
 * production writer at ``src/meeting-writes/``: membership is
 * structural, so adding a module to the library cannot silently fall
 * outside it and nobody has to remember to extend a list.
 *
 * PRECISION MATTERS MORE THAN CONVENIENCE HERE. A bare
 * ``src/testing/`` match would hand database exemptions to ANY
 * package that happens to grow a directory by that name — no such
 * directory exists in the workspace today, which is exactly the
 * fragility that lets one appear later and inherit BYPASSRLS
 * permission silently. So both alternatives name the package:
 *
 *   * ``packages/db/src/testing/…`` — the guard run from the
 *     workspace root, where paths arrive fully qualified.
 *   * ``src/testing/…`` anchored at string START — the guard run
 *     from ``packages/db/`` cwd, where paths arrive package-relative.
 *     Anchoring at ``^`` is what keeps ``otherpkg/src/testing/`` out.
 */
export const DB_TESTING_LIBRARY_PATH_EXEMPT: RegExp =
  /(?:(?:^|[/\\])packages[/\\]db[/\\]src[/\\]testing[/\\]|^src[/\\]testing[/\\])/;

/**
 * The testing library's own test suites, at ``mcp-shared/tests/testing/``.
 *
 * Twin of :data:`DB_TESTING_LIBRARY_PATH_EXEMPT`, and package-qualified
 * for the same reason: a bare ``tests/testing/`` would hand BYPASSRLS
 * permission to any package that grows a directory by that name.
 *
 * This replaces a ``testing.test.ts`` basename exemption. Exercising
 * :func:`loadTestOwnerDatabaseUrl` is that suite's whole job, so it has
 * always needed the exemption — but the basename stopped matching the
 * moment the file became a directory, and nine legitimate calls started
 * failing the guard. Naming the directory is what survives the split.
 */
export const SHARED_TESTING_SUITE_PATH_EXEMPT: RegExp =
  /(?:(?:^|[/\\])mcp-shared[/\\]tests[/\\]testing[/\\]|^tests[/\\]testing[/\\])/;

/**
 * The canonical tenant provisioner, at ``packages/tenant/src/provision/``.
 *
 * Twin of :data:`DB_TESTING_LIBRARY_PATH_EXEMPT`, and package-qualified
 * for the same reason: a bare ``src/provision/`` would hand
 * tenant-writing permission to any package that grows a directory by
 * that name.
 *
 * This backs up a ``provision.ts`` basename exemption. That file IS the
 * canonical writer -- the one owner-tier transaction that creates a
 * tenant -- so it has always needed the exemption; the basename stopped
 * matching when the module became a directory and its own INSERTs
 * started failing the rule that exists to protect them.
 */
export const TENANT_PROVISION_PATH_EXEMPT: RegExp =
  /(?:(?:^|[/\\])packages[/\\]tenant[/\\]src[/\\]provision[/\\]|^src[/\\]provision[/\\])/;

/**
 * The canonical tenant lifecycle writer, at
 * ``packages/tenant/src/lifecycle.ts``.
 *
 * Package-qualified rather than a bare basename because
 * ``lifecycle.ts`` already exists four times in this workspace
 * (mcp-shared's shutdown handlers, the browser lifecycle, this
 * guard subsystem's own rules module, and the writer) — a bare
 * basename would hand tenant UPDATE/DELETE permission to three
 * files whose jobs have nothing to do with tenants. The
 * package-relative alternative exists because mcp-guard emits
 * package-relative paths when run from inside a package; it
 * carries the same accepted ambiguity as its siblings above.
 */
export const TENANT_LIFECYCLE_PATH_EXEMPT: RegExp =
  /(?:(?:^|[/\\])packages[/\\]tenant[/\\]src[/\\]lifecycle\.ts$|^src[/\\]lifecycle\.ts$)/;
