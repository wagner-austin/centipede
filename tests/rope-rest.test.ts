/**
 * Where rest puts an end beside or on any rock, held to the plan's "Contact" (docs/plans/body-antennae.md):
 * an end deeper than LIFT_MAX under the rock's top where it stands goes straight out from the rock's
 * centre to the inner edge of the first ring, from the middle out, whose top lies within LIFT_MAX of it,
 * gap beyond, or to the footprint's edge where none does; then onto what it stands over there. The
 * reference here finds each ring's top by asking rockTopAt at the ring's middle, by distance, rather
 * than indexing the envelope, and lays the end out along the unit vector from the centre.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LIFT_MAX, rest, type Floor } from "../src/feeler-physics.js";
import { rockTopAt, type Obstacle } from "../src/rocks.js";
import { seededRandom } from "../src/world/random.js";

/** The plan's rest of p, gap clear, beside one rock on ground at height `ground`; whether it moved. */
function planRest(p: THREE.Vector3, gap: number, rock: Obstacle, ground: number): boolean {
  let moved = false;
  if (rockTopAt(rock, p.x, p.z) + gap - p.y > LIFT_MAX) {
    const n = rock.env.length, h = p.y - gap;
    let side = rock.r;
    for (let k = 0; k < n; k++) {
      // the ring's top, read where the ring is
      if (rockTopAt(rock, rock.x + ((k + 0.5) / n) * rock.r, rock.z) - h <= LIFT_MAX) { side = (k / n) * rock.r; break; }
    }
    const out = new THREE.Vector3(p.x - rock.x, 0, p.z - rock.z);
    if (out.lengthSq() === 0) out.set(1, 0, 0);
    out.normalize().multiplyScalar(side + gap);
    p.set(rock.x + out.x, p.y, rock.z + out.z);
    moved = true;
  }
  const under = Math.max(ground, rockTopAt(rock, p.x, p.z)) + gap;
  if (p.y < under) { p.y = under; moved = true; }
  return moved;
}

describe("an end beside or on any rock", () => {
  test("is put where the plan puts it, wherever the rock stands, however large and however stepped", () => {
    const rng = seededRandom(57);
    let pushed = 0, lifted = 0, left = 0;
    for (let i = 0; i < 4000; i++) {
      const rings = 1 + Math.floor(rng() * 8), env = new Float32Array(rings);
      let top = 0.1 + 0.5 * rng();
      for (let k = 0; k < rings; k++) { env[k] = top; top -= 0.12 * rng(); }
      const rock: Obstacle = { kind: "rock", x: 8 * rng() - 4, z: 8 * rng() - 4, y: 0.2 * rng() - 0.1, r: 0.2 + 2 * rng(), env };
      const ground = 0.1 * rng() - 0.05, gap = 0.03 * rng();
      const floor: Floor = (x, z) => Math.max(ground, rockTopAt(rock, x, z));
      const p = new THREE.Vector3(rock.x + (2 * rng() - 1) * 1.3 * rock.r, rock.y + 0.8 * rng() - 0.1, rock.z + (2 * rng() - 1) * 1.3 * rock.r);
      const want = p.clone(), was = p.clone();
      const wantMoved = planRest(want, gap, rock, ground);
      expect(rest(p, gap, floor, [rock])).toBe(wantMoved);
      expect(p.x).toBeCloseTo(want.x, 12);
      expect(p.y).toBe(want.y);
      expect(p.z).toBeCloseTo(want.z, 12);
      if (Math.hypot(was.x - p.x, was.z - p.z) > 0) pushed++;
      else if (wantMoved) lifted++;
      else left++;
    }
    // every outcome is common, so none is given everywhere
    expect(Math.min(pushed, lifted, left)).toBeGreaterThan(400);
  });

  test("stops against a step at a lower ring whose top lies exactly LIFT_MAX over it, and goes out past one a hair further", () => {
    // a stepped rock of radius 2 at (1.5, -2.5): its middle half 1/8 high, its outer half 1/16. An end
    // at 0.0303125, gap 2^-7 clear, has the low top exactly LIFT_MAX over it: 1/16 - (0.0303125 - 2^-7)
    // is 0.0625 - 0.0225, which is the double 0.04, exactly (Sterbenz).
    const rock: Obstacle = { kind: "rock", x: 1.5, z: -2.5, y: 0, r: 2, env: Float32Array.from([0.125, 0.125, 0.0625, 0.0625]) };
    const floor: Floor = (x, z) => Math.max(0, rockTopAt(rock, x, z));
    const gap = 2 ** -7, y = 0.0303125;
    expect(0.0625 - (y - gap)).toBe(LIFT_MAX);
    // in the middle ring, 0.3 out along -z from the centre
    const at = new THREE.Vector3(1.5, y, -2.8);
    expect(rest(at, gap, floor, [rock])).toBe(true);
    // out to the low ring's inner edge, half the radius, gap beyond, and onto its top
    expect(at.x).toBe(1.5);
    expect(at.z).toBeCloseTo(-2.5 - (1 + gap), 12);
    expect(at.y).toBe(0.0625 + gap);
    // a hair lower, no ring's top lies within LIFT_MAX of it: out past the footprint, onto the ground
    const lower = new THREE.Vector3(1.5, y - 2 ** -58, -2.8);
    expect(rest(lower, gap, floor, [rock])).toBe(true);
    expect(lower.z).toBeCloseTo(-2.5 - (2 + gap), 12);
    // where it stands well above the ground's gap, so it is not lifted
    expect(lower.y).toBe(y - 2 ** -58);
  });
});
