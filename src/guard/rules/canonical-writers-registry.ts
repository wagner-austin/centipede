/**
 * Canonical-writer bans for the registry-of-record tables.
 *
 * Rules in this module keep every mutation of a registry-of-record
 * table on its single canonical writer. Twin of the DP #1 discipline
 * enforced by ``handrolled-mtg-sql`` in ``database.ts``:
 *
 *   * ``no-direct-skills-mutation`` — every file-sourced skill row
 *     traces to the registry via the canonical writer.
 *   * ``no-direct-watcher-configs-mutation`` — every DB-resident
 *     watcher declared in the source-registry (PM-89); INSERT INTO
 *     watcher_configs / mtg_bodies only from the codegen-emitted
 *     SQL + the ``watcher_writes`` / ``meeting_writes`` chokepoints.
 *   * ``no-direct-is-primary-assignment`` — the partial unique
 *     index in mig 209 enforces "exactly one primary per (body_id,
 *     date)"; ``mtg_meetings.is_primary`` is managed by
 *     :func:`_redesignatePrimaryForBodyDate` in the canonical
 *     writer.
 *
 * The tenancy rules are ``canonical-writers-tenancy.ts`` and the
 * state-machine rules ``canonical-writers-state-machines.ts``;
 * ``index.ts`` spreads the three in the order the pin test fixes.
 */

