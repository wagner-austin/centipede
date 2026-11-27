/**
 * Database + tenancy bans.
 *
 * Rules in this module keep every Postgres interaction on the
 * workspace-canonical boundary:
 *
 *   * ``no-owner-pool-outside-library`` — the BYPASSRLS owner pool
 *     is accessed only from :file:`packages/db/src/testing.ts`.
 *   * ``no-fake-db`` — every Postgres-touching test hits real
 *     ``corvis_test`` (mig 285 lift + PM-89 enforcement).
 *
 * ``cross-tenant-allowlist`` used to live here, banning
 * :func:`withCrossTenantQuery` outside a list of five source-file
 * basenames. The list answered the wrong question: which file makes
 * the call is an implementation detail that moves, while the reason
 * the call may cross tenants is the security-relevant fact. The
 * policy is now the ``CrossTenantPurpose`` type in
 * ``packages/db/src/cross-tenant-purpose.ts`` — a private
 * constructor, so the reviewed members there are the only reasons any
 * caller can name, and a purpose with no caller shows up as a dead
 * export instead of a stale allow-list row.
 *   * ``no-corvis-admin-reference`` — the neutralised bootstrap
 *     super role is unreachable and stays that way.
 *   * ``handrolled-mtg-sql`` — :file:`packages/db/src/meeting-writes/`
 *     is the single canonical writer for ``mtg_*`` tables (DP #1).
 *   * ``no-tenant-guc-predicate-in-sql`` — PM-93 prevention: RLS
 *     is the load-bearing scope; inline
 *     ``tenant_id = current_setting('app.tenant_id')`` silently
 *     hides granted-tenant rows.
 */

