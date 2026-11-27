/**
 * The require family: narrow, or throw with a field-named message.
 */

import {
  tryBigIntCount,
  tryBoolean,
  tryNumber,
  tryString,
} from "./decode-result.js";
import {
  describeType,
} from "./predicates.js";

export function requireString(value: unknown, field: string): string {
  const r = tryString(value, field);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

/**
 * Require a number value.
 *
 * Delegates the type check to `tryNumber` so NaN-rejection and the
 * type-of test are defined once for both the throwing and
 * non-throwing variants.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated number.
 *
 * Raises:
 *   Error: If value is not a number or is NaN.
 */
export function requireNumber(value: unknown, field: string): number {
  const r = tryNumber(value, field);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

/**
 * Require a non-negative-integer value that may have been
 * serialized as a string by the Postgres driver.
 *
 * Delegates the type check to `tryBigIntCount` so the wire-shape
 * rule (string-encoded `bigint` from `COUNT`/`SUM`, or a JS
 * number that round-trips through `Number.MAX_SAFE_INTEGER`)
 * lives in exactly one place.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated count as a JS number in `[0,
 *   Number.MAX_SAFE_INTEGER]`.
 *
 * Raises:
 *   Error: If value is not a string or number, or if the parsed
 *     value is not a non-negative safe integer.
 */
export function requireBigIntCount(value: unknown, field: string): number {
  const r = tryBigIntCount(value, field);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

/**
 * Require a boolean value.
 *
 * Delegates the type check to `tryBoolean` so both variants share
 * the same rule.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated boolean.
 *
 * Raises:
 *   Error: If value is not a boolean.
 */
export function requireBoolean(value: unknown, field: string): boolean {
  const r = tryBoolean(value, field);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

/**
 * Require a UUID string.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated UUID string.
 *
 * Raises:
 *   Error: If value is not a valid UUID format.
 */
export function requireUuid(value: unknown, field: string): string {
  const s = requireString(value, field);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      s,
    )
  ) {
    throw new Error(`${field} must be a UUID, got "${s}"`);
  }
  return s;
}

/**
 * Require a string array value.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated string array.
 *
 * Raises:
 *   Error: If value is not an array of strings.
 */
export function requireStringArray(
  value: unknown,
  field: string,
): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error(`${field} must be an array, got ${describeType(value)}`);
  }
  const result: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const element: unknown = value[i];
    if (typeof element !== "string") {
      throw new Error(`${field}[${String(i)}] must be a string`);
    }
    result.push(element);
  }
  return result;
}

/**
 * Require an array, decoding every element with the caller's decoder.
 *
 * The one list decoder, so a boundary that reads a list of records says
 * only how to read ONE record. Before it the same lines, an
 * ``Array.isArray`` guard and a ``map`` that threads ``field[i]`` into the
 * element decoder, were written out by hand at each boundary: fleet-mcp's
 * ``src`` held 16 such guards on 2026-09-26 (board task ebc80a03) and now
 * holds none.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages; element ``i`` is reported
 *     as ``field[i]``.
 *   decodeItem: Decodes one element, given its value and its field name,
 *     and throws when the element is mistyped.
 *
 * Returns:
 *   The decoded elements, in order, frozen.
 *
 * Raises:
 *   Error: If value is not an array, or from ``decodeItem`` for the first
 *     element it rejects.
 */
export function requireArrayOf<T>(
  value: unknown,
  field: string,
  decodeItem: (item: unknown, itemField: string) => T,
): readonly T[] {
  if (!Array.isArray(value)) {
    throw new Error(`${field} must be an array, got ${describeType(value)}`);
  }
  return Object.freeze(
    value.map((item: unknown, i: number): T => decodeItem(item, `${field}[${String(i)}]`)),
  );
}

/**
 * Require a Date or date-parseable string.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated Date.
 *
 * Raises:
 *   Error: If value cannot be parsed as a date.
 */
export function requireDate(value: unknown, field: string): Date {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "string") {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) {
      throw new Error(`${field} is not a valid date: "${value}"`);
    }
    return d;
  }
  throw new Error(
    `${field} must be a Date or date string, got ${describeType(value)}`,
  );
}

