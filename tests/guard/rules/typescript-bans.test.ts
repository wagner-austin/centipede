/**
 * Tests for guard/rules/typescript-bans.ts — the language-level
 * escape-hatch bans and the no-type-alias rule.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// Simple ts-ignore / eslint-disable / v8-ignore / angle-bracket assertions
// ---------------------------------------------------------------------------

describe("simple TypeScript bans", () => {
  it("detects ts-" + "ignore", () => {
    const content = "// @ts-" + "ignore\nconst x = 1;";
    const violations = checkContent(content, "bad.ts", RULES);
    expect(violations.length).toBeGreaterThanOrEqual(1);
    const v = violations[0];
    if (v === undefined) {
      throw new Error("expected at least one violation");
    }
    expect(v.rule).toBe("no-ts-ignore");
    expect(v.line).toBe(1);
    expect(v.file).toBe("bad.ts");
  });

  it("detects ts-" + "expect-error", () => {
    const content = "// @ts-" + "expect-error\n";
    const violations = checkContent(content, "bad.ts", RULES);
    expect(violations.some((v) => v.rule === "no-ts-expect-error")).toBe(
      true,
    );
  });

  it("detects ts-" + "nocheck", () => {
    const content = "// @ts-" + "nocheck\n";
    const violations = checkContent(content, "bad.ts", RULES);
    expect(violations.some((v) => v.rule === "no-ts-nocheck")).toBe(true);
  });

  it("detects angle-bracket type assertions", () => {
    // Build the test string via concatenation so the guard
    // does not flag this test file itself.
    const badContent = "<" + "String> someVar";
    const violations = checkContent(badContent, "bad.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-type-assertion-angle"),
    ).toBe(true);
  });

  it("detects an assertion on a line that also carries a comment", () => {
    // The blanking is per character, not per line: a trailing comment
    // must not carry the code before it out of scope. Without this
    // case, blanking the whole line of any line holding a comment
    // would pass every other case in this file.
    const violations = checkContent(
      "const v = <String> someVar; // widen it\n",
      "bad.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-type-assertion-angle"),
    ).toBe(true);
  });

  it("detects eslint-" + "disable", () => {
    const content = "// eslint-" + "disable-next-line\n";
    const violations = checkContent(content, "bad.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-eslint-" + "disable"),
    ).toBe(true);
  });

  it("detects v8 " + "ignore", () => {
    const content = "/* v8 " + "ignore next */\n";
    const violations = checkContent(content, "bad.ts", RULES);
    expect(violations.some((v) => v.rule === "no-v8-" + "ignore")).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// no-type-alias (board task 34f7c8ba)
// ---------------------------------------------------------------------------

/**
 * Lines a scan reported a type alias declaration at.
 *
 * Args:
 *   content: File content to scan, as the file would hold it.
 *   path: The repo-relative path the content is scanned as.
 *
 * Returns:
 *   The 1-based line of every ``no-type-alias`` violation, in the
 *   order the runner reported them.
 */
function aliasLines(content: string, path: string): readonly number[] {
  return checkContent(content, path, RULES)
    .filter((v) => v.rule === "no-type-alias")
    .map((v) => v.line);
}

