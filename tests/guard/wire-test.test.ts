/**
 * Tests for guard/wire-test.ts — project-level check that every
 * ``src/`` file calling ``app.(all|get|post|put|delete)`` has a
 * matching wire test.
 */

import { describe, it, expect } from "vitest";

import { checkWireTestRequired } from "../../src/guard/wire-test.js";
import type { GuardIO } from "../../src/guard/types.js";
import type { FakeDir, FakeFile } from "./_test-helpers.js";
import { buildFakeIO, p } from "./_test-helpers.js";

// ---------------------------------------------------------------------------
// Route-project fixture builder
// ---------------------------------------------------------------------------

/**
 * Build a fake GuardIO seeded with a project tree that has
 * one ``src/<basename>-route.ts`` file (with the configured
 * source content) and zero or more ``tests/`` files.
 */
function buildRouteProject(opts: {
  readonly basename: string;
  readonly srcContent: string;
  readonly wireTestContent?: string;
  readonly otherTestFiles?: ReadonlyMap<string, string>;
}): GuardIO {
  const root = p("root");
  const srcDir = p(root, "src");
  const testsDir = p(root, "tests");
  const srcFilePath = p(srcDir, `${opts.basename}-route.ts`);
  const wireTestPath = p(testsDir, `${opts.basename}-route-wire.test.ts`);

  const tree = new Map<string, readonly (FakeFile | FakeDir)[]>();
  tree.set(root, [
    { name: "src", children: [] },
    { name: "tests", children: [] },
  ]);
  const srcChildren: FakeFile[] = [
    { name: `${opts.basename}-route.ts`, content: opts.srcContent },
  ];
  tree.set(srcDir, srcChildren);
  const testChildren: FakeFile[] = [];
  if (opts.wireTestContent !== undefined) {
    testChildren.push({
      name: `${opts.basename}-route-wire.test.ts`,
      content: opts.wireTestContent,
    });
  }
  if (opts.otherTestFiles !== undefined) {
    for (const [name, content] of opts.otherTestFiles) {
      testChildren.push({ name, content });
    }
  }
  tree.set(testsDir, testChildren);

  const files = new Map<string, string>();
  files.set(srcFilePath, opts.srcContent);
  if (opts.wireTestContent !== undefined) {
    files.set(wireTestPath, opts.wireTestContent);
  }
  if (opts.otherTestFiles !== undefined) {
    for (const [name, content] of opts.otherTestFiles) {
      files.set(p(testsDir, name), content);
    }
  }

  return buildFakeIO(tree, files);
}

const SRC_WITH_REGISTER = [
  'import type { ExpressAppProto } from "mcp-shared";',
  "export function registerWidgetRoute(app: ExpressAppProto): void {",
  '  app.all("/widget", () => {});',
  "}",
].join("\n");

// ---------------------------------------------------------------------------
// checkWireTestRequired
// ---------------------------------------------------------------------------

