/**
 * Tests for guard/rules/http-and-process.ts — the HTTP + process-
 * level bans. The dedicated describe in the pre-split test file
 * was ``no-subprocess-psql``; every other rule in this domain is
 * exercised by the RULES pin test in ``rules/index.test.ts`` plus
 * the runner's mechanism tests, since their behaviour is a single
 * regex + pathScope with no complex allow-list logic.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// no-raw-http-request
// ---------------------------------------------------------------------------

describe("no-raw-http-request rule", () => {
  it("flags direct http.request( calls in src/", () => {
    const content = "const req = " + "http" + ".request(url, opts);\n";
    const violations = checkContent(content, "src/some-client.ts", RULES);
    expect(violations.some((v) => v.rule === "no-raw-http-request")).toBe(true);
  });

  it("flags direct https.request( calls in src/", () => {
    const content = "const req = " + "https" + ".request(url, opts);\n";
    const violations = checkContent(content, "src/some-client.ts", RULES);
    expect(violations.some((v) => v.rule === "no-raw-http-request")).toBe(true);
  });

  it("does NOT flag calls inside internal-transport.ts (canonical boundary)", () => {
    const content = "const req = " + "http" + ".request(url, opts);\n";
    const violations = checkContent(content, "src/internal-transport.ts", RULES);
    expect(violations.some((v) => v.rule === "no-raw-http-request")).toBe(false);
  });

  it("does NOT flag tests/ (scope is src/)", () => {
    const content = "const req = " + "http" + ".request(url, opts);\n";
    const violations = checkContent(content, "tests/some.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-raw-http-request")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-google-refresh
// ---------------------------------------------------------------------------

describe("no-direct-google-refresh rule", () => {
  it("flags .refreshAccessToken( calls in src/", () => {
    const content = "await oauth2." + "refresh" + "AccessToken();\n";
    const violations = checkContent(content, "src/google-hooks.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-google-refresh")).toBe(true);
  });

  it("does NOT flag the canonical google-oauth-refresh.ts", () => {
    const content = "await oauth2." + "refresh" + "AccessToken();\n";
    const violations = checkContent(content, "src/google-oauth-refresh.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-google-refresh")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-raw-fetch-call-workspace
// ---------------------------------------------------------------------------

describe("no-raw-fetch-call-workspace rule", () => {
  const ruleName = "no-raw-" + "fetch-call-workspace";

  it("flags bare fetch( calls in src/", () => {
    const content = "const res = await " + "fetch(url);\n";
    const violations = checkContent(content, "src/some-consumer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags globalThis.fetch( calls in src/", () => {
    const content = "const res = await " + "globalThis." + "fetch(url);\n";
    const violations = checkContent(content, "src/some-consumer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag a comment describing a call, which calls nothing", () => {
    // testing-upstream-availability.ts describes the HTTP client's
    // wall-clock guard this way (board task 19bc6d34).
    const content = "  // when " + "fetch() + arrayBuffer() never settle\n";
    const violations = checkContent(content, "src/testing-upstream-availability.ts", RULES);
    expect(violations.filter((v) => v.rule === ruleName)).toEqual([]);
  });

  it("does NOT flag method calls on identifiers ending in Fetch", () => {
    const content = "const res = await " + "myTypedFetch(url);\n";
    const violations = checkContent(content, "src/some-consumer.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag boundary adapters (http.ts, api-client.ts, hooks.ts, error-format.ts)", () => {
    const content = "const res = await " + "fetch(url);\n";
    for (const basename of ["http.ts", "api-client.ts", "hooks.ts", "error-format.ts"]) {
      const violations = checkContent(content, `src/${basename}`, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("does NOT flag a served page's browser-side script fragment", () => {
    // The calls inside are client-side JavaScript in a template
    // literal, targeting this server's own routes.
    //
    // ONE PREDICATE, NOT A LIST OF NAMES. These used to be spelled
    // out file by file; the third one arriving in a day is what
    // showed the list was encoding a convention rather than a set.
    // Every path below is a real file, as seen from the workspace
    // root and from its own package.
    const content = "const res = await " + "fetch('/mcp', init);\n";
    for (const path of [
      "mcp-proxy/src/push-ui/script.ts",
      "src/push-ui/script.ts",
      "mcp-proxy/src/feed-ui/script.ts",
      "src/feed-ui/script.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag the served-page fragments that are not the script", () => {
    // Paired with the exemption above. The old form keyed on the
    // basename ``ui-page.ts``, which exempted the whole document --
    // and every other file in the workspace by that name. Only the
    // script fragment has any business calling out to the network,
    // so markup and styles stay covered. A ``ui-page/`` directory
    // was exempt too until its one user, voice-tts, was retired on
    // 2026-10-29 (board task 89c55b76), so its script fires now.
    const content = "const res = await " + "fetch(url);\n";
    for (const path of [
      "voice-tts/src/ui-page/script.ts",
      "src/ui-page/script.ts",
      "src/ui-page/styles.ts",
      "some-other-service/src/ui-page.ts",
      // The generalized predicate's own boundaries, each a way the
      // pattern could have been written too wide:
      "mcp-proxy/src/push-ui/markup.ts", //  sibling of an exempt script
      "mcp-proxy/src/feed-ui/index.ts", //   ditto
      "mcp-proxy/src/script.ts", //          under src/, but no ui directory
      "mcp-proxy/src/uix/script.ts", //      contains "ui", does not END in -ui
      "mcp-proxy/src/ui/script.ts", //       bare "ui" is not the convention
      "mcp-proxy/src/feed-ui/nested/script.ts", // not directly in the ui dir
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("leaves a ui directory OUTSIDE src/ to the rule's scope, not its exemption", () => {
    // ``scripts/feed-ui/script.ts`` matches the convention's shape
    // but never reaches the exemption, because ``pathScope`` already
    // limits this rule to ``src/``. Asserted separately rather than
    // dropped: it was written as a flagged case first, and finding
    // out WHY it was not flagged is the difference between a
    // predicate that is narrow and one that merely looks narrow
    // because something else happened to stop it.
    const content = "const res = await " + "fetch(url);\n";
    const violations = checkContent(
      content,
      "mcp-proxy/scripts/feed-ui/script.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical adapter's split modules", () => {
    const content = "const res = await " + "fetch(url);\n";
    for (const path of [
      "mcp-shared/src/http/client.ts",
      "src/http/types.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag an http/ directory outside mcp-shared", () => {
    // The basename arm above is already wide -- the rule's own
    // comment calls that an acknowledged limitation. The directory
    // arm added for the split is package-qualified so it does not
    // widen it further.
    const content = "const res = await " + "fetch(url);\n";
    const violations = checkContent(content, "watcher/src/http/fetcher.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// no-parallel-log-stage
// ---------------------------------------------------------------------------

describe("no-parallel-log-stage rule", () => {
  it("flags a per-service logStage definition in src/", () => {
    const content = "function log" + "Stage(name: string): void {}\n";
    const violations = checkContent(content, "src/telemetry.ts", RULES);
    expect(violations.some((v) => v.rule === "no-parallel-log-stage")).toBe(true);
  });

  it("does NOT flag the canonical observability.ts", () => {
    const content = "export function log" + "Stage(name: string): void {}\n";
    const violations = checkContent(content, "src/observability.ts", RULES);
    expect(violations.some((v) => v.rule === "no-parallel-log-stage")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-subprocess-psql
// ---------------------------------------------------------------------------

describe("no-subprocess-" + "psql rule", () => {
  // Build the literal binary name at runtime via concatenation so this
  // test file does not itself trip the rule even though it is scoped
  // to src/ and tests/ are exempt.
  const PSQL = "ps" + "ql";
  const subprocessRule = RULES.find(
    (r) => r.name === "no-subprocess-" + "psql",
  );

  it("is registered in RULES", () => {
    expect(subprocessRule?.name).toBe("no-subprocess-" + "psql");
  });

  it("flags spawn(\"" + PSQL + "\", ...) in src/", () => {
    const content = `await spawn("${PSQL}", ["-c", "SELECT 1"]);\n`;
    const violations = checkContent(content, "src/db.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(true);
  });

  it("flags single-quoted spawn('" + PSQL + "', ...) in src/", () => {
    const content = `spawn('${PSQL}', argv);\n`;
    const violations = checkContent(content, "src/db.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(true);
  });

  it("flags spawnFn-style adapter callsites that resolve to spawn(\"" + PSQL + "\", ...)", () => {
    const content = `child_process.spawn("${PSQL}", argv);\n`;
    const violations = checkContent(content, "src/admin.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(true);
  });

  it("does NOT flag spawn(\"pg_dump\", ...) — different binary, no Node binding", () => {
    const content = `spawn("pg_dump", ["-h", "h"]);\n`;
    const violations = checkContent(content, "src/dump.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(false);
  });

  it("does NOT flag spawn(\"bash\", [\"-c\", \"...gzip|" + PSQL + "...\"]) — psql is inner shell word", () => {
    const content = `spawn("bash", ["-c", \`gzip -d -c x.sql.gz | ${PSQL} -d t\`]);\n`;
    const violations = checkContent(content, "src/restore.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(false);
  });

  it("does NOT flag the string \"" + PSQL + "\" appearing in a docstring or comment", () => {
    const content = `// Run ${PSQL} via the structured pg.Client instead.\nconst x = 1;\n`;
    const violations = checkContent(content, "src/db.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(false);
  });

  it("does NOT flag in tests/ (scope is src/)", () => {
    const content = `spawn("${PSQL}", []);\n`;
    const violations = checkContent(content, "tests/db.test.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-subprocess-" + "psql"),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-process-env-outside-boot
// ---------------------------------------------------------------------------

describe("no-process-env-outside-boot rule", () => {
  it("flags subscript access process.env['KEY'] in src/", () => {
    const content = "const v = " + "process" + ".env['KEY'];\n";
    const violations = checkContent(content, "src/config.ts", RULES);
    expect(violations.some((v) => v.rule === "no-process-env-outside-boot")).toBe(true);
  });

  it("flags dot access process.env.KEY in src/", () => {
    const content = "const v = " + "process" + ".env.KEY;\n";
    const violations = checkContent(content, "src/config.ts", RULES);
    expect(violations.some((v) => v.rule === "no-process-env-outside-boot")).toBe(true);
  });

  it("does NOT flag in tests/ (scope is src/)", () => {
    const content = "const v = " + "process" + ".env['KEY'];\n";
    const violations = checkContent(content, "tests/config.test.ts", RULES);
    expect(violations.some((v) => v.rule === "no-process-env-outside-boot")).toBe(false);
  });

  it("does NOT flag a docstring quoting a read, or a string spelling one, which read nothing", () => {
    // testing-live-suites.ts quotes the gate it replaced and
    // testing-live-inventory.ts searches test files for that spelling
    // (board task 19bc6d34).
    const content =
      "/**\n *     const RUN = " + "process" + '.env["RUN_LIVE_TESTS"] === "1";\n */\n' +
      "const spelling = 'process" + '.env["RUN_LIVE_TESTS"]' + "';\n";
    const violations = checkContent(content, "src/testing-live-suites.ts", RULES);
    expect(violations.filter((v) => v.rule === "no-process-env-outside-boot")).toEqual([]);
    const read = checkContent("const v = " + "process" + '.env["KEY"];\n', "src/config.ts", RULES);
    expect(read.filter((v) => v.rule === "no-process-env-outside-boot").map((v) => v.line)).toEqual([1]);
  });
});

