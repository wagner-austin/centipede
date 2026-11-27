/**
 * Static analysis guard — effect primitives, failure markers and
 * lifecycle verbs.
 *
 * One vocabulary for the two rules that judge what a seam or a function
 * does to the world outside the process (board task c96e8791):
 *
 *   * ``effect-seam-twin`` (:file:`effect-seam.ts`) asks which
 *     ``_test_hooks`` seams reach one of :data:`EFFECT_PRIMITIVES`, and
 *     whether a test runs that real implementation and exercises one of
 *     the failures the ``FAILURE_*`` sets describe.
 *   * ``state-change-verified`` (:file:`state-change.ts`) asks which
 *     functions lead with one of :data:`LIFECYCLE_VERBS` and perform an
 *     effect.
 *
 * The Python guard carries the same vocabulary in
 * ``mcp-shared-py/src/mcp_shared_py/guard/rules/effect_primitives.py``,
 * and API's ``libs/monorepo_guards`` the same definitions (board task
 * cc7222ca), so a seam or a function means the same thing in every
 * repository. The failure, verb and name tables here are identical to
 * the Python ones, which ``repo-contracts/tests/cross-language-sync.test.ts``
 * holds; the primitive table differs because the libraries do.
 */

/**
 * Resolved callee to the kind of effect it has. A key names a call that
 * ACTS, never a whole module, and matches exactly or as the head of a
 * longer chain. Module names are spelled without the ``node:`` prefix,
 * and ``fs/promises`` as ``fs.promises``.
 */
export const EFFECT_PRIMITIVES: ReadonlyMap<string, string> = new Map([
  ...["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"].map(
    (name): [string, string] => [`child_process.${name}`, "process"],
  ),
  ["process.kill", "process"],
  ["fetch", "network"],
  ["undici.fetch", "network"],
  ["undici.request", "network"],
  ["http.request", "network"],
  ["http.get", "network"],
  ["https.request", "network"],
  ["https.get", "network"],
  ["net.connect", "network"],
  ["net.createConnection", "network"],
  ["net.Socket", "network"],
  ["tls.connect", "network"],
  ["dns.lookup", "network"],
  ["dns.resolve", "network"],
  ["dns.promises.lookup", "network"],
  ["dns.promises.resolve", "network"],
  ["WebSocket", "network"],
  ["ws", "network"],
  ["ws.WebSocket", "network"],
  ["ssh2.Client", "ssh"],
  ["fs.rename", "file swap"],
  ["fs.renameSync", "file swap"],
  ["fs.rm", "file swap"],
  ["fs.rmSync", "file swap"],
  ["fs.promises.rename", "file swap"],
  ["fs.promises.rm", "file swap"],
  ["pg.Client", "service"],
  ["pg.Pool", "service"],
  ["ioredis", "service"],
  ["redis.createClient", "service"],
]);

/**
 * Verbs that make a function a state change when its name LEADS with one
 * and it also performs an effect. Leading, because the same words are
 * nouns further in (``recordDeploy``, ``workspaceDeployReasons``);
 * ``rollout`` is left out because it is as often a noun.
 */
export const LIFECYCLE_VERBS: ReadonlySet<string> = new Set([
  "install",
  "reinstall",
  "uninstall",
  "swap",
  "deploy",
  "redeploy",
  "restart",
  "promote",
  "upgrade",
]);

/**
 * For each effect kind, the exception, signal and errno names whose
 * mention in a test means it drives THAT kind of seam into failure. A
 * failure counts only for a seam of its kind: a test naming
 * ``PermissionError`` for a removal it overrides fails no process seam it
 * also runs. An ``ssh`` seam takes a process or a network failure.
 */
export const FAILURE_NAMES_BY_KIND: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    "process",
    new Set([
      "TimeoutExpired",
      "TimeoutError",
      "CalledProcessError",
      "SIGKILL",
      "SIGTERM",
      "timed_out",
      "killed",
    ]),
  ],
  [
    "network",
    new Set([
      "TimeoutError",
      "URLError",
      "HTTPError",
      "ConnectionRefusedError",
      "ConnectionResetError",
      "ConnectionError",
      "ConnectError",
      "ConnectTimeout",
      "ReadTimeout",
      "TimeoutException",
      "ClientConnectorError",
      "ServerDisconnectedError",
      "ETIMEDOUT",
      "ECONNREFUSED",
      "ECONNRESET",
      "EADDRINUSE",
      "EADDRNOTAVAIL",
      "AbortError",
    ]),
  ],
  [
    "file swap",
    new Set([
      "PermissionError",
      "FileNotFoundError",
      "FileExistsError",
      "IsADirectoryError",
      "NotADirectoryError",
      "ENOENT",
      "EEXIST",
      "EISDIR",
      "ENOTDIR",
      "EPERM",
      "EACCES",
      "EBUSY",
      "SIGKILL",
      "SIGTERM",
      "killed",
    ]),
  ],
  [
    "service",
    new Set([
      "OperationalError",
      "ConnectionError",
      "ConnectionRefusedError",
      "TimeoutError",
      "ETIMEDOUT",
      "ECONNREFUSED",
    ]),
  ],
]);

