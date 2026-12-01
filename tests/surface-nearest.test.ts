/**
 * The body field's nearest point against a reference that never projects (board task 389b1076;
 * Codex's review, message 6296): over clusters of stones set close enough that their fields overlap,
 * so the field holds the creases where two stones' fields cross, and the hollows of each stone's ramp,
 * points over and under the field are answered by Surface.nearest and by a search of the field's own
 * heights (StoneField.body) on a grid, refined round its best. The field rises no faster than
 * BODY_FIELD_SLOPE, so a point's distance to the field point over (x, z) changes by at most FIELD_CONE
 * times how far (x, z) moves, and the true least lies within FIELD_CONE times the refined grid's
 * half-diagonal under the reference: the answer must lie between, and be refused nowhere. Its normal
 * passes through the point.
 *
 * Red at 29d04ce (repo centipede), where the field was read bilinearly and the projection was the
 * plain iteration: it refused points the steps did not settle from, and answered others farther than
 * the reference.
 */
import { describe, expect, test } from "vitest";
import { Ground } from "../src/ground.js";
import { BODY_FIELD_SLOPE, stoneShape } from "../src/stones.js";
import { Surface, newSurfaceHit } from "../src/surface.js";
import { terrainHeight } from "../src/terrain.js";
import { TreeLayout } from "../src/tree-layout.js";
import { seededRandom } from "../src/world/random.js";
import { R, plateau } from "./cast-fixtures.js";

const FIELD_CONE = Math.hypot(1, BODY_FIELD_SLOPE);
/** The search's coarse grid, and its refinement round the coarse grid's best. */
const COARSE = 0.004, FINE = 1e-4;

/** The least distance from (x, y, z) to the field over plan points within r of (x, z), on the coarse grid and then the fine one round its best. */
function searched(f: (x: number, z: number) => number, x: number, y: number, z: number, r: number): number {
  const n = Math.ceil(r / COARSE);
  let best = Infinity, bx = x, bz = z;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const px = x + i * COARSE, pz = z + j * COARSE, d = Math.hypot(px - x, f(px, pz) - y, pz - z);
    if (d < best) { best = d; bx = px; bz = pz; }
  }
  const m = Math.ceil(COARSE / FINE);
  for (let i = -m; i <= m; i++) for (let j = -m; j <= m; j++) {
    const px = bx + i * FINE, pz = bz + j * FINE;
    best = Math.min(best, Math.hypot(px - x, f(px, pz) - y, pz - z));
  }
  return best;
}

describe("the body field's nearest point", () => {
  const shape = stoneShape(plateau, R), next = seededRandom(5);
  const cases = Array.from({ length: 24 }, (_, k) => {
    // two or three stones within 0.6 of each other, on bases up to 0.1 under the soil
    const cx = (next() - 0.5) * 1000, cz = (next() - 0.5) * 1000, stones: [number, number, number][] = [];
    for (let s = 0; s < 2 + Math.floor(next() * 2); s++) {
      const x = cx + (next() - 0.5) * 0.6, z = cz + (next() - 0.5) * 0.6;
      stones.push([x, terrainHeight(x, z) - next() * 0.1, z]);
    }
    // five points over the field, 0.05 to 0.45 up, and one under it, 0.02 to 0.1 down, within 1.2
    const points = Array.from({ length: 6 }, (_, p) => [cx + (next() - 0.5) * 2.4, cz + (next() - 0.5) * 2.4, p < 5 ? 0.05 + next() * 0.4 : -0.02 - next() * 0.08] as const);
    return { k, stones, points };
  });

  test.each(cases)("$k: over and under stones whose fields overlap, as near as the search finds and no nearer than it may hide, its normal through the point", c => {
    const ground = new Ground(new TreeLayout([])), surface = new Surface(ground);
    for (const [x, y, z] of c.stones) ground.stones.add(shape, x, y, z);
    const f = (x: number, z: number): number => ground.stones.body(x, z);
    for (const [x, z, up] of c.points) {
      const y = f(x, z) + up, hit = surface.nearest(x, y, z, 1, newSurfaceHit());
      const d = Math.abs(hit.gap), reference = searched(f, x, y, z, Math.abs(up) + 0.01);
      expect(d).toBeLessThanOrEqual(reference + 1e-9);
      expect(d).toBeGreaterThanOrEqual(reference - FIELD_CONE * FINE * Math.SQRT1_2);
      // the line to the point runs along the normal there, either way
      const ux = (x - hit.x) / d, uy = (y - hit.y) / d, uz = (z - hit.z) / d;
      expect(Math.hypot(uy * hit.nz - uz * hit.ny, uz * hit.nx - ux * hit.nz, ux * hit.ny - uy * hit.nx)).toBeLessThan(1e-6);
    }
  });
});