describe("checkWireTestRequired", () => {
  it("returns no violations when src/ does not exist", () => {
    const io = buildFakeIO(new Map(), new Map());
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("returns no violations for non-route files in src/", () => {
    const root = p("root");
    const tree = new Map<string, readonly (FakeFile | FakeDir)[]>([
      [
        root,
        [
          { name: "src", children: [] },
          { name: "tests", children: [] },
        ],
      ],
      [p(root, "src"), [{ name: "helper.ts", content: "" }]],
      [p(root, "tests"), []],
    ]);
    const files = new Map([[p(root, "src", "helper.ts"), "export const x = 1;"]]);
    const io = buildFakeIO(tree, files);
    expect(checkWireTestRequired(root, io)).toStrictEqual([]);
  });

  it("flags a route file with no companion wire test", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
    });
    const violations = checkWireTestRequired(p("root"), io);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("wire-test-required");
    expect(violations[0]?.text).toContain("widget-route.ts");
    expect(violations[0]?.text).toContain("startLiveServer");
  });

  it("passes when companion wire test exists and uses startLiveServer", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { startLiveServer } from "./_wire-test-helpers.js";',
        'it("wire", async () => { await startLiveServer((app) => {}); });',
      ].join("\n"),
    });
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("passes when companion wire test uses bindMcpExpressApp directly", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { bindMcpExpressApp } from "mcp-shared";',
        'it("wire", () => { bindMcpExpressApp(express, hostHeaderValidation)({ allowedHosts: [] }); });',
      ].join("\n"),
    });
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("fails when the companion test builds the SDK's createMcpExpressApp, which is not the production app", () => {
    // The SDK's factory parses at body-parser's 100 KB default; production
    // parses at MCP_BODY_LIMIT_BYTES (board task d0c6da1a), so a test on
    // the SDK's app is not a wire test of what ships.
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";',
        'it("wire", () => { createMcpExpressApp({ host: "127.0.0.1" }); });',
      ].join("\n"),
    });
    expect(checkWireTestRequired(p("root"), io).map((violation) => violation.rule)).toStrictEqual([
      "wire-test-required",
    ]);
  });

  it("passes when companion wire test uses getCreateMcpExpressApp", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { createDefaultServerIOHooks } from "mcp-shared";',
        'createDefaultServerIOHooks().getCreateMcpExpressApp();',
      ].join("\n"),
    });
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("flags a wire test file that exists but bypasses real Express", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { describe } from "vitest";',
        '// no startLiveServer / createMcpExpressApp call',
        'describe("widget", () => {});',
      ].join("\n"),
    });
    const violations = checkWireTestRequired(p("root"), io);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("wire-test-required");
    expect(violations[0]?.text).toContain("imports without invocation");
  });

  it("treats a startLiveServer call inside a // line comment as not satisfying the rule", () => {
    const io = buildRouteProject({
      basename: "widget",
      srcContent: SRC_WITH_REGISTER,
      wireTestContent: [
        'import { describe } from "vitest";',
        'import { startLiveServer } from "./_wire-test-helpers.js";',
        'void startLiveServer; // call: startLiveServer( ... ) — but only in a comment',
        'describe("widget", () => {});',
      ].join("\n"),
    });
    const violations = checkWireTestRequired(p("root"), io);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("wire-test-required");
  });

  it("flags any src file that calls app.method, even without -route.ts suffix", () => {
    const authServerSrc = [
      'import type { ExpressAppProto } from "mcp-shared";',
      "export async function startServer(app: ExpressAppProto): Promise<void> {",
      '  app.get("/healthz", () => {});',
      '  app.all("/mcp", () => {});',
      "}",
    ].join("\n");
    const io = buildRouteProject({
      basename: "auth-server",
      srcContent: authServerSrc,
    });
    const violations = checkWireTestRequired(p("root"), io);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("wire-test-required");
  });

  it("accepts a non-conventionally-named wire test that imports the source file", () => {
    const root = p("root");
    const tree = new Map<string, readonly (FakeFile | FakeDir)[]>([
      [root, [{ name: "src", children: [] }, { name: "tests", children: [] }]],
      [
        p(root, "src"),
        [{ name: "auth-server.ts", content: '  app.all("/mcp", () => {});' }],
      ],
      [
        p(root, "tests"),
        [
          {
            name: "auth-server-mcp-wire.test.ts",
            content: [
              'import { startLiveServer } from "./_wire-test-helpers.js";',
              'import {} from "../src/auth-server.js";',
              'startLiveServer((app) => {});',
            ].join("\n"),
          },
        ],
      ],
    ]);
    const files = new Map([
      [p(root, "src", "auth-server.ts"), '  app.all("/mcp", () => {});'],
      [
        p(root, "tests", "auth-server-mcp-wire.test.ts"),
        [
          'import { startLiveServer } from "./_wire-test-helpers.js";',
          'import {} from "../src/auth-server.js";',
          'startLiveServer((app) => {});',
        ].join("\n"),
      ],
    ]);
    const io = buildFakeIO(tree, files);
    expect(checkWireTestRequired(root, io)).toStrictEqual([]);
  });

  it("does NOT flag src files that don't call app.method (broader scope, narrow trigger)", () => {
    const srcWithoutRegister = [
      'import type { ExpressAppProto } from "mcp-shared";',
      "export function helperFn(): void {}",
    ].join("\n");
    const io = buildRouteProject({
      basename: "helper",
      srcContent: srcWithoutRegister,
    });
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("does NOT flag route files that export register*Route but don't call app.method", () => {
    const srcWithoutAppCall = [
      'import type { ExpressAppProto } from "mcp-shared";',
      "export function registerWidgetRoute(app: ExpressAppProto): void {",
      '  // intentionally empty for this test',
      '  void app;',
      "}",
    ].join("\n");
    const io = buildRouteProject({
      basename: "widget",
      srcContent: srcWithoutAppCall,
    });
    expect(checkWireTestRequired(p("root"), io)).toStrictEqual([]);
  });

  it("returns no violations when tests/ does not exist (project missing tests dir)", () => {
    const root = p("root");
    const tree = new Map<string, readonly (FakeFile | FakeDir)[]>([
      [root, [{ name: "src", children: [] }]],
      [p(root, "src"), [{ name: "widget-route.ts", content: SRC_WITH_REGISTER }]],
    ]);
    const files = new Map([[p(root, "src", "widget-route.ts"), SRC_WITH_REGISTER]]);
    const io = buildFakeIO(tree, files);
    expect(checkWireTestRequired(root, io)).toStrictEqual([]);
  });

  it("flags wire test whose content does NOT import the source basename", () => {
    // Wire test exists with the conventional name, has a real
    // startLiveServer call, but its file content doesn't
    // import `widget-route.js`. Exercises the
    // wireContent.includes(importNeedle)=false branch of the
    // fallback "any test file imports the source path"
    // satisfaction check inside checkWireTestRequired.
    const root = p("root");
    const tree = new Map<string, readonly (FakeFile | FakeDir)[]>([
      [
        root,
        [
          { name: "src", children: [] },
          { name: "tests", children: [] },
        ],
      ],
      [
        p(root, "src"),
        [{ name: "widget-route.ts", content: SRC_WITH_REGISTER }],
      ],
      [
        p(root, "tests"),
        [
          {
            name: "unrelated-wire.test.ts",
            content: [
              'import { startLiveServer } from "./_wire-test-helpers.js";',
              'import {} from "../src/other.js";',
              'startLiveServer((app) => {});',
            ].join("\n"),
          },
        ],
      ],
    ]);
    const files = new Map([
      [p(root, "src", "widget-route.ts"), SRC_WITH_REGISTER],
      [
        p(root, "tests", "unrelated-wire.test.ts"),
        [
          'import { startLiveServer } from "./_wire-test-helpers.js";',
          'import {} from "../src/other.js";',
          'startLiveServer((app) => {});',
        ].join("\n"),
      ],
    ]);
    const io = buildFakeIO(tree, files);
    const violations = checkWireTestRequired(root, io);
    expect(violations).toHaveLength(1);
    expect(violations[0]?.rule).toBe("wire-test-required");
  });
});
