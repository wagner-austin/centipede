/**
 * Meeting-parser + platform-shape bans.
 *
 * Rules in this module enforce the per-platform structural-parser
 * discipline that PM-47 → PM-100 nailed down:
 *
 *   * ``no-direct-source-config-decoder`` — every field's type
 *     comes from :data:`FIELD_TYPES` via
 *     :func:`decodeStringField` / :func:`decodeNumberField`; the
 *     bare ``require*`` primitives live in one file.
 *   * ``no-inline-meeting-url-canonicalization`` — the URL
 *     canonicalizer is TS↔SQL twin-pinned (mig 128 +
 *     ``canonical-url.ts``); no inline copies of the regex.
 *   * ``no-flat-parser-for-meeting-platform`` — the three
 *     meeting-only platforms (provox_icompass / onbase /
 *     novusagenda) must emit ``ParsedMeeting[]``, never
 *     ``ParsedItem[]``.
 *   * ``no-pseudo-url-in-source-column`` — the schema's
 *     "no canonical source" sentinel is empty string; do not
 *     invent ``meeting:{jurisdiction}.{body}.{date}`` synthetic
 *     URLs.
 *   * ``parser-must-use-typed-client`` — parsers under
 *     ``src/parsers/meeting/`` reach data via typed
 *     ``<platform>-client.ts`` methods, not raw HttpClient.
 *   * ``no-scrape-client-in-parsers`` — meeting parsers reach
 *     data via plain HTTP through their typed client, never
 *     through a headless-browser scrape.
 */