/**
 * Pull capture group ``index`` out of a regex match result.
 *
 * Wraps the ``match[n]`` lookup under
 * :tsconfig:`noUncheckedIndexedAccess` so callers can destructure
 * required groups without ``?? ""`` fallbacks or inline
 * ``=== undefined`` guards. Those are unreachable when the regex that
 * produced the match has the group, so they surface as permanently
 * uncovered branches and there is no honest test that closes them.
 * This helper makes the guarantee load-bearing and moves the throw
 * somewhere a test can actually reach it.
 *
 * Lifted here from the Granicus client on 2026-09-15, when the IQM2
 * client became the second consumer. It encodes nothing about any
 * vendor: it is a regex-shape invariant, which is why it belongs with
 * the rest of the require family rather than beside one platform's
 * DOM helpers.
 *
 * Args:
 *   match: The regex match array.
 *   index: 1-based capture-group index.
 *
 * Returns:
 *   The captured group string.
 *
 * Raises:
 *   Error: When the group at ``index`` is undefined, which means the
 *     regex and its caller have drifted apart.
 */
export function requireMatchGroup(
  match: RegExpExecArray,
  index: number,
): string {
  const group = match[index];
  if (group === undefined) {
    throw new Error(`regex match group ${String(index)} missing`);
  }
  return group;
}

/**
 * Narrow a regex match that must have succeeded.
 *
 * The companion to :func:`requireMatchGroup`, which takes a
 * ``RegExpExecArray`` and therefore cannot be called on ``exec``'s real
 * return type without this first.
 *
 * WHY IT EXISTS RATHER THAN ``?? ""``. The shape it replaces is
 * ``expect(m).not.toBeNull(); const body = m?.[1] ?? ""``.
 *
 * THE COUNT, stated three ways because two of them were published
 * inconsistently on 2026-09-16 and @manager-audit-0916 caught it:
 * TWENTY-FOUR ``??`` sites were reviewed across the architecture suite,
 * TWENTY-ONE were replaced with a throwing require (the count in commit
 * 4ca6fe10's diff, and the only one of the three that is mechanically
 * checkable: ``git show 4ca6fe10 | grep -cE '^-.*\?\?'``), and THREE were
 * deliberately kept. That commit's own message says "twenty-four nullish
 * fallbacks", which overstates the removals by counting the three
 * retentions among them.
 *
 * THE THREE KEPT ARE NOT EXEMPTIONS. Two are optional fields where ``[]``
 * is the field's meaning rather than a guess at a value that failed to
 * arrive, and one renders ``"<absent>"`` into an error message, which is
 * display and not logic. Each carries a comment at its site saying which.
 *
 * Vitest's ``expect`` does not narrow a type, so the default was written to
 * satisfy the compiler and not the logic — and a default of ``""`` makes a
 * failed match indistinguishable from a match of nothing. In
 * ``compose-wiring.test.ts`` that difference was load-bearing: an empty
 * body yielded an empty service list and every assertion downstream passed
 * over it.
 *
 * Args:
 *   match: What ``RegExp.exec`` returned.
 *   what: What was being matched, named in the error so a failure says
 *     which pattern drifted rather than only that one did.
 *
 * Returns:
 *   The match, narrowed.
 *
 * Raises:
 *   Error: When the pattern did not match.
 */
export function requireExecMatch(
  match: RegExpExecArray | null,
  what: string,
): RegExpExecArray {
  if (match === null) {
    throw new Error(`${what}: pattern matched nothing`);
  }
  return match;
}

/**
 * Read an array element that must be there.
 *
 * ``noUncheckedIndexedAccess`` types every indexed read as possibly
 * undefined, which is correct and which ``?? ""`` answers by inventing a
 * value. This answers it by refusing, so the position that was wrong is
 * named instead of silently becoming an empty string.
 *
 * Args:
 *   items: The array.
 *   index: The position to read.
 *   what: What the array is, named in the error.
 *
 * Returns:
 *   The element at ``index``.
 *
 * Raises:
 *   Error: When nothing is at that position.
 */
export function requireIndex<T>(
  items: readonly T[],
  index: number,
  what: string,
): T {
  const item = items[index];
  if (item === undefined) {
    throw new Error(
      `${what}: no element at index ${String(index)} (length ${String(items.length)})`,
    );
  }
  return item;
}
