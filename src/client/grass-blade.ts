import { BufferGeometry, Float32BufferAttribute } from "three";

/**
 * One blade, one metre tall and one metre wide at the root: the
 * instance matrix scales it to the blade's real size. It tapers to a
 * point and curves forward along +Z with height.
 *
 * Returns:
 *   The blade geometry.
 */
export function bladeGeometry(): BufferGeometry {
  // [half-width, height] per row, root to tip.
  const rows: readonly (readonly [number, number])[] = [[0.5, 0], [0.4, 0.4], [0.25, 0.75], [0, 1]];
  const positions: number[] = [];
  for (const [halfWidth, height] of rows) {
    const lean = 0.18 * height * height;
    if (halfWidth === 0) {
      positions.push(0, height, lean);
    } else {
      positions.push(-halfWidth, height, lean, halfWidth, height, lean);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  return geometry;
}
