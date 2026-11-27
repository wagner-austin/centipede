/**
 * Calendar-date narrowers.
 *
 * TWO DIFFERENT QUESTIONS LIVE HERE, and keeping them apart is the point.
 *
 *   * :func:`requireIsoDate` asks whether a string has the SHAPE of a date.
 *     It is what a parser applies at emit time so a misshapen value surfaces
 *     at the parser rather than at a database INSERT.
 *   * :func:`requireNullableCalendarDate` asks whether the date EXISTS. That
 *     is a strictly stronger question, and only some callers need it: a value
 *     bound for a Postgres ``date`` column has ``to_date`` behind it and can
 *     stop at the shape, while a value that nothing else will ever validate
 *     cannot.
 *
 * These sit in ``validation/`` rather than beside the meeting parsers that
 * first needed them. A date is not a meeting concept, and the second consumer
 * to want one was the fleet registry — which has no parser, no database, and
 * no reason to import from ``parsers/``. Layering runs validation → parsers,
 * so the shared half belongs at the bottom.
 */

import { requireString } from "./require.js";

/**
 * Shape of a ``YYYY-MM-DD`` calendar date.
 *
 * Exported because :func:`requireIsoDateOrEmpty` needs the same shape under a
 * different message, and two regexes that must agree are a drift waiting to
 * happen.
 */
export const ISO_DATE_PATTERN: RegExp = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/** Characters in a ``YYYY-MM-DD`` date, for slicing one out of an ISO stamp. */
const ISO_DATE_LENGTH = 10;

/**
 * Require a value to be a ``YYYY-MM-DD`` ISO calendar-date string.
 *
 * Does NOT validate that the date is a real calendar date (e.g.
 * ``"2026-02-31"`` passes — that's the Postgres ``to_date`` boundary's job,
 * which the migration runner exercises). This is the shape gate the
 * structural parsers apply at emit time so a misshapen string surfaces here
 * rather than at the DB INSERT. Callers with nothing behind them want
 * :func:`requireNullableCalendarDate` instead.
 *
 * Args:
 *   value: The candidate value.
 *   field: Field name for the error message.
 *
 * Returns:
 *   The validated ISO date string.
 *
 * Raises:
 *   Error: When ``value`` is not a string OR does not match the
 *     ``YYYY-MM-DD`` shape.
 */
export function requireIsoDate(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (!ISO_DATE_PATTERN.test(s)) {
    throw new Error(`${field} must be a YYYY-MM-DD ISO date, got "${s}"`);
  }
  return s;
}

/**
 * Require an optional value to be a date that actually exists.
 *
 * Composed on :func:`requireIsoDate` for the shape, then adds the half that
 * helper deliberately declines to do. That half is not pedantry: JavaScript
 * rejects only some of what a human gets wrong. ``2026-13-01`` is an
 * ``Invalid Date``, but ``2026-02-31`` PARSES and silently becomes March 3 —
 * so a caller with no database behind it would store a date three days later
 * than the one somebody wrote down, and nothing downstream would ever
 * disagree with it.
 *
 * Args:
 *   value: The candidate value — ``null`` when no date is declared. A MISSING
 *     key is not ``null``: it arrives as ``undefined`` and is rejected, so a
 *     document written against an older shape is refused rather than
 *     defaulted into one.
 *   field: Field name for the error message.
 *
 * Returns:
 *   The validated ISO date string, or ``null``.
 *
 * Raises:
 *   Error: When the value is neither ``null`` nor a real calendar date in
 *     ``YYYY-MM-DD`` form. The message names which of the two it failed —
 *     a bad shape and a shape-valid non-existent day are different mistakes
 *     and get different text.
 */
export function requireNullableCalendarDate(
  value: unknown,
  field: string,
): string | null {
  if (value === null) {
    return null;
  }
  const raw = requireIsoDate(value, field);
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(
      `${field} is not a real calendar date: "${raw}"`,
    );
  }
  const normalized = parsed.toISOString().slice(0, ISO_DATE_LENGTH);
  if (normalized !== raw) {
    throw new Error(
      `${field} is not a real calendar date: "${raw}" rolls over to ` +
        `"${normalized}"`,
    );
  }
  return raw;
}

/**
 * Render a moment as its ``YYYY-MM-DD`` day in UTC.
 *
 * The inverse direction of the validators above, and UTC by construction: a
 * local-time rendering would put two machines in different time zones on
 * different days for the same instant, which is exactly the disagreement a
 * date comparison must not have.
 *
 * Args:
 *   moment: The instant to render.
 *
 * Returns:
 *   The UTC calendar day, in the shape :func:`requireIsoDate` accepts.
 */
export function toIsoDate(moment: Date): string {
  return moment.toISOString().slice(0, ISO_DATE_LENGTH);
}