import {
  BasenameIntent,
  GUARD_MODULE_PATH_EXEMPT,
  buildAllowedBasenamesRegex,
} from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Meeting-parser + platform-shape ban rules, ordered for the aggregator. */
export const MEETINGS_AND_PARSERS_RULES: readonly GuardRule[] = [
  {
    // Bans direct ``requireString(sourceConfig[...], ...)`` /
    // ``requireNumber(sourceConfig[...], ...)`` calls anywhere in
    // ``src/``. The canonical path is :func:`decodeStringField` /
    // :func:`decodeNumberField` from
    // ``packages/civic-sources/src/parsers/source-config-fields.ts`` which
    // routes the type through :data:`FIELD_TYPES`. The historical
    // divergence — same field name, different type across two
    // parsers — caused mig 238 to over-convert and required a
    // manual revert mid-deploy. This rule forces every per-parser
    // decoder to declare the field's type through the canonical
    // registry, not inline.
    name: "no-direct-source-config-decoder",
    pattern: new RegExp(
      "\\brequire" + "(?:String|Number)\\(\\s*sourceConfig\\[",
    ),
    message:
      "Do not call requireString/requireNumber directly against sourceConfig[<key>]. Use decodeStringField / decodeNumberField from packages/civic-sources/src/parsers/source-config-fields.ts so the field's type is declared once in FIELD_TYPES and every parser sees the same shape.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    // source-config-fields.ts owns the bare ``require*``
    // primitives at the canonical boundary; guard subsystem
    // source hosts this rule's own definition text and must not
    // self-match.
    pathExempt: new RegExp(
      "(?:^|[/\\\\])source-config-fields\\.ts$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans inline re-implementation of the meeting-document URL
    // canonicalizer. The TS twin lives at
    // ``packages/civic-sources/src/parsers/meeting/canonical-url.ts``; the
    // SQL twin is the ``public.canonicalize_meeting_url(text)``
    // function shipped by migration ``128``. The two are pinned
    // byte-for-byte by the parity test at
    // ``packages/db/tests/test_canonicalize_meeting_url.test.ts``.
    //
    // Any further inline copy of the regex pattern outside the
    // canonical TS module + the parity test + this guard rule
    // re-opens the "two adds in two weeks" drift class the lift
    // was created to eliminate. A new Granicus drift parameter
    // must be added to ``MEETING_URL_DRIFT_PARAMS`` in the TS
    // module + the SQL function body + the parity-test corpus
    // and nowhere else; the guard makes "nowhere else" structural.
    //
    // Pattern matches the literal drift-parameter alternation in
    // either direction (``view_id|doc_id`` or ``doc_id|view_id``)
    // anchored by the ``[?&]`` character-class prefix and the
    // ``=`` separator that the canonicalizer's regex requires.
    // The pattern is split with concatenation so this rule's own
    // source does not self-match.
    name: "no-inline-meeting-url-canonicalization",
    pattern: new RegExp(
      "\\[\\?&\\]\\(" +
        "(?:view" +
        "_id\\|doc" +
        "_id|doc" +
        "_id\\|view" +
        "_id)" +
        "\\)=",
    ),
    message:
      "Do not inline the meeting-URL canonicalization regex. Use canonicalizeMeetingUrl from mcp-shared (TS) or public.canonicalize_meeting_url(text) (SQL, migration 128). Adding a new Granicus drift parameter requires updating MEETING_URL_DRIFT_PARAMS in packages/civic-sources/src/parsers/meeting/canonical-url.ts, the SQL function body in a new migration, and the parity-test corpus in packages/db/tests/test_canonicalize_meeting_url.test.ts. The parity test pins both sides to a single source.",
    pathScope: /(?:^|[/\\])(?:src|tests|scripts)[/\\]/,
    // Allow-list:
    //   * ``canonical-url.ts`` — the canonical TS module + its
    //     unit tests.
    //   * ``test_canonicalize_meeting_url.test.ts`` — the
    //     TS↔SQL parity test.
    //   * guard subsystem source — matched by
    //     :const:`GUARD_MODULE_PATH_EXEMPT`.
    //
    // ``architecture.test.ts`` was a fourth entry until 2026-08-26,
    // on the theory that the workspace-level mirror test references
    // the rule by its pattern source. It never did: that mirror
    // (now ``repo-contracts/tests/guard-mirror.test.ts``) builds the
    // pattern from ``+``-concatenated fragments precisely so it
    // cannot self-match, the same convention every mirror in that
    // describe block follows. So the exemption was dead on arrival,
    // and splitting the monolith would have made it dead by path as
    // well — a basename carve-out protects nothing once the file is
    // renamed. Removed rather than repointed.
    pathExempt: new RegExp(
      `${buildAllowedBasenamesRegex(
        [
          "canonical-url.ts",
          "canonical-url.test.ts",
          "test_canonicalize_meeting_url.test.ts",
        ],
        BasenameIntent.Identity,
        "no-inline-meeting-url-canonicalization",
      ).source}|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // CLAUDE.md "Anti-patterns banned in this workspace": "No flat
    // parser for a meeting source. Meeting parsers emit
    // ParsedMeeting (structural). Flat output for meetings creates
    // divergence across cities — this was the PM-47 hybrid mistake;
    // do not repeat."
    //
    // This rule is the lint-time enforcement of that written rule.
    // It fires when a meeting-only platform slug
    // (provox_icompass / onbase / novusagenda) is registered with
    // kind: "items" (the flat ParsedItem[] discriminant) instead of
    // kind: "meetings" (the structural ParsedMeeting[] discriminant).
    //
    // The three meeting-only platforms have no legitimate flat
    // sibling parser (videos / attachments / standalone documents)
    // so the bare slug always refers to the meeting source —
    // distinct from granicus / legistar / civicplus where the
    // platform name also covers non-meeting document shapes (e.g.
    // ``granicus_videos`` / ``granicus_attachments`` parsers
    // legitimately register with kind: "items").
    //
    // Move violators to ``watcher/src/parsers/meeting/<slug>-
    // structural.ts`` emitting ``readonly ParsedMeeting[]`` via the
    // canonical ``ingest_meeting`` action. Patterns are split with
    // string concatenation so the guard script does not flag its
    // own rule definition.
    name: "no-flat-" + "parser-for-meeting-platform",
    pattern: new RegExp(
      "register" + "Parser\\(\\s*[\"'](?:provox_icompass|onbase|novusagenda)[\"'][^)]*kind:\\s*[\"']items[\"']",
    ),
    message:
      "Meeting-only platforms (provox_icompass, onbase, novusagenda) must register parsers with kind: \"meetings\" emitting readonly ParsedMeeting[]. The flat ParsedItem[] shape creates per-city divergence — banned by CLAUDE.md after the PM-47 hybrid-mistake incident. Move the parser to watcher/src/parsers/meeting/<slug>-structural.ts and route through the canonical ingest_meeting action.",
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
  {
    // Bans the pseudo-URL antipattern that propagated to the public
    // search portal on 2026-06-19. The watcher's ``ingest_meeting``
    // action wrote ``source: `meeting:${jurisdiction}.${body}.${date}` ``
    // when :attr:`ParsedMeeting.agendaUrl` was null — a string that
    // LOOKED like a URL but wasn't navigable. Downstream consumers
    // (the public search portal at search.austinwagner.org)
    // linkified it as a broken ``<a href="meeting:...">`` tag.
    //
    // The schema's existing "no canonical source" sentinel is empty
    // string: ``documents.source`` is ``TEXT NOT NULL DEFAULT ''``
    // (mig 002). When the parser didn't surface a real URL, the
    // honest write is ``""`` — not an invented pseudo-URL that
    // every downstream consumer has to special-case.
    //
    // The pattern matches a template literal whose first segment is
    // ``meeting:`` and which has at least one ``${...}``
    // interpolation — the exact shape of the bug. RST-style
    // double-backtick comment markup (e.g. `` ``meeting:<x>`` ``)
    // does not match because the negative-lookbehind requires the
    // ``meeting:`` to be preceded by exactly one backtick, not
    // two. String concatenation in the regex source keeps this
    // rule's own definition from triggering when scanning itself.
    name: "no-pseudo-url-in-source" + "-column",
    pattern: new RegExp(
      "(?<!" + "`)" + "`" + "meeting:[^`]*\\$\\{",
    ),
    message:
      "Do not invent meeting:<jurisdiction>.<body>.<date> pseudo-URLs for documents.source. The schema's existing 'no canonical source' sentinel is empty string (TEXT NOT NULL DEFAULT ''). The 2026-06-19 incident: a pseudo-URL propagated to the public search portal at search.austinwagner.org and rendered as a broken <a> link because downstream consumers could not tell synthetic from real.",
    pathScope: /(?:^|[/\\])(?:src|tests)[/\\]/,
    // Exempted files (canonical authority + tests that exist for
    // the pre-existing migrations that operate on the legacy
    // ``meeting:`` pattern in ``documents.source`` — they must
    // seed fixtures with that exact prefix to exercise the
    // migration's WHERE clause):
    //   - guard subsystem source (rule self-authority + tests).
    //   - ``test_migrate.test.ts`` — the migration runner test.
    //   - ``test_migrate_146_repair_cross_meeting_transcript_links.test.ts``
    //     — mig 146 repairs rows whose source matches
    //     ``'meeting:' || m.id``; the fixture must use that shape.
    //   - ``test_migrate_147_remove_misattributed_sustainability_transcript.test.ts``
    //     — mig 147 deletes rows whose source matches the same
    //     pattern; fixture must use that shape.
    pathExempt: new RegExp(
      "(?:^|[/\\\\])(?:test_migrate\\.test\\.ts" +
        "|test_migrate_146_repair_cross_meeting_transcript_links\\.test\\.ts" +
        "|test_migrate_147_remove_misattributed_sustainability_transcript\\.test\\.ts)$" +
        `|${GUARD_MODULE_PATH_EXEMPT.source}`,
    ),
  },
  {
    // Bans meeting-source parsers from taking the raw
    // :class:`HttpClient` as a parameter. Every meeting platform
    // we support has a typed client in
    // ``packages/civic-sources/src/clients/<platform>-client.ts`` (or
    // ``<platform>/client.ts`` for the sub-dir shape) — parsers
    // must route HTTP through those typed methods so the
    // wire-level contract (URL shape, JSON decode, error
    // semantics) lives in ONE place per platform. The lift-don't-
    // fork rule applied at the parser layer.
    //
    // The pattern matches function parameters of the form
    // ``client: HttpClient,`` / ``: HttpClient)`` — the only way
    // a parser file can legitimately call raw HTTP methods
    // (``client.get`` / ``client.post`` / etc.). Banning the
    // parameter shape catches the laziness at the entry point
    // instead of trying to enumerate every method call.
    //
    // What this rule has saved:
    //   * The OBPA fetcher in
    //     ``watcher/src/parsers/meeting/onbase-structural/obpa-fetcher.ts``
    //     duplicated the ``POST FullTextSearch`` shape inline
    //     instead of calling :meth:`OnBaseClient.advancedSearch`.
    //     The duplication meant the typed client had 5 methods
    //     and 0 callers for 48 days post-PM-85 (the platform
    //     went live but no parser consumed its surface).
    //   * The Simbli meeting-fetcher in
    //     ``watcher/src/parsers/meeting/simbli-structural/meeting-fetcher.ts``
    //     issued four raw ``httpClient.get`` calls + inline
    //     JSON.parse against the same endpoints
    //     :class:`SimbliClient` exposes as typed methods
    //     (``getMeetingTokens`` / ``getPrintConfig`` /
    //     ``getItemsTree`` / ``getSupportingDocuments``). Phase F
    //     refactored it through the typed client.
    //
    // No exemptions: zero violations remain in
    // ``watcher/src/parsers/meeting/`` after PM-100. New parsers
    // ship through the typed-client path or fail this rule.
    name: "parser-must-use-typed-client",
    pattern: /:\s*HttpClient\s*[,)]/,
    message:
      "Meeting-source parsers must route HTTP through their platform's typed client (e.g. SimbliClient.getItemsTree, OnBaseClient.advancedSearch) — not raw HttpClient methods. Build the URL + decode through packages/civic-sources/src/clients/<platform>-client.ts; if a method is missing, lift it into the typed client (lift-don't-fork). Taking HttpClient directly bypasses every wire-level contract guarantee the typed client carries (request shape, JSON decode, error semantics, drift-test coverage).",
    // pathScope matches the directory structure REGARDLESS of
    // repo prefix. ``mcp-guard`` runs from the consuming repo's
    // cwd (``watcher/`` → paths like ``src/parsers/meeting/...``);
    // architecture tests from workspace root pass paths like
    // ``watcher/src/parsers/meeting/...``. Anchoring on the
    // directory tail (``(?:^|/)src/parsers/meeting/``) catches
    // both forms. No other repo currently has a
    // ``src/parsers/meeting/`` tree — if one ever does, opting
    // into the same rule is the correct shape (typed clients
    // for meeting platforms live in mcp-shared and any consumer
    // should route through them).
    pathScope: /(?:^|[/\\])src[/\\]parsers[/\\]meeting[/\\]/,
  },
  {
    // Bans `scrapeClient.scrapeText` / `scrapeClient.scrapeLinks`
    // (any `scrapeClient.<method>(`) anywhere under
    // `watcher/src/parsers/meeting/`. The structural promise: every
    // meeting parser must reach data through plain HTTP via the
    // body's typed `packages/civic-sources/src/clients/<platform>-client.ts`
    // surface, NEVER through a headless-browser scrape.
    //
    // History: pre-PM-101 the OnBase structural parser did two
    // separate `scrapeClient` calls — one for the Search-page
    // meeting list, one per meeting for the agenda-detail HTML.
    // Both went through `web-scraper`'s headless Firefox, paid an
    // 8 s SPA-load wait per call, and routinely hit Imperva's 30 s
    // bot-challenge timeout. The PM-101 incident wedged the
    // container after ~10 consecutive timeouts (Firefox processes
    // leaked at the boundary). `platform-probe` then surfaced TWO
    // plain-HTTP endpoints that returned the same data:
    //   * Search page: inline JSON embedded in the page body as
    //     `showSearchResults(new SearchResults({...}))` — typed
    //     via `OnBaseClient.getSearchPageMeetings`.
    //   * Per-meeting: the SPA's internal `XMLHttpRequest` against
    //     `/Documents/ViewAgenda?meetingId=...&type=agenda&doctype=N`
    //     — typed via `OnBaseClient.getAgendaHtml`.
    // Both shipped, the watcher dropped scraping for OnBase, and
    // this rule now enforces the structural pattern across every
    // current + future meeting parser. The user's standing
    // directive: API or reverse-engineered HTTP endpoints only.
    // No browser-scraped data in meeting parsers.
    //
    // No exemptions in `parsers/meeting/`. If a future platform
    // genuinely has NO plain-HTTP path, the right fix is to lift
    // the scrape into a typed client method in
    // `packages/civic-sources/src/clients/<platform>-client.ts` (the scrape
    // belongs at the client boundary, not in the parser body),
    // then carve an exemption HERE that names the client method.
    name: "no-scrape-client-in-parsers",
    pattern: /\bscrapeClient\.(?:scrapeText|scrapeLinks)\s*\(/,
    message:
      "Meeting parsers must reach data via plain HTTP through their platform's typed client (e.g. OnBaseClient.getSearchPageMeetings, OnBaseClient.getAgendaHtml) — NOT through scrapeClient.scrapeText / scrapeLinks. If you genuinely need browser-rendered HTML, lift the scrape behind a typed client method first, then carve an exemption in mcp-shared/src/guard/rules/meetings-and-parsers.ts that names the client method.",
    pathScope: /(?:^|[/\\])src[/\\]parsers[/\\]meeting[/\\]/,
  },
  {
    // Bans a media resolver declaring or emitting a per-header
    // field of its own instead of the canonical
    // download-access bag (:type:`DownloadAccessHeaders`).
    //
    // The media path carried a bare ``referer: string`` from mig
    // 233 until mig 367. One header was enough for Granicus, whose
    // archive CDN gates on an anti-hotlink Referer and nothing
    // else. It was NOT enough for Zoom: the ``ssrweb`` edge
    // authorises a presigned MP4 on the Referer AND the
    // authenticated session Cookie TOGETHER, answering HTTP 403
    // when either is absent. Because the shape could express only
    // one header, every Zoom transcribe job ever submitted failed
    // — 277 jobs, 277 failures, zero successes.
    //
    // The fix was not "add a cookie field". Widening one header at
    // a time is exactly the drift :mod:`parsers/download-access`
    // was built to end; its own module docstring named this shape
    // as the twin that had never been converged. This rule keeps
    // the two halves converged: a resolver that needs a new header
    // adds it to the bag it already returns, which costs no schema
    // change anywhere downstream.
    //
    // Scoped to the resolver + media-client surface so ordinary
    // request-building code (which legitimately sets a Referer
    // header on an outbound fetch) is unaffected — the ban is on
    // the RESOLUTION SHAPE, not on the header itself.
    // Matches a typed FIELD DECLARATION only — anchored to line
    // start and requiring the ``string`` type annotation. Two
    // shapes must NOT trip it:
    //
    //   * ``Referer: `https://${host}/`,`` — a header KEY inside
    //     ``makeHeadersDownloadAccess({...})``. That is the
    //     correct usage this rule steers toward; its value is an
    //     expression, never the type ``string``.
    //   * `` ``referer: string`` `` inside a docstring explaining
    //     the migration. Comment lines begin with ``*`` or ``//``
    //     after their indent, so the line-start anchor excludes
    //     them.
    name: "no-bare-header-field-in-media-resolution",
    pattern: /^\s*(?:readonly\s+)?(?:referer|cookie)\??\s*:\s*string\s*[;,]?\s*$/im,
    message:
      "Media resolutions must carry headers in the canonical download-access bag (access: DownloadAccessOpen | DownloadAccessHeaders), not as a per-header field. A single-header field cannot express Zoom's Referer+Cookie requirement — that gap failed 277 consecutive transcribe jobs. Add the header to makeHeadersDownloadAccess({...}) in the resolver instead; see packages/civic-sources/src/parsers/download-access.ts.",
    pathScope:
      /(?:^|[/\\])src[/\\]clients[/\\](?:[^/\\]+[/\\])?(?:media-player|platform-media-resolver|transcriber-client)\.ts$/,
  },
];
