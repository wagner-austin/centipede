/**
 * Test hygiene bans.
 *
 * Rules in this module police five distinct test-file smells:
 *
 *   * ``no-test-mocks`` — vitest/jest mock APIs are banned. Use
 *     ``setXxxHooks`` DI.
 *   * ``no-manual-test-rollback-helper`` — the 2026-05-10 corvis
 *     schema-drift incident traced to hand-maintained
 *     ``rollback(client)`` helpers that ran DDL outside a
 *     transaction. Wrap ``applyMigXX`` in BEGIN/ROLLBACK.
 *   * ``no-weak-assertions`` — ``.toBeDefined`` / ``.toBeTruthy`` /
 *     ``.toBeFalsy`` / ``.not.toThrow`` / ``expect.anything`` /
 *     ``expect.any`` / ``expect(typeof X)`` are banned; every test
 *     must verify actual behaviour.
 *   * ``no-fake-http-fetch`` — hand-rolled ``FetchFn`` fakes are
 *     banned; use the localhost-server fixture in
 *     ``mcp-shared/tests/clients/stub-http-server.ts``.
 *   * ``no-monkey-patching-globals`` — TS twin of the Python
 *     ``monkeypatch.X(...)`` ban; tests must use ``setXxxHooks``
 *     DI rather than mutating process / console / globalThis.
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Test-hygiene ban rules, ordered for the aggregator. */
export const TEST_HYGIENE_RULES: readonly GuardRule[] = [
  {
    // Bans vitest mocks/spies in test files. Tests must use the
    // _test_hooks DI pattern: production sets real hooks at
    // startup, tests set fakes.
    name: "no-test-mocks",
    pattern: /\b(?:vi|jest)\.(?:mock|spyOn)\(/,
    message:
      "Do not use vi.mock/vi.spyOn/jest.mock/jest.spyOn — use the _test_hooks dependency-injection pattern instead.",
    pathScope: /(?:^|[/\\])tests[/\\]/,
  },
  {
    // Bans hand-maintained `rollback(client)` helpers in migration
    // tests. The 2026-05-10 schema-drift incident was caused by tests
    // applying migration DDL non-transactionally and then calling a
    // manual `rollback()` helper to undo it — `rollback()` ran
    // unconditionally and dropped the production schema if the
    // migration was already applied to corvis_test. The right
    // primitive is the database's own ROLLBACK: every migration test
    // wraps its applyMigXX in BEGIN/ROLLBACK and lets the tx revert
    // schema + data atomically. PostgreSQL is fully transactional for
    // DDL — ALTER TABLE, CREATE FUNCTION, CREATE ROLE, GRANT/REVOKE,
    // and DO $$ RAISE EXCEPTION $$ blocks all roll back cleanly.
    //
    // Pattern matches a function named `rollback*` (with optional
    // `Migration` infix and optional digits) taking a DbClient-shaped
    // parameter — the structural signature of the bad pattern.
    name: "no-manual-test-rollback-helper",
    // Match function definitions whose name pattern signals
    // "manually undo schema changes": rollback / undo / revert /
    // teardown / cleanup / drop / unapply, optionally with a
    // Migration / Mig infix and optional trailing digits. First
    // parameter must be DB-client-shaped (DbClient / DbPool /
    // PgClient / PgPool / DbConnection / PgConnection) so we don't
    // false-flag app-level rollback helpers (saga compensators,
    // form-state undo, etc.).
    // Two name shapes signal "manually undo migration state":
    //   1. Direct rollback verbs: rollback / undo / revert.
    //   2. Broader verbs (teardown / cleanup / drop / unapply) ONLY
    //      when combined with a Migration / Mig infix — otherwise
    //      they match legitimate per-test data-cleanup helpers
    //      (e.g. ``cleanup_test_tenant`` deletes tenant rows, not
    //      schema). The Mig / Migration tag makes the migration-
    //      undoing intent explicit.
    pattern: /(?:async\s+)?function\s+(?:(?:rollback|undo|revert)\w*|(?:teardown|cleanup|drop|unapply)\w*(?:Migration|Mig)\w*)\s*\(\s*\w+\s*:\s*(?:Db|Pg)\w*\b/,
    message:
      "Do not hand-maintain a rollback/undo/revert/teardown/cleanup/drop helper that issues DDL outside a transaction — wrap every applyMigXX call in `await client.query(\"BEGIN\")` / `await client.query(\"ROLLBACK\")` instead. PostgreSQL is transactional for DDL, so the database's own ROLLBACK reverts schema + data atomically. The manual-helper pattern caused the 2026-05-10 corvis_test schema-drift incident by destroying production schema when the migration was already applied.",
    pathScope: /(?:^|[/\\])tests[/\\]/,
  },
  {
    // Bans weak test assertions that pass without verifying actual
    // behavior. Each pattern fires for a real reason:
    //
    //   .toBeDefined()      — passes for any non-undefined value, so
    //                         a refactor that returns the wrong shape
    //                         still passes. Replace with a specific
    //                         value/structure assertion or with an
    //                         explicit `if (x === undefined) throw`
    //                         narrowing block (the throw is the
    //                         assertion).
    //   .toBeTruthy()       — passes for any truthy value (1, "x",
    //                         {}). Replace with the exact value.
    //   .toBeFalsy()        — passes for any falsy value (0, "",
    //                         null, undefined, NaN). Replace with
    //                         the exact value.
    //   .not.toThrow()      — proves the wrapper resolved, not that
    //                         the function actually does what the
    //                         test name claims. Just call the
    //                         function — if it throws the test fails.
    //   expect.anything()   — matcher that accepts any non-null,
    //                         non-undefined value. Same problem as
    //                         .toBeDefined().
    //   expect.any(...)     — matcher that accepts any value of the
    //                         given type. Same class of weakness.
    //   expect(typeof X)    — typeof checks pass for whole categories
    //                         of values rather than the actual one.
    //                         For deterministic values, assert the
    //                         exact value. For non-deterministic
    //                         (timestamps, IDs), use Number.isInteger
    //                         + range bounds, regex match, etc.
    //
    // No allowlist. Every test must verify actual behavior.
    name: "no-weak-assertions",
    pattern: new RegExp(
      "\\.toBeDefined\\(\\)" +
        "|\\.toBeTruthy\\(\\)" +
        "|\\.toBeFalsy\\(\\)" +
        "|\\.not\\.toThrow\\(\\)" +
        "|\\bexpect\\.anything\\s*\\(\\)" +
        "|\\bexpect\\.any\\s*\\(" +
        "|\\bexpect\\s*\\(\\s*typeof\\s+",
    ),
    message:
      "Do not use weak test assertions (.toBeDefined / .toBeTruthy / .toBeFalsy / .not.toThrow / expect.anything / expect.any / expect(typeof X)). Replace with a specific value, structural shape, regex match, or an explicit `if (x === undefined) throw` narrowing block.",
    pathScope: /(?:^|[/\\])tests[/\\]/,
  },
  {
    // Bans test files from declaring hand-rolled fake fetch
    // functions typed as `FetchFn` (or any `*FetchFn` Protocol
    // alias). The fake-fetch pattern hides every wire-shape
    // regression class — a missing ``url.searchParams.set``
    // call, a wrong Content-Type assertion, an
    // ``encodeURIComponent`` gap on a job id with a ``/`` in
    // it. The lift to a real ``node:http`` server bound to
    // ``127.0.0.1:<random_port>`` (see
    // ``mcp-shared/tests/clients/stub-http-server.ts``) catches
    // all of those by exercising the production fetch path
    // end-to-end.
    //
    // The pattern matches ``: FetchFn = async``-shaped
    // assignments (the canonical hand-rolled-fake shape):
    // production wiring uses ``: FetchFn = fetch`` (defaulting
    // to globalThis.fetch) which doesn't include ``async``.
    // Built with string concatenation so this rule's own
    // definition doesn't match itself.
    name: "no-fake-http-fetch",
    pattern: new RegExp(
      [
        // Original shape: typed assignment to a FetchFn Protocol
        // alias, e.g. ``const myFn: ApiFetchFn = async (...) => ...``.
        ":\\s*\\w*Fetch" + "Fn\\s*=\\s*async\\b",
        // Bare-binding shape: ``const fakeFetch = async (...) => ...``
        // / ``let buildFakeFetch = async (...) => ...``. No type
        // annotation — relies on the binding name containing
        // ``fake``/``Fake`` AND ``fetch``/``Fetch``. Production
        // wiring never has both substrings in the same identifier
        // (real fetch is just ``fetch`` from ``globalThis``).
        "(?:const|let|var)\\s+\\w*(?:[Ff]ake)\\w*[Ff]etch\\w*\\s*=\\s*async\\b",
      ].join("|"),
    ),
    message:
      "Do not hand-roll a fake FetchFn / OnBaseFetchFn / ApiFetchFn — use the localhost-server fixture (mcp-shared/tests/clients/stub-http-server.ts) and let the production client run real fetch against 127.0.0.1:<random_port>. The fake-fetch pattern hides Content-Type / URL-escape / transport-level regressions.",
    pathScope: /(?:^|[/\\])tests[/\\]/,
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // Twin of the Python ``monkeypatch.X(...)`` ban enforced by
    // ``mcp_shared_py.guard._check_imports``. Bans raw
    // monkey-patching of process / console / globalThis in tests
    // — the same effect Python's pytest ``monkeypatch`` fixture
    // provides, banned for the same reason: tests must use
    // ``setXxxHooks`` DI to swap behavior instead of mutating
    // globals.
    //
    // Matches four banned shapes:
    //   1. ``Object.defineProperty(process, ...`` /
    //      ``Object.defineProperty(console, ...`` /
    //      ``Object.defineProperty(globalThis, ...`` — typed
    //      property redefinition.
    //   2. ``process.exit = ...`` — direct exit-handler swap.
    //   3. ``process.stderr.X = ...`` / ``process.stdout.X = ...``
    //      — stream-write hijack.
    //   4. ``console.X = ...`` — any console-method swap.
    //
    // Does NOT match env-record mutation (``process.env``-bracket
    // / ``process.env``-dot key assignment, or ``delete`` on the
    // same) — env mutation is a different category (it manipulates
    // process state, not the process / console API surface) and
    // remains allowed for tests that need to exercise env-driven
    // code paths.
    //
    // No allowlist. Every legitimate test path has a setXxx DI
    // hook alternative; if a test needs to verify the production-
    // default wiring of a global, the canonical pattern is
    // ``expect(hooks.X).toBe(global.X)`` (identity check on the
    // factory output), not monkey-patching the global at test
    // time.
    name: "no-monkey-patching-globals",
    pattern: new RegExp(
      "(?:" +
        "Object" +
        "\\.defineProperty\\s*\\(\\s*(?:process|console|globalThis)\\b" +
        "|" +
        "process" +
        "\\.exit\\s*=" +
        "|" +
        "process" +
        "\\.stderr\\.\\w+\\s*=" +
        "|" +
        "process" +
        "\\.stdout\\.\\w+\\s*=" +
        "|" +
        "console" +
        "\\.\\w+\\s*=" +
        ")",
    ),
    message:
      "Do not monkey-patch process / console / globalThis in tests. Use setXxxHooks DI to swap behavior; for verifying production-default wiring of a global, assert identity via expect(hooks.X).toBe(global.X) on the factory output. Twin of the Python monkeypatch.X(...) ban in mcp_shared_py.guard.",
    pathScope: /(?:^|[/\\])tests[/\\]/,
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // Bans session-scoped database preparation in a per-file setup
    // file. The stale-tenant sweep is idempotent and cross-tenant:
    // running it from tests/setup.ts means running it once per test
    // FILE, which re-sweeps an already-swept database and gives each
    // of those runs its own 10s hook timer. Measured 2026-09-21
    // (board task e6a5c4d9): 216 executions in one mcp-proxy suite,
    // 3 files failed on the timer, and the sweep's own query was
    // 0.205ms over a 13-row table with nothing to delete.
    //
    // The sanctioned home is the globalSetup — once per session, in
    // the parent process, before any worker forks — which the
    // ``vitest-globalsetup-required`` check requires every
    // corvis_test-bound package to register.
    name: "no-session-sweep-in-setup-file",
    pattern: /\brunStaleTestTenantSweep\s*\(|\bdropStaleTestRunnerObjects\s*\(/,
    message:
      "Do not run the session-scoped corvis_test sweeps from tests/setup.ts — a setup file runs once per test FILE, so the sweep re-runs per file and carries a 10s hook timer each time (board task e6a5c4d9). They belong in the globalSetup (packages/db/src/testing-global-setup.ts), which vitest runs once per session in the parent process.",
    pathScope: /(?:^|[/\\])tests[/\\]setup\.ts$/,
  },
];
