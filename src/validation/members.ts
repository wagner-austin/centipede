/**
 * Narrow a wire string to a member of a string enum.
 *
 * Every closed vocabulary in this workspace is a string enum (board
 * task 34f7c8ba): one definition, the same string on the wire, and a
 * nominal type a bare literal cannot stand in for. The wire still
 * carries plain strings, so each boundary that reads one needs to turn
 * it into a member. These two functions are that step, written once;
 * they are the TypeScript twin of ``mcp_shared_py.validation
 * .require_member``, which the Python half of the same rule uses.
 *
 * The enum object itself is the member list, so there is no second
 * array to keep in step with it: ``Object.values`` of a string enum is
 * exactly its members.
 */

import { decodeErr, decodeOk, type DecodeErr, type DecodeOk } from "./decode-result.js";
import { describeType } from "./predicates.js";

/**
 * Report whether a value is one of an enum's members.
 *
 * Args:
 *   value: The value to test, typically a string read off the wire.
 *   members: The string enum object, passed as the enum itself.
 *
 * Returns:
 *   True when ``value`` equals one of the enum's values, which narrows
 *   it to the enum type.
 */
export function isMember<E extends string>(
  value: unknown,
  members: Readonly<Record<string, E>>,
): value is E {
  return Object.values(members).some((member: E): boolean => member === value);
}

/**
 * Require a value to be one of an enum's members.
 *
 * Args:
 *   value: The value to narrow.
 *   field: The field name for the error message.
 *   members: The string enum object, passed as the enum itself.
 *
 * Returns:
 *   The member equal to ``value``.
 *
 * Raises:
 *   Error: If ``value`` is not one of the members. The message names the
 *     field, the value (or its type when it is not a string) and every
 *     member the field admits.
 */
export function requireMember<E extends string>(
  value: unknown,
  field: string,
  members: Readonly<Record<string, E>>,
): E {
  if (isMember(value, members)) {
    return value;
  }
  throw new Error(memberRefusal(value, field, members));
}

/**
 * Narrow a value to one of an enum's members without throwing: the
 * decode-result twin of :func:`requireMember`, for a boundary whose
 * failures are the caller's fault (the 400 side of the seam).
 *
 * Args:
 *   value: The value to narrow.
 *   field: The field name for the error message.
 *   members: The string enum object, passed as the enum itself.
 *
 * Returns:
 *   ``decodeOk(member)`` when ``value`` is one of the members, else a
 *   ``decodeErr`` carrying the same message :func:`requireMember` throws.
 */
export function tryMember<E extends string>(
  value: unknown,
  field: string,
  members: Readonly<Record<string, E>>,
): DecodeOk<E> | DecodeErr {
  if (isMember(value, members)) {
    return decodeOk(value);
  }
  return decodeErr(memberRefusal(value, field, members));
}

/**
 * The refusal both narrowers report, written once so they cannot drift.
 *
 * Args:
 *   value: The value that is not a member.
 *   field: The field name.
 *   members: The string enum object.
 *
 * Returns:
 *   ``<field> must be one of "a", "b", got "x"``, naming the value's type
 *   instead when it is not a string.
 */
function memberRefusal<E extends string>(
  value: unknown,
  field: string,
  members: Readonly<Record<string, E>>,
): string {
  const got = typeof value === "string" ? JSON.stringify(value) : describeType(value);
  const admitted = Object.values(members).map((member: E): string => JSON.stringify(member));
  return `${field} must be one of ${admitted.join(", ")}, got ${got}`;
}
