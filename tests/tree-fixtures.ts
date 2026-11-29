/**
 * Small closed meshes, in metres, whose contact grids and distances are worked by hand: a box, a
 * wedge (a ramp rising along +x) and a ridge, each wound counter-clockwise seen from outside, as a
 * scan is. And a reference distance to a stood tree's cells, measured in plan to each cell's square.
 */
import { TreeLayout } from "../src/tree-layout.js";
import { GRID_RES, buildScan, fromScan, isMarked, type ScanModel, type TreeShape } from "../src/tree-shape.js";
import type { TrunkMesh } from "../src/tree-scan.js";
import { at, held } from "../src/util.js";

/** A closed mesh from its corners and its faces, each face a quad or triangle of corner indices counter-clockwise from outside. */
function closed(corners: readonly (readonly [number, number, number])[], faces: readonly (readonly number[])[]): TrunkMesh {
  const indices: number[] = [];
  for (const f of faces) for (let c = 1; c + 1 < f.length; c++) indices.push(at(f, 0), at(f, c), at(f, c + 1));
  return {
    positions: Float32Array.from(corners.flat()),
    normals: new Float32Array(corners.length * 3),
    uvs: new Float32Array(corners.length * 2),
    indices: Uint32Array.from(indices),
  };
}

/** The box [x0, x1] x [y0, y1] x [z0, z1]. */
export function boxMesh(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): TrunkMesh {
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]] as const;
  return closed(c, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]]);
}

/**
 * A wedge over [x0, x1] x [z0, z1]: its top rises from y 0 at x0 to `rise` at x1, its back face at x1
 * upright, its floor at y `under`.
 */
export function wedgeMesh(x0: number, x1: number, rise: number, z0: number, z1: number, under: number): TrunkMesh {
  const c = [[x0, under, z0], [x1, under, z0], [x1, under, z1], [x0, under, z1], [x0, 0, z0], [x1, rise, z0], [x1, rise, z1], [x0, 0, z1]] as const;
  return closed(c, [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]]);
}

/**
 * A ridge along x from x0 to x1: two flanks of slope `slope` meeting at its crest over z 0, the soil
 * (y 0) `half` either side of it, so the crest stands slope x half high; the flanks run on down to its
 * floor at y `under`, and its ends are upright.
 */
export function ridgeMesh(x0: number, x1: number, half: number, slope: number, under: number): TrunkMesh {
  const crest = slope * half, w = half - under / slope;
  const c = [[x0, under, -w], [x1, under, -w], [x1, under, w], [x0, under, w], [x0, crest, 0], [x1, crest, 0]] as const;
  return closed(c, [[0, 1, 2, 3], [0, 4, 5, 1], [2, 5, 4, 3], [0, 3, 4], [1, 5, 2]]);
}

/** Two meshes as one: the second's vertices after the first's, its indices moved past them. */
export function mergeMeshes(a: TrunkMesh, b: TrunkMesh): TrunkMesh {
  const join = (p: Float32Array, q: Float32Array): Float32Array => { const out = new Float32Array(p.length + q.length); out.set(p); out.set(q, p.length); return out; };
  const shift = a.positions.length / 3;
  return { positions: join(a.positions, b.positions), normals: join(a.normals, b.normals), uvs: join(a.uvs, b.uvs),
    indices: Uint32Array.from([...a.indices, ...Array.from(b.indices, i => i + shift)]) };
}

/*
 * The scans below are built when a case asks for one, inside it or its beforeEach, never as a module
 * loads: StrykerJS counts a mutant that an import reaches as static and runs every selected test file
 * against it, and with these built on import every mutant of buildScan was static (fleet job 2338336a:
 * 535 of 1076, nearly all the step's time).
 */

/** A box 10 cm square and 20 cm tall, standing 1 cm into the soil: every cell under it is wall. */
export const box = (): ScanModel => buildScan("box", boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05));

/**
 * An L in plan: the box, and an arm of the same height along +x from its side, from x 5 to 15 cm and z
 * -5 to -2 cm, so the two meet in a concave corner at (5, -2) cm.
 */
