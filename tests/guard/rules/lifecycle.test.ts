/**
 * Tests for guard/rules/lifecycle.ts — the entry.ts lifecycle
 * requirement, the introspection-handler pairing, and the JSON
 * error middleware requirement.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// lifecycle-handlers-required
// ---------------------------------------------------------------------------

describe("lifecycle-handlers-required rule", () => {
  it("passes when entry.ts calls boot()", () => {
    const content = `
import { boot } from "mcp-shared";
boot(process, import.meta.url, "test", 8000, createServer);
`;
    const violations = checkContent(content, "canva/src/entry.ts", RULES);
    expect(
      violations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(false);
  });

  it("passes when entry.ts calls installShutdownHandlers()", () => {
    const content = `
import { installShutdownHandlers } from "mcp-shared";
runEntryPoint(...).then(() => installShutdownHandlers(process)).catch(...);
`;
    const violations = checkContent(content, "mcp-proxy/src/entry.ts", RULES);
    expect(
      violations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(false);
  });

  it("fires on entry.ts that has neither call", () => {
    const content = `
// Long-running server with no shutdown wiring — should be flagged.
import { somethingElse } from "mcp-shared";
somethingElse();
`;
    const violations = checkContent(content, "canva/src/entry.ts", RULES);
    const lifecycleHits = violations.filter(
      (v) => v.rule === "lifecycle-handlers-required",
    );
    expect(lifecycleHits).toHaveLength(1);
    expect(lifecycleHits[0]?.line).toBe(1);
  });

  it("does not fire on non-entry source files (out of scope)", () => {
    const content = `
// Some helper module — no boot/install needed.
export function helper(): void {}
`;
    const violations = checkContent(content, "canva/src/index.ts", RULES);
    expect(
      violations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(false);
  });

  it("does not fire on non-entry source files (out of scope by name)", () => {
    // Library helpers like mcp-shared/src/is-entry-point.ts (not
    // named entry.ts) and CLI runners like brief-generator/src/cli.ts
    // (also not named entry.ts) sit outside the rule's pathScope.
    // The naming convention IS the discriminator — there is no
    // exemption mechanism.
    const content = `
import { fileURLToPath } from "url";
export function isEntryPoint(moduleUrl: string): boolean {
  return moduleUrl.includes(process.argv[1] ?? "");
}
`;
    const helperViolations = checkContent(
      content,
      "mcp-shared/src/is-entry-point.ts",
      RULES,
    );
    expect(
      helperViolations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(false);

    const cliViolations = checkContent(
      `import { runEntryPoint } from "./index.js";\nrunEntryPoint(args);\n`,
      "brief-generator/src/cli.ts",
      RULES,
    );
    expect(
      cliViolations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(false);
  });

  it("does NOT match bootCli or bootServer at the word-boundary", () => {
    // Word-boundary discipline: bootCli( / bootServer( are not
    // boot( — they don't satisfy the rule. A file named entry.ts
    // that ONLY calls one of those would still fail; the file
    // would have to call boot() or installShutdownHandlers()
    // explicitly, or be renamed out of the entry.ts convention.
    const content = `
import { bootCli } from "./cli.js";
bootCli(import.meta.url);
`;
    const violations = checkContent(content, "canva/src/entry.ts", RULES);
    expect(
      violations.some((v) => v.rule === "lifecycle-handlers-required"),
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// introspection-handler-required
// ---------------------------------------------------------------------------

describe("introspection-handler-required rule", () => {
  it("passes when both installShutdownHandlers + installStackDumpHandler are present", () => {
    // The wired manual-entry pattern. proxy, sidecar, watcher
    // today.
    const content = `
import { installShutdownHandlers, installStackDumpHandler } from "mcp-shared";
installShutdownHandlers(process);
installStackDumpHandler(process);
`;
    const violations = checkContent(
      content,
      "mcp-proxy/src/entry.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "introspection-handler-required"),
    ).toBe(false);
  });

  it("does not fire on boot()-using entry.ts", () => {
    // boot() wires both handlers internally — the consumer
    // never literally calls installShutdownHandlers, so the
    // conditional rule's trigger never matches. Same applies
    // to the 14 boot-using services in the workspace.
    const content = `
boot(process, import.meta.url, "test", 8000, createServer);
`;
    const violations = checkContent(content, "canva/src/entry.ts", RULES);
    expect(
      violations.some((v) => v.rule === "introspection-handler-required"),
    ).toBe(false);
  });

  it("fires when installShutdownHandlers present but installStackDumpHandler missing", () => {
    // The drift case: a future entry.ts wires shutdown
    // directly but forgets the stack-dump pairing. The rule's
    // whole purpose is to catch this.
    const content = `
installShutdownHandlers(process);
`;
    const violations = checkContent(
      content,
      "mcp-proxy/src/entry.ts",
      RULES,
    );
    const hits = violations.filter(
      (v) => v.rule === "introspection-handler-required",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.line).toBe(1);
  });

  it("does not fire on files with neither call", () => {
    // A file in src/ that wires neither — the rule's
    // conditional says "if A, then B." Without A, no
    // violation. This is the dominant case across the
    // workspace's src/ tree.
    const content = `
export function helper(): void {}
`;
    const violations = checkContent(
      content,
      "mcp-shared/src/helper.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "introspection-handler-required"),
    ).toBe(false);
  });

  it("does not fire on tests/ (out of pathScope)", () => {
    // Tests legitimately call installShutdownHandlers directly
    // to verify its behavior; they should not be required to
    // also install stack-dump. pathScope is src/ only.
    const content = `
it("registers a SIGTERM listener", () => {
  installShutdownHandlers(fakeProc);
});
`;
    const violations = checkContent(
      content,
      "mcp-shared/tests/lifecycle.test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "introspection-handler-required"),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// json-error-middleware-required
// ---------------------------------------------------------------------------

describe("json-error-middleware-required rule", () => {
  it("passes when file mounts jsonErrorMiddleware directly", () => {
    // The canonical wiring in mcp-shared/src/server.ts and the
    // post-2026-05-27 fix in mcp-proxy/src/auth-server.ts.
    const content = `
import { jsonErrorMiddleware, getServerIOHooks } from "mcp-shared";
const hooks = getServerIOHooks();
const createApp = hooks.getCreateMcpExpressApp();
const app = createApp({ host: "127.0.0.1" });
app.use(jsonErrorMiddleware(log));
`;
    const violations = checkContent(
      content,
      "mcp-shared/src/server.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });

  it("passes when file routes through startServer", () => {
    const content = `
import { startServer, getServerIOHooks } from "mcp-shared";
const hooks = getServerIOHooks();
const createApp = hooks.getCreateMcpExpressApp();
const app = createApp({ host: "127.0.0.1" });
await startServer(factory, config, log);
`;
    const violations = checkContent(
      content,
      "some-service/src/server.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });

  it("passes when file routes through startHttp", () => {
    // startHttp is the HTTP-mode branch underneath startServer.
    // Same canonical chain — startHttp mounts jsonErrorMiddleware
    // before listen(). Allowed transitive satisfier.
    const content = `
import { startHttp, getServerIOHooks } from "mcp-shared";
const hooks = getServerIOHooks();
const createApp = hooks.getCreateMcpExpressApp();
const app = createApp({ host: "127.0.0.1" });
await startHttp(factory, config, log, mountExtraRoutes);
`;
    const violations = checkContent(
      content,
      "some-service/src/server.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });

  it("fires when file obtains app but never mounts middleware", () => {
    // The drift case: a future bespoke HTTP server like
    // mcp-proxy/src/auth-server.ts that builds its own Express
    // app without the canonical wiring. The Phase 7 audit
    // surfaced exactly this drift in auth-server.ts.
    const content = `
const hooks = getServerIOHooks();
const createApp = hooks.getCreateMcpExpressApp();
const app = createApp({ host: "127.0.0.1" });
app.use(someMiddleware);
`;
    const violations = checkContent(
      content,
      "some-service/src/auth-server.ts",
      RULES,
    );
    const hits = violations.filter(
      (v) => v.rule === "json-error-middleware-required",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.line).toBe(1);
  });

  it("does not fire on src/ files that never obtain an Express app", () => {
    // Most src/ helper modules never touch the Express app
    // builder. Without the trigger pattern, the conditional
    // rule sleeps — this is the dominant case across src/.
    const content = `
export function formatThing(x: string): string {
  return x.trim();
}
`;
    const violations = checkContent(
      content,
      "mcp-shared/src/helper.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });

  it("does not fire on tests/ (out of pathScope)", () => {
    // Tests sometimes obtain a bare Express app to drive a
    // specific route through the real HTTP stack without
    // building the full canonical chain. The rule's pathScope
    // is src/ only — tests are out of scope.
    const content = `
const hooks = getServerIOHooks();
const createApp = hooks.getCreateMcpExpressApp();
const app = createApp({ host: "127.0.0.1" });
app.get("/probe", (_req, res) => res.json({ ok: true }));
`;
    const violations = checkContent(
      content,
      "web-scraper/tests/http-routes-wire.test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });

  it("does not fire on files under guard/ (pathExempt matches the guard subsystem)", () => {
    // guard/wire-test.ts documents the trigger pattern verbatim in
    // WIRE_CALL_REGEX because the wire-test check scans for the
    // same SDK-wrapper call sites. The GUARD_MODULE_PATH_EXEMPT
    // covers every file under ``guard/`` (src + tests).
    const content = `
// Build the ANY-test-file probe set: any test file that
// contains a real getCreateMcpExpressApp( CALL.
const wireCallRegex = /\\b(?:startLiveServer|createMcpExpressApp|getCreateMcpExpressApp)\\s*\\(/;
`;
    const violations = checkContent(
      content,
      "mcp-shared/src/guard/wire-test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "json-error-middleware-required"),
    ).toBe(false);
  });
});
