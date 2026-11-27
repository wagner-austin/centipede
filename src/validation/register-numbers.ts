/**
 * The register's number decoders: the dials ``supervision.json`` carries
 * and the worker cap ``agent_room_supervision`` stores (mig 646).
 *
 * Their own module because they decode values, not the register: the
 * supervision decoder reads every dial through them, and corvis-db reads a
 * switch's cap through :func:`requirePositiveInteger` too, so a dial and
 * the board refuse the same values with the same words. They sit with the
 * other narrowers since the register moved to ``corvis-board-registry``
 * (board task 8a782787), because the SMS wires read them too.
 */

import { requireNumber } from "./require.js";

/**
 * Require a positive whole number.
 *
 * Args:
 *   value: The raw value.
 *   field: Field label for the error message.
 *
 * Returns:
 *   The integer.
 *
 * Raises:
 *   Error: When the value is not a number, not an integer, or below one.
 *     A cap of zero would be a room that exists and can never be worked,
 *     and a threshold of zero would compact every worker on its first
 *     turn; neither is a setting, so neither decodes.
 */
export function requirePositiveInteger(value: unknown, field: string): number {
  const number = requireNumber(value, field);
  if (!Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${field} must be a positive whole number, got ${JSON.stringify(value)}`);
  }
  return number;
}

/**
 * Require a whole percent a rate can exceed (board task 9b0a0db8, A3).
 *
 * Args:
 *   value: The raw value.
 *   field: Field label for the error message.
 *
 * Returns:
 *   The percent, 1 to 99.
 *
 * Raises:
 *   Error: When :func:`requirePositiveInteger` refuses it, or at 100 or
 *     more, which no rate can exceed, so nothing it guards could ever be
 *     marked.
 */
export function requireThresholdPercent(value: unknown, field: string): number {
  const percent = requirePositiveInteger(value, field);
  if (percent >= 100) {
    throw new Error(`${field} must be below 100, which no rate can exceed, got ${String(percent)}`);
  }
  return percent;
}
