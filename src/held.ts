/**
 * Checked element access shared by pure geometry/scan code (including the Web Worker bundle, which
 * must stay free of Three.js).
 */

/**
 * The element a caller read at index i of a list of n, checked. Array access stays at the caller,
 * where the engine sees the array kind at that site; this function owns the undefined-element check.
 *
 * Args:
 *   v (T | undefined): list[i], as the caller read it.
 *   i (number): the index read.
 *   n (number): the list's length.
 *
 * Returns:
 *   T: the element.
 *
 * Raises:
 *   RangeError: INDEX_OUT_OF_RANGE when i names no element, so the read gave undefined.
 */
export function held<T>(v: T | undefined, i: number, n: number): T {
  if (v === undefined) throw new RangeError(`INDEX_OUT_OF_RANGE: index ${i} of a list of ${n}`);
  return v;
}
