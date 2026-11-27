/**
 * Type predicates and the soft readers.
 *
 * The read and asOptional families answer "is it this shape" without
 * throwing; the require family below turns the same question into a
 * typed error.
 */


// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

/**
 * Type guard for record-shaped objects.
 *
 * Args:
 *   value: The value to check.
 *
 * Returns:
 *   True if value is a non-null, non-array object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Name a value's type for a decode-failure message.
 *
 * `typeof` alone is actively misleading on the two shapes that
 * matter most when an upstream JSON payload drifts: it calls
 * `null` an "object" and it calls an array an "object" too. On
 * 2026-08-26 a NetFile decode failure reading
 * ``reportNumber must be a string, got object`` sent a reader
 * hunting through the upstream response for a nested object. The
 * value was ``null``. The wrong word cost more time than the
 * wrong type did.
 *
 * Args:
 *   value: The value whose type should be named.
 *
 * Returns:
 *   ``"null"``, ``"array"``, or the `typeof` string.
 */
export function describeType(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return typeof value;
}

/**
 * Require a value to be a record.
 *
 * Throws on non-record with a context-aware "{field} must be an
 * object" message — same shape used by every other
 * `require_*(value, field)` helper in this module. Callers that
 * only have a value to validate (no field context) should use
 * `tryRecord` and translate the discriminated `DecodeOk | DecodeErr` at
 * their boundary, or pass a stable description like "response".
 *
 * Args:
 *   value: The value to check.
 *   field: Field name for the error message. Identifies which
 *     field of an external response was malformed when decoding
 *     fails.
 *
 * Returns:
 *   The value typed as a record.
 *
 * Raises:
 *   Error: If the value is not a record.
 */
export function requireRecord(
  value: unknown,
  field: string,
): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) {
    throw new Error(`${field} must be an object`);
  }
  return value;
}

// ---------------------------------------------------------------------------
// Read helpers (record field -> typed value | null)
// ---------------------------------------------------------------------------

/**
 * Safely read a string field from a record.
 *
 * Handles Postgres Date objects (timestamptz columns) by
 * converting to ISO string.
 *
 * Args:
 *   obj: The record to read from.
 *   key: The field name.
 *
 * Returns:
 *   The string value, or null if missing or non-string.
 */
export function readString(
  obj: Record<string, unknown>,
  key: string,
): string | null {
  const val: unknown = obj[key];
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  return null;
}

/**
 * Safely read a number field from a record.
 *
 * Handles Postgres bigint columns (COUNT, SUM) which the pg
 * driver returns as strings.
 *
 * Args:
 *   obj: The record to read from.
 *   key: The field name.
 *
 * Returns:
 *   The number value, or null if missing or non-number.
 */
export function readNumber(
  obj: Record<string, unknown>,
  key: string,
): number | null {
  const val: unknown = obj[key];
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const parsed = Number(val);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

/**
 * Safely read a boolean field from a record.
 *
 * Args:
 *   obj: The record to read from.
 *   key: The field name.
 *
 * Returns:
 *   The boolean value, or null if missing or non-boolean.
 */
export function readBoolean(
  obj: Record<string, unknown>,
  key: string,
): boolean | null {
  const val: unknown = obj[key];
  if (typeof val === "boolean") return val;
  return null;
}

/**
 * Soft-cast an unknown value to a string.
 *
 * Differs from `tryString` (which returns a `DecodeErr` with an
 * error message) and `requireString` (which throws): this is the
 * "I have an `unknown` and just want it as a string if it happens
 * to be one, undefined otherwise" shape. Used for optional fields
 * decoded from JSON where the absence carries no error context.
 *
 * Args:
 *   value: The value to soft-cast.
 *
 * Returns:
 *   The string value, or undefined if not a string.
 */
export function asOptionalString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  return undefined;
}

/**
 * Soft-cast an unknown value to a finite-or-Infinity number.
 *
 * NaN is rejected (matching `tryNumber`/`requireNumber`). See
 * `asOptionalString` for why this shape exists alongside the
 * `tryX`/`requireX` variants.
 *
 * Args:
 *   value: The value to soft-cast.
 *
 * Returns:
 *   The number value, or undefined if not a number or is NaN.
 */
export function asOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && !Number.isNaN(value)) return value;
  return undefined;
}

/**
 * Soft-cast an unknown value to a boolean.
 *
 * See `asOptionalString` for why this shape exists alongside the
 * `tryX`/`requireX` variants.
 *
 * Args:
 *   value: The value to soft-cast.
 *
 * Returns:
 *   The boolean value, or undefined if not a boolean.
 */
export function asOptionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  return undefined;
}

/**
 * Safely read a string array field from a record.
 *
 * Non-string elements are silently dropped.
 *
 * Args:
 *   obj: The record to read from.
 *   key: The field name.
 *
 * Returns:
 *   The string array, or null if missing or non-array.
 */
export function readStringArray(
  obj: Record<string, unknown>,
  key: string,
): readonly string[] | null {
  const val: unknown = obj[key];
  if (!Array.isArray(val)) return null;
  const result: string[] = [];
  for (const item of val) {
    if (typeof item === "string") {
      result.push(item);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Require helpers (unknown -> validated type, throws on invalid)
// ---------------------------------------------------------------------------

/**
 * Require a string value.
 *
 * Delegates the type check to `tryString` so the rule for "what
 * counts as a string" lives in exactly one place; this variant
 * additionally throws on failure for callers at internal
 * boundaries that propagate via exceptions.
 *
 * Args:
 *   value: The value to validate.
 *   field: The field name for error messages.
 *
 * Returns:
 *   The validated string.
 *
 * Raises:
 *   Error: If value is not a string.
 */
