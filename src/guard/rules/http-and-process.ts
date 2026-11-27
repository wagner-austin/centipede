/**
 * HTTP + process-level bans.
 *
 * Rules in this module keep every network + process side effect on
 * the workspace-canonical adapter:
 *
 *   * ``no-raw-http-request`` — direct ``http.request`` /
 *     ``https.request`` outside the internal-transport boundary
 *     silently misroutes https URLs.
 *   * ``no-direct-google-refresh`` — google-auth-library 10.6.2
 *     silently drops rotated refresh tokens; callers must use
 *     :func:`refreshAndPersistGoogleToken`.
 *   * ``no-raw-fetch-call-workspace`` — every fetch goes through
 *     :class:`HttpClient` (content) or :class:`ApiFetchFn` (JSON
 *     APIs); the boundary owns retry / rate-limit / timeout /
 *     observability.
 *   * ``no-parallel-log-stage`` — canonical ``logStage`` lives in
 *     mcp-shared/observability.ts; per-service look-alikes drift.
 *   * ``no-subprocess-psql`` — psql echoes command tags to stdout
 *     and breaks strict integer parsing; use ``pg.Client``.
 *   * ``no-process-env-outside-boot`` — src/ modules take env as
 *     a parameter; only the boot chain reads ``process.env``.
 */

