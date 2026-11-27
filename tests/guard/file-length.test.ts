/**
 * Tests for guard/file-length.ts — the file-length ceiling.
 *
 * The property that matters is the boundary: a file of exactly the
 * ceiling passes and one line more fails, with the path and the count
 * in the message, under every directory the guard scans and with no
 * allow-list to hide behind. The ``runGuard`` cases fabricate an
 * over-ceiling file and watch the rule fire, so a runner that stopped
 * calling the check would fail here rather than pass by omission.
 */

import { describe, expect, it } from "vitest";

import {
  FILE_LENGTH_CEILING,
  FILE_LENGTH_RULE,
  checkFileLength,
  countLines,
} from "../../src/guard/file-length.js";
import { runGuard } from "../../src/guard/runner.js";
import { buildFakeIO, fileOfLines, p } from "./_test-helpers.js";

// ---------------------------------------------------------------------------
// countLines
// ---------------------------------------------------------------------------

describe("countLines", () => {
  it("counts an empty file as zero lines", () => {
    expect(countLines("")).toBe(0);
  });

  it("does not count the trailing newline as a line, matching wc -l", () => {
    expect(countLines("a\nb\nc\n")).toBe(3);
  });

  it("counts an unterminated last line, which wc -l would drop", () => {
    expect(countLines("a\nb\nc")).toBe(3);
  });

  it("counts blank lines, because they take up the file", () => {
    expect(countLines("a\n\n\nb\n")).toBe(4);
  });

  it("counts CRLF lines the same as LF lines", () => {
    expect(countLines("a\r\nb\r\nc\r\n")).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// checkFileLength
// ---------------------------------------------------------------------------

describe("checkFileLength", () => {
  it("pins the ceiling the operator gave: 600 lines", () => {
    expect(FILE_LENGTH_CEILING).toBe(600);
  });

  it("passes a file of exactly the ceiling", () => {
    expect(
      checkFileLength(fileOfLines(FILE_LENGTH_CEILING), "src/edge.ts"),
    ).toStrictEqual([]);
  });

  it("passes a short file", () => {
    expect(checkFileLength(fileOfLines(12), "src/short.ts")).toStrictEqual([]);
  });

  it("fails one line past the ceiling, naming the path and the count", () => {
    const violations = checkFileLength(
      fileOfLines(FILE_LENGTH_CEILING + 1),
      "src/over.ts",
    );
    expect(violations).toHaveLength(1);
    const [violation] = violations;
    expect(violation?.rule).toBe(FILE_LENGTH_RULE);
    expect(violation?.file).toBe("src/over.ts");
    expect(violation?.line).toBe(FILE_LENGTH_CEILING + 1);
    expect(violation?.text).toContain("src/over.ts is 601 lines");
    expect(violation?.text).toContain("600-line ceiling");
    expect(violation?.text).toContain("split it by concern");
  });

  it("reports the real count of a file far past the ceiling", () => {
    const [violation] = checkFileLength(fileOfLines(1170), "src/standard.ts");
    expect(violation?.text).toContain("src/standard.ts is 1170 lines");
  });

  it("counts an unterminated last line against the ceiling", () => {
    const content = fileOfLines(FILE_LENGTH_CEILING) + "const y = 2;";
    expect(checkFileLength(content, "src/over.ts")).toHaveLength(1);
  });

  it("names the rule file-length, the name the standards documents cite", () => {
    expect(FILE_LENGTH_RULE).toBe("file-length");
  });
});

// ---------------------------------------------------------------------------
// runGuard — the rule is wired, over every scanned directory
// ---------------------------------------------------------------------------

describe("runGuard applies the file-length ceiling", () => {
  it.each(["src", "tests", "scripts"])(
    "fires on an over-ceiling file under %s, with no allow-list",
    (dir) => {
      const root = p("root");
      const scanDir = p("root", dir);
      const tree = new Map([[scanDir, [{ name: "monolith.ts", content: "" }]]]);
      const files = new Map([
        [p("root", dir, "monolith.ts"), fileOfLines(FILE_LENGTH_CEILING + 1)],
      ]);
      const io = buildFakeIO(tree, files);

      const result = runGuard(root, root, [dir], io);

      expect(result.passed).toBe(false);
      const fired = result.violations.filter(
        (v) => v.rule === FILE_LENGTH_RULE,
      );
      expect(fired).toHaveLength(1);
      expect(fired[0]?.file).toBe(p(dir, "monolith.ts"));
      expect(fired[0]?.text).toContain("is 601 lines");
    },
  );

  it("stays silent for a file at the ceiling", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([[srcDir, [{ name: "edge.ts", content: "" }]]]);
    const files = new Map([
      [p("root", "src", "edge.ts"), fileOfLines(FILE_LENGTH_CEILING)],
    ]);
    const io = buildFakeIO(tree, files);

    const result = runGuard(root, root, ["src"], io);

    expect(result.passed).toBe(true);
    expect(result.violations).toStrictEqual([]);
  });

  it("reports the count beside the other rules' findings on the same file", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([[srcDir, [{ name: "both.ts", content: "" }]]]);
    const files = new Map([
      [
        p("root", "src", "both.ts"),
        "// @ts-" + "ignore\n" + fileOfLines(FILE_LENGTH_CEILING),
      ],
    ]);
    const io = buildFakeIO(tree, files);

    const result = runGuard(root, root, ["src"], io);

    const rules = result.violations.map((v) => v.rule);
    expect(rules).toContain(FILE_LENGTH_RULE);
    expect(rules.length).toBeGreaterThan(1);
  });
});
