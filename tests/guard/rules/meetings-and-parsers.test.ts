/**
 * Tests for guard/rules/meetings-and-parsers.ts — the per-platform
 * structural-parser discipline (URL canonicalization, flat-parser
 * ban, pseudo-URL ban, source-config decoder chokepoint, typed-
 * client requirement, and browser-scrape ban).
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// no-direct-source-config-decoder
// ---------------------------------------------------------------------------

describe("no-direct-source-config-decoder rule", () => {
  it("flags requireString(sourceConfig[...]) in src/", () => {
    const content = "const x = require" + "String(sourceConfig['x'], 'label');\n";
    const violations = checkContent(content, "src/parsers/some.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-source-config-decoder")).toBe(true);
  });

  it("flags requireNumber(sourceConfig[...]) in src/", () => {
    const content = "const n = require" + "Number(sourceConfig['n'], 'label');\n";
    const violations = checkContent(content, "src/parsers/some.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-source-config-decoder")).toBe(true);
  });

  it("does NOT flag the canonical source-config-fields.ts", () => {
    const content = "const x = require" + "String(sourceConfig['x'], 'label');\n";
    const violations = checkContent(content, "src/parsers/source-config-fields.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-source-config-decoder")).toBe(false);
  });

  it("does NOT flag files under guard/ (self-exempt)", () => {
    const content = "const x = require" + "String(sourceConfig['x'], 'label');\n";
    const violations = checkContent(content, "src/guard/rules/meetings-and-parsers.ts", RULES);
    expect(violations.some((v) => v.rule === "no-direct-source-config-decoder")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-inline-meeting-url-canonicalization
// ---------------------------------------------------------------------------

describe("no-inline-meeting-url-canonicalization rule", () => {
  const rule = RULES.find(
    (r) => r.name === "no-inline-meeting-url-canonicalization",
  );

  it("is registered in RULES", () => {
    expect(rule?.name).toBe("no-inline-meeting-url-canonicalization");
  });

  it("fires on a fresh src/ file inlining the view_id|doc_id alternation", () => {
    const driftPattern = "[?&](view_" + "id|doc_" + "id)=[^&]*";
    const content =
      `function stripDrift(url: string): string {\n` +
      `  return url.replace(new RegExp("${driftPattern}", "g"), "");\n` +
      `}\n`;
    const violations = checkContent(content, "src/new-helper.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(true);
  });

  it("fires on the alternation written in the doc_id|view_id direction", () => {
    const driftPattern = "[?&](doc_" + "id|view_" + "id)=[^&]*";
    const content =
      `const RE = new RegExp("${driftPattern}", "g");\n`;
    const violations = checkContent(content, "src/another.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(true);
  });

  it("fires in scripts/ as well as src/ and tests/", () => {
    const driftPattern = "[?&](view_" + "id|doc_" + "id)=[^&]*";
    const content =
      `const re = new RegExp("${driftPattern}", "g");\n`;
    const violations = checkContent(content, "scripts/cleanup.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(true);
  });

  it("does not fire inside the canonical module itself", () => {
    const driftPattern = "[?&](view_" + "id|doc_" + "id)=[^&]*";
    const content = `// docstring mentions ${driftPattern}\n`;
    const violations = checkContent(
      content,
      "src/parsers/meeting/canonical-url.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(false);
  });

  it("does not fire in the TS unit tests for the canonical module", () => {
    const driftPattern = "[?&](view_" + "id|doc_" + "id)=[^&]*";
    const content = `expect(src).toBe("${driftPattern}");\n`;
    const violations = checkContent(
      content,
      "tests/parsers/canonical-url.test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(false);
  });

  it("does not fire in the TS↔SQL parity test", () => {
    const driftPattern = "[?&](view_" + "id|doc_" + "id)=[^&]*";
    const content = `const expected = "${driftPattern}";\n`;
    const violations = checkContent(
      content,
      "tests/test_canonicalize_meeting_url.test.ts",
      RULES,
    );
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(false);
  });

  it("does not fire on URLs that merely contain ``view_id`` or ``doc_id`` as query parameters", () => {
    const content =
      `const fixture = "https://granicus.example/m?view_id=68&doc_id=abc";\n`;
    const violations = checkContent(content, "src/fixture.ts", RULES);
    expect(
      violations.some((v) => v.rule === "no-inline-meeting-url-canonicalization"),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-flat-parser-for-meeting-platform
// ---------------------------------------------------------------------------

describe("no-flat-" + "parser-for-meeting-platform rule", () => {
  const ruleName = "no-flat-" + "parser-for-meeting-platform";
  const flatParserRule = RULES.find((r) => r.name === ruleName);

  it("is registered in RULES", () => {
    expect(flatParserRule?.name).toBe(ruleName);
  });

  it("flags registerParser(\"provox_icompass\", { kind: \"items\", ... })", () => {
    const content =
      'register' + 'Parser("provox_icompass", { kind: "items", fn: parseProvoxIcompass });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags registerParser(\"onbase\", { kind: \"items\", ... })", () => {
    const content =
      'register' + 'Parser("onbase", { kind: "items", fn: parseOnBase });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags registerParser(\"novusagenda\", { kind: \"items\", ... })", () => {
    const content =
      'register' + 'Parser("novusagenda", { kind: "items", fn: parseNovusAgenda });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag registerParser(\"provox_structural\", { kind: \"meetings\", ... })", () => {
    const content =
      'register' + 'Parser("provox_structural", { kind: "meetings", fn: parseProvoxStructural });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag registerParser(\"granicus\", { kind: \"items\", ... }) — granicus has legitimate flat video/attachment parsers", () => {
    const content =
      'register' + 'Parser("granicus", { kind: "items", fn: parseGranicus });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag registerParser(\"granicus_attachments\", { kind: \"items\", ... })", () => {
    const content =
      'register' + 'Parser("granicus_attachments", { kind: "items", fn: parseGranicusAttachments });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag registerParser(\"legistar\", { kind: \"items\", ... })", () => {
    const content =
      'register' + 'Parser("legistar", { kind: "items", fn: parseLegistar });\n';
    const violations = checkContent(content, "src/entry.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      'register' + 'Parser("provox_icompass", { kind: "items", fn: parseProvoxIcompass });\n';
    const violations = checkContent(content, "src/guard/rules/meetings-and-parsers.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-pseudo-url-in-source-column
// ---------------------------------------------------------------------------

describe("no-pseudo-url-in-source" + "-column rule", () => {
  const ruleName = "no-pseudo-url-in-source" + "-column";
  const pseudoUrlRule = RULES.find((r) => r.name === ruleName);

  const PSEUDO_SCHEME = "meeting" + ":";
  const TEMPLATE_OPEN = "`" + PSEUDO_SCHEME;

  it("is registered in RULES", () => {
    expect(pseudoUrlRule?.name).toBe(ruleName);
  });

  it("flags a template literal of the bug shape in src", () => {
    const content =
      "const src = " + TEMPLATE_OPEN + "${j}.${b}.${d}" + "`" + ";\n";
    const violations = checkContent(
      content,
      "src/actions/ingest-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the same shape in tests", () => {
    const content =
      "expect(src).toBe(" + TEMPLATE_OPEN + "${a}.${b}.${c}" + "`" + ");\n";
    const violations = checkContent(
      content,
      "tests/actions/ingest-meeting.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag double-backtick RST documentation markup", () => {
    const content =
      "// see ``" + PSEUDO_SCHEME + "<jurisdiction>.<body>.<date>`` antipattern\n";
    const violations = checkContent(
      content,
      "src/actions/ingest-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag plain prose containing the word 'meeting:'", () => {
    const content =
      "// see the " + PSEUDO_SCHEME + " antipattern comment in the writer\n";
    const violations = checkContent(
      content,
      "src/actions/ingest-meeting.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag a string literal with no template interpolation", () => {
    const content =
      'const sql = "WHERE source LIKE \'' + PSEUDO_SCHEME + '%\'";\n';
    const violations = checkContent(
      content,
      "src/migrations/backfill.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (rule self-authority)", () => {
    const content =
      "const x = " + TEMPLATE_OPEN + "${a}.${b}.${c}" + "`" + ";\n";
    const violations = checkContent(content, "src/guard/rules/meetings-and-parsers.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/ or tests/ (e.g., scripts)", () => {
    const content =
      "const x = " + TEMPLATE_OPEN + "${a}.${b}.${c}" + "`" + ";\n";
    const violations = checkContent(content, "scripts/backfill.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// parser-must-use-typed-client
// ---------------------------------------------------------------------------

describe("parser-must-use-typed-client rule", () => {
  const ruleName = "parser-must-use-typed-client";

  it("flags a function param ``client: HttpClient,`` in a meeting parser file", () => {
    const content =
      "export async function fetchSomething(\n" +
      "  client: HttpClient,\n" +
      "  url: string,\n" +
      "): Promise<string> {\n" +
      "  const r = await client.get(url);\n" +
      "  return r.body;\n" +
      "}\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/simbli-structural/some-fetcher.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a function param ``httpClient: HttpClient)`` with no trailing comma (closing paren)", () => {
    const content =
      "export async function fetchOne(httpClient: HttpClient): Promise<void> {\n" +
      "  await httpClient.get('https://example.com');\n" +
      "}\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/onbase-structural/obpa-fetcher.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag a function param taking a typed platform client", () => {
    const content =
      "export async function fetchObpa(\n" +
      "  onbaseClient: OnBaseClient,\n" +
      "  agency: string,\n" +
      "): Promise<readonly unknown[]> {\n" +
      "  return onbaseClient.advancedSearch({ ... });\n" +
      "}\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/onbase-structural/obpa-fetcher.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside watcher/src/parsers/meeting/", () => {
    const content =
      "export function createRealOnBaseClient(\n" +
      "  baseUrl: string,\n" +
      "  client: HttpClient,\n" +
      "): OnBaseClient {\n" +
      "  return { ... };\n" +
      "}\n";
    const violations = checkContent(
      content,
      "packages/civic-sources/src/clients/onbase/factory.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag non-meeting parsers (items-kind parsers under watcher/src/parsers/ — not /meeting/)", () => {
    const content =
      "export async function fetchLinks(\n" +
      "  client: HttpClient,\n" +
      "  url: string,\n" +
      "): Promise<readonly string[]> {\n" +
      "  return [];\n" +
      "}\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/html-links.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("fires when mcp-guard runs from watcher cwd (path comes through without ``watcher/`` prefix)", () => {
    const content =
      "export async function fetchSomething(\n" +
      "  client: HttpClient,\n" +
      "  url: string,\n" +
      "): Promise<string> {\n" +
      "  return '';\n" +
      "}\n";
    const violations = checkContent(
      content,
      "src/parsers/meeting/onbase-structural/obpa-fetcher.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the simbli meeting-fetcher path with no exemption (post Phase F refactor)", () => {
    const content =
      "export async function fetchSimbliMeeting(\n" +
      "  client: HttpClient,\n" +
      "  siteId: number,\n" +
      "  meetingId: string,\n" +
      "): Promise<SimbliMeetingFetch> {\n" +
      "  return { ... };\n" +
      "}\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/simbli-structural/meeting-fetcher.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// no-scrape-client-in-parsers
// ---------------------------------------------------------------------------

describe("no-scrape-client-in-parsers rule", () => {
  const ruleName = "no-scrape-client-in-parsers";

  it("flags a scrapeClient.scrapeText call inside a meeting parser", () => {
    const content =
      "const result = await ctx.scrapeClient.scrapeText({ url, waitMs: 8000 });\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/onbase-structural/orchestrator.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a scrapeClient.scrapeLinks call inside a meeting parser", () => {
    const content =
      "const result = await ctx.scrapeClient.scrapeLinks({ url, waitMs: 8000 });\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/some-future-platform/orchestrator.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag scrapeClient usage outside parsers/meeting/", () => {
    const content =
      "const result = await ctx.scrapeClient.scrapeText({ url, waitMs: 8000 });\n";
    const violations = checkContent(content, "src/runner.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag typed-client usage (the canonical replacement)", () => {
    const content =
      "const html = await onbaseClient.getAgendaHtml({ meetingId, instanceCode, doctype: 1 });\n";
    const violations = checkContent(
      content,
      "watcher/src/parsers/meeting/onbase-structural/orchestrator.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-bare-header-field-in-media-resolution
// ---------------------------------------------------------------------------

describe("no-bare-header-field-in-media-resolution rule", () => {
  const ruleName = "no-bare-header-field-in-media-resolution";
  const resolverPath = "src/clients/platform-media-resolver.ts";

  it("flags a bare referer field reintroduced on a media resolution", () => {
    const content = "  readonly referer: string;\n";
    const violations = checkContent(content, resolverPath, RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a bare cookie field — the header the old shape could not carry", () => {
    const content = "  readonly cookie: string;\n";
    const violations = checkContent(content, resolverPath, RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a bare referer parameter on a per-platform media client", () => {
    const content = "    referer: string,\n";
    const violations = checkContent(
      content,
      "src/clients/zoom/media-player.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the field on the transcriber submit params", () => {
    const content = "  readonly referer: string;\n";
    const violations = checkContent(
      content,
      "src/clients/transcriber-client.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag a Referer header KEY inside the DownloadAccess bag", () => {
    // The canonical replacement the rule steers toward. Its value
    // is an expression, never the type ``string``.
    const content =
      "      access: makeHeadersDownloadAccess({\n" +
      "        Referer: `https://${host}/`,\n" +
      "        Cookie: cookieHeader,\n" +
      "      }),\n";
    const violations = checkContent(content, resolverPath, RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag docstring prose describing the migration", () => {
    // The migration rationale necessarily quotes the banned shape.
    const content =
      " * this shape used to carry ``referer: string``, which could\n" +
      " * express Granicus's check but not Zoom's Referer+Cookie pair.\n";
    const violations = checkContent(content, resolverPath, RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical access field", () => {
    const content = "  readonly access: DownloadAccessOpen | DownloadAccessHeaders;\n";
    const violations = checkContent(content, resolverPath, RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag a referer field outside the media-resolver surface", () => {
    // Ordinary request-building code legitimately names a Referer;
    // the ban is on the RESOLUTION SHAPE, not the header.
    const content = "  readonly referer: string;\n";
    const violations = checkContent(content, "src/http.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});