import {
  DB_TESTING_LIBRARY_PATH_EXEMPT,
  GUARD_MODULE_PATH_EXEMPT,
  TENANT_PROVISION_PATH_EXEMPT,
} from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Registry-of-record canonical-writer bans, ordered for the aggregator. */
export const REGISTRY_WRITER_RULES: readonly GuardRule[] = [
  {
    // Bans direct INSERT INTO / DELETE FROM skills in ``src/`` and
    // ``scripts/`` so every file-sourced skill row traces to the
    // registry via the canonical writer.
    //
    // The failure this prevents is specific and has already
    // happened: an operational script published a subset of local
    // skills behind an unlogged env filter, with no record on the
    // row of what produced it. 17 of 22 skills silently went
    // unpublished and 2 more served text that had been edited
    // weeks earlier. A second writer reintroduces exactly that —
    // rows nothing can classify and no reconciliation can repair.
    //
    // Twin of ``no-direct-tenants-mutation`` below: same shape,
    // same enforcement triangle (guard rule + architecture test at
    // ``packages/db/tests/test_skills_matches_registry.test.ts`` +
    // boot check ``assertSkillMountMatchesRegistry`` + MCP-tool
    // rejection in ``skill-sync-tool.ts``).
    //
    // Exemptions:
    //   * ``skill-sync.ts`` (packages/tenant/src/) — the canonical
    //     writer.
    //   * ``skill-hooks.ts`` (mcp-proxy/src/) — the ``skill_create``
    //     path, which mints ``origin = 'authored'`` rows the sync
    //     never touches. Its INSERT hard-codes the origin literal
    //     precisely so it cannot produce a file-sourced row.
    //   * ``provision.ts`` (packages/tenant/src/) — seeds a
    //     tenant's private starter skills from its preset. Also
    //     ``origin = 'authored'`` by construction: those rows are
    //     owned by the provisioned tenant and are never a
    //     projection of the operator's mount, so the sync neither
    //     reads nor retires them.
    //   * ``testing.ts`` (mcp-shared/src/) — the test-tenant
    //     teardown cascade, which clears every child table before
    //     deleting a test tenant. Same exemption the sibling
    //     ``no-direct-tenants-mutation`` rule already grants it, for
    //     the same reason: this is a sanctioned deletion boundary
    //     that enumerates tables rather than owning any one of them.
    //   * ``skills.ts`` (mcp-shared/src/source-registry/) — the
    //     registry module, whose header documents this very rule and
    //     therefore names the statement it bans.
    //   * guard subsystem source — this rule's own definition and
    //     its test fixtures.
    //
    // String concatenation in the regex source + literal name keeps
    // this rule from firing on itself during a self-scan.
    name: "no-direct-skills" + "-mutation",
    pattern: new RegExp(
      "(?:INSERT" + " " + "INTO|DELETE" + " " + "FROM) skills\\b",
    ),
    message:
      "Do not write INSERT INTO skills / DELETE FROM skills directly in src/ or scripts/. Route through syncSharedSkills (packages/tenant/src/skill-sync.ts), the canonical writer that reconciles the skills mount against mcp-shared/src/source-registry/skills.ts inside one owner-tier transaction. Every published skill traces to a RegisteredSkill entry with an explicit shared flag and a written basis. A second write path produces rows with no provenance, which is the defect the registry exists to prevent.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        "(?:^|[/\\\\])(?:skill-sync\\.ts|skill-hooks\\.ts" +
        "|provision\\.ts|testing\\.ts|skills\\.ts)$" +
        // The provisioner seeds a preset's starter skills. Scoped by
        // directory because that module became one, and the
        // ``provision.ts`` basename above stopped reaching its
        // INSERTs the moment it did.
        `|${TENANT_PROVISION_PATH_EXEMPT.source}` +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct INSERT INTO watcher_configs / mtg_bodies in
    // ``src/`` and ``scripts/`` so every DB-resident watcher is
    // declared in the source-registry first. The Phase 3
    // architecture test in
    // ``packages/db/tests/test_watcher_configs_matches_registry.test.ts``
    // is the runtime twin (asserts every DB row has a registry
    // entry, post-mig); this rule is the compile-time twin
    // (prevents adding new direct-INSERT code paths that would
    // produce DB rows the architecture test would then flag as
    // ghosts). Together they close the watcher_configs / mtg_bodies
    // drift class on both sides.
    //
    // Allowlist (basename) covers the small set of files that
    // legitimately need to emit / execute these INSERTs:
    //
    //   * ``meeting-writes.ts`` / ``watcher-writes.ts`` (under
    //     ``packages/db/src/``) — canonical chokepoint writers
    //     for the ``mtg_*`` family; the only TS site that
    //     issues runtime INSERTs into ``mtg_bodies``.
    //   * ``watcher/src/hooks/`` — the watcher service's MCP-tool
    //     handler that owns the live ``watcher_create`` INSERT INTO
    //     watcher_configs path. Phase 6 of the registry refactor
    //     adds a registry-membership check pre-INSERT in this same
    //     directory so the canonical writer cannot author ghosts.
    //     Scoped to the directory, not the basename: the entry here
    //     used to read ``hooks.ts``, which exempted all 28 files of
    //     that name across the workspace.
    //   * ``packages/document-categories-codegen/src/`` — the migration
    //     generator that EMITS the INSERT INTO statements as static SQL text.
    //     It doesn't execute them; it writes them into
    //     ``.sql`` files the migration runner applies.
    //   * guard subsystem source (matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`) — rule's own
    //     definition + test fixtures.
    //
    // ``.sql`` files are out of scope automatically because the
    // ``pathScope`` is ``src|scripts``-only; ``packages/db/migrations``
    // is the canonical SQL home and the only place these INSERTs
    // can live.
    //
    // String concatenation in the regex source keeps this rule's
    // own definition from triggering when scanning itself.
    name: "no-direct-watcher-configs" + "-mutation",
    pattern: new RegExp(
      "INSERT" + " " + "INTO " + "(?:watcher_configs|mtg_bodies)\\b",
    ),
    message:
      "Do not write INSERT INTO watcher_configs / mtg_bodies directly in src/ or scripts/. Declare the body + watcher entries in packages/civic-sources/src/source-registry/<jurisdiction>.ts and let the codegen emit the migration (reserve a number with task_migration_reserve, then, in packages/document-categories-codegen, npm run generate-document-categories -- --emit-onboarding <jurisdiction>.<body> --file <reserved filename> --reserved \"<the -- Reserved: line>\"). The architecture test in packages/db/tests/test_watcher_configs_matches_registry.test.ts asserts the DB matches the registry — adding a direct INSERT would produce a ghost the test would flag.",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        // The ``meeting-writes/`` directory carries the split
        // canonical writer (post-2026-06 lift from flat
        // ``meeting-writes.ts`` to a per-writer directory).
        // Match any file under it so every split writer file
        // stays exempt without listing them one-by-one.
        "(?:^|[/\\\\])meeting-writes[/\\\\]" +
        // The watcher's ``src/hooks/`` directory carries the split
        // watcher_create writer (lifted from a flat ``hooks.ts``).
        // Matched as a directory for the same reason as
        // ``meeting-writes/`` above, and qualified by package because
        // the entry it replaces was the bare basename ``hooks.ts`` --
        // which exempted all 28 files of that name across the
        // workspace, not the one that needed it. That is the same
        // defect that retired NO_FAKE_DB_EXEMPT_BASENAMES: a basename
        // is not a path. Both alternatives exist because mcp-guard
        // emits workspace-relative paths from the root and
        // package-relative paths from inside a package.
        "|(?:^|[/\\\\])watcher[/\\\\]src[/\\\\]hooks[/\\\\]" +
        "|^src[/\\\\]hooks[/\\\\]" +
        "|(?:^|[/\\\\])watcher-writes\\.ts$" +
        // The migration generator, which EMITS these INSERTs as
        // static SQL text rather than executing them. Its whole src is
        // the generator since it became a workspace of its own
        // (packages/document-categories-codegen, board task
        // 19bc6d34), so the package's src is matched, by the
        // workspace-relative path the runner gives every rule.
        "|(?:^|[/\\\\])packages[/\\\\]document-categories-codegen[/\\\\]src[/\\\\]" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
  {
    // Bans direct assignment to ``mtg_meetings.is_primary``
    // outside the canonical writer + the two mig test files
    // that legitimately seed mixed primary states.
    //
    // Why: the column is managed by
    // :func:`_redesignatePrimaryForBodyDate` in
    // ``packages/db/src/meeting-writes/`` — every write
    // through ``insertMtgMeetingWithDedup`` re-runs the
    // designation inside the caller's transaction, and the
    // partial unique index
    // ``mtg_meetings_one_primary_per_body_date`` (mig 209)
    // enforces "exactly one primary per (body_id, date)" at
    // the DB layer. Direct ``is_primary = true|false``
    // assignment from elsewhere risks:
    //
    //   * Creating a second primary in a cluster (the partial
    //     unique index would fail noisily — OK as a backstop
    //     but the chokepoint catches it earlier).
    //   * Skipping the score-based designation so a notice or
    //     sub-meeting becomes primary, breaking back-link
    //     resolution for transcripts + minutes.
    //   * Diverging from the writer's invariants in ways the
    //     redesignation helper would otherwise normalize.
    //
    // The rule fires on raw ``is_primary = true|false``
    // assignment in source + test code. SQL fixtures in the
    // two mig test files that explicitly seed multi-primary
    // / partial-unique-violation states (test_migrate_209 +
    // test_migrate_211) are exempted via path match — those
    // tests need the raw shape to drive the constraint
    // checks. ``meeting-writes.ts`` itself is exempted
    // because it OWNS the column (Step 3a + 3b of
    // ``_redesignatePrimaryForBodyDate`` issue raw SQL
    // ``SET is_primary = false`` / ``SET is_primary = true``
    // statements via the chokepoint).
    //
    // Pattern matches the SQL assignment shape
    // ``SET is_primary = <expr>`` — the only direct way
    // production / test code drives the column outside the
    // canonical writer's redesignation helper. The ``SET ``
    // anchor narrows scope so SELECT/WHERE comparisons
    // (``AND is_primary = true``), object-literal fixtures
    // (``{ is_primary: true }`` — colon, not equals), test
    // names that mention the column, and comments that quote
    // the column do NOT trip the rule. String-concatenated so
    // this rule's own pattern source does not self-match.
    name: "no-direct-is" + "-primary-assignment",
    pattern: new RegExp("\\bSET\\s+is" + "_primary\\s*=", "i"),
    message:
      "Do not assign mtg_meetings.is_primary directly. The column is managed by _redesignatePrimaryForBodyDate in packages/db/src/meeting-writes/ and enforced by the partial unique index from mig 209. If you need to drive primary state in a test, route through insertMtgMeetingWithDedup (the canonical writer) so the cluster's designation stays consistent with the production code's scoring.",
    pathScope: /(?:^|[/\\])(?:src|tests)[/\\]/,
    pathExempt: new RegExp(
      "(?:" +
        // Canonical writer directory (post-2026-06 lift split
        // the flat ``meeting-writes.ts`` into a directory of
        // per-writer files — ``insert-meeting.ts`` owns
        // ``_redesignatePrimaryForBodyDate`` Step 3a/3b now).
        "(?:^|[/\\\\])meeting-writes[/\\\\]" +
        "|(?:^|[/\\\\])(?:testing\\.ts" +
        "|test_migrate_209.+\\.test\\.ts" +
        "|test_migrate_211.+\\.test\\.ts" +
        "|211_backfill_meeting_primary_and_reconcile_vault_links\\.sql)$" +
        // The db test-fixture library, for the same reason the
        // ``testing.ts`` basename above is listed:
        // ``forceClearDedupPrimaryForTest`` drives the column
        // deliberately so a test can reproduce a multi-primary
        // cluster. Directory-scoped since the 2026-08 split.
        `|${DB_TESTING_LIBRARY_PATH_EXEMPT.source}` +
        `|${GUARD_MODULE_PATH_EXEMPT.source}` +
        ")",
    ),
  },
];