import {
  BasenameIntent,
  DB_TESTING_LIBRARY_PATH_EXEMPT,
  GUARD_MODULE_PATH_EXEMPT,
  SHARED_TESTING_SUITE_PATH_EXEMPT,
  buildAllowedBasenamesRegex,
} from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Database + tenancy ban rules, ordered for the aggregator. */
export const DATABASE_RULES: readonly GuardRule[] = [
  {
    // Bans direct access to the BYPASSRLS owner pool outside the
    // canonical library implementation. ``corvis_owner`` has
    // ``BYPASSRLS`` on the live cluster (mig 053) — every owner-
    // pool query sidesteps Row Level Security entirely. Test
    // code that reaches for the owner-pool accessor to dodge
    // an RLS rejection paper-over the very contract the
    // security model is trying to prove. The sanctioned uses
    // are encapsulated
    // in :file:`packages/db/src/testing.ts` as library helpers
    // (``seedTestTenant`` / ``deleteTestTenant`` /
    // ``deleteStaleTestTenants``) that perform owner-only writes
    // (mig 017 leaves tenants writes policy-free). Every other
    // caller must use ``withTenantTransaction`` /
    // ``withAccountTransaction`` / ``withCrossTenantQuery`` so
    // the runtime contract is proven, not bypassed.
    //
    // Pattern matches the imports, the function calls, and the
    // env-loader (loadTestOwnerDatabaseUrl) so the escape
    // surface is closed from both directions.
    name: "no-owner-pool-outside-library",
    pattern: /\b(?:getOwnerPool|loadTestOwnerDatabaseUrl)\s*\(/,
    message:
      "Do not call getOwnerPool / loadTestOwnerDatabaseUrl outside the canonical library at packages/db/src/testing.ts. The owner pool has BYPASSRLS — using it sidesteps the RLS contract. Use the library helpers (seedTestTenant / deleteTestTenant) for tenants-table writes; use withTenantTransaction / withAccountTransaction / withCrossTenantQuery for everything else.",
    pathScope: /(?:^|[/\\])(?:src|tests|scripts)[/\\]/,
    // Exemption matches by basename via :func:`buildAllowedBasenamesRegex`
    // so the scanner's package-relative paths still resolve
    // (the prior literal-prefix regex required ``packages/db/``
    // in the path but ``mcp-guard`` passes paths like
    // ``src/testing.ts`` relative to the package root, so the
    // prefix never matched and the library's own file
    // self-flagged). Allowed basenames:
    //
    //   * ``testing.ts`` — the canonical library at
    //     ``packages/db/src/testing.ts``. The library's
    //     internal calls to :func:`getOwnerPool` are the very
    //     point of the helper; the basename is unique enough
    //     across the workspace that the exemption is sharp.
    //
    // The suite exercising :func:`loadTestOwnerDatabaseUrl` is
    // exempt by DIRECTORY — see
    // :data:`SHARED_TESTING_SUITE_PATH_EXEMPT`. That was the
    // basename ``testing.test.ts`` until the file became
    // ``mcp-shared/tests/testing/``, at which point nine
    // legitimate calls started failing: exactly the shape of
    // mistake the ``cross-tenant-allowlist`` note above already
    // describes, in this same file.
    //   * ``test_testing.test.ts`` — lives at
    //     ``packages/db/tests/`` and exercises the testing
    //     module's internals directly (the ``readCapturedEnv``
    //     pathway demands invoking the otherwise-banned
    //     accessor).
    pathExempt: new RegExp(
      // ``testing.ts`` was a bare basename here and matched THREE
      // files — irvine-parcel's, wiki-search's and mcp-shared's — of
      // which only mcp-shared's declares the owner DSN loader this
      // rule is about. The other two were handed BYPASSRLS-adjacent
      // permission for sharing a filename. Found by
      // ``guard-exemptions-resolve.test.ts`` the first time it ran,
      // which is the whole argument for that test.
      "(?:^|[/\\\\])mcp-shared[/\\\\]src[/\\\\]testing\\.ts$" +
        "|^src[/\\\\]testing\\.ts$" +
        `|${buildAllowedBasenamesRegex(
          ["test_testing.test.ts"],
          BasenameIntent.Identity,
          "no-owner-pool-outside-library",
        ).source}|${GUARD_MODULE_PATH_EXEMPT.source}` +
        `|${DB_TESTING_LIBRARY_PATH_EXEMPT.source}` +
        `|${SHARED_TESTING_SUITE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans hand-rolled DB fakes anywhere in src/, tests/, or
    // scripts/. Twin of the Python ``no-fake-db`` rule in
    // ``mcp_shared_py.guard._check_no_fake_db`` (which catches
    // ``Fake*Connection`` / ``Fake*Cursor`` class defs and
    // ``make_fake_connect_db`` function defs). The TS surface
    // is wider because the canonical client Protocols
    // (``DbClient`` / ``DbPool`` from
    // ``packages/db/src/_test_hooks.ts``) get faked in four
    // shapes: classes named after Postgres concepts
    // (``Fake*Connection`` / ``Cursor`` / ``Pool``), classes
    // declared as ``implements DbPool`` / ``implements DbClient``,
    // factory functions (``createFakeClient``, ``fakePool``,
    // ``makeFakeConnectDb``), and inline object literals typed
    // ``: DbClient`` / ``: DbPool`` whose binding name contains
    // "fake".
    //
    // Workspace canon — same rationale as the Python rule —
    // every Postgres-touching test connects to real
    // ``corvis_test``; an in-memory fake DB drifts away from
    // production semantics (RLS, row shape, error chaining,
    // transaction isolation) and historically masked bugs that
    // only surfaced in deployment. No allowlist — if a future
    // use case needs structural Postgres fakes, the right
    // answer is per-test-tenant transactions against
    // ``corvis_test`` (BEGIN in beforeEach, ROLLBACK in
    // afterEach), not re-introducing fakes.
    //
    // The four alternations are joined with ``|`` so a single
    // line scan flags whichever shape appears. Pattern strings
    // assemble via array-join so the rule's own definition
    // (which contains the literal text "class\\s+Fake" etc.
    // with the escaped backslash, NOT real whitespace) does
    // not match itself.
    name: "no-fake-db",
    pattern: new RegExp(
      [
        "class\\s+Fake\\w*(?:Connection|Cursor|Pool|DbClient|PgClient)\\b",
        "class\\s+Fake\\w+\\s+implements\\s+(?:DbPool|DbClient|PgPool|PgClient|PgPoolInstance)\\b",
        // Function definitions whose return type is one of the
        // banned DB-shaped surfaces and whose name contains
        // fake/Fake. The pattern matches the corvis-db
        // ``DbPool`` / ``DbClient`` Protocols (every
        // backend-side fake) AND the proxy's ``PgPool`` /
        // ``PgClient`` / ``PgPoolInstance`` wrappers from
        // ``mcp-proxy/src/pg-pool.ts`` (the per-tenant pool
        // layer). Caught shapes (literals split with
        // concatenation so the rule does not trip its own
        // definition lines): make + Fake + Pool returning
        // DbPool / PgPoolInstance; create + Fake + Client
        // returning DbClient / PgClient.
        "function\\s+\\w*(?:fake|" + "Fake)\\w*\\s*\\([^)]*\\)\\s*:\\s*(?:Db(?:Pool|Client)|Pg(?:Pool|Client)(?:Instance)?)\\b",
        // Inline ``const/let/var`` bindings whose name
        // contains fake AND whose annotated type is one of
        // the banned surfaces.
        "(?:const|let|var)\\s+\\w*[fF]ake\\w*\\s*:\\s*(?:Db(?:Client|Pool)|Pg(?:Pool|Client)(?:Instance)?)\\b",
        // Function definitions whose name contains fake/Fake AND
        // QueryFn-shaped types in the body or return type. SQL
        // query function aliases (``DispatcherQueryFn``,
        // ``TenantQueryFn``, ``SkillTenantQueryFn``,
        // ``RunIntegerQueryFn``, ``RunMultiCountQueryFn``, etc.)
        // are typed DI seams over real Postgres queries; faking
        // them with canned responses is the same escape-hatch
        // class as faking ``DbPool`` directly. Two shapes:
        //  1. Function NAME contains both fake/Fake and
        //     query/Query (catches ``buildFakeQuery``,
        //     ``createFakeRunIntegerQuery``, ``fakeQuery``).
        //  2. Inline binding annotated ``: \w+QueryFn`` with
        //     fake/Fake in the binding name.
        "function\\s+\\w*(?:fake|" + "Fake)\\w*(?:" + "Query|" + "query)\\w*\\s*\\(",
        "(?:const|let|var)\\s+\\w*[fF]ake\\w*\\s*:\\s*\\w+" + "QueryFn\\b",
        // Helpers whose name combines Fake + Db (the
        // ``createFakeDb`` shape in packages/tenant/tests/fakes.ts —
        // returns an inline object literal with ``query`` /
        // ``tenantQuery`` / ``accountQuery`` fields typed
        // structurally rather than via a nominal DbPool/DbClient.
        // The earlier four patterns required either a nominal type
        // annotation or a ``Query`` in the function name, so this
        // shape slipped through and let the corvis-tenant fakes hide
        // an entire class of RLS-shape bugs from unit tests. Catches
        // ``createFakeDb`` / ``FakeDb`` / ``makeFakeDbConnect`` /
        // ``buildFakeDB`` regardless of return-type annotation.
        // The lowercase ``db`` arm carries a lookbehind because it
        // otherwise matches the letters ``db`` INSIDE a camelCase
        // segment that has nothing to do with a database. Measured
        // 2026-09-24: ``fakeAdbClient``, the adb test fake in
        // phone-mcp, matched as fake + A + db + Client and was
        // reported as a fake DB client. ``Adb``, ``Idb`` and ``Cdb``
        // are all the same shape. Requiring the lowercase form not to
        // follow a capital keeps every intended catch --
        // ``createFakeDbConnect`` and ``buildFakeDB`` match on the
        // camel arms, and an all-lowercase ``fakedb`` still matches
        // here -- while dropping the mid-segment collision. The
        // alternative was an exemption, which would have recorded a
        // fake-DB violation that does not exist and held the rule
        // open for every later type whose name ends in those letters.
        "function\\s+\\w*(?:fake|" + "Fake)\\w*(?:" + "Db|" + "DB|(?<![A-Z])db)\\w*\\s*\\(",
        // Interface declarations whose name contains ``Fake``
        // followed by an unambiguously-DB suffix
        // (Connection / Cursor / Pool / DbClient / PgClient).
        // ``Client`` and ``Pool`` by themselves are ambiguous
        // — credential-loader tests legitimately declare an
        // ``interface FakeClient { apiKey, built }`` for a
        // non-DB auth-module client, for example — so the
        // suffix list requires either the unambiguous Db/Pg
        // prefix (``FakeDbClient`` / ``FakePgClient``) or one
        // of the obviously-DB nouns (``Connection``,
        // ``Cursor``). ``Pool`` stays in the list because in
        // a TS interface context it overwhelmingly means
        // connection pool. The inline-object-literal pattern
        // below catches the actual fake-DB construction
        // regardless of what the wrapping interface is called,
        // so this pattern's job is just the smell test on the
        // interface name itself.
        "interface\\s+\\w*" + "Fake\\w*(?:Connection|Cursor|Pool|" + "Db" + "Client|" + "Pg" + "Client)\\b",
        // Inline object-literal assignments to one of the DB
        // protocol types. Production code constructs DbPool via
        // ``createPgPool(url)`` and DbClient via
        // ``pool.connect()`` — never via an inline ``{ query:
        // async ..., release: ... }`` literal. Any place that
        // does that IS scripting fake query/release behaviour,
        // which is exactly what the rule bans.
        "(?:const|let|var)\\s+\\w+\\s*:\\s*(?:Db(?:Pool|Client)|Pg(?:Pool|Client)(?:Instance)?)\\s*=\\s*\\{",
      ].join("|"),
    ),
    message:
      "Do not define DB fakes — workspace forbids fake DB clients (twin of Python's no-" + "fake-db guard rule in mcp_shared_py.guard). Use real corvis_test connections via the packages/db pattern: BEGIN in beforeEach, ROLLBACK in afterEach so tests don't pollute each other. Banned shapes: any class whose name starts with " + "Fa" + "ke and ends in Connection/Cursor/Pool/DbClient/PgClient; classes that " + "implement Db" + "Pool / Db" + "Client / Pg" + "Pool / Pg" + "Client / Pg" + "PoolInstance with a Fake name prefix; factory functions returning Db(Pool|Client) or Pg(Pool|Client|PoolInstance) whose name contains fake or Fake; inline const/let bindings whose name contains fake annotated as one of those types; functions whose name contains both fake/Fake and Query/query (e.g. " + "build" + "FakeQuery, " + "create" + "FakeRunIntegerQuery — these script canned DB query responses and hide the same row-shape / error-chain regressions as DbPool fakes); inline const/let bindings whose name contains fake annotated as a *QueryFn type; interface declarations named ``" + "Fa" + "ke*Client`` / ``*Pool`` / ``*Connection`` / ``*Cursor`` (the wrapper-interface shape); inline object-literal assignments to DbPool/DbClient/PgPool/PgClient/PgPoolInstance (production never builds these via ``= { ... }`` literals — anything that does is scripting fake query/release behaviour). The proxy's ``PgPoolInstance`` is a wrapper around ``pg.Pool`` (see ``mcp-proxy/src/pg-pool.ts``). The narrow exemption ``NO_FAKE_DB_EXEMPT_BASENAMES`` allow-lists exactly the test files whose job IS failure-injection that real Postgres cannot drive (today: ``pool-lifecycle.test.ts``).",
    pathScope: /(?:^|[/\\])(?:src|scripts|tests)[/\\]/,
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // PM-46 Phase 5 closing-move guard: bans the literal string
    // ``corvis`` + ``_admin`` (split here so the rule's own source
    // does not match itself) in workspace source. The role exists
    // in pg_roles as the cluster bootstrap super (a Postgres-design
    // requirement; cannot be DROPped because it owns the system
    // catalog; cannot have SUPERUSER stripped because of the
    // bootstrap-super source-level guard) but it has been NOLOGINed
    // by mig 059, has no incoming role memberships, and every
    // privilege-conferring attribute except SUPERUSER (immutable)
    // is stripped. Any new ``corvis`` + ``_admin`` reference in
    // src is a smell signal that someone is reaching for the
    // inert role — either to re-arm it (security regression) or
    // to plumb a dependency around it (technical drift). Tests
    // (``tests/``) and history docs are out of scope; mig SQL
    // files (``migrations/``) carry historical REVOKE / GRANT
    // statements that the verifier still parses but are outside
    // this rule's .ts file filter.
    //
    // Pattern uses string concatenation so the rule's own source
    // line does not trip it.
    name: "no-corvis-admin-reference",
    pattern: new RegExp("\\bcorvis" + "_admin\\b"),
    message:
      "Do not reference the literal string ``corvis" + "_admin`` in workspace source. " +
      "The role is neutralized (NOLOGIN, no memberships, all stripped attrs except the immutable " +
      "SUPERUSER) by PM-46 Phase 5 mig 059. Workspace code uses ``corvis_owner`` (migration / DDL role) " +
      "or ``corvis_app`` (runtime role); the bootstrap super is unreachable and should remain so. " +
      "See ENFORCEMENT_AUDIT.md §3.4.3.",
    pathScope: /(?:^|[/\\])src[/\\]/,
  },
  {
    // DP #1 enforcement: ``ingest_meeting`` is the sole writer of
    // ``mtg_meetings`` / ``mtg_agenda_items`` / ``mtg_attachments``
    // / ``mtg_attachment_links`` / ``mtg_votes`` /
    // ``mtg_transcript_segments``. Any direct INSERT or UPDATE
    // against those tables outside the canonical write path
    // (``packages/db/src/meeting-writes/``, migration SQL,
    // migration tests, fixture seed files) is the drift pattern
    // PM-49 was designed to prevent.
    //
    // The canonical writer's tests, migration files, and test seed
    // fixtures legitimately reference these tables by name; the
    // ``pathExempt`` carves them out. Anything else firing this
    // rule is a regression to the four-places-of-truth state the
    // PM-48 → PM-50 cascade explicitly killed.
    name: "handrolled-" + "mtg-sql",
    pattern: new RegExp(
      "(?:INSERT\\s+INTO|UPDATE)\\s+mtg_(?:meetings|agenda_items|attachments|attachment_links|votes|transcript_segments)\\b",
      "i",
    ),
    message:
      "Direct INSERT/UPDATE against mtg_* tables is banned. Route writes through packages/db/src/meeting-writes/ via the canonical ingest_meeting action (watcher/src/actions/ingest-meeting.ts). Single canonical writer per table (DP #1) — the rule that PM-48 → PM-50 committed to and PM-49's mig 070 + jurisdiction-aware writer enforce.",
    pathScope: new RegExp("\\.(?:ts|js)$"),
    pathExempt: new RegExp(
      "(?:" +
      // Canonical production writer — the one directory the
      // rule's message names as the routing target. Path
      // anchored on ``src/meeting-writes/`` so every per-writer
      // file inside the split (``insert-meeting.ts``,
      // ``insert-agenda-item.ts``, ``primary-scoring.ts``,
      // ``reopen-stranded.ts``, etc. — the 2026-06 lift that
      // turned the flat ``meeting-writes.ts`` into a directory)
      // is exempt. Match works whether the guard runs from the
      // workspace root (path arrives as
      // ``packages/db/src/meeting-writes/<x>.ts``) or from
      // ``packages/db/`` cwd (path arrives as
      // ``src/meeting-writes/<x>.ts``).
      "(?:^|[/\\\\])src[/\\\\]meeting-writes[/\\\\]" +
      // Canonical test-seed surface — the ``seedTestMtg*``
      // helpers in ``packages/db/src/testing/`` wrap the
      // production writer plus UPDATE the lifecycle columns
      // (``agenda_status`` / ``minutes_content``) the writer
      // intentionally leaves to the watcher's post-INSERT
      // lifecycle. Same precedent as ``corvis_db/testing.py``
      // for the Python twin: the canonical test surface is
      // the legitimate write category alongside production.
      // Directory-scoped since the 2026-08 split turned the flat
      // ``testing.ts`` into ``testing/`` (the barrel keeps the old
      // import path, hence both alternatives).
      "|(?:^|[/\\\\])src[/\\\\]testing\\.ts$" +
      `|${DB_TESTING_LIBRARY_PATH_EXEMPT.source}` +
      // Migration runner tests legitimately INSERT pre-mig
      // row shape to verify backfill behaviour; routing
      // through the canonical writer would test the writer's
      // CURRENT shape and defeat the migration test's purpose
      // (constraint mechanics + backfill correctness).
      "|(?:^|[/\\\\])test_migrate_[0-9_a-z]+\\.test\\.ts$" +
      // The same category of test, once it grows past one file. A
      // migration test that splits into a directory is still a
      // migration test, but it stops matching the filename pattern
      // above -- so the exemption has to know the directory shape too.
      // Package-qualified, because "any directory called migrate-NNN"
      // is the kind of name-keyed exemption that grants itself to
      // files nobody reviewed.
      "|(?:^|[/\\\\])packages[/\\\\]db[/\\\\]tests[/\\\\]migrate-[0-9]+[a-z0-9-]*[/\\\\]" +
      "|^tests[/\\\\]migrate-[0-9]+[a-z0-9-]*[/\\\\]" +
      // Guard subsystem source + tests — the rule definition
      // and its fixture strings unavoidably carry the trigger
      // pattern verbatim.
      `|${GUARD_MODULE_PATH_EXEMPT.source}` +
      // There was a fourth arm here until 2026-08-26, exempting
      // the basename ``architecture.test.ts`` on the grounds that
      // the workspace-level suite carries the literal SQL pattern
      // as its scan input. It does not, and a grep over the
      // successor files (``tests/architecture/*.test.ts``, the
      // 2026-08-26 split of that monolith) finds no
      // ``INSERT INTO mtg_*`` / ``UPDATE mtg_*`` anywhere: the
      // mtg_votes checks in ``schema-parity.test.ts`` scan for
      // ``CREATE TABLE`` and for Python source, neither of which
      // this pattern matches. So the arm was exempting nothing,
      // and the split would have silently turned it into a
      // basename that matches no file at all. Deleted rather than
      // repointed — an exemption nobody needs is a permission
      // waiting to be inherited.
      ")",
    ),
  },
  {
    // PM-93 prevention: an explicit ``tenant_id =
    // current_setting('app.tenant_id')`` predicate in query SQL is
    // stricter than the ``app_visibility_can_read_tenant`` RLS
    // policy (own tenant + tenant_visibility grants — the
    // pre-mig-291 public-pool arm was removed by
    // ``291_remove_public_pool_auto_visibility.sql``). Nothing
    // errors — the query silently narrows to a subset of what the
    // policy allows, and every granted-tenant row vanishes from the
    // result. The 2026-06-24 hybrid-RRF lift introduced exactly
    // this into ``searchDocuments`` and hid all 19k civic documents
    // from doc_search for 8 days (PM-93).
    //
    // RLS is the load-bearing scope check (PM-63); read SQL must
    // not carry its own tenant predicate. When index pushdown
    // makes RLS-scoped SQL too slow, the sanctioned shape is a
    // BYPASSRLS-owned SECDEF reader (migs 215 / 277) — never an
    // inline predicate.
    //
    // The negative lookahead skips comment lines (docstrings that
    // QUOTE the policy SQL are legitimate); the lookbehind skips
    // differently-named columns (``owner_tenant_id`` /
    // ``consumer_tenant_id`` in visibility.ts carry their own
    // documented semantics). Pattern is split with concatenation
    // so this rule's own source does not self-match; the fixture
    // strings in the tests fall outside the src/scripts pathScope.
    name: "no-tenant-guc" + "-predicate-in-sql",
    pattern: new RegExp(
      "^(?!\\s*(?:\\*|//))" +
        ".*(?<![A-Za-z_])" +
        "tenant_id\\s*=\\s*(?:NULLIF\\(\\s*)?" +
        "current_setting\\('app\\." +
        "tenant_id'",
    ),
    message:
      "Do not compare tenant_id to current_setting('app.tenant_id') in query SQL — the RLS policy (app_visibility_can_read_tenant) is the load-bearing scope and also admits tenant_visibility-granted tenants (the pre-mig-291 public-pool arm is gone); an inline predicate silently hides every granted-tenant row (PM-93, 2026-06-24 doc_search regression). Rely on RLS (PM-63); if index pushdown requires explicit scoping, use a BYPASSRLS-owned SECDEF reader (migs 215/277 worked examples).",
    pathScope: /(?:^|[/\\])(?:src|scripts)[/\\]/,
  },
];