/** The kinds a process failure (a kill, a nonzero exit) counts for. */
export const PROCESS_FAILURE: ReadonlySet<string> = new Set(["process", "ssh"]);

/**
 * The kinds a kill counts for: a process ended, and a swap interrupted by
 * its process being ended, which is the harness gate's own failure (board
 * task 5895c980).
 */
export const KILL_FAILURE: ReadonlySet<string> = new Set(["process", "ssh", "file swap"]);

/** The kinds an HTTP error status counts for. */
export const NETWORK_FAILURE: ReadonlySet<string> = new Set(["network", "ssh"]);

/**
 * The effect kinds a failure name counts for.
 *
 * Args:
 *   name: An identifier, property, string key or string.
 *
 * Returns:
 *   Every kind whose :data:`FAILURE_NAMES_BY_KIND` set carries the name,
 *   with ``ssh`` added beside ``process`` or ``network``; empty for a name
 *   that marks no failure.
 */
export function failureKindsOfName(name: string): ReadonlySet<string> {
  const kinds = new Set(
    [...FAILURE_NAMES_BY_KIND].flatMap(([kind, names]) => (names.has(name) ? [kind] : [])),
  );
  if (kinds.has("process") || kinds.has("network")) {
    kinds.add("ssh");
  }
  return kinds;
}

/** Calls that end a process. */
export const FAILURE_CALLS: ReadonlySet<string> = new Set([
  "kill",
  "terminate",
  "killpg",
]);

/** Members holding a process's exit status; nonzero is a failure. */
export const EXIT_ATTRIBUTES: ReadonlySet<string> = new Set([
  "exit_code",
  "returncode",
  "exitcode",
  "exitCode",
  "code",
]);

/** Members holding an HTTP status; 400 or above is a failure. */
export const STATUS_ATTRIBUTES: ReadonlySet<string> = new Set([
  "status",
  "status_code",
  "statusCode",
]);

/** The lowest HTTP status that is an error. */
export const FAILURE_STATUS_FLOOR = 400;

/**
 * A status below this is a child's exit code, never an HTTP status: Node's
 * ``spawnSync`` and ``execFileSync`` report a child's exit as ``status``.
 */
export const EXIT_STATUS_CEILING = 100;

/**
 * WebSocket close codes that report a failed connection (RFC 6455 7.4.1):
 * 1006, abnormal closure, which a browser gives a refused or dropped
 * connection; 1011, a server error; 1015, a failed TLS handshake. A browser
 * socket names no error a test could catch, so its failure is visible only
 * as one of these on the close event's ``code`` (board task 4a78c916,
 * slime's ``openSocket`` seam). TypeScript only, like the other primitive
 * tables: Python has no browser socket, and the vocabulary sync test does
 * not compare it.
 */
export const ABNORMAL_CLOSE_CODES: ReadonlySet<number> = new Set([1006, 1011, 1015]);

/** The kinds an abnormal close counts for: a nonzero code, and a network failure. */
export const CLOSE_FAILURE: ReadonlySet<string> = new Set([...PROCESS_FAILURE, ...NETWORK_FAILURE]);

/**
 * Text a network client writes when nothing answers: Node's ``fetch``
 * rejects with ``fetch failed``, and most clients say ``connection
 * refused``.
 */
export const NETWORK_TEXT = /\bfetch failed\b|\bconnection refused\b/i;

/**
 * Text of a process failure: an inline child script that exits nonzero
 * (``process.exit(3)``), a message reporting a nonzero exit (``pg_dump
 * exited 2``, ``exited with code 1``, ``exit status 2``), or a spawn that
 * found no executable (``spawn claude.exe ENOENT``, the harness gate's
 * own incident, board task 5895c980).
 */
