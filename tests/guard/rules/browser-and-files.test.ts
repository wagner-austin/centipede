/**
 * Tests for guard/rules/browser-and-files.ts — the Playwright
 * launch + stealth-context lifecycle and the retired files-mount
 * alias bans.
 */

import { describe, it, expect } from "vitest";

import { RULES } from "../../../src/guard/rules/index.js";
import { checkContent } from "../../../src/guard/runner.js";

// ---------------------------------------------------------------------------
// no-retired-files-mount-aliases
// ---------------------------------------------------------------------------

describe("no-retired-" + "files-mount-aliases rule", () => {
  const ruleName = "no-retired-" + "files-mount-aliases";
  const retiredRule = RULES.find((r) => r.name === ruleName);

  // Aliases assembled via concatenation so the rule's pattern
  // does not match this test file's own literals.
  const RETIRED_HOME_APP_FILES = "/home" + "/app/files";
  const RETIRED_DATA_FILES = "/data" + "/files";
  const RETIRED_APP_FILES = "/app" + "/files";
  const RETIRED_WEB_SCRAPER_FILES = "/app/web" + "-scraper/files";

  it("is registered in RULES", () => {
    expect(retiredRule?.name).toBe(ruleName);
  });

  it("flags /home/app/files literal in src", () => {
    const content = `const dir = "${RETIRED_HOME_APP_FILES}";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags /data/files literal in src", () => {
    const content = `const dir = "${RETIRED_DATA_FILES}";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags /app/files literal followed by trailing slash in src", () => {
    const content = `const dir = "${RETIRED_APP_FILES}/foo.pdf";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags /app/files literal followed by quote in src", () => {
    const content = `const dir = "${RETIRED_APP_FILES}";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags /app/web-scraper/files literal in src", () => {
    const content = `const dir = "${RETIRED_WEB_SCRAPER_FILES}";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags retired aliases in tests as well", () => {
    const content = `expect(path).toBe("${RETIRED_HOME_APP_FILES}/x.pdf");\n`;
    const violations = checkContent(content, "tests/foo.test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag the canonical /files path", () => {
    const content = 'const dir = "/files";\n';
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the canonical /files path with subdirectory", () => {
    const content = 'const dir = "/files/renders";\n';
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (self-exempt)", () => {
    const content = `const dir = "${RETIRED_HOME_APP_FILES}";\n`;
    const violations = checkContent(content, "src/guard/rules/browser-and-files.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  // The rule used to carry a second exemption keyed on the basename
  // ``architecture.test.ts`` — the workspace-level test that scans
  // non-TS files for these same strings and therefore has to name
  // them. It was dropped on 2026-08-26 when that monolith was split
  // into ``tests/architecture/*.test.ts`` (whose files-mount scan is now
  // ``repo-contracts/tests/files-mount-aliases.test.ts``): the exemption
  // would have silently stopped covering the successor file, and the successor
  // does not need it — it splits each alias across a ``+`` the way
  // the rule splits its own pattern. These two cases pin both halves
  // of that decision.
  it("flags a contiguous alias in the architecture suite — no path exemption survives", () => {
    const content = `const banned = "${RETIRED_DATA_FILES}";\n`;
    const violations = checkContent(
      content,
      "repo-contracts/tests/files-mount-aliases.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag an alias split across a concatenation", () => {
    // How the architecture suite names the banned paths without
    // tripping the rule: no alias appears contiguously in the source.
    const content = 'const banned = "/data" + "/files";\n';
    const violations = checkContent(
      content,
      "repo-contracts/tests/files-mount-aliases.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/ or tests/ (e.g., scripts)", () => {
    const content = `const dir = "${RETIRED_DATA_FILES}";\n`;
    const violations = checkContent(
      content,
      "scripts/migrate-something.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT false-positive on unrelated /app/files-cache paths", () => {
    // ``/app/files-cache`` is a hypothetical legitimate path that
    // happens to start with ``/app/files``. The lookahead in the
    // pattern requires a path-terminator character after
    // ``/app/files``, so this does not match.
    const content = `const dir = "${RETIRED_APP_FILES}-cache";\n`;
    const violations = checkContent(content, "src/some-service.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-hardcoded-playwright-firefox-version
// ---------------------------------------------------------------------------

describe("no-hardcoded-playwright-" + "firefox-version rule", () => {
  const ruleName = "no-hardcoded-playwright-" + "firefox-version";

  it("flags a literal /ms-playwright/firefox-1532 path in source", () => {
    const content =
      'const lockPath = "/ms-' + "playwright/firefox-1532/firefox/lock\";\n";
    const violations = checkContent(content, "src/scrape.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags the OLD hardcoded path (firefox-1511) — the PM-101 incident shape", () => {
    const content =
      'const lockPath = "/ms-' + "playwright/firefox-1511/firefox/lock\";\n";
    const violations = checkContent(content, "src/scrape.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags hardcoded chromium-<digits> paths too (same drift class)", () => {
    const content =
      'const chromePath = "/ms-' + "playwright/chromium-1228/chrome-linux/chrome\";\n";
    const violations = checkContent(content, "src/render.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags hardcoded webkit-<digits> + ffmpeg-<digits> paths (same drift class)", () => {
    for (const flavor of ["webkit-2311", "ffmpeg-1011"]) {
      const content =
        'const p = "/ms-' + `playwright/${flavor}/whatever";\n`;
      const violations = checkContent(content, "src/whatever.ts", RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag the dynamic resolveFirefoxLockPaths() helper (no literal version)", () => {
    const content =
      "import { resolveFirefoxLockPaths } from \"mcp-shared\";\n" +
      "const paths = resolveFirefoxLockPaths();\n";
    const violations = checkContent(content, "src/scrape.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the install-root constant (no version number)", () => {
    const content =
      'const root = "/ms-' + "playwright\";\n";
    const violations = checkContent(content, "src/scrape.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files under guard/ (self-exempt)", () => {
    const content =
      'const example = "/ms-' + "playwright/firefox-1532/x\";\n";
    const violations = checkContent(content, "src/guard/rules/browser-and-files.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag the locks.test.ts fixture file (test-input exemption)", () => {
    const content =
      'const example = "/ms-' + "playwright/firefox-1532/firefox/lock\";\n";
    const violations = checkContent(
      content,
      "mcp-shared/tests/browser/locks.test.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/ tests/ scripts/", () => {
    const content =
      'const x = "/ms-' + "playwright/firefox-1532/firefox/lock\";\n";
    const violations = checkContent(content, "dist/x.js", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-direct-browser-launch
// ---------------------------------------------------------------------------

describe("no-direct-browser-launch rule", () => {
  const ruleName = "no-direct-browser-launch";

  it("flags a bare firefox.launch() in a new src/ file", () => {
    const content =
      "const browser = await pw.firefox.launch({ headless: true });\n";
    const violations = checkContent(content, "src/new-scraper.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a bare chromium.launch() in a new src/ file (same drift class)", () => {
    const content =
      "const browser = await pw.chromium.launch({ headless: true });\n";
    const violations = checkContent(content, "src/render-pdf.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a bare webkit.launch() in a new src/ file (same drift class)", () => {
    const content =
      "const browser = await pw.webkit.launch({ headless: true });\n";
    const violations = checkContent(content, "src/safari-probe.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag a launch in a file that calls the lifecycle helper, at any path", () => {
    // Board task 2ce5fc24: the consumers register themselves by using
    // navigateWithBrowserOwnership, not by being named in the rule.
    const content =
      "const browser = await pw.firefox.launch({ headless: true });\n" +
      "return navigateWithBrowserOwnership(browser, async () => open(browser));\n";
    for (const path of [
      "web-scraper/src/hooks/browser.ts",
      "src/hooks/browser.ts",
      "platform-probe/src/cli.ts",
      "login-probe/src/cli.ts",
      "src/cli.ts",
      "slack/src/hooks.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag the former path exemptions when the file never calls the helper", () => {
    const content =
      "const browser = await pw.firefox.launch({ headless: true });\n";
    for (const path of ["web-scraper/src/hooks/browser.ts", "platform-probe/src/cli.ts", "src/cli.ts"]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag the canonical helpers' docstrings", () => {
    const content = "// wrap every firefox.launch( in this helper\n";
    for (const path of [
      "mcp-shared/src/browser/lifecycle.ts",
      "src/browser/locks.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(false);
    }
  });

  it("DOES flag the files the old basename exemptions covered by accident", () => {
    // The exemptions used to be the bare basenames hooks.ts / cli.ts /
    // lifecycle.ts / locks.ts, so EVERY service's hooks.ts and EVERY
    // CLI entry could leak a browser process silently -- in a rule that
    // exists precisely because the leak happened twice (PM-101).
    const content =
      "const browser = await pw.firefox.launch({ headless: true });\n";
    for (const path of [
      "slack/src/hooks.ts",
      "web-scraper/src/hooks/scraper.ts",
      "wiki-mcp/src/cli.ts",
      "mcp-shared/src/lifecycle.ts",
    ]) {
      const violations = checkContent(content, path, RULES);
      expect(violations.some((v) => v.rule === ruleName)).toBe(true);
    }
  });

  it("does NOT flag files under guard/ (self-exempt)", () => {
    const content =
      "const example = \"firefox.launch(\";\n";
    const violations = checkContent(content, "src/guard/rules/browser-and-files.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/", () => {
    const content =
      "const browser = await pw.firefox.launch({ headless: true });\n";
    const violations = checkContent(content, "tests/some-test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// no-raw-browser-new-context
// ---------------------------------------------------------------------------

describe("no-raw-browser-new-context rule", () => {
  const ruleName = "no-raw-browser-new-context";

  it("flags a bare browser.newContext() call in a new src/ file", () => {
    const content =
      "const context = await browser.new" + "Context({ userAgent: ua });\n";
    const violations = checkContent(content, "src/new-scraper.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a browser.newContext() call in the previously-drifted web-scraper hooks path", () => {
    const content =
      "const context = await browser.new" + "Context({ userAgent: STEALTH_USER_AGENT });\n";
    const violations = checkContent(content, "web-scraper/src/hooks.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("flags a browser.newContext() call in platform-probe/src/cli.ts (same drift class)", () => {
    const content =
      "const context = await browser.new" + "Context({ userAgent: ua, locale: 'en-US', timezoneId: 'America/Los_Angeles' });\n";
    const violations = checkContent(content, "platform-probe/src/cli.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(true);
  });

  it("does NOT flag mcp-shared/src/browser/stealth.ts (the canonical factory)", () => {
    const content =
      "const context = await browser.new" + "Context({ userAgent: STEALTH_USER_AGENT, locale: STEALTH_LOCALE, timezoneId: STEALTH_TIMEZONE_ID });\n";
    const violations = checkContent(
      content,
      "mcp-shared/src/browser/stealth.ts",
      RULES,
    );
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag files outside src/", () => {
    const content =
      "const context = await browser.new" + "Context({ userAgent: ua });\n";
    const violations = checkContent(content, "tests/browser-fake.test.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });

  it("does NOT flag a property-declaration shape (newContext: async ...)", () => {
    const content =
      "const fake = { new" + "Context: async (opts) => ({ addInitScript: async () => {} }) };\n";
    const violations = checkContent(content, "src/fake-in-src.ts", RULES);
    expect(violations.some((v) => v.rule === ruleName)).toBe(false);
  });
});