// ---------------------------------------------------------------------------
// entry-point-must-use-shared-helper
// ---------------------------------------------------------------------------

const ENTRY_RULE = "entry-point-must-use-shared-helper";

describe("entry-point-must-use-shared-helper rule", () => {
  it("flags the string-concatenated URL compare (the vacuous-gate form)", () => {
    // Never true on Windows — the gate silently never opens.
    const content =
      "if (import" + ".meta.url === `file://${process.argv[1]}`) { main(); }\n";
    const violations = checkContent(content, "src/scripts/one-shot.ts", RULES);
    expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(true);
  });

  it("flags the reversed comparison order", () => {
    const content = "if (u === import" + ".meta.url) { main(); }\n";
    const violations = checkContent(content, "src/cli.ts", RULES);
    expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(true);
  });

  it("flags the substring compare (the over-firing form)", () => {
    const content =
      "return fileURLToPath(moduleUrl)" + ".includes(process.argv[1]);\n";
    const violations = checkContent(content, "src/council-entry.ts", RULES);
    expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(true);
  });

  it("does NOT flag the canonical isEntryPoint call", () => {
    const content = "if (isEntryPoint(import" + ".meta.url)) { main(); }\n";
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(false);
  });

  it("does NOT flag the canonical implementations themselves", () => {
    const content =
      "return fileURLToPath(moduleUrl) === scriptPath;\n" +
      "const x = import" +
      ".meta.url === y;\n";
    for (const path of [
      "src/is-entry-point.ts",
      "src/entry-check.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(false);
    }
  });

  it("does NOT flag in tests/ (scope is src/)", () => {
    const content =
      "if (import" + ".meta.url === `file://${process.argv[1]}`) { main(); }\n";
    const violations = checkContent(content, "tests/entry.test.ts", RULES);
    expect(violations.some((v) => v.rule === ENTRY_RULE)).toBe(false);
  });
});
