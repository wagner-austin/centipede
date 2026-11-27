/**
 * Tests for guard/rules/error-handling.ts — no-bare-error-message-capture.
 *
 * The old ``no-try-catch-in-core`` rule and its 40-entry basename
 * allow-list were replaced by the block-aware
 * :func:`checkSilentCatches` analyzer; its tests live in
 * ``tests/guard/catch-arms.test.ts``.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// no-try-catch-in-core is retired
// ---------------------------------------------------------------------------

describe("retired no-try-catch-in-core rule", () => {
  it("is no longer registered in RULES", () => {
    expect(RULES.map((r) => r.name)).not.toContain("no-try-catch-in-core");
  });

  it("no longer flags a plain try/catch in a core src/ file", () => {
    // Previously a violation on sight; now judged by what the catch
    // arm does with the error, not by the presence of the keyword.
    const content = `function ok() {\n  ${"try" + " {"}\n    risky();\n  } catch (err) { return err; }\n}\n`;
    const violations = checkContent(content, "src/router.ts", RULES);
    expect(violations.map((v) => v.rule)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// no-bare-error-message-capture
// ---------------------------------------------------------------------------

describe("no-bare-error-message-capture rule", () => {
  const captureRule = RULES.find(
    (r) => r.name === "no-bare-error-message-capture",
  );
  // Build the banned pattern at runtime via string concatenation so this
  // test file's literal-string fixtures do not themselves trip the rule.
  // Split inside ``instanceof`` (matching the rule's own self-exempt
  // trick) so the source text never contains the banned substring.
  const BARE_ERR = "err instance" + "of Error ? err.message : String(err)";
  const BARE_E = "e instance" + "of Error ? e.message : String(e)";
  const BARE_ERROR =
    "error instance" + "of Error ? error.message : String(error)";

  it("is registered in RULES", () => {
    expect(captureRule).toBeInstanceOf(Object);
    expect(captureRule?.name).toBe("no-bare-error-message-capture");
  });

  it("flags the bare-message capture in src/ files", () => {
    const content = `    const message = ${BARE_ERR};\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(true);
  });

  it("flags the bare-message capture in scripts/ files", () => {
    const content = `    const message = ${BARE_ERR};\n`;
    const violations = checkContent(content, "scripts/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(true);
  });

  it("flags the bare-message capture in tests/ files", () => {
    const content = `    const message = ${BARE_ERR};\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(true);
  });

  it("flags the same shape with single-letter variable name 'e'", () => {
    const content = `    const message = ${BARE_E};\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(true);
  });

  it("flags the same shape with variable name 'error'", () => {
    const content = `    const message = ${BARE_ERROR};\n`;
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(true);
  });

  it("does NOT flag formatErrorChain(err) — the canonical replacement", () => {
    const content = "    const message = formatErrorChain(err);\n";
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(false);
  });

  it("does NOT flag plain `err instanceof Error` checks (no .message capture)", () => {
    const content = "    if (err instanceof Error) { throw err; }\n";
    const violations = checkContent(content, "src/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(false);
  });

  it("does NOT flag the home file error-format.ts (carries the documenting comment)", () => {
    const content = `// banned shape: ${BARE_ERR}\n`;
    const violations = checkContent(content, "src/error-format.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(false);
  });

  it("does NOT flag in paths that contain none of src/scripts/tests", () => {
    const content = `    const message = ${BARE_ERR};\n`;
    const violations = checkContent(content, "fixtures/foo.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-bare-error-message-capture"),
    ).toBe(false);
  });
});
