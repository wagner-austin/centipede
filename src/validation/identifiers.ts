/**
 * The shapes of the identifiers the workspace stores and reads, one source
 * each (board task 3158f9af).
 *
 * Until board task 3158f9af mcp-shared defined each here and in no export,
 * in ``guard/commit-authorship.ts`` and the board registry's ``rooms.ts``, so
 * packages/db compiled its own copies: five full-sha patterns and five
 * repository-name patterns. Every reader now tests against these.
 */

/**
 * A full 40-character git object name, lowercased.
 *
 * Full names only. ``git rev-parse`` always gives forty characters, so a
 * shorter value in a store is a corrupted row rather than an abbreviation
 * to be tolerated.
 */
export const FULL_SHA_PATTERN: RegExp = /^[0-9a-f]{40}$/;

/**
 * A repository's name: one directory under ``~/PROJECTS``, named as its
 * GitHub repository, the rule session-audit's ``value_shapes.REPOSITORY_NAME``
 * applies to the same names.
 */
export const REPOSITORY_NAME_PATTERN: RegExp = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * A model token: the first segment of every board label, ``opus`` in
 * ``opus-mcps-1116-b2ef``.
 *
 * Here and not beside the label grammar in ``corvis-board-registry``
 * (board task 8a782787): mcp-shared's setup-rating wire decodes a worker's
 * model by it, and mcp-shared depends on nothing that depends on it.
 */
export const MODEL_TOKEN_PATTERN: RegExp = /^[a-z][a-z0-9]*$/;