export const FAILURE_TEXT =
  /\b(?:sys\.exit|process\.exit|SystemExit|exit(?:ed)?)(?:\s+with)?(?:\s+(?:code|status))?\s*\(?\s*[1-9]|\bspawn\b[^\n]*\bENOENT\b/;

/** Callee name prefixes that verify a state change's result. */
export const VERIFY_PREFIXES: readonly string[] = ["verify", "check", "probe"];

/** Callee name fragment that verifies by existence. */
export const VERIFY_FRAGMENT = "exists";

/** Callee name prefixes that put the previous state back. */
export const RESTORE_PREFIXES: readonly string[] = [
  "restore",
  "rollback",
  "roll_back",
  "revert",
];

/**
 * Hooks-module function name prefixes that read or replace the INSTALLED
 * hooks: ``getHooks()`` returns whatever a test put there, usually a fake,
 * so what it returns is no real bundle.
 */
export const ACCESSOR_PREFIXES: readonly string[] = ["get", "current", "set", "reset", "install"];

/** One word of a snake_case or camelCase identifier. */
const WORD = /[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g;

/**
 * Split a snake_case or camelCase name into lower-case words.
 *
 * Args:
 *   name: An identifier.
 *
 * Returns:
 *   Its words, lower-cased: ``_installLauncher_now`` gives
 *   ``["install", "launcher", "now"]``.
 */
export function nameTokens(name: string): readonly string[] {
  return Array.from(name.matchAll(WORD), (match) => match[0].toLowerCase());
}

/**
 * The lifecycle verb a function name leads with, if any.
 *
 * Args:
 *   name: A function name.
 *
 * Returns:
 *   Its first word when that word is in :data:`LIFECYCLE_VERBS`, else
 *   ``undefined``.
 */
export function leadingLifecycleVerb(name: string): string | undefined {
  const first = nameTokens(name)[0];
  return first !== undefined && LIFECYCLE_VERBS.has(first) ? first : undefined;
}

/**
 * The bare, lower-cased form a callee name is judged by.
 *
 * Args:
 *   name: A callee name.
 *
 * Returns:
 *   The name without leading underscores, lower-cased.
 */
function bare(name: string): string {
  return name.replace(/^_+/, "").toLowerCase();
}

/**
 * Whether a callee name verifies a result.
 *
 * Args:
 *   name: The callee's final name.
 *
 * Returns:
 *   True when it starts with one of :data:`VERIFY_PREFIXES`, leading
 *   underscores ignored, or contains :data:`VERIFY_FRAGMENT`.
 */
export function isVerifyName(name: string): boolean {
  const lowered = bare(name);
  return (
    VERIFY_PREFIXES.some((prefix) => lowered.startsWith(prefix)) ||
    lowered.includes(VERIFY_FRAGMENT)
  );
}

/**
 * Whether a callee name puts the previous state back.
 *
 * Args:
 *   name: The callee's final name.
 *
 * Returns:
 *   True when it starts with one of :data:`RESTORE_PREFIXES`, leading
 *   underscores ignored, compared case-insensitively.
 */
export function isRestoreName(name: string): boolean {
  const lowered = bare(name);
  return RESTORE_PREFIXES.some((prefix) => lowered.startsWith(prefix));
}

/**
 * Whether a hooks-module function reads or replaces the installed hooks.
 *
 * Args:
 *   name: The function's name.
 *
 * Returns:
 *   True when its first camel or snake word is one of
 *   :data:`ACCESSOR_PREFIXES`: ``getHooks`` and ``_set_hooks`` are,
 *   ``getaway`` and ``settingsFactory`` are not.
 */
export function isAccessorName(name: string): boolean {
  const first = nameTokens(name)[0];
  return first !== undefined && ACCESSOR_PREFIXES.includes(first);
}

/**
 * The kind of effect a resolved callee has, if it is a primitive.
 *
 * Args:
 *   dotted: A resolved callee (``child_process.spawn``).
 *
 * Returns:
 *   ``process``, ``network``, ``ssh``, ``file swap`` or ``service``, or
 *   ``undefined`` when the callee is not in :data:`EFFECT_PRIMITIVES`.
 */
export function effectKind(dotted: string): string | undefined {
  for (const [key, kind] of EFFECT_PRIMITIVES) {
    if (dotted === key || dotted.startsWith(`${key}.`)) {
      return kind;
    }
  }
  return undefined;
}
