/**
 * Server-lifecycle bans + requirements.
 *
 * Rules in this module assert that every long-running server's
 * entry point + Express-based service wires the workspace canonical
 * lifecycle machinery:
 *
 *   * ``lifecycle-handlers-required`` — every ``src/entry.ts``
 *     must call ``boot()`` (which installs shutdown transitively)
 *     or ``installShutdownHandlers()`` directly. Without this the
 *     Docker 10s grace elapses then SIGKILL cuts in-flight work.
 *   * ``introspection-handler-required`` — files that install
 *     shutdown handlers directly must ALSO install the SIGUSR2
 *     stack-dump handler so an operator can see which frame is
 *     wedged before force-exit.
 *   * ``json-error-middleware-required`` — every src/ file that
 *     obtains an Express app via ``getCreateMcpExpressApp()`` must
 *     mount ``jsonErrorMiddleware`` (or route through
 *     ``startServer`` / ``startHttp`` which mounts it
 *     transitively). Without it Express 5's default handler
 *     returns HTML for uncaught throws — upstream captures store
 *     the HTML verbatim.
 */

import { GUARD_MODULE_PATH_EXEMPT } from "../allowlists.js";
import type { GuardRule } from "../types.js";

/** Lifecycle-related rules, ordered for the aggregator. */
export const LIFECYCLE_RULES: readonly GuardRule[] = [
  {
    // Asserts every entry.ts wires up process lifecycle handling
    // — either by calling ``boot()`` (which installs shutdown
    // handlers transitively via mcp-shared's runBoot) or by
    // calling ``installShutdownHandlers()`` directly (the path
    // mcp-proxy and pg-backup-sidecar take, since they don't go
    // through mcp-shared's boot()). Without this, a TS server
    // can be deployed that never handles SIGTERM gracefully:
    // Docker waits its full 10-second grace then SIGKILLs,
    // cutting off in-flight requests + leaking any background
    // timers.
    //
    // Two ways a file in scope satisfies this rule:
    //   1. ``boot(`` — calls mcp-shared's boot(), which installs
    //      lifecycle handlers transitively via runBoot.
    //   2. ``installShutdownHandlers(`` — calls the helper
    //      directly (the path mcp-proxy / pg-backup-sidecar take
    //      since they don't go through boot()).
    //
    // No exemption mechanism. ``src/entry.ts`` is the convention
    // for a server's process entry point — files that play
    // another role (library helpers, CLI runners) are named
    // accordingly (``is-entry-point.ts``, ``cli.ts``, etc.) and
    // therefore fall outside this rule's pathScope. The naming
    // IS the exemption.
    name: "lifecycle-handlers-required",
    pattern: new RegExp("\\b(?:" + "boot|" + "installShutdownHandlers)\\s*\\("),
    message:
      "Every src/entry.ts must wire process lifecycle handling — either by calling boot() (mcp-shared) or by calling installShutdownHandlers() directly. Without this the server has no SIGTERM handler and Docker SIGKILLs it after its 10s grace, cutting off in-flight requests. If this file is not a server process entry, rename it (e.g., is-entry-point.ts for library helpers, cli.ts for one-shot CLIs).",
    pathScope: /(?:^|[/\\])src[/\\]entry\.ts$/,
    requireMatch: true,
  },
  {
    // Pairs ``installShutdownHandlers`` with ``installStackDumpHandler``.
    // Twin of the Python ``introspection-handler-required`` rule.
    //
    // When does it fire: any ``src/`` file that calls
    // ``installShutdownHandlers`` directly (bypassing boot()'s
    // auto-wiring) MUST also call ``installStackDumpHandler``.
    // The pairing is operationally required: SIGTERM handles
    // graceful stop, SIGUSR2 dumps the Node diagnostic report
    // (V8 stack + LibUV handles + heap info) so an operator can
    // see which frame is wedged before the force-exit timer
    // fires.
    //
    // Why a conditional rule (``coRequires``) instead of
    // ``requireMatch``: most src/entry.ts files call ``boot()``
    // which transitively wires both shutdown AND stack-dump
    // via :file:`mcp-shared/src/boot.ts`. Those files never
    // literally call ``installStackDumpHandler`` — they get it
    // for free. A ``requireMatch: true`` rule would falsely
    // flag every ``boot()``-using entry.ts. The conditional
    // form ("if A is in the file, B must also be") fires ONLY
    // on the entries that wire shutdown directly (proxy,
    // sidecar, watcher today; future bespoke entries
    // tomorrow), which is exactly the drift case to catch.
    //
    // The patterns use word boundaries so neither matches the
    // other's literal name as a substring.
    name: "introspection-handler-required",
    pattern: new RegExp("\\binstall" + "ShutdownHandlers\\s*\\("),
    coRequires: new RegExp("\\binstall" + "StackDumpHandler\\s*\\("),
    message:
      "File calls installShutdownHandlers() but not installStackDumpHandler(). The pairing is operationally required: SIGTERM handles graceful stop; SIGUSR2 dumps the Node diagnostic report (V8 stack + LibUV handles + heap) so the operator can see what's stuck before the force-exit timer fires. Either call installStackDumpHandler(proc) right after installShutdownHandlers, OR switch to boot() which wires both automatically.",
    pathScope: /(?:^|[/\\])src[/\\]/,
  },
  {
    // Asserts every Express app builder mounts the JSON-error
    // middleware — either directly (via the canonical helper from
    // mcp-shared/src/server.ts) or transitively (via mcp-shared's
    // ``startServer`` / ``startHttp``, which mounts the helper at
    // the canonical wiring at ``mcp-shared/src/server.ts:208``).
    // Twin of the Python ``json-error-handlers-required`` rule in
    // ``mcp_shared_py.guard._check_json_error_handlers_required``
    // (which catches FastAPI apps that omit
    // ``install_json_error_handlers``).
    //
    // The trigger pattern matches every src/ file that obtains
    // an Express app from the workspace's MCP SDK wrapper —
    // the ``getCreate`` + ``McpExpressApp`` builder (literal text
    // split here so the rule's own source line does not match
    // itself). mcp-shared/src/server.ts and
    // mcp-proxy/src/auth-server.ts are the two production
    // builders today; both must mount the middleware. Tests are
    // out of scope (``tests/`` is not in the pathScope) since a
    // test that exercises a single route handler legitimately
    // wires its own app without the canonical chain.
    //
    // Why a ``coRequires`` rule instead of ``requireMatch``: the
    // dominant ``src/`` file in the workspace neither obtains an
    // Express app nor mounts the middleware — a ``requireMatch``
    // would falsely flag every helper module. ``coRequires``
    // fires only on files that obtain an app builder without
    // mounting the JSON-error middleware, which is exactly the
    // drift case.
    //
    // Why this matters: Express 5's default error handler
    // returns an HTML response body for any uncaught throw or
    // rejected promise. Upstream callers' ``error_message``
    // captures store the HTML verbatim — same class of drift
    // that the Python twin defends against on the FastAPI side
    // (``Internal Server Error`` literal body). Surfaced by the
    // 2026-05-27 Phase 7 audit when ``mcp-proxy/src/auth-server.ts``
    // was found to obtain an Express app from the SDK wrapper
    // and never wire the middleware. Patterns built with string
    // concatenation so the rule's own definition does not trip
    // it.
    name: "json-error-middleware-required",
    pattern: new RegExp("\\bgetCreate" + "McpExpressApp\\s*\\("),
    coRequires: new RegExp("\\b(?:json" + "ErrorMiddleware|startServer|startHttp)\\s*\\("),
    message:
      "File obtains an Express app via getCreate" + "McpExpressApp() but does not mount jsonError" + "Middleware(log) (and does not route through startServer / startHttp from mcp-shared). Without it Express 5's default handler returns an HTML error page on any thrown / rejected promise, which upstream callers' error_message capture stores verbatim — turning post-mortems into docker logs archaeology. Mount ``app.use(jsonError" + "Middleware(log))`` last in the middleware chain (mirror mcp-shared/src/server.ts:208), or refactor to use startServer / startHttp which mounts it transitively.",
    pathScope: /(?:^|[/\\])src[/\\]/,
    // Exempt guard-subsystem source: the wire-test check under
    // ``guard/wire-test.ts`` scans for the same SDK-wrapper call
    // sites (WIRE_CALL_REGEX) so its source unavoidably names
    // ``getCreateMcpExpressApp`` in the regex + comment text. The
    // directory exemption also covers ``src/guard/rules/lifecycle.ts``
    // (this file's own defining source), which carries the
    // trigger pattern verbatim in the rule's ``pattern`` +
    // ``message`` slots. Same precedent as the equivalent
    // ``guard-core.ts`` self-exempt in the pre-split source.
    pathExempt: GUARD_MODULE_PATH_EXEMPT,
  },
];
