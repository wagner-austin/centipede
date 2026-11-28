/**
 * Finding the double at which a measured quantity sits exactly on a limit, for tests that hold a rule
 * to its stated boundary: a limit a quantity may reach but not pass is tested at the quantity equal
 * to it, which only some doubles give.
 */

const _f = new Float64Array(1), _b = new BigInt64Array(_f.buffer);

/**
 * The double next to x, above it when up and below it otherwise.
 *
 * Args:
 *   x (number): a nonzero finite double.
 *   up (boolean): toward +infinity, or toward -infinity.
 *
 * Returns:
 *   number: the neighbouring double.
 */
export function adjacent(x: number, up: boolean): number {
  _f[0] = x;
  const bits = _b[0];
  if (bits === undefined || x === 0 || !Number.isFinite(x)) throw new Error(`ADJACENT_UNDEFINED: ${x}`);
  // a double's bits order its magnitude, so a positive one grows with them and a negative one shrinks
  _b[0] = bits + (up === x > 0 ? 1n : -1n);
  const out = _f[0];
  if (out === undefined) throw new Error("ADJACENT_UNDEFINED");
  return out;
}

/**
 * The double c from lo toward hi at which g(c) equals want exactly, g crossing want once between
 * them: bisected down to neighbouring doubles, then the 40 doubles each side of the crossing tried.
 *
 * Args:
 *   g ((c: number) => number): the quantity at c.
 *   lo (number): one end, where g is on one side of want.
 *   hi (number): the other end, where g is on the other.
 *   want (number): the limit.
 *
 * Returns:
 *   number: c with g(c) === want.
 *
 * Raises:
 *   Error: NOT_BRACKETED when g(lo) and g(hi) lie on the same side of want, and NO_EXACT_DOUBLE when
 *     no double near the crossing gives want itself.
 */
export function exactly(g: (c: number) => number, lo: number, hi: number, want: number): number {
  const c = crossing(g, lo, hi, want);
  if (c === undefined) throw new Error(`NO_EXACT_DOUBLE: none between ${lo} and ${hi} gives ${want}`);
  return c;
}

/**
 * As exactly, but undefined when no double near the crossing gives want itself, for a search that
 * then tries a neighbouring line.
 *
 * Args:
 *   g ((c: number) => number): the quantity at c.
 *   lo (number): one end, where g is on one side of want.
 *   hi (number): the other end, where g is on the other.
 *   want (number): the limit.
 *
 * Returns:
 *   number | undefined: c with g(c) === want, or undefined.
 *
 * Raises:
 *   Error: NOT_BRACKETED when g(lo) and g(hi) lie on the same side of want.
 */
export function crossing(g: (c: number) => number, lo: number, hi: number, want: number): number | undefined {
  const below = g(lo) < want;
  if (below === g(hi) < want) throw new Error(`NOT_BRACKETED: g(${lo}) = ${g(lo)} and g(${hi}) = ${g(hi)} against ${want}`);
  let a = lo, b = hi;
  for (;;) {
    const mid = a + (b - a) / 2;
    if (mid === a || mid === b) break;
    if ((g(mid) < want) === below) a = mid;
    else b = mid;
  }
  const up = b > a;
  let c = a;
  for (let k = 0; k < 40; k++) c = adjacent(c, !up);
  for (let k = 0; k < 81; k++) {
    if (g(c) === want) return c;
    c = adjacent(c, up);
  }
  return undefined;
}
