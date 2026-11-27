/**
 * The nullable and optional narrower families.
 *
 * Two families, deliberately. requireNullable admits null only, for a DB
 * row where a column is present-but-null. requireOptional admits null OR
 * undefined, for third-party JSON that omits a key entirely. Reaching
 * for the wrong one is how fourteen hand-rolled copies of these helpers
 * ended up across the client tree under two names and two different
 * answers for undefined.
 */

import {
  requireBoolean,
  requireDate,
  requireNumber,
  requireString,
} from "./require.js";

export function requireNullableDate(
  value: unknown,
  field: string,
): Date | null {
  if (value === null) {
    return null;
  }
  return requireDate(value, field);
}

/**
 * Narrow a value to :type:`string | null`. Nullable text columns
 * (like ``wiki_sync_jobs.outcome_json`` before completion) decode
 * through this helper.
 *
 * NULL ONLY. ``undefined`` is NOT accepted here and will throw — a
 * database row always has the column, so an ``undefined`` reaching
 * this helper means the field name was wrong, and that is worth a
 * loud failure rather than a silent ``null``. For third-party JSON
 * where an omitted key is normal, use :func:`requireOptionalString`.
 *
 * Args:
 *   value: The raw column value (``null`` when the DB row's field
 *     is unset; otherwise a string).
 *   field: Field label for the error message.
 *
 * Returns:
 *   The validated string or ``null``.
 *
 * Raises:
 *   Error: When ``value`` is neither ``null`` nor a string
 *     (``undefined`` included).
 */
export function requireNullableString(
  value: unknown,
  field: string,
): string | null {
  if (value === null) {
    return null;
  }
  return requireString(value, field);
}

/**
 * Narrow a value to :type:`number | null`.
 *
 * The numeric twin of :func:`requireNullableString`, and NULL-ONLY:
 * see the note there about ``undefined``.
 *
 * Args:
 *   value: The raw value (``null`` when unset; otherwise a number).
 *   field: Field label for the error message.
 *
 * Returns:
 *   The validated number or ``null``.
 *
 * Raises:
 *   Error: When ``value`` is neither ``null`` nor a number.
 */
export function requireNullableNumber(
  value: unknown,
  field: string,
): number | null {
  if (value === null) {
    return null;
  }
  return requireNumber(value, field);
}

/**
 * Narrow a possibly-``null`` value to :type:`boolean | null`.
 *
 * The tri-state matters wherever "false" and "could not determine" are
 * different answers. fleet-mcp's node probe is the motivating case: an ACL it
 * could not read reports ``null``, and folding that to ``false`` would render
 * an unknown as a definite finding.
 *
 * Args:
 *   value: The raw value to validate.
 *   field: Dotted field path used in the error message.
 *
 * Returns:
 *   The validated boolean or ``null``.
 *
 * Raises:
 *   Error: When ``value`` is neither ``null`` nor a boolean.
 */
export function requireNullableBoolean(
  value: unknown,
  field: string,
): boolean | null {
  if (value === null) {
    return null;
  }
  return requireBoolean(value, field);
}

/**
 * Narrow a possibly-ABSENT value to :type:`string | null`.
 *
 * Differs from :func:`requireNullableString` in exactly one way, and
 * it is the difference that matters: ``undefined`` is accepted and
 * folded to ``null`` rather than throwing. Use this for JSON payloads
 * from third-party APIs, where an omitted key is normal and arrives
 * as ``undefined``. Use the Nullable form for database rows, where a
 * column is always present and ``NULL`` is the only absence.
 *
 * WHY BOTH EXIST, AND WHY THE NAMES ARE WORTH READING CAREFULLY:
 * twelve client modules had hand-rolled this decoder before it was
 * lifted here, under two names (``decodeNullableString`` /
 * ``decodeStringOrNull``) and with TWO DIFFERENT SEMANTICS that did
 * not track the names. ``decodeNullableString`` was null-only in five
 * files and undefined-tolerant in two others. An omitted JSON field
 * therefore threw in some clients and decoded to ``null`` in others,
 * decided by which file you happened to be in. Picking the wrong one
 * of these two is a real behaviour change, so they are named for the
 * distinction rather than for convenience.
 *
 * Args:
 *   value: The raw value (``undefined`` when the key is absent,
 *     ``null`` when present-but-null, otherwise a string).
 *   field: Field label for the error message.
 *
 * Returns:
 *   The validated string, or ``null`` for absent / null input.
 *
 * Raises:
 *   Error: When ``value`` is present, non-null, and not a string.
 */
export function requireOptionalString(
  value: unknown,
  field: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  return requireString(value, field);
}

/**
 * Narrow a possibly-ABSENT value to :type:`number | null`.
 *
 * The numeric twin of :func:`requireOptionalString`; the same
 * Nullable-vs-Optional distinction applies, and the same history
 * produced it.
 *
 * Args:
 *   value: The raw value (``undefined`` when the key is absent,
 *     ``null`` when present-but-null, otherwise a number).
 *   field: Field label for the error message.
 *
 * Returns:
 *   The validated number, or ``null`` for absent / null input.
 *
 * Raises:
 *   Error: When ``value`` is present, non-null, and not a number.
 */
export function requireOptionalNumber(
  value: unknown,
  field: string,
): number | null {
  if (value === undefined || value === null) {
    return null;
  }
  return requireNumber(value, field);
}

/**
 * Narrow a possibly-ABSENT value to :type:`Date | null`.
 *
 * The date member of the Optional family; the same
 * Nullable-vs-Optional distinction applies as on
 * :func:`requireOptionalString`.
 *
 * Args:
 *   value: The raw value (``undefined`` when absent, ``null`` when
 *     present-but-null, otherwise a Date or date string).
 *   field: Field label for the error message.
 *
 * Returns:
 *   The validated Date, or ``null`` for absent / null input.
 *
 * Raises:
 *   Error: When ``value`` is present, non-null, and not a valid date.
 */
export function requireOptionalDate(
  value: unknown,
  field: string,
): Date | null {
  if (value === undefined || value === null) {
    return null;
  }
  return requireDate(value, field);
}

/**
 * Parse a JSONB value into a Record, defaulting to empty object.
 *
 * Postgres returns JSONB objects as plain JS objects. Validates
 * that the value is an object and returns it typed, or returns
 * an empty object for null/non-object values.
 *
 * Args:
 *   value: The JSONB value from the database.
 *
 * Returns:
 *   A Record<string, unknown> object.
 */
