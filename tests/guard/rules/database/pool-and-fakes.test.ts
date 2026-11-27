/**
 * The owner-pool boundary and the no-fake-db rule.
 */

import {
  describe,
  expect,
  it,
} from "vitest";
import {
  RULES,
} from "../../../../src/guard/rules/index.js";
import {
  checkContent,
} from "../../../../src/guard/runner.js";

describe("no-owner-pool-outside-library rule", () => {
  const ruleName = "no-owner-pool-outside-library";

  it("flags getOwnerPool( in a random src file", () => {
    const content = "const pool = getOwnerPool();\n";
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags loadTestOwnerDatabaseUrl( outside the library", () => {
    const content = "const url = loadTestOwnerDatabaseUrl();\n";
    const violations = checkContent(content, "src/other.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag calls inside packages/db/src/testing/ (canonical library)", () => {
    // The path here used to be the flat ``packages/db/src/testing.ts``,
    // which has not existed since that 2,220-line module became a
    // directory. The assertion kept passing anyway — on a bare
    // ``testing.ts`` basename elsewhere in the rule, which also
    // exempted irvine-parcel's and wiki-search's files of that name.
    // Removing the basename is what exposed this: the test was
    // pinning a path that was gone, and reporting success.
    const content = "const pool = getOwnerPool();\n";
    for (const path of [
      "packages/db/src/testing/env.ts",
      "packages/db/src/testing/doubles.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("does NOT flag the mcp-shared testing suites under tests/testing/", () => {
    // Exercising loadTestOwnerDatabaseUrl is that suite's whole job.
    // This was a basename match on ``testing.test.ts`` until the file
    // became a directory, at which point nine legitimate calls started
    // failing the guard.
    const content = "const url = loadTestOwnerDatabaseUrl();\n";
    for (const path of [
      "mcp-shared/tests/testing/database-url.test.ts",
      "tests/testing/database-url.test.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag a tests/testing/ directory outside mcp-shared", () => {
    // The paired half. An exemption's job is to make something NOT
    // fire, so an over-broad one emits no signal at all — this is the
    // assertion that fails if the directory pattern stops naming the
    // package.
    const content = "const url = loadTestOwnerDatabaseUrl();\n";
    const violations = checkContent(
      content,
      "watcher/tests/testing/database-url.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the db test-fixture library modules under packages/db/src/testing/", () => {
    // The library's own internal getOwnerPool calls are the point of
    // the helper. Covered by a basename match on ``testing.ts`` until
    // that file became a directory in the 2026-08 split.
    const content = "const pool = getOwnerPool();\n";
    const violations = checkContent(
      content,
      "packages/db/src/testing/tenant-seeders.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the db test-fixture library when the guard runs from packages/db cwd", () => {
    const content = "const pool = getOwnerPool();\n";
    const violations = checkContent(
      content,
      "src/testing/pools.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("DOES flag another package's src/testing/ — BYPASSRLS is not inherited by directory name", () => {
    // This is the assertion that keeps the exemption a scope. The
    // owner pool has BYPASSRLS; a bare ``src/testing/`` match would
    // grant it to any package that later grows that directory.
    const content = "const pool = getOwnerPool();\n";
    const violations = checkContent(
      content,
      "watcher/src/testing/helpers.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// no-fake-db
// ---------------------------------------------------------------------------

describe("no-fake-db rule", () => {
  const fakeDbRule = RULES.find((r) => r.name === "no-fake-db");
  // Build the offending literals at runtime via string concatenation
  // so this test file's own source does not trip the rule.
  const FAKE = "Fa" + "ke";
  const FAKE_LOWER = "fa" + "ke";
  const CREATE_FAKE_CLIENT = "createFa" + "keClient";

  it("is registered in RULES", () => {
    expect(fakeDbRule?.name).toBe("no-fake-db");
  });

  it("flags `class " + FAKE + "Connection` in tests/", () => {
    const content = `class ${FAKE}Connection { close(): void {} }\n`;
    const violations = checkContent(content, "tests/db.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `class " + FAKE + "Cursor` in src/", () => {
    const content = `class ${FAKE}Cursor { execute() {} }\n`;
    const violations = checkContent(content, "src/cursor.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `class " + FAKE + "Pool` in scripts/", () => {
    const content = `class ${FAKE}Pool { connect() {} }\n`;
    const violations = checkContent(content, "scripts/pool.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `class " + FAKE + "X implements DbPool` in tests/", () => {
    const content = `class ${FAKE}MyPool implements DbPool {\n}\n`;
    const violations = checkContent(content, "tests/pool.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `class " + FAKE + "X implements DbClient` in tests/", () => {
    const content = `class ${FAKE}Inner implements DbClient {\n}\n`;
    const violations = checkContent(content, "tests/client.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `function " + CREATE_FAKE_CLIENT + "` in tests/", () => {
    const content = `function ${CREATE_FAKE_CLIENT}(): DbClient { return null as never; }\n`;
    const violations = checkContent(content, "tests/db.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `function " + FAKE_LOWER + "Pool` in tests/", () => {
    const content = `function ${FAKE_LOWER}Pool(): DbPool { return null as never; }\n`;
    const violations = checkContent(content, "tests/pool.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `const " + FAKE_LOWER + "Client: DbClient` inline literal in tests/", () => {
    const content = `const ${FAKE_LOWER}Client: DbClient = { query: async () => null as never, release: () => {} };\n`;
    const violations = checkContent(content, "tests/inline.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags a lowercase " + FAKE_LOWER + "db factory, which is a real fake-DB name", () => {
    // Pins the arm the lookbehind below narrows: an all-lowercase
    // name still matches, so narrowing the mid-segment collision did
    // not cost a genuine catch.
    const content = `function ${FAKE_LOWER}db(): unknown { return null; }\n`;
    const violations = checkContent(content, "tests/db.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("does NOT flag `" + FAKE_LOWER + "AdbClient` — the letters db inside a camelCase segment", () => {
    // Measured 2026-09-24 against phone-mcp's adb test fake. The
    // pattern read it as fake + A + db + Client and reported an adb
    // client as a fake DATABASE client. Adb, Idb and Cdb are all this
    // shape. The rule protects Postgres; nothing here touches it.
    const content = `function ${FAKE_LOWER}AdbClient(): AdbClient { return null as never; }\n`;
    const violations = checkContent(content, "tests/_test-hooks.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("still flags `" + FAKE_LOWER + "DbConnect`, the camelCase shape the arm exists for", () => {
    const content = `function ${FAKE_LOWER}DbConnect(): unknown { return null; }\n`;
    const violations = checkContent(content, "tests/db.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("does NOT flag `class FakeError` (non-DB suffix)", () => {
    const content = `class FakeError extends Error {}\n`;
    const violations = checkContent(content, "tests/errors.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `const fake: FakeClient` when FakeClient is not a DB protocol", () => {
    const content = `const fake: FakeClient = { apiKey: "x", token: "y" };\n`;
    const violations = checkContent(content, "tests/cred.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `class RealPool implements DbPool` (no Fake prefix)", () => {
    const content = `class RealPool implements DbPool {}\n`;
    const violations = checkContent(content, "tests/pool.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("is scoped to src/scripts/tests — not flagged from a path outside scope", () => {
    const content = `class ${FAKE}Connection {}\n`;
    const violations = checkContent(content, "vendor/lib.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  // -------------------------------------------------------------------------
  // QueryFn function-type fakes — the SQL-aware DI seam variant
  // -------------------------------------------------------------------------

  const BUILD_FAKE_QUERY = "build" + FAKE + "Query";
  const FAKE_RUN_INTEGER_QUERY = "create" + FAKE + "RunIntegerQuery";

  it("flags `function " + BUILD_FAKE_QUERY + "` in tests/ (QueryFn fake)", () => {
    const content = `function ${BUILD_FAKE_QUERY}(): { fn: DispatcherQueryFn } { return null as never; }\n`;
    const violations = checkContent(content, "tests/dispatcher.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `function " + FAKE_RUN_INTEGER_QUERY + "` in tests/", () => {
    const content = `export function ${FAKE_RUN_INTEGER_QUERY}(): { fn: RunIntegerQueryFn } { return null as never; }\n`;
    const violations = checkContent(content, "tests/fakes.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `const " + FAKE_LOWER + "Query: DispatcherQueryFn` in tests/", () => {
    const content = `const ${FAKE_LOWER}Query: DispatcherQueryFn = async () => ({ rows: [], rowCount: 0 });\n`;
    const violations = checkContent(content, "tests/handler.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("does NOT flag `function buildQuery` (no fake/Fake in name)", () => {
    const content = `function buildQuery(): DispatcherQueryFn { return real; }\n`;
    const violations = checkContent(content, "tests/dispatcher.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `const realQuery: DispatcherQueryFn` (no fake/Fake)", () => {
    const content = `const realQuery: DispatcherQueryFn = async () => ({ rows: [], rowCount: 0 });\n`;
    const violations = checkContent(content, "tests/handler.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Wrapper-interface fakes
  // -------------------------------------------------------------------------

  const DB_CLIENT = "Db" + "Client";
  const DB_POOL = "Db" + "Pool";
  const PG_CLIENT = "Pg" + "Client";

  it("flags `interface " + FAKE + DB_CLIENT + "` in tests/", () => {
    const content = `interface ${FAKE}${DB_CLIENT} {\n  readonly client: ${DB_CLIENT};\n}\n`;
    const violations = checkContent(content, "tests/wrap.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `interface " + FAKE + "Pool` in tests/", () => {
    const content = `interface ${FAKE}Pool { readonly pool: ${DB_POOL}; }\n`;
    const violations = checkContent(content, "tests/wrap.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `interface " + FAKE + "Connection` in tests/", () => {
    const content = `interface ${FAKE}Connection { close(): void; }\n`;
    const violations = checkContent(content, "tests/wrap.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `interface Recording" + FAKE + "Cursor` (prefix + Cursor suffix)", () => {
    const content = `interface Recording${FAKE}Cursor { next(): unknown; }\n`;
    const violations = checkContent(content, "tests/wrap.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("does NOT flag `interface " + FAKE + "Client` (ambiguous suffix, not DB-specific)", () => {
    const content = `interface ${FAKE}Client { apiKey: string; built: number; }\n`;
    const violations = checkContent(content, "tests/cred.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `interface " + FAKE + DB_CLIENT + "Options` (options bag)", () => {
    const content = `interface ${FAKE}${DB_CLIENT}Options { releaseThrows?: Error; }\n`;
    const violations = checkContent(content, "tests/opts.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `interface " + FAKE + "Error` (non-DB suffix)", () => {
    const content = `interface ${FAKE}Error extends Error { code: string; }\n`;
    const violations = checkContent(content, "tests/errors.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Inline object-literal assignments to DB protocols
  // -------------------------------------------------------------------------

  it("flags `const c: " + DB_CLIENT + " = { ... }` inline literal in tests/", () => {
    const content = `const c: ${DB_CLIENT} = { query: async () => ({ rows: [], rowCount: 0 }), release: () => {} };\n`;
    const violations = checkContent(content, "tests/factory.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `const p: " + DB_POOL + " = { ... }` inline literal in tests/", () => {
    const content = `const p: ${DB_POOL} = { connect: async () => null as never, query: async () => null as never, end: async () => {} };\n`;
    const violations = checkContent(content, "tests/factory.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("flags `let c: " + PG_CLIENT + " = { ... }` inline literal in src/", () => {
    const content = `let c: ${PG_CLIENT} = { query: async () => null as never };\n`;
    const violations = checkContent(content, "src/proxy.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });

  it("does NOT flag `const c: " + DB_CLIENT + " = await pool.connect()` (real acquire)", () => {
    const content = `const c: ${DB_CLIENT} = await pool.connect();\n`;
    const violations = checkContent(content, "tests/real.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  it("does NOT flag `const p: " + DB_POOL + " = createPgPool(url)` (real factory)", () => {
    const content = `const p: ${DB_POOL} = createPgPool(url);\n`;
    const violations = checkContent(content, "src/init.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(false);
  });

  // -------------------------------------------------------------------------
  // No exemptions — the rule fires on shape, in every file
  //
  // NO_FAKE_DB_EXEMPT_BASENAMES (8 entries) was retired: tests now
  // compose the reviewed doubles in packages/db/src/testing.ts rather
  // than hand-rolling a literal. The list also demonstrated its own
  // failure mode — entries matched on basename, so a row added for one
  // wiki-check-mcp file silently exempted all 27 files named
  // _test-hooks.ts across the workspace.
  //
  // The test below is what pins that: a file that previously held an
  // exemption now fires like any other.
  // -------------------------------------------------------------------------

  it("flags the inline-literal pattern in every file, including formerly-exempt ones", () => {
    const content = `const c: ${DB_CLIENT} = { query: async () => ({ rows: [], rowCount: 0 }), release: () => {} };\n`;
    for (const path of [
      "packages/db/tests/pool-lifecycle.test.ts",
      "watcher/tests/poller.test.ts",
      "packages/db/tests/some-other.test.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
    }
  });

  it("flags `interface " + FAKE + DB_CLIENT + "` regardless of file", () => {
    const content = `interface ${FAKE}${DB_CLIENT} { readonly client: ${DB_CLIENT}; }\n`;
    const violations = checkContent(
      content,
      "packages/db/tests/pool-lifecycle.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === "no-fake-db")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// cross-tenant-allowlist — RETIRED, see packages/db/src/cross-tenant-purpose.ts
//
// The rule banned withCrossTenantQuery outside five hard-coded source-file
// basenames. Which file makes the call is an implementation detail that
// moves; the reason the call may cross tenants is the security-relevant
// fact. The policy is now the CrossTenantPurpose type — a private
// constructor, so the reviewed members are the only reasons a caller can
// name, and a purpose with no caller surfaces as a dead export rather than
// a stale allow-list row. Its tests live with the type, in packages/db.
//
// Nothing replaces these cases here. A test asserting the rule is absent
// would be a guard on a guard that no longer exists; the RULES roster
// assertion in index.test.ts is what pins the retirement.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// no-corvis-admin-reference
// ---------------------------------------------------------------------------