import {
  BasenameIntent,
  GUARD_MODULE_PATH_EXEMPT,
  buildAllowedBasenamesRegex,
} from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** HTTP + process ban rules, ordered for the aggregator. */
export const HTTP_AND_PROCESS_RULES: readonly GuardRule[] = [
  {
    // Bans direct ``request`` calls on the node http and https
    // modules outside the boundary file that owns protocol routing.
    // Every other src caller must use ``defaultInternalHttp`` /
    // ``defaultSseConnect`` so HTTPS works without per-caller
    // imports of ``node:https``. Cause: Slack DMs from cred-invalid
    // were silently failing because the boundary primitive only
    // imported the ``node:http`` module even though the URL was
    // ``https:``. The pattern is split with concatenation so this
    // rule's own definition does not match itself.
    name: "no-raw-http-request",
    pattern: new RegExp("\\bhttps?" + "\\.request\\("),
    message:
      "Do not call the http or https module's request method directly — use defaultInternalHttp / defaultSseConnect from mcp-shared (which switches between http and https by URL protocol).",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt: /(?:^|[/\\])internal-transport\.ts$/,
  },
  {
    // Bans direct calls to OAuth2Client's refresh method outside
    // the lifted module that owns the rotation-aware,
    // strict-validation refresh path. Cause: google-auth-library
    // 10.6.2 silently drops rotated refresh tokens; calling the
    // raw method directly skips the ``tokens``-event capture and
    // the expiry validation that ``refreshAndPersistGoogleToken``
    // provides.
    name: "no-direct-google-refresh",
    pattern: new RegExp("\\.refresh" + "AccessToken\\("),
    message:
      "Do not call the OAuth2Client refresh method directly — use refreshAndPersistGoogleToken from mcp-shared (which captures rotated refresh_tokens via the 'tokens' event and validates expiry before persisting).",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt: /(?:^|[/\\])google-oauth-refresh\.ts$/,
  },
  {
    // Bans direct calls to the global fetch API outside the
    // canonical adapters. Workspace HTTP is funneled through two
    // typed shapes:
    //
    //   * ``HttpClient`` / ``HttpResponse`` from
    //     ``mcp-shared/src/http.ts`` for content-fetching (typed
    //     clients, watcher parsers — HTML / JSON / binary).
    //   * ``ApiFetchFn`` / ``ApiResponse`` from
    //     ``mcp-shared/src/api-client.ts`` for JSON APIs (MCP
    //     backend hooks: canva, flickr, slack, trello).
    //
    // Both wrap fetch at the boundary, materialise the response,
    // and expose middleware slots for retry / rate-limit / timeout
    // / observability. Direct invocation of the global API in src/
    // skips these hookpoints and leaks ``Response`` stream-once
    // semantics into business code (the 2026-05-29 watcher wedge:
    // 85 ``processing`` rows from un-timeout'd peer fetches).
    //
    // Allowlist (basename) covers the three boundary adapter
    // files: ``http.ts`` (canonical content adapter + the watcher's
    // ``timeoutBoundFetch`` fetchImpl override), ``api-client.ts``
    // (canonical JSON-API adapter), ``hooks.ts`` (mcp-proxy's
    // ``createTenantAwareFetch`` returns a ``typeof fetch`` for the
    // MCP SDK's transport — must satisfy the native shape).
    //
    // Pattern matches the global ``fetch`` invocation in both
    // explicit (``globalThis.``-prefixed) and bare-call forms.
    // The bare-call branch requires the token to start at the
    // beginning of a line OR be preceded by a non-word, non-dot
    // character — so method calls on a typed client, parameter
    // DI invocations (``fetchFn`` / ``fetchImpl``), and any
    // identifier ending in ``Fetch`` followed by an opening paren
    // all fall outside the match. Pattern split with ``+`` so this
    // rule's pattern source does not self-match.
    name: "no-raw-" + "fetch-call-workspace",
    pattern: new RegExp(
      "(?:globalThis\\." + "fetch|(?:^|[^a-zA-Z0-9_.])" + "fetch)\\(",
    ),
    message:
      "Do not call fetch directly. Use HttpClient.get / HttpClient.post from mcp-shared/src/http.ts for content fetching (typed clients + watcher parsers), or ApiFetchFn from mcp-shared/src/api-client.ts for JSON APIs (MCP backend hooks). Both wrap the network boundary once + expose middleware slots for timeout / rate-limit / observability. Raw fetch in src/ skips every cross-cutting hookpoint and was the 2026-05-29 watcher-wedge root cause.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    // A call is code, so the rule reads code with comments and
    // literals blanked: it matched the comment "fetch() +
    // arrayBuffer() never settle" in testing-upstream-availability.ts,
    // which describes the HTTP client's wall-clock guard and calls
    // nothing (board task 19bc6d34).
    codeOnly: true,
    // The lint tool runs both from the workspace root (paths arrive
    // fully qualified) and per package (``src\hooks.ts`` for any
    // backend), so an exemption that wants to name ONE file has to
    // spell both forms: ``<package>/src/…`` and ``^src/…``. That is
    // what the two directory entries below do, and it is what every
    // new entry here should do.
    //
    // The remaining basename entries via
    // :func:`buildAllowedBasenamesRegex` are the older, looser form —
    // a basename is not a path, so each one exempts EVERY file in the
    // workspace bearing that name. They are kept only because they
    // are load-bearing today, not because the shape is right; the
    // ``hooks.ts`` entry below spells out how wide that actually is.
    //
    // Allowed basenames (each one workspace-wide, not per package):
    //   * ``http.ts`` — mcp-shared canonical content adapter + the
    //     watcher's ``timeoutBoundFetch`` fetchImpl override (same
    //     basename, both are legitimate boundary adapters).
    //   * ``mcp-shared/src/api-client.ts`` — the canonical JSON-API
    //     adapter, package-qualified below.
    //   * ``error-format.ts`` — JSDoc references undici's
    //     ``TypeError`` wrapping behaviour by name.
    //   * ``mcp-shared/src/http/`` — the canonical adapter after it
    //     was split from a flat ``http.ts`` into a directory. Scoped
    //     to the package rather than to any directory named ``http``,
    //     because the basename form above is exactly the looseness
    //     this rule's own comment calls an acknowledged limitation,
    //     and there is no reason to widen it further.
    //   * ``mcp-proxy/src/hooks.ts`` — ``createTenantAwareFetch``
    //     returns the native ``typeof fetch`` shape for the MCP
    //     SDK's transport. This WAS the bare basename ``hooks.ts``,
    //     which exempted the file of that name in all 28 packages
    //     that have one. The rule's own comment called that an
    //     "acknowledged limitation" and asked for an architecture
    //     test to ensure every other ``src/hooks.ts`` stays clean of
    //     direct fetch. Measured 2026-08-27: mcp-proxy's is the only
    //     one that calls fetch at all, so the check the comment
    //     wanted is simply this narrower scope — the other 27 are
    //     covered by the rule again, and a regression in any of them
    //     now fires instead of slipping past.
    //   * ``mcp-proxy/src/push-ui/script.ts`` — the browser-side
    //     behaviour of a served HTML document, added 2026-09-11 for
    //     the corvis dashboard's Web Push card. Its two calls POST a
    //     browser ``PushSubscription`` to this server's own routes
    //     and run in the browser, where no ``HttpClient`` exists.
    //     Deliberately shaped as ``<dir>/script.ts`` rather than a
    //     basename: the first such exemption was the basename
    //     ``ui-page.ts``, which stopped matching the moment that
    //     document was split into styles / markup / script. The
    //     alternative considered and rejected was rewriting those
    //     calls as ``XMLHttpRequest``, which would be worse code
    //     chosen to evade a check rather than to satisfy its intent.
    //   * ONE PREDICATE, not a list of names. A second browser script
    //     arrived the same day (the dashboard's live board feed), and
    //     entries spelling out one convention are the state an
    //     exemption list is in just before it starts being wrong:
    //     the next author either edits mcp-shared and pays a
    //     29-service cascade to add a line, or quietly picks
    //     ``XMLHttpRequest`` instead. The rule matches the SHAPE
    //     those files share: under ``src/``, a directory whose name
    //     ends in ``-ui``, holding exactly ``script.ts``. That is
    //     narrower than basename matching (a stray ``script.ts``
    //     anywhere else still fires), it survives a document being
    //     split into styles/markup/script, and it needs no edit here
    //     the next time a served page grows browser behaviour. The
    //     predicate also admitted a directory named exactly
    //     ``ui-page`` until 2026-10-29, for voice-tts's page; that
    //     service was retired that day (board task 89c55b76) and no
    //     other ``ui-page`` directory exists, so the alternative left.
    pathExempt: new RegExp(
      `${buildAllowedBasenamesRegex(
        ["http.ts", "error-format.ts"],
        BasenameIntent.Identity,
        "no-raw-fetch-call-workspace",
      ).source}` +
        // ``mcp-shared/src/api-client.ts`` — the canonical JSON-API
        // adapter. Package-qualified rather than the bare basename
        // it was, because ``slack/src/api-client.ts`` (the Slack
        // Web API client seam, retired with that package on
        // 2026-10-29) shared the name; the identity exemption must
        // name exactly one file, whatever else is named alike.
        "|(?:^|[/\\\\])mcp-shared[/\\\\]src[/\\\\]api-client\\.ts$" +
        "|^src[/\\\\]api-client\\.ts$" +
        "|(?:^|[/\\\\])mcp-proxy[/\\\\]src[/\\\\]hooks\\.ts$" +
        "|^src[/\\\\]hooks\\.ts$" +
        "|(?:^|[/\\\\])mcp-shared[/\\\\]src[/\\\\]http[/\\\\]" +
        "|^src[/\\\\]http[/\\\\]" +
        "|(?:^|[/\\\\])src[/\\\\][a-z0-9]+(?:-[a-z0-9]+)*-ui[/\\\\]script\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans per-service stage-logging primitives that look like
    // the canonical ``mcp-shared/observability.ts/logStage``.
    // The cross-language anti-drift rule: the Python twin lives
    // in ``mcp-shared-py/observability.py``; the TS twin lives
    // here. Either side defining ``logStage`` / ``stageLog`` /
    // ``withStage`` / ``loggedStage`` outside the canonical
    // file is reinventing what already exists and will drift
    // on every future change. Pattern is split with
    // concatenation so this rule's own message doesn't
    // self-match.
    name: "no-parallel-log-stage",
    pattern: new RegExp(
      "\\b(?:function|const|let|var)\\s+(?:log" +
        "Stage|stage" +
        "Log|with" +
        "Stage|logged" +
        "Stage)\\b",
    ),
    message:
      "Do not define a per-service log" +
      "Stage / stage" +
      "Log / with" +
      "Stage / logged" +
      "Stage — the canonical stage-logging primitive is mcp-shared/src/observability.ts. Import log" +
      "Stage from mcp-shared. Per-service look-alikes drift on every bug fix in the canonical implementation and produce inconsistent log shapes across services.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt: /(?:^|[/\\])observability\.ts$/,
  },
  {
    // Bans direct subprocess invocations of the ``ps" + "ql`` CLI
    // binary. Every Postgres interaction goes through ``pg.Client``
    // (the structurally-typed :class:`PgClientLike` protocol),
    // which returns rows as a structured object — not stdout.
    //
    // Cause: the pg-backup-sidecar manifest-count path shelled out
    // to ``ps" + "ql -tA -c "BEGIN ISOLATION LEVEL REPEATABLE READ;
    // SET TRANSACTION SNAPSHOT '<id>'; SELECT count(*); COMMIT"``.
    // ps" + "ql echoed each statement's command tag to stdout
    // (``BEGIN\\nSET\\n2\\nCOMMIT\\n``), the strict integer parser
    // rejected it, and every backup tick failed for hours
    // (2026-05-07 PM-incident).
    //
    // Legitimate subprocess uses are bounded to:
    //   - ``pg_dump`` — no Node binding; spawn binary literal.
    //   - ``bash -c "gzip -d -c <dump> | ps" + "ql ..."`` — the
    //     restore pipeline; the dump file's meta-commands
    //     (``\\connect``, ``COPY ... FROM stdin``) require ps" + "ql
    //     to interpret. The spawn binary is "bash"; ps" + "ql appears
    //     inside the shell-command string, not as the spawned
    //     binary literal — so this rule does not match it.
    //
    // Pattern matches ``spawn(<ws>"ps" + "ql"`` and the single-quote
    // variant. Split with concatenation so this file does not match
    // its own rule.
    name: "no-subprocess-" + "psql",
    pattern: new RegExp(
      "\\bspawn\\s*\\(\\s*[\"']" + "ps" + "ql[\"']",
    ),
    message:
      "Do not subprocess `" + "ps" + "ql` — use a pg.Client (PgClientLike) instead. Subprocess `" + "ps" + "ql -c` echoes command tags to stdout, breaking strict result parsing (the BEGIN/SET/<count>/COMMIT bug). Legitimate exceptions are `pg_dump` (different binary, no Node binding) and `bash -c \"gzip|" + "psql\"` for the restore pipeline (psql is the inner shell-command word, not the spawned binary literal).",
    pathScope: /(?:^|[/\\])src[/\\]/,
  },
  {
    // Bans every direct ``process.env`` key read in src/. The
    // canonical pattern: production wiring takes the ``process``
    // global as a parameter and threads ``processArg.env`` (or a
    // narrower ``Record<string, string | undefined>``) down.
    // Internal modules read keys from the typed parameter, never
    // from the global.
    //
    // Pattern matches subscript (`KEY` indexing) and dot (`KEY`)
    // access on the literal ``process.env`` object. Spread (the
    // `...env` form, used to forward a captured env to
    // child_process.spawn) and full-iteration (`Object.keys(env)`)
    // are intentionally allowed — those don't read individual
    // keys.
    //
    // No allowlist. Every file in src/ either takes env as a
    // parameter or doesn't reference process.env at all.
    name: "no-process-env-outside-boot",
    // Pattern composed via concatenation so this file (the rule's
    // own home) doesn't fail its own check. Same trick the
    // ts-" + "ignore / eslint-" + "disable / v8 " + "ignore rules use.
    pattern: new RegExp("process" + "\\.env(?:\\[|\\.)"),
    message:
      "Do not read process" + ".env in src/. Production wiring must take the process global as a parameter (or a typed env Record) and thread it down; internal modules consume the typed value. See pg-backup-sidecar/src/main.ts → entry.ts → config.ts for the worked pattern.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    // A read is code, so the rule reads code with comments and
    // literals blanked: a read's key is a literal, so a real
    // ``process.env["X"]`` still matches on its bracket, while the
    // docstring of testing-live-suites.ts quoting the gate it replaced
    // and the spelling testing-live-inventory.ts searches test files
    // for (a string) read nothing (board task 19bc6d34).
    codeOnly: true,
  },
  {
    // Bans every hand-rolled "am I the entry point?" check in favour
    // of mcp-shared's ``isEntryPoint``.
    //
    // This rule exists because BOTH hand-rolled forms have shipped
    // broken, in opposite directions:
    //
    //   1. String-concatenated URL compare —
    //      ``import.meta.url === "file://" + process.argv[1]``.
    //      NEVER true on Windows: node reports argv[1] as
    //      ``C:\path\to.js`` while import.meta.url is
    //      ``file:///C:/path/to.js`` (backslashes, and three slashes
    //      not two). The gate never opens, main() never runs, and the
    //      process exits 0 having done NOTHING. Found 2026-08-01 in
    //      wiki-check-mcp's audit-one-shot, where it would have made
    //      ``make wiki-audit`` a permanently-green gate that audited
    //      nothing — strictly worse than having no gate.
    //
    //   2. Substring compare — ``fileURLToPath(url).includes(argv1)``.
    //      Fires too often rather than never: a process launched as
    //      ``node entry`` matched ``/srv/app/dist/src/entry.js`` AND
    //      every other module whose path contained "entry", booting
    //      several CLIs at once. Recorded in the isEntryPoint
    //      docstring as the reason equality replaced it.
    //
    // A check that answers "am I the thing being run" must do the
    // platform-correct fileURLToPath conversion and an EQUALITY
    // compare. That is exactly what ``isEntryPoint(import.meta.url)``
    // does, so there is no reason for a second implementation.
    //
    // Exempt: ``src/guard/**`` (this definition + its fixtures) and
    // ``is-entry-point.ts`` / ``entry-check.ts``, the two canonical
    // implementations that necessarily contain the comparison.
    name: "entry-point-must-use-shared-helper",
    pattern: new RegExp(
      "import\\.meta\\.url\\s*===|" +
        "===\\s*import\\.meta\\.url|" +
        "\\.includes\\(\\s*process\\.argv\\[1\\]",
    ),
    message:
      "Do not hand-roll an entry-point check. Use isEntryPoint(import.meta.url) from mcp-shared. The two hand-rolled forms have both shipped broken: `import.meta.url === \"file://\" + argv[1]` is never true on Windows (the gate silently never opens and the process exits 0 having done nothing), and `fileURLToPath(url).includes(argv[1])` is a substring test that fires for unrelated modules. isEntryPoint does the fileURLToPath conversion and an equality compare.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    pathExempt:
      /(?:^|[/\\])guard[/\\]|(?:^|[/\\])is-entry-point\.ts$|(?:^|[/\\])entry-check\.ts$/,
  },
];
