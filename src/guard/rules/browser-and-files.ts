/**
 * Browser lifecycle + filesystem-path bans.
 *
 * Rules in this module keep every Playwright launch on the
 * workspace-canonical stealth-lifecycle boundary and every
 * files-mount reference on the single container path:
 *
 *   * ``no-retired-files-mount-aliases`` — the 2026-06-19
 *     files-mount lift collapsed ``/home/app/files`` /
 *     ``/data/files`` / ``/app/files`` / ``/app/web-scraper/files``
 *     onto the canonical ``/files``.
 *   * ``no-hardcoded-playwright-firefox-version`` — PM-101
 *     lift: :func:`resolveFirefoxLockPaths` globs
 *     ``firefox-<build>`` at runtime so version bumps cannot
 *     silently make the lock-cleanup a no-op.
 *   * ``no-direct-browser-launch`` — every
 *     ``firefox.launch`` / ``chromium.launch`` /
 *     ``webkit.launch`` in src/ must route through
 *     :func:`navigateWithBrowserOwnership` so a throw between
 *     launch and the returned handle closes the browser instead
 *     of leaking the OS process.
 *   * ``no-raw-browser-new-context`` — every ``browser.newContext``
 *     must go through :func:`createStealthContext` so the
 *     canonical UA + locale + timezone + init script apply
 *     uniformly (2026-07-13 cityoffullerton.com incident).
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Browser + files-mount ban rules, ordered for the aggregator. */
export const BROWSER_AND_FILES_RULES: readonly GuardRule[] = [
  {
    // Bans references to the retired files-mount aliases that were
    // collapsed into the canonical ``/files`` container path in the
    // 2026-06-19 files-mount path lift. Every docker-compose mount,
    // env var, Dockerfile RUN line, source default, and test fixture
    // now resolves to ``/files`` — the same physical dir as the host
    // bind-mount source ``./files``. Any new occurrence of
    // ``/home/app/files``, ``/data/files``, ``/app/files``, or
    // ``/app/web-scraper/files`` is drift back to the four-aliases-
    // for-one-mount state that caused the host-vs-container path
    // confusion the lift was designed to eliminate. The four-alias
    // shape made a future AI's "is this a host path or a container
    // path" disambiguation impossible without reading
    // ``docker-compose.yml`` end-to-end — the canonical ``/files``
    // mirrors the host basename, so an absolute path that contains
    // ``/files/`` is unambiguously the bind-mounted dir.
    //
    // The pattern is composed via string concatenation so the rule's
    // own definition does not match itself. Same trick the
    // ``no-flat-parser-for-meeting-platform`` /
    // ``no-eslint-` + `disable`` rules use.
    //
    // Exemption: guard subsystem source only, by
    // :const:`GUARD_MODULE_PATH_EXEMPT`.
    //
    // There used to be a second one, keyed on the basename
    // ``architecture.test.ts`` — the workspace-level test that
    // enforces the same invariant on the non-TS files (Dockerfile,
    // docker-compose.yml, ``.env.example``, ``.py``, ``.md``) this
    // rule's scope cannot reach, and which therefore carries the
    // banned literals as its scan input. It was removed on
    // 2026-08-26 when that monolith was split into
    // ``tests/architecture/*.test.ts``: a path-keyed exemption stops
    // protecting anything the moment the file is renamed, and it
    // stops being needed the moment the scan input splits its
    // literals the way this rule splits its own pattern. The
    // successor (``repo-contracts/tests/files-mount-aliases.test.ts``)
    // does exactly that and is fully in scope here.
    name: "no-retired-" + "files-mount-aliases",
    // Grouped alternation + trailing lookahead so the path
    // terminator applies to every alias, not just the last
    // alternative. Prevents false positives on hypothetical
    // paths like ``/home/app/files-archive`` that happen to
    // begin with a retired alias prefix.
    pattern: new RegExp(
      "(?:/home" + "/app/files|/data" + "/files|/app/web" + "-scraper/files|/app" + "/files)(?=[/\"'\\s:]|$)",
    ),
    message:
      "Do not reference the retired files-mount aliases /home/app/files, /data/files, /app/files, or /app/web-scraper/files. The canonical container path is /files (mirrors the host bind-mount source ./files). See CLAUDE.md \"files-mount path\" canonical-path documentation; the architecture test enforces coverage on Dockerfile / docker-compose.yml / .py / .env.example where this rule cannot reach.",
    pathScope: /(?:^|[/\\])(?:src|tests)[/\\]/,
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // Bans hardcoded Playwright Firefox build-numbered paths in
    // source. The historical incident (PM-101, 2026-06-24): the
    // ``FIREFOX_PROFILE_LOCK_PATH = "/ms-playwright/firefox-1511/firefox/lock"``
    // constant silently went no-op when Playwright bumped Firefox
    // from build 1511 to 1532 (the directory the constant pointed
    // at no longer existed), and the resulting accumulated-lock
    // state caused multi-hour Firefox-process leaks across the
    // web-scraper container. The fix is dynamic path resolution
    // via :func:`resolveFirefoxLockPaths` — globbing
    // ``firefox-<build>`` directories at runtime — so version
    // bumps cannot break recovery.
    //
    // This rule fires on any reintroduction of a literal
    // ``/ms-playwright/firefox-<digits>`` path in source. Same
    // pattern applies to other build-numbered Playwright
    // directories (``chromium-<digits>``, ``webkit-<digits>``,
    // ``ffmpeg-<digits>``) — hardcode any one and the same
    // drift class returns the next bump.
    //
    // Exemptions:
    //   * guard subsystem source (rule + tests) — matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`.
    //   * ``locks.test.ts`` (mcp-shared/tests/browser/) carries
    //     the canonical example shapes in its fixture data.
    name: "no-hardcoded-playwright-" + "firefox-version",
    pattern: new RegExp(
      "/ms-" + "playwright/(?:firefox|chromium|webkit|ffmpeg)-\\d+",
    ),
    message:
      "Do not hardcode Playwright build-numbered directory paths (e.g. /ms-playwright/firefox-1532). The build number changes on every playwright-core bump and the constant silently becomes a no-op. Use resolveFirefoxLockPaths() / PLAYWRIGHT_INSTALL_ROOT + dynamic discovery from mcp-shared/browser/locks instead. See PM-101 for the incident that caused this rule.",
    pathScope: /(?:^|[/\\])(?:src|tests|scripts)[/\\]/,
    pathExempt: new RegExp(
      "(?:^|[/\\\\])locks\\.test\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans direct Playwright browser launches (``firefox.launch``,
    // ``chromium.launch``, ``webkit.launch``) outside the two
    // workspace-canonical consumer files. The PM-101 incident
    // (2026-06-24): web-scraper's ``createDefaultBrowserHooks``
    // launched Firefox without try/finally around the goto, so a
    // 30s Imperva timeout on the Zoning Administrator clip list
    // leaked the Firefox process forever — after ~10 stuck polls
    // the container wedged. A SECOND site of the same bug landed
    // in platform-probe's ``createPageLauncher`` (newContext +
    // newPage + page.goto with no try/finally between
    // ``firefox.launch`` and the returned handle). Both sites now
    // wrap launches with :func:`navigateWithBrowserOwnership` from
    // ``mcp-shared/browser/lifecycle``, which closes the browser
    // on any throw before the handle is constructed.
    //
    // The rule structurally prevents the next leak site: a file under
    // src/ that launches Playwright fails ``make lint`` until it also
    // calls the lifecycle helper. It is a conditional rule
    // (``coRequires``): a launch is the trigger, and a call of
    // ``navigateWithBrowserOwnership(`` anywhere in the same file
    // satisfies it, so a third consumer registers itself by using the
    // helper and not by being named here. Until board task 2ce5fc24
    // (2026-10-10) the two consumers were PATH exemptions instead
    // (``web-scraper/src/hooks/browser.ts``, ``platform-probe/src/cli.ts``,
    // each in its workspace-root and package-relative spelling), which
    // meant the login probe's ``src/cli.ts`` could launch its browser
    // only by joining that list; and before 2026-08 the exemptions were
    // four bare basenames, so ``hooks.ts`` exempted the file of that
    // name in all 27 services and ``cli.ts`` every CLI entry. A rule
    // whose whole job is to stop the SECOND occurrence of a process
    // leak cannot afford to be blind in every package that happens to
    // name a file ``hooks``, and it does not need a roster either: the
    // helper's presence is the property it exists to require.
    //
    // Exemptions, each spelled as a PATH:
    //   * ``mcp-shared/src/browser/`` — the canonical helper and the
    //     stale-lock utility, whose docstrings reference
    //     ``firefox.launch()`` to explain what callers must wrap.
    //     Neither file calls it, and the lock utility never calls the
    //     helper.
    //   * guard subsystem source — matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`.
    name: "no-direct-browser-launch",
    pattern: /(?:firefox|chromium|webkit)\.launch\(/,
    // Split so this rule's own text does not satisfy it.
    coRequires: new RegExp("\\bnavigateWith" + "BrowserOwnership\\s*\\("),
    message:
      "Do not call firefox.launch / chromium.launch / webkit.launch in src/ without the lifecycle helper. Wrap the launch's follow-up with navigateWithBrowserOwnership(browser, async () => { ... }) from mcp-shared/browser/lifecycle so a throw between launch and the returned handle closes the browser instead of leaking the OS process; the rule is satisfied by a file that calls the helper. See PM-101 (the multi-hour ZA wedge that motivated the rule) and the consumer sites: web-scraper/src/hooks/browser.ts, platform-probe/src/cli.ts and login-probe/src/cli.ts.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt: new RegExp(
      "(?:^|[/\\\\])mcp-shared[/\\\\]src[/\\\\]browser[/\\\\]" +
        "|^src[/\\\\]browser[/\\\\]" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans direct calls to Playwright's ``Browser.newContext``
    // outside the workspace-canonical stealth-context factory.
    // Every context created anywhere in the workspace must be
    // stealth-configured (canonical UA + locale + timezone +
    // ``navigator.webdriver`` / ``navigator.plugins`` /
    // ``navigator.languages`` / ``Permissions.query`` overrides),
    // and the single path for that is
    // :func:`createStealthContext` at
    // ``mcp-shared/src/browser/stealth.ts``.
    //
    // Cause: the 2026-07-13 cityoffullerton.com incident. The
    // ``web-scraper`` ``renderToPdf`` factory launched a bare
    // ``pw.chromium.launch()`` and called ``browser.newPage()``
    // directly — no ``newContext``, no stealth UA, no init
    // script. AkamaiGHost's bot-management edge served a
    // ``$(SERVE_403)`` template page to the render call while
    // Firefox ``navigate`` + ``directFetch`` (which already
    // routed through their own inline stealth setup) passed the
    // same URL fine. Three near-identical stealth setups had
    // drifted in three places; only two applied the profile.
    //
    // The lift: :func:`createStealthContext` in mcp-shared owns
    // the stealth-context construction. Every consumer
    // (web-scraper's three call sites + platform-probe's probe
    // launcher + any future Playwright-driven scraper) calls it.
    // The rule below prevents drift going forward — a fourth
    // browser-driven path added tomorrow cannot skip the profile
    // because a direct method call with that name outside
    // ``stealth.ts`` fails ``make lint``.
    //
    // Pattern is split with string concatenation so this rule's
    // own definition text does not self-match. Only
    // ``stealth.ts`` is exempted because that IS the canonical
    // factory's internal call site.
    name: "no-raw-browser-new-context",
    pattern: new RegExp("\\.new" + "Context\\s*\\("),
    message:
      "Do not call browser.new" +
      "Context directly — use createStealthContext from mcp-shared/browser/stealth.ts. Every browser context in the workspace must carry the canonical stealth UA (STEALTH_USER_AGENT), locale (STEALTH_LOCALE), timezone (STEALTH_TIMEZONE_ID), and init script (STEALTH_INIT_SCRIPT); createStealthContext applies all four uniformly. The 2026-07-13 cityoffullerton.com incident was three near-identical inline setups that had drifted so only two applied the profile.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt: /(?:^|[/\\])stealth\.ts$/,
  },
];
