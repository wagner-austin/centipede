/**
 * Static analysis guard — shared types.
 *
 * The type surface every guard-subsystem module consumes:
 *
 *   * :class:`Violation` — the reporting shape a rule emits when it
 *     fires.
 *   * :class:`GuardRule` — the declarative rule definition
 *     (per-line ban, file-level require, or conditional "if A then B").
 *   * :class:`ConditionalGuardRule` — the narrowed subtype the
 *     runner's ``.filter(isConditionalRule)`` produces so the loop
 *     body can access ``coRequires`` as ``RegExp`` (not
 *     ``RegExp | undefined``) without a defensive check.
 *   * :class:`GuardIO` + :class:`GuardDirEntry` — the injectable
 *     filesystem surface the runner threads through every file scan.
 *   * :class:`GuardResult` — the runner's aggregate return shape.
 */

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

/** A single guard violation. */
export interface Violation {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
  readonly text: string;
}

// ---------------------------------------------------------------------------
// Rule shape
// ---------------------------------------------------------------------------

/**
 * A guard rule definition.
 *
 * ``pattern`` is matched per-line by default (rule fires when ANY
 * line matches — the negative-match "ban" mode used by all the
 * banned-pattern rules). When ``requireMatch`` is true the rule
 * inverts: it fires for files in scope where the pattern matches
 * NO line at all, and the violation is reported at line 1.
 *
 * The optional ``pathScope`` and ``pathExempt`` predicates filter
 * which files the rule applies to:
 *
 *   pathScope    — when present, the rule fires only for files
 *                  whose relative path matches.
 *   pathExempt   — when present, the rule is suppressed for files
 *                  whose relative path matches. The exempt list is
 *                  the canonical record of "legitimate boundary
 *                  files" for this rule; adding a file requires
 *                  editing the rule definition so the addition is
 *                  reviewable in one place.
 *   requireMatch — when true, switches the rule from per-line ban
 *                  to file-level requirement: a violation is
 *                  reported when the pattern is NEVER matched in
 *                  the file. Used by ``lifecycle-handlers-
 *                  required`` to assert every entry.ts wires up
 *                  shutdown handling.
 */
export interface GuardRule {
  readonly name: string;
  readonly pattern: RegExp;
  readonly message: string;
  readonly pathScope?: RegExp;
  readonly pathExempt?: RegExp;
  readonly requireMatch?: boolean;
  /**
   * Co-required pattern for conditional "if A then B" rules.
   *
   * When ``coRequires`` is set, the rule fires only when
   * ``pattern`` is found in the file AND ``coRequires`` is NOT
   * found. Use case: "any file that calls
   * ``installShutdownHandlers`` must also call
   * ``installStackDumpHandler``" — ``pattern`` matches the
   * first, ``coRequires`` matches the second; the rule fires
   * only on files that wire shutdown handlers without their
   * stack-dump twin.
   *
   * Distinct from ``requireMatch``: ``requireMatch`` is
   * "this file in this path scope MUST contain pattern";
   * ``coRequires`` is "if file contains pattern, it must also
   * contain coRequires." The two modes are mutually exclusive
   * — setting both is a configuration error caught at scan
   * time.
   */
  readonly coRequires?: RegExp;
  /**
   * Match against CODE only, with comments and string literals
   * blanked by :func:`blankNonCode`.
   *
   * Opt-in rather than the default, because most rules here are
   * ABOUT comments: ``no-ts-ignore``, ``no-ts-expect-error``,
   * ``no-ts-nocheck``, ``no-eslint-disable`` and ``no-v8-ignore``
   * each ban a directive that can only ever appear in one, and
   * blanking comments for them would switch all five off.
   *
   * Set it on a rule whose subject is a language construct, where a
   * match inside prose is a false positive by construction. Measured
   * case (board task ``3fd64bc5``): ``no-type-assertion-angle``
   * refused a docstring line in
   * ``tests/clients/_upstream-availability.ts`` reading
   *
   *     with an IIS ``<TITLE>Service Unavailable`` page carrying no
   *
   * which contains no type assertion and describes what an upstream
   * really served. That line is not in the file any more, because the
   * workaround was to reword the evidence to land the commit, which is
   * the wrong direction: those docstrings exist to record what
   * upstreams send, and softening them to please a lint rule degrades
   * the record. It is quoted here, and pinned as a passing case in
   * ``tests/guard/rules/typescript-bans.test.ts``, so the shape that
   * argued for this flag survives the rewording.
   *
   * Line alignment is exact. ``blankNonCode`` replaces comment and
   * literal CONTENT with spaces and preserves every newline, so the
   * blanked source splits into the same number of lines at the same
   * indices as the raw source and a violation still reports the real
   * line number.
   */
  readonly codeOnly?: boolean;
}

/**
 * :class:`GuardRule` narrowed to the conditional shape
 * (``coRequires`` required, not optional). Returned by
 * :func:`isConditionalRule` in ``runner.ts``.
 */
export interface ConditionalGuardRule extends GuardRule {
  readonly coRequires: RegExp;
}

// ---------------------------------------------------------------------------
// Filesystem I/O
// ---------------------------------------------------------------------------

/** Minimal directory entry interface (subset of fs.Dirent). */
export interface GuardDirEntry {
  readonly name: string;
  isDirectory(): boolean;
}

/** Injectable I/O for filesystem operations. */
export interface GuardIO {
  readonly existsSync: (dir: string) => boolean;
  readonly readdirSync: (
    dir: string,
    opts: { readonly withFileTypes: true },
  ) => readonly GuardDirEntry[];
  readonly readFileSync: (filePath: string, encoding: "utf8") => string;
}

// ---------------------------------------------------------------------------
// Runner aggregate return
// ---------------------------------------------------------------------------

/** Result of running the guard scan. */
export interface GuardResult {
  readonly violations: readonly Violation[];
  readonly passed: boolean;
}