describe("no-type-alias rule", () => {
  it("flags every alias shape the operator's directive names, one line each", () => {
    // A rename, a union, a generic, a function type, an indexed
    // access, a mapped composition, a declared alias and a multi-line
    // union opening: the directive is "no type alias", so no RHS
    // shape is an exception, and each is reported at its own line.
    const content = [
      "type UserId = string;",
      "export type Result = Ok | Err;",
      "type Box<T> = { readonly value: T };",
      "type Keyed<K extends string = string> = Readonly<Record<K, number>>;",
      "export type LogFn = (...args: readonly string[]) => void;",
      "export type Status = (typeof STATUSES)[number];",
      "declare type Global = number;",
      "export type InputMessage =",
      "  | KeyMessage",
      "  | WheelMessage;",
    ].join("\n");
    expect(aliasLines(content, "src/types.ts")).toStrictEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("covers src, tests and scripts alike", () => {
    const content = "type UserId = string;\n";
    expect(aliasLines(content, "src/a.ts")).toStrictEqual([1]);
    expect(aliasLines(content, "tests/a.test.ts")).toStrictEqual([1]);
    expect(aliasLines(content, "scripts/migrate.ts")).toStrictEqual([1]);
    expect(aliasLines(content, "packages/db/scripts/seed.ts")).toStrictEqual([1]);
  });

  it("passes the prescribed replacements and every non-declaration use of the word", () => {
    // enum, interface (with a call signature for a function type),
    // an inline union, type-only imports and re-exports, a property
    // or variable named ``type``, and prose or a literal quoting an
    // alias: none declares one.
    const content = [
      "export enum Status { Open = \"open\", Done = \"done\" }",
      "export interface LogFn { (...args: readonly string[]): void; }",
      "function f(value: Ok | Err): (typeof STATUSES)[number] { return g(value); }",
      "import type { UserId } from \"./ids.js\";",
      "import { type UserId, parse } from \"./ids.js\";",
      "export type { UserId } from \"./ids.js\";",
      "interface Wheel { readonly type: \"wheel\"; }",
      "let type = 1;",
      "type = 2;",
      "// type Legacy = string; was the old spelling",
      "/*",
      " * type Legacy = string;",
      " */",
      "const quoted = \"type Legacy = string;\";",
    ].join("\n");
    expect(aliasLines(content, "src/types.ts")).toStrictEqual([]);
  });

  it("is outside its scope for a path under no src, tests or scripts directory", () => {
    expect(aliasLines("type UserId = string;\n", "docs/example.ts")).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------
// no-type-assertion-angle reads CODE, not prose (board task 3fd64bc5)
// ---------------------------------------------------------------------------

/**
 * Lines a scan reported an angle-bracket assertion at.
 *
 * Args:
 *   content: File content to scan, as the file would hold it.
 *
 * Returns:
 *   The 1-based line of every ``no-type-assertion-angle`` violation,
 *   in the order the runner reported them.
 */
function assertionLines(content: string): readonly number[] {
  return checkContent(content, "subject.ts", RULES)
    .filter((v) => v.rule === "no-type-assertion-angle")
    .map((v) => v.line);
}

describe("no-type-assertion-angle against prose", () => {
  it("passes the docstring line it refused on 2026-09-24", () => {
    // Verbatim from tests/clients/_upstream-availability.ts, whose
    // docstring records what an upstream really served. The commit
    // carrying it only landed because the evidence was reworded,
    // which is the wrong direction: these docstrings exist to carry
    // upstream bytes, and softening them to please a lint rule
    // degrades the record.
    const content = [
      "/**",
      " * Cloudflare answering in the origin's place, as opposed to the",
      " * origin answering for itself",
      " *",
      " *     with an IIS ``<TITLE>Service Unavailable`` page carrying no",
      " *",
      " * machine-readable field naming either one.",
      " */",
      "const NOTE = 1;",
    ].join("\n");
    expect(assertionLines(content)).toStrictEqual([]);
  });

  it("passes a line comment and a string literal quoting the markup", () => {
    const content = [
      "// the upstream sent <TITLE>Service Unavailable",
      'const body = "<TITLE>Service Unavailable";',
    ].join("\n");
    expect(assertionLines(content)).toStrictEqual([]);
  });

  it("still fails real assertions, at the line the file holds them on", () => {
    // Pins both halves at once: the prose above a real assertion is
    // skipped, and the assertion below it is still reported at its
    // own line, which is only true because blankNonCode preserves
    // every newline. A lexer that dropped the comment's lines would
    // report line 2 here and the violation would name the wrong one.
    const content = [
      "/*",
      " * <String> someVar is how this used to be written.",
      " */",
      "const value = <String> raw;",
      'const quoted = "<String> someVar";',
      "const other = <Number> raw2;",
    ].join("\n");
    expect(assertionLines(content)).toStrictEqual([4, 6]);
  });
});
