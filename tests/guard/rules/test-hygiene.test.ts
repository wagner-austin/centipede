/**
 * Tests for guard/rules/test-hygiene.ts — the vitest-mock ban,
 * the hand-rolled DDL-rollback helper ban, the weak-assertions
 * ban, the fake FetchFn ban, and the monkey-patching ban.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// no-test-mocks
// ---------------------------------------------------------------------------

describe("no-test-mocks rule", () => {
  const mockRule = RULES.find((r) => r.name === "no-test-mocks");
  // Build the literal patterns at runtime via string concatenation so
  // this test file does not itself trip the no-test-mocks rule.
  const VI_MOCK = "vi" + ".mock";
  const VI_SPYON = "vi" + ".spyOn";
  const JEST_MOCK = "jest" + ".mock";
  const JEST_SPYON = "jest" + ".spyOn";

  it("is registered in RULES", () => {
    expect(mockRule?.name).toBe("no-test-mocks");
  });

  it("flags " + VI_MOCK + " in test files", () => {
    const content = `${VI_MOCK}("node:fs", () => ({ writeFile: () => {} }));\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-test-mocks")).toBe(true);
  });

  it("flags " + VI_SPYON + " in test files", () => {
    const content = `const spy = ${VI_SPYON}(process, "exit");\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-test-mocks")).toBe(true);
  });

  it("flags " + JEST_MOCK + " and " + JEST_SPYON + " in test files", () => {
    expect(
      checkContent(`${JEST_MOCK}("x");\n`, "tests/a.test.ts", RULES).some(
        (v) => v.rule === "no-test-mocks",
      ),
    ).toBe(true);
    expect(
      checkContent(`${JEST_SPYON}(o, "k");\n`, "tests/b.test.ts", RULES).some(
        (v) => v.rule === "no-test-mocks",
      ),
    ).toBe(true);
  });

  it("does not flag " + VI_MOCK + " in src/ files (scoped to tests/)", () => {
    const content = `${VI_MOCK}("node:fs");\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(violations.some((v) => v.rule === "no-test-mocks")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-manual-test-rollback-helper
// ---------------------------------------------------------------------------

describe("no-manual-test-rollback-helper rule", () => {
  const rule = RULES.find(
    (r) => r.name === "no-manual-test-rollback-helper",
  );
  // Build offending literals at runtime via string concatenation so
  // this test file's own source does not trip the rule.
  const ROLL = "roll" + "back";
  const UNDO_MIG = "undo" + "Mig";
  const ROLL_MIG_032 = "roll" + "backMigration032";

  it("is registered in RULES", () => {
    expect(rule?.name).toBe("no-manual-test-rollback-helper");
  });

  it("flags `async function " + ROLL + "(client: DbClient)` in tests/", () => {
    const content = [
      "async function " + ROLL + "(client: DbClient): Promise<void> {",
      "}",
      "",
    ].join("\n");
    const violations = checkContent(content, "tests/test_migrate.test.ts", RULES);
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(true);
  });

  it("flags `async function " + ROLL_MIG_032 + "(client: DbClient)`", () => {
    const content = [
      "async function " + ROLL_MIG_032 + "(client: DbClient) {",
      "}",
      "",
    ].join("\n");
    const violations = checkContent(
      content,
      "tests/test_migrate_032.test.ts",
      RULES,
    );
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(true);
  });

  it("flags `function " + UNDO_MIG + "035(c: DbClient)`", () => {
    const content =
      "function " + UNDO_MIG + "035(c: DbClient): Promise<void> {}\n";
    const violations = checkContent(content, "tests/test_migrate_035.test.ts", RULES);
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(true);
  });

  it("flags renamed-to-dodge variants (teardownMig/cleanupMig/dropMig/unapplyMig)", () => {
    // Broader verbs only count when they ALSO include Mig in the
    // name (otherwise they collide with per-test data-cleanup
    // helpers like ``cleanup_test_tenant`` that aren't schema
    // manipulation). Each variant builds the literal via
    // concatenation so this test file is not itself flagged.
    for (const verb of ["teardown", "cleanup", "drop", "unapply"]) {
      const fnName = verb + "MigState";
      const content = "function " + fnName + "(client: DbClient): Promise<void> {}\n";
      const violations = checkContent(content, "tests/test_x.test.ts", RULES);
      expect(
        violations.some(
          (v) => v.rule === "no-manual-test-rollback-helper",
        ),
      ).toBe(true);
    }
  });

  it("does NOT flag data-cleanup helpers without a Mig tag", () => {
    for (const fnName of [
      "cleanupTestTenant",
      "teardownFixtures",
      "dropTestData",
      "unapplyTestRows",
    ]) {
      const content =
        "function " + fnName + "(client: DbClient): Promise<void> {}\n";
      const violations = checkContent(content, "tests/test_x.test.ts", RULES);
      expect(
        violations.some(
          (v) => v.rule === "no-manual-test-rollback-helper",
        ),
      ).toBe(false);
    }
  });

  it('does not flag `await client.query("ROLLBACK")` (the correct primitive)', () => {
    const content = 'await client.query("ROLLBACK");\n';
    const violations = checkContent(content, "tests/test_migrate.test.ts", RULES);
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(false);
  });

  it("does not flag " + ROLL + "-helper definitions outside tests/ (src/)", () => {
    const content = "async function " + ROLL + "(client: DbClient) {}\n";
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(false);
  });

  it("does not flag unrelated helper names", () => {
    const content = "async function applyMigration(client: DbClient) {}\n";
    const violations = checkContent(content, "tests/test_migrate.test.ts", RULES);
    expect(
      violations.some(
        (v) => v.rule === "no-manual-test-rollback-helper",
      ),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-weak-assertions
// ---------------------------------------------------------------------------

describe("no-weak-assertions rule", () => {
  const weakRule = RULES.find((r) => r.name === "no-weak-assertions");
  // Build the literal patterns at runtime via string concatenation so
  // this test file does not itself trip the no-weak-assertions rule.
  const TBD = ".toBeDefined" + "()";
  const TBT = ".toBeTruthy" + "()";
  const TBF = ".toBeFalsy" + "()";
  const NTT = ".not." + "toThrow()";
  const ANYTHING = "expect.anything" + "()";
  const ANY = "expect.any" + "(Number)";
  const TYPEOF = "expect(" + "typeof handler).toBe";

  it("is registered in RULES", () => {
    expect(weakRule).toBeInstanceOf(Object);
    expect(weakRule?.name).toBe("no-weak-assertions");
  });

  it("flags " + TBD + " in test files", () => {
    const content = `    expect(result)${TBD};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + TBT + " in test files", () => {
    const content = `    expect(value)${TBT};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + TBF + " in test files", () => {
    const content = `    expect(value)${TBF};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + NTT + " in test files", () => {
    const content = `    expect(() => fn())${NTT};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + ANYTHING + " in test files", () => {
    const content = `    expect(spy).toHaveBeenCalledWith(${ANYTHING});\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + ANY + " in test files", () => {
    const content = `    expect(obj).toEqual({ id: ${ANY} });\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("flags " + TYPEOF + " patterns in test files", () => {
    const content = `    ${TYPEOF}("function");\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(true);
  });

  it("does NOT flag .toBe(specificValue) — strong assertion", () => {
    const content = "    expect(result).toBe(\"foo\");\n";
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(false);
  });

  it("does NOT flag .toBeUndefined() — asserts a specific value", () => {
    const content = "    expect(result).toBeUndefined();\n";
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(false);
  });

  it("does NOT flag .toThrow(SomeClass) — verifies the error type", () => {
    const content = "    expect(() => fn()).toThrow(TypeError);\n";
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(false);
  });

  it("does NOT flag in src/ files (rule is scoped to tests/)", () => {
    const content = `    expect(x)${TBD};\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(violations.some((v) => v.rule === "no-weak-assertions")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-fake-http-fetch
// ---------------------------------------------------------------------------

describe("no-fake-http-fetch rule", () => {
  const rule = RULES.find((r) => r.name === "no-fake-http-fetch");

  it("is registered in RULES", () => {
    expect(rule?.name).toBe("no-fake-http-fetch");
  });

  it("flags typed FetchFn = async assignment in tests/", () => {
    const content = `const myFn: ApiFetchFn = async (url) => new Response();\n`;
    const violations = checkContent(content, "tests/api.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-http-fetch")).toBe(true);
  });

  it("flags bare fakeFetch binding without type annotation", () => {
    const content = `const fakeFetch = async (url) => new Response();\n`;
    const violations = checkContent(content, "tests/api.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-http-fetch")).toBe(true);
  });

  it("does NOT flag the production FetchFn = fetch shape (no async)", () => {
    const content = `const realFn: ApiFetchFn = fetch;\n`;
    const violations = checkContent(content, "tests/api.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-http-fetch")).toBe(false);
  });

  it("does NOT flag src/ files (scope is tests/)", () => {
    const content = `const myFn: ApiFetchFn = async (url) => new Response();\n`;
    const violations = checkContent(content, "src/api.ts", RULES);
    expect(violations.some((v) => v.rule === "no-fake-http-fetch")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-monkey-patching-globals
// ---------------------------------------------------------------------------

describe("no-monkey-patching-globals rule", () => {
  const rule = RULES.find((r) => r.name === "no-monkey-patching-globals");
  // Assemble banned literals via concatenation so this file's own
  // fixture strings do not trip the rule when scanned.
  const OBJ_DEFINE_PROP_PROCESS =
    "Object" + ".defineProperty(process, 'stderr', { value: {} })";
  const PROCESS_EXIT_ASSIGN = "process" + ".exit = () => {}";
  const PROCESS_STDERR_ASSIGN =
    "process" + ".stderr.write = () => true";
  const CONSOLE_ERROR_ASSIGN = "console" + ".error = () => {}";

  it("is registered in RULES", () => {
    expect(rule?.name).toBe("no-monkey-patching-globals");
  });

  it("flags Object.defineProperty(process, ...) in tests/", () => {
    const content = `${OBJ_DEFINE_PROP_PROCESS};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(true);
  });

  it("flags process.exit = ... in tests/", () => {
    const content = `${PROCESS_EXIT_ASSIGN};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(true);
  });

  it("flags process.stderr.<method> = ... in tests/", () => {
    const content = `${PROCESS_STDERR_ASSIGN};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(true);
  });

  it("flags console.<method> = ... in tests/", () => {
    const content = `${CONSOLE_ERROR_ASSIGN};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(true);
  });

  it("does NOT flag env-record mutation (process.env['X'] = 'y')", () => {
    const content = "process" + ".env['X'] = 'y';\n";
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(false);
  });

  it("does NOT flag src/ files (scope is tests/)", () => {
    const content = `${CONSOLE_ERROR_ASSIGN};\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(violations.some((v) => v.rule === "no-monkey-patching-globals")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-session-sweep-in-setup-file
// ---------------------------------------------------------------------------

describe("no-session-sweep-in-setup-file rule", () => {
  const rule = RULES.find((r) => r.name === "no-session-sweep-in-setup-file");
  const TENANT_SWEEP = "await runStaleTestTenantSweep();";
  const OBJECT_SWEEP = "await dropStaleTestRunnerObjects();";

  it("is registered in RULES", () => {
    expect(rule?.name).toBe("no-session-sweep-in-setup-file");
  });

  it("flags the tenant sweep in a setup file", () => {
    const violations = checkContent(
      `beforeAll(async () => {\n  ${TENANT_SWEEP}\n});\n`,
      "tests/setup.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-session-sweep-in-setup-file"),
    ).toBe(true);
  });

  it("flags the runner-object sweep in a setup file", () => {
    const violations = checkContent(
      `${OBJECT_SWEEP}\n`,
      "tests/setup.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-session-sweep-in-setup-file"),
    ).toBe(true);
  });

  it("names the globalSetup and the measurement in its message", () => {
    expect(rule?.message).toContain("globalSetup");
    expect(rule?.message).toContain("e6a5c4d9");
  });

  it("does NOT flag the sweeps in an ordinary test file", () => {
    // The sweeps are library functions with their own suites; only a
    // per-file SETUP file multiplies them across a run.
    const violations = checkContent(
      `${TENANT_SWEEP}\n`,
      "tests/stale-sweep.test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-session-sweep-in-setup-file"),
    ).toBe(false);
  });

  it("does NOT flag the globalSetup module itself, which lives in src/", () => {
    const violations = checkContent(
      `${TENANT_SWEEP}\n${OBJECT_SWEEP}\n`,
      "src/testing-global-setup.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-session-sweep-in-setup-file"),
    ).toBe(false);
  });
});