export const ell = (): ScanModel => buildScan("ell", mergeMeshes(boxMesh(-0.05, 0.05, -0.01, 0.2, -0.05, 0.05), boxMesh(0.05, 0.15, -0.01, 0.2, -0.05, -0.02)));

/** A ramp rising 2 cm over 10 cm (slope 0.2, under ROOT_SLOPE_MAX), 6 cm wide, its foot at x 2 cm. */
export const ramp = (): ScanModel => buildScan("ramp", wedgeMesh(0.02, 0.12, 0.02, -0.03, 0.03, -0.01));

/** The grid cell of scan point (u, v) in metres. */
export const cellOf = (m: ScanModel, u: number, v: number): number => Math.floor((v - m.oz) / GRID_RES) * m.n + Math.floor((u - m.ox) / GRID_RES);

/** Whether cell k of a scan's grid is a wall. */
export const isWall = (m: ScanModel, k: number): boolean => isMarked(m.wallMarks, m.n, k);
/** Whether cell k of a scan's grid is bark. */
export const isBark = (m: ScanModel, k: number): boolean => isMarked(m.barkMarks, m.n, k);

/** The distance from (px, pz) to the segment from a to b. */
function toSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax, ez = bz - az, t = Math.min(Math.max(((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez), 0), 1);
  return Math.hypot(px - (ax + t * ex), pz - (az + t * ez));
}

/** Cell q's square stood in plan: its four corners in order round it, units from the foot. */
function standSquare(s: TreeShape, q: number): [number, number][] {
  const m = s.scan, i = q % m.n, j = Math.floor(q / m.n), out = { x: 0, y: 0, z: 0 };
  return ([[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const).map(([a, b]): [number, number] => {
    fromScan(s, m.ox + a * GRID_RES, 0, m.oz + b * GRID_RES, out);
    return [out.x, out.z];
  });
}

/** The distance from (px, pz) to a convex polygon, 0 inside it (every edge's cross product of one sign). */
function toPolygon(px: number, pz: number, corners: [number, number][]): number {
  let least = Infinity, inside = 0;
  for (const [c, [ax, az]] of corners.entries()) {
    const next = (c + 1) % corners.length, [bx, bz] = held(corners[next], next, corners.length);
    least = Math.min(least, toSegment(px, pz, ax, az, bx, bz));
    inside += Math.sign((bx - ax) * (pz - az) - (bz - az) * (px - ax));
  }
  return Math.abs(inside) === corners.length ? 0 : least;
}

/**
 * The distance from (px, pz), units from a stood tree's foot, to the nearest of its grid's cells that
 * `chosen` picks, by standing every such cell's square in plan by its four corners and measuring to it:
 * a reference for nearestWall that never reads its field.
 */
export function nearestOf(s: TreeShape, px: number, pz: number, chosen: (q: number) => boolean): number {
  let least = Infinity;
  for (let q = 0; q < s.scan.n * s.scan.n; q++) if (chosen(q)) least = Math.min(least, toPolygon(px, pz, standSquare(s, q)));
  return least;
}

/** The float32 `by` steps on from x, a positive float32. */
export function f32Step(x: number, by: number): number {
  const f = Float32Array.of(x), bits = new Uint32Array(f.buffer);
  bits[0] = at(bits, 0) + by;
  return at(f, 0);
}

/**
 * A small level triangle lying exactly at the soil, far off at (-0.3, -0.3) m: beside a mesh's own
 * triangles it sets the grid's corner there, so the mesh's sides fall inside cells rather than on the
 * line where the low bark's least corner would set it.
 */
export const ANCHOR: [number, number, number][] = [[-0.3, 0, -0.3], [-0.29, 0, -0.3], [-0.3, 0, -0.29]];

/** A mesh of loose triangles, each three corners in metres, with no faces shared. */
export function triangles(...tris: readonly (readonly [number, number, number])[][]): TrunkMesh {
  return {
    positions: Float32Array.from(tris.flat(2)),
    normals: new Float32Array(tris.length * 9),
    uvs: new Float32Array(tris.length * 6),
    indices: Uint32Array.from({ length: tris.length * 3 }, (_, k) => k),
  };
}

/** A world with no trees, for steering on open terrain; made in a case, as the scans are. */
export const openTrees = (): TreeLayout => new TreeLayout([]);
