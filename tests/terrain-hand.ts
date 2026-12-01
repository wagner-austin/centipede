/**
 * terrain.ts's soil worked by hand, for tests to hold the code to: its wavenumbers, its slope
 * differentiated term by term, and the bounds on its slope and bend each term gives.
 */

/** terrain.ts's wavenumbers: k(cycles) is 2 pi cycles over its 2000 units. */
export const k = (cycles: number): number => (2 * Math.PI * cycles) / 2000;

/** The soil's slope along x and z: terrainHeight's three terms, each differentiated by hand. */
export const slope = (x: number, z: number): [number, number] => [
  0.16 * k(73) * Math.cos(k(73) * x + 0.6) * Math.cos(k(60) * z - 0.3)
    + 0.07 * k(194) * Math.cos(k(194) * x + k(137) * z + 1.7)
    + 0.025 * k(414) * Math.cos(k(414) * x - k(350) * z),
  -0.16 * k(60) * Math.sin(k(73) * x + 0.6) * Math.sin(k(60) * z - 0.3)
    + 0.07 * k(137) * Math.cos(k(194) * x + k(137) * z + 1.7)
    - 0.025 * k(350) * Math.cos(k(414) * x - k(350) * z),
];

/**
 * The lowest the soil can be: terrain.ts's three terms are 0.16, 0.07 and 0.025 times a sine (or a
 * product of a sine and a cosine), so never under -(0.16 + 0.07 + 0.025), -0.255. The drawn ground,
 * each vertex lifted to the soil and flat between them, is never under its lowest vertex.
 */
export const SOIL_LOW = -(0.16 + 0.07 + 0.025);

/**
 * The soil's steepest slope: terrain.ts's three terms, each at most its amplitude times its
 * wavevector's length steep, (73, 60), (194, 137) and (414, 350) cycles: 0.16 * 0.296859 + 0.07 *
 * 0.746120 + 0.025 * 1.703125, which is 0.142304.
 */
export const SOIL_SLOPE = 0.16 * Math.hypot(k(73), k(60)) + 0.07 * Math.hypot(k(194), k(137)) + 0.025 * Math.hypot(k(414), k(350));

/**
 * The soil's sharpest bend: each term's second derivative along a line at most its amplitude times
 * its wavevector's length squared: 0.16 * 0.088125 + 0.07 * 0.556695 + 0.025 * 2.900635, which is
 * 0.1255846.
 */
export const SOIL_BEND = 0.16 * (k(73) ** 2 + k(60) ** 2) + 0.07 * (k(194) ** 2 + k(137) ** 2) + 0.025 * (k(414) ** 2 + k(350) ** 2);
