/**
 * Tests for guard/runner.ts + guard/fs-walk.ts — the file walk and
 * per-file rule evaluation mechanism (mode-agnostic).
 *
 * Per-domain rule behaviour lives in ``rules/<domain>.test.ts``;
 * this file covers only the mechanism (which the shape of every
 * describe here reflects — findTsFiles, ruleAppliesTo, checkContent
 * dispatch, runGuard aggregation).
 */

import * as path from "path";
import { describe, it, expect } from "vitest";

import { findTsFiles } from "../../src/guard/fs-walk.js";
import { BACKEND_RULES, RULES } from "../../src/guard/rules/index.js";
import {
  checkContent,
  findWorkspaceRoot,
  ruleAppliesTo,
  runGuard,
} from "../../src/guard/runner.js";
import type { GuardRule } from "../../src/guard/types.js";
import type { FakeDir, FakeFile } from "./_test-helpers.js";
import { buildFakeIO, p } from "./_test-helpers.js";

// ---------------------------------------------------------------------------
// findTsFiles
// ---------------------------------------------------------------------------

describe("findTsFiles", () => {
  it("returns empty array for non-existent directory", () => {
    const io = buildFakeIO(new Map(), new Map());
    expect(findTsFiles(p("root", "nonexistent"), io)).toStrictEqual([]);
  });

  it("finds .ts files in a flat directory", () => {
    const dir = p("root", "src");
    const tree = new Map([
      [
        dir,
        [
          { name: "index.ts", content: "" },
          { name: "readme.md", content: "" },
          { name: "types.ts", content: "" },
        ],
      ],
    ]);
    const io = buildFakeIO(tree, new Map());
    const files = findTsFiles(dir, io);
    expect(files).toHaveLength(2);
    expect(files).toContain(p("root", "src", "index.ts"));
    expect(files).toContain(p("root", "src", "types.ts"));
  });

  it("recurses into subdirectories", () => {
    const dir = p("root", "src");
    const subDir = p("root", "src", "sub");
    const tree = new Map<string, readonly (FakeFile | FakeDir)[]>([
      [
        dir,
        [
          { name: "index.ts", content: "" },
          { name: "sub", children: [{ name: "deep.ts", content: "" }] },
        ],
      ],
      [subDir, [{ name: "deep.ts", content: "" }]],
    ]);
    const io = buildFakeIO(tree, new Map());
    const files = findTsFiles(dir, io);
    expect(files).toHaveLength(2);
    expect(files).toContain(p("root", "src", "sub", "deep.ts"));
  });

  it("skips non-.ts files", () => {
    const dir = p("root", "src");
    const tree = new Map([
      [
        dir,
        [
          { name: "data.json", content: "" },
          { name: "style.css", content: "" },
        ],
      ],
    ]);
    const io = buildFakeIO(tree, new Map());
    expect(findTsFiles(dir, io)).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------
// ruleAppliesTo
// ---------------------------------------------------------------------------

describe("ruleAppliesTo", () => {
  const baseRule: GuardRule = {
    name: "test-rule",
    pattern: /anything/,
    message: "msg",
  };

  it("applies a rule with no scope or exempt", () => {
    expect(ruleAppliesTo(baseRule, "src/foo.ts")).toBe(true);
    expect(ruleAppliesTo(baseRule, "tests/bar.ts")).toBe(true);
  });

  it("respects pathScope: only applies to matching paths", () => {
    const scoped: GuardRule = {
      ...baseRule,
      pathScope: /(?:^|[/\\])src[/\\]/,
    };
    expect(ruleAppliesTo(scoped, "src/foo.ts")).toBe(true);
    expect(ruleAppliesTo(scoped, "tests/foo.ts")).toBe(false);
  });

  it("respects pathExempt: skipped for matching paths", () => {
    const exempted: GuardRule = { ...baseRule, pathExempt: /audit\.ts$/ };
    expect(ruleAppliesTo(exempted, "src/audit.ts")).toBe(false);
    expect(ruleAppliesTo(exempted, "src/other.ts")).toBe(true);
  });

  it("combines pathScope and pathExempt", () => {
    const both: GuardRule = {
      ...baseRule,
      pathScope: /(?:^|[/\\])src[/\\]/,
      pathExempt: /audit\.ts$/,
    };
    expect(ruleAppliesTo(both, "src/audit.ts")).toBe(false);
    expect(ruleAppliesTo(both, "src/other.ts")).toBe(true);
    expect(ruleAppliesTo(both, "tests/other.ts")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// checkContent — mechanism (per-line ban + require + conditional dispatch)
// ---------------------------------------------------------------------------

describe("checkContent", () => {
  it("returns empty for clean content", () => {
    const violations = checkContent(
      "const x = 1;\nconst y = 2;\n",
      "clean.ts",
      RULES,
    );
    expect(violations).toStrictEqual([]);
  });

  it("handles empty content", () => {
    expect(checkContent("", "empty.ts", RULES)).toStrictEqual([]);
  });

  it("reports correct line numbers", () => {
    const content = "clean\nclean\n// @ts-" + "ignore\nclean";
    const violations = checkContent(content, "test.ts", RULES);
    const v = violations[0];
    if (v === undefined) {
      throw new Error("expected at least one violation");
    }
    expect(v.line).toBe(3);
  });

  it("returns no violations when no rule applies to the file", () => {
    // Pass only a rule scoped to tests/ against a src/ path so the
    // applicable-rule filter falls to zero. Exercises the early-return
    // branch in checkContent.
    const onlyMockRule = RULES.filter((r) => r.name === "no-test-mocks");
    const content = "vi" + ".mock(\"anything\");\n";
    const violations = checkContent(content, "src/file.ts", onlyMockRule);
    expect(violations).toEqual([]);
  });

  it("does not blank comments for a rule that did not ask (board task 3fd64bc5)", () => {
    // codeOnly is opt-in because five of the rules here are ABOUT
    // comments: every @ts- directive, eslint-disable and v8 ignore can
    // only ever appear in one, so blanking comments for all rules
    // would switch all five off. This scan carries no codeOnly rule,
    // which is also the arm that must not pay for the lexer.
    const onlyIgnoreRule = RULES.filter((r) => r.name === "no-ts-ignore");
    expect(onlyIgnoreRule.map((r) => r.codeOnly)).toStrictEqual([undefined]);
    const violations = checkContent(
      "// @ts-" + "ignore\n",
      "src/file.ts",
      onlyIgnoreRule,
    );
    expect(violations.map((v) => v.line)).toStrictEqual([1]);
  });

  it("reports a codeOnly rule at the raw line number", () => {
    // The two passes walk two arrays, so this is the case that fails
    // if they ever stop aligning: the blanked source must split into
    // the same lines at the same indices as the raw source.
    const angleRule: readonly GuardRule[] = RULES.filter(
      (r) => r.name === "no-type-assertion-angle",
    );
    expect(angleRule.map((r) => r.codeOnly)).toStrictEqual([true]);
    const content = [
      "const a = 1;",
      "// <String> someVar in prose",
      "const b = 2;",
      "const c = <String> raw;",
    ].join("\n");
    const violations = checkContent(content, "src/file.ts", angleRule);
    expect(violations.map((v) => v.line)).toStrictEqual([4]);
  });
});

// ---------------------------------------------------------------------------
// runGuard — project aggregate
// ---------------------------------------------------------------------------

describe("runGuard", () => {
  it("returns passed=true for clean files", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([
      [srcDir, [{ name: "index.ts", content: "" }]],
    ]);
    const files = new Map([
      [p("root", "src", "index.ts"), "const x = 1;\n"],
    ]);
    const io = buildFakeIO(tree, files);
    const result = runGuard(root, root, ["src"], io);
    expect(result.passed).toBe(true);
    expect(result.violations).toStrictEqual([]);
  });

  it("returns passed=false with violations for bad files", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([
      [srcDir, [{ name: "bad.ts", content: "" }]],
    ]);
    const files = new Map([
      [p("root", "src", "bad.ts"), "// @ts-" + "ignore\n"],
    ]);
    const io = buildFakeIO(tree, files);
    const result = runGuard(root, root, ["src"], io);
    expect(result.passed).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
  });

  it("scans multiple directories", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const testsDir = p("root", "tests");
    const tree = new Map([
      [srcDir, [{ name: "a.ts", content: "" }]],
      [testsDir, [{ name: "b.ts", content: "" }]],
    ]);
    const files = new Map([
      [p("root", "src", "a.ts"), "clean\n"],
      [p("root", "tests", "b.ts"), "// @ts-" + "ignore\n"],
    ]);
    const io = buildFakeIO(tree, files);
    const result = runGuard(root, root, ["src", "tests"], io);
    expect(result.passed).toBe(false);
    expect(result.violations).toHaveLength(1);
  });

  it("skips non-existent directories", () => {
    const io = buildFakeIO(new Map(), new Map());
    const result = runGuard(p("root"), p("root"), ["nonexistent"], io);
    expect(result.passed).toBe(true);
  });

  it("applies extraRules when provided", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([
      [srcDir, [{ name: "auth.ts", content: "" }]],
    ]);
    const content = "const creds = await load" + "Credential(\"slack\");\n";
    const files = new Map([[p("root", "src", "auth.ts"), content]]);
    const io = buildFakeIO(tree, files);

    // Without extraRules — passes (RULES don't ban loadCredential)
    const clean = runGuard(root, root, ["src"], io);
    expect(clean.passed).toBe(true);

    // With BACKEND_RULES — fails
    const flagged = runGuard(root, root, ["src"], io, BACKEND_RULES);
    expect(flagged.passed).toBe(false);
    expect(
      flagged.violations.some((v) => v.rule === "no-direct-" + "load-credential"),
    ).toBe(true);
  });

  it("does not apply extraRules when empty array", () => {
    const root = p("root");
    const srcDir = p("root", "src");
    const tree = new Map([
      [srcDir, [{ name: "auth.ts", content: "" }]],
    ]);
    const content = "const creds = await load" + "Credential(\"slack\");\n";
    const files = new Map([[p("root", "src", "auth.ts"), content]]);
    const io = buildFakeIO(tree, files);
    const result = runGuard(root, root, ["src"], io, []);
    expect(result.passed).toBe(true);
  });

  it("judges a rule on the path relative to the workspace root, so a full-path exemption names one package's file", () => {
    // CI at 7815345b (2026-09-24): make lint in packages/tenant flagged
    // the canonical writer packages/tenant/src/api-keys.ts under the
    // rule that exempts it by full path, because the runner judged
    // rules on the package-relative spelling src/api-keys.ts, the same
    // spelling mcp-proxy/src/api-keys.ts has from inside its package.
    const workspace = p("ws");
    const statement = "INSERT INTO " + "tenant_api_keys (tenant_id) VALUES ($1)";
    const content = `export const SQL = "${statement}";\n`;
    const forPackage = (name: string): { readonly root: string; readonly io: ReturnType<typeof buildFakeIO> } => {
      const root = p("ws", "packages", name);
      const srcDir = p("ws", "packages", name, "src");
      const tree = new Map([[srcDir, [{ name: "api-keys.ts", content: "" }]]]);
      const files = new Map([[p("ws", "packages", name, "src", "api-keys.ts"), content]]);
      return { root, io: buildFakeIO(tree, files) };
    };
    const rule = "no-direct-tenant-api-keys" + "-mutation";
    const tenant = forPackage("tenant");
    const writer = runGuard(tenant.root, workspace, ["src"], tenant.io);
    expect(writer.violations.filter((v) => v.rule === rule)).toStrictEqual([]);
    const other = forPackage("other");
    const forged = runGuard(other.root, workspace, ["src"], other.io);
    const flagged = forged.violations.filter((v) => v.rule === rule);
    expect(flagged).toHaveLength(1);
    expect(flagged[0]?.file).toBe(p("packages", "other", "src", "api-keys.ts"));
    // The same tree judged against the package as its own workspace
    // reads the package-relative spelling and exempts nothing.
    const unjudged = runGuard(tenant.root, tenant.root, ["src"], tenant.io);
    expect(unjudged.violations.filter((v) => v.rule === rule)).toHaveLength(1);
  });

  it("runs the two package-graph effect rules over the project (board task c96e8791)", () => {
    // The package index resolves the root, as the CLI's absolute root
    // already is, so the virtual tree is keyed absolutely.
    const ws = path.resolve(p("ws"));
    const root = path.join(ws, "pkg");
    const srcDir = path.join(root, "src");
    const hooks = 'import { spawn } from "node:child_process";\nexport function run(): void { spawn("x"); }\n';
    const ops = 'import { spawn } from "node:child_process";\nexport function installTool(): void { spawn("i"); }\n';
    const tree = new Map([
      [
        srcDir,
        [
          { name: "_test_hooks.ts", content: hooks },
          { name: "ops.ts", content: ops },
        ],
      ],
    ]);
    const files = new Map([
      [path.join(srcDir, "_test_hooks.ts"), hooks],
      [path.join(srcDir, "ops.ts"), ops],
    ]);
    const result = runGuard(root, ws, ["src"], buildFakeIO(tree, files));
    const effectRules = result.violations
      .filter((v) => v.rule === "effect-seam-twin" || v.rule === "state-change-verified")
      .map((v) => `${v.rule} ${v.file}:${v.line}`)
      .sort();

    expect(effectRules).toStrictEqual([
      `effect-seam-twin ${p("pkg", "src", "_test_hooks.ts")}:2`,
      `state-change-verified ${p("pkg", "src", "ops.ts")}:2`,
    ]);
    expect(result.passed).toBe(false);
  });
});

describe("findWorkspaceRoot", () => {
  it("walks up to the nearest directory carrying a .git entry, a file in a worktree included", () => {
    const tree = new Map([
      [p("ws", ".git"), []],
      [p("ws", "packages", "tenant"), []],
    ]);
    const io = buildFakeIO(tree, new Map());
    expect(findWorkspaceRoot(p("ws", "packages", "tenant"), io)).toBe(p("ws"));
    expect(findWorkspaceRoot(p("ws"), io)).toBe(p("ws"));
  });

  it("refuses a directory with no .git entry at or above it", () => {
    const io = buildFakeIO(new Map([[p("elsewhere", "pkg"), []]]), new Map());
    expect(() => findWorkspaceRoot(p("elsewhere", "pkg"), io)).toThrow(
      "no .git entry at or above",
    );
  });
});
