/**
 * The seeded generator every procedural thing in the game draws from:
 * the grass, the pickup bursts, the noise fields and the scatters.
 *
 * Seeded rather than ``Math.random`` so every browser draws the same
 * lawn and every layout can be asserted exactly, and shared by the
 * world so the server and the client would agree if a generated
 * thing ever mattered to the simulation.
 *
 * mulberry32, a 32-bit generator with a full period, rather than the
 * minstd linear congruential generator the operator's Luau scatter
 * used (``arena-game/shared/ArenaGame/Generators/MapScatter.lua``,
 * ``newPrng``): the lawn already drew from this one, and two
 * generators for one purpose would be a duplicate.
 */

/**
 * A seeded generator of numbers in ``[0, 1)``.
 *
 * Args:
 *   seed: Any 32-bit integer.
 *
 * Returns:
 *   A function returning the next number each call.
 */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * The three ways the operator's generators ask for a number.
 *
 * This is ``arena-game/shared/ArenaGame/Util/Rng.lua``'s protocol,
 * with the same three methods and the same bounds, so an algorithm
 * ported from that repository draws in the same order and the same
 * shape here as it does at home (``client/tree-gen.ts``,
 * ``client/rock-gen.ts``). It is an interface rather than three loose
 * functions because the ported code takes it as one argument, exactly
 * as the Luau does, which is what lets a generator be handed a
 * different stream per prop without threading a seed through it.
 */
export interface Rng {
  /** A number in ``[0, 1)``. */
  nextNumber(): number;

  /** A number in ``[min, max]``. */
  nextNumberRange(min: number, max: number): number;

  /** An integer in ``[min, max]``, both ends included. */
  nextInteger(min: number, max: number): number;
}

/**
 * An :interface:`Rng` over this game's own generator.
 *
 * Args:
 *   seed: Any 32-bit integer.
 *
 * Returns:
 *   A generator whose three methods draw from ONE stream, so the same
 *   seed gives the same sequence and therefore the same prop.
 */
export function rngFor(seed: number): Rng {
  const next = seededRandom(seed);
  return {
    nextNumber: (): number => next(),
    nextNumberRange: (min: number, max: number): number => min + next() * (max - min),
    // Both ends included, as the Luau's nextInteger is: a uniform over
    // the span one wider, floored, which reaches `max` only on a draw
    // inside its last whole step.
    nextInteger: (min: number, max: number): number => min + Math.floor(next() * (max - min + 1)),
  };
}

/**
 * One sample from a normal distribution, by Box-Muller.
 *
 * Ported from ``TreeGen.lua``'s ``gaussian``, which took it verbatim
 * from ``mining-game``'s ``TreeFactory``. It lives here rather than in
 * the tree because a normal sample is not a fact about trees.
 *
 * Args:
 *   rng: Where the two uniforms come from.
 *   mean: The distribution's centre.
 *   stdDev: Its standard deviation.
 *
 * Returns:
 *   The sample, unbounded; a caller wanting a range truncates it.
 */
export function gaussian(rng: Rng, mean: number, stdDev: number): number {
  // The clamp is the Luau's, and it is a correctness guarantee rather
  // than a softening: log(0) is -Infinity, this generator's range
  // includes 0, and one zero draw would put the whole tree at infinity.
  const u1 = Math.max(rng.nextNumber(), 1e-7);
  const u2 = rng.nextNumber();
  return mean + Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * stdDev;
}
