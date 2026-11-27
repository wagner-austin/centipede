/**
 * The one hash the world uses to turn a name into a place.
 *
 * A spawn is placed by hashing the player's id and a crystal by
 * hashing its tick, and both for the same reason: the position must
 * depend on nothing but the thing being placed. An index into whoever
 * is connected would make a spawn depend on WHO ELSE is present, and
 * ``Math.random`` would make the simulation untestable and two
 * servers disagree. A hash of the name alone is stable across
 * reconnects, across restarts and across machines.
 *
 * FNV-1a ALONE IS NOT ENOUGH FOR A PLACE. Its last step is one
 * multiply, so two names that differ only in their last character
 * differ by a small multiple of the prime, and their high bits, which
 * is what a fraction of a turn reads, barely move: measured, ``id-1``
 * and ``id-3`` spawned 0.3 m apart on a 38 m ring, and every test
 * rig's players stood on one spot. The fraction therefore runs the
 * hash through a final avalanche (MurmurHash3's finaliser), after
 * which one changed bit anywhere moves every bit of the result.
 */

/**
 * A stable 32-bit FNV-1a hash of a string.
 *
 * Args:
 *   text: The text to hash, by UTF-16 code unit.
 *
 * Returns:
 *   An unsigned 32-bit integer.
 */
export function fnv1a32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * MurmurHash3's 32-bit finaliser: an avalanche, so every input bit
 * reaches every output bit.
 *
 * Args:
 *   hash: An unsigned 32-bit integer.
 *
 * Returns:
 *   An unsigned 32-bit integer.
 */
export function avalanche32(hash: number): number {
  let mixed = hash >>> 0;
  mixed ^= mixed >>> 16;
  mixed = Math.imul(mixed, 0x85ebca6b) >>> 0;
  mixed ^= mixed >>> 13;
  mixed = Math.imul(mixed, 0xc2b2ae35) >>> 0;
  mixed ^= mixed >>> 16;
  return mixed >>> 0;
}

/**
 * A text as a fraction, for turning into an angle or a distance:
 * its hash, avalanched, scaled into ``[0, 1)``.
 *
 * Args:
 *   text: The text to hash.
 *
 * Returns:
 *   A number in ``[0, 1)``.
 */
export function hashFraction(text: string): number {
  return avalanche32(fnv1a32(text)) / 0x100000000;
}
