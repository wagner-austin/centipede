/**
 * The ground mesh: one continuous grid GROUND_SPAN across, re-centred under the camera's target in
 * whole chunks (world.ts). Within GROUND_FINE_REACH of its centre its rows and columns keep the
 * spacing the ground has always had, GROUND_FINE (a thirtieth of a chunk); beyond it the spacing
 * doubles, which takes the triangles submitted from 194,688 to 83,232. A chunk is a whole number of
 * either spacing, so re-centring lands every vertex on the same world lattice and only the ring
 * where the spacings meet moves. The vertex shader still lifts every vertex to terrainHeight and
 * takes terrainNormal there; only the straight lines drawn between vertices change, by under 0.04
 * units (tests/surface-geometry.test.ts).
 */
import * as THREE from "three";

/** The ground mesh's width and depth, in units. */
export const GROUND_SPAN = 260;
/** The near grid's spacing: 260 / 312, the ground's spacing before the far grid was coarsened. */
export const GROUND_FINE = 5 / 6;
/** How far from the mesh's centre, in units, the near spacing reaches. */
export const GROUND_FINE_REACH = 40;

/**
 * The grid's coordinates along one axis, centred on 0, counted in sixths of a unit so every one is
 * exact.
 *
 * Returns:
 *   number[]: ascending, from -GROUND_SPAN / 2 to GROUND_SPAN / 2.
 */
export function groundAxis(): number[] {
  const half = GROUND_SPAN / 2 * 6, reach = GROUND_FINE_REACH * 6, fine = GROUND_FINE * 6;
  const positive = [0];
  for (let q = 0; q < half;) {
    q += q < reach ? fine : 2 * fine;
    positive.push(q / 6);
  }
  return [...positive.slice(1).reverse().map(x => -x), ...positive];
}

/**
 * The ground's geometry, lying in the x-z plane facing up, every vertex white so the shader's soil
 * colour is drawn as it is.
 *
 * Returns:
 *   THREE.PlaneGeometry: the grid, its vertices at groundAxis() in x and in z.
 */
export function groundGeometry(): THREE.PlaneGeometry {
  const axis = groundAxis(), cells = axis.length - 1;
  const geometry = new THREE.PlaneGeometry(GROUND_SPAN, GROUND_SPAN, cells, cells);
  const position = geometry.getAttribute("position");
  // PlaneGeometry's rows run from +y to -y; laying them at increasing z is the rotation rotateX(-PI/2)
  // makes, with its triangles still wound to face up
  axis.forEach((z, j) => axis.forEach((x, i) => { position.setXYZ(j * axis.length + i, x, 0, z); }));
  // every normal straight up, (0, 1, 0)
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Float32Array.from({ length: position.count * 3 }, (_, q) => (q % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(position.count * 3).fill(1), 3));
  return geometry;
}
