/**
 * The bounds on the floor that let the feelers skip asking it where it cannot matter
 * (docs/plans/body-antennae.md, "Cost"): heldClear's reach and height, floorNear's bound on the
 * floor about a point, the bound on the soil under a whole tube, and the rope asking the floor only
 * about ends those bounds do not hold. A skip that changes no result shows only in what is asked, so
 * the floor is a real StoneField whose calls are counted, and every bound is worked by hand from
 * tests/terrain-hand.ts.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Chain, FEELER_STEP, type Tuning } from "../src/feeler-motion.js";
import { REACH, heldClear, moveChain, type Floor } from "../src/feeler-physics.js";
import { turnClear } from "../src/feelers.js";
import { floorNear } from "../src/floor.js";
import { rockTopAt, type Obstacle } from "../src/rocks.js";
import { StoneField, stoneShape, type StoneShape } from "../src/stones.js";
import { terrainHeight } from "../src/terrain.js";
import { seededRandom } from "../src/world/random.js";
import { SOIL_BEND, SOIL_SLOPE } from "./terrain-hand.js";

/** Count surface queries only; this does not measure certificate work or prove an early-out. */
function counted(ground: StoneField): { readonly ground: StoneField; readonly asked: () => number } {
  let n = 0;
  const surface = ground.surface.bind(ground);
  ground.surface = (x: number, z: number): number => { n++; return surface(x, z); };
  return { ground, asked: () => n };
}

/** A stone shaped as a square plateau of half-width side, its flat top `top` over its base: two triangles. */
function plateau(side: number, top: number): StoneShape {
  const corners = new Float32Array([-side, top, -side, side, top, -side, side, top, side, -side, top, -side, side, top, side, -side, top, side]);
  return stoneShape(corners, side * Math.SQRT2);
}

describe("heldClear", () => {
  test("holds an end exactly REACH from where the bound was taken, along either axis, and no further", () => {
    // REACH is 1/16, a power of two, so its square is exact and an end exactly that far out is within it
    const above = 0.5;
    expect(heldClear(1, 2, above, new THREE.Vector3(1 + REACH, above, 2))).toBe(true);
    expect(heldClear(1, 2, above, new THREE.Vector3(1, above, 2 - REACH))).toBe(true);
    expect(heldClear(1, 2, above, new THREE.Vector3(1 + REACH + 2 ** -30, above, 2))).toBe(false);
    expect(heldClear(1, 2, above, new THREE.Vector3(1, above, 2 + REACH + 2 ** -30))).toBe(false);
    // 0.8 REACH out along both axes is 1.13 REACH away: neither axis alone decides it
    expect(heldClear(1, 2, above, new THREE.Vector3(1 + 0.8 * REACH, above, 2 + 0.8 * REACH))).toBe(false);
  });

  test("holds no end further than the plan's 1/16 from where the bound was taken", () => {
    // docs/plans/body-antennae.md, "Cost": an end within REACH (1/16) of where the step carried it
    expect(heldClear(1, 2, 0.5, new THREE.Vector3(1 + 1 / 16, 0.5, 2))).toBe(true);
    expect(heldClear(1, 2, 0.5, new THREE.Vector3(1 + 1 / 16 + 2 ** -30, 0.5, 2))).toBe(false);
    expect(heldClear(1, 2, 0.5, new THREE.Vector3(1, 0.5, 2 + 0.5))).toBe(false);
  });

  test("holds an end exactly as high as the bound plus its gap, and not one any lower", () => {
    expect(heldClear(0, 0, 0.25, new THREE.Vector3(0, 0.25, 0))).toBe(true);
    expect(heldClear(0, 0, 0.25, new THREE.Vector3(0, 0.25 - 2 ** -40, 0))).toBe(false);
  });
});

describe("floorNear", () => {
  test("over bare soil is the soil there risen by its steepest slope over r, and the plan's 1e-9 for rounding", () => {
    for (const [x, z, r] of [[0, 0, 0.1], [13.7, -42.1, REACH], [-301.2, 77.7, 0.5]] as const) {
      expect(floorNear(new StoneField(), [], x, z, r)).toBeCloseTo(terrainHeight(x, z) + SOIL_SLOPE * r + 1e-9, 12);
    }
  });

  test("is raised to the top of a rock whose footprint comes within r, and not by one just further", () => {
    const soil = terrainHeight(5, 5) + SOIL_SLOPE * 0.1 + 1e-9;
    const rock = (x: number): Obstacle => ({ kind: "rock", x, z: 5, y: 0.2, r: 0.3, env: new Float32Array([0.9, 0.5, 0.1]) });
    // footprint edge 0.09 away: its middle ring's top, 0.2 + 0.9, counts; edge 0.11 away does not
    expect(floorNear(new StoneField(), [rock(5.39)], 5, 5, 0.1)).toBeCloseTo(Math.max(soil, 1.1), 6);
    expect(floorNear(new StoneField(), [rock(5.41)], 5, 5, 0.1)).toBeCloseTo(soil, 12);
  });

  test("is not raised by a rock whose footprint only touches the edge of r, as its top is open there", () => {
    // a rock 1/4 across its footprint's radius, centred 0.375 off: exactly 1/4 + 1/8 away, so it meets
    // the disc of r = 1/8 at one point, where rockTopAt, the footprint open at its edge, finds nothing
    const rock: Obstacle = { kind: "rock", x: 5.375, z: 5, y: 0.2, r: 0.25, env: new Float32Array([0.9, 0.5]) };
    expect(rockTopAt(rock, 5.125, 5)).toBe(-Infinity);
    expect(floorNear(new StoneField(), [rock], 5, 5, 0.125)).toBeCloseTo(terrainHeight(5, 5) + SOIL_SLOPE * 0.125 + 1e-9, 12);
  });

  test("is raised to the peak of a stone whose top reaches within r", () => {
    // A square plateau 0.2 in half-width, 0.55 above its legal soil base, 0.25 off:
    // its peak counts within r = 0.1. The former raised base is now part of the mesh height.
    const top = 0.15 + 0.4, field = new StoneField(), base = terrainHeight(0.25, 0);
    field.add(plateau(0.2, top), 0.25, base, 0);
    expect(floorNear(field, [], 0, 0, 0.1)).toBeCloseTo(base + top, 5);
  });

  test("is never under the floor anywhere within r of where it is taken, over generated points about stones and rocks", () => {
    const rng = seededRandom(9), field = new StoneField();
    for (let i = 0; i < 12; i++) { const x = rng() * 4, z = rng() * 4; field.add(plateau(0.2, 0.15), x, terrainHeight(x, z) - 0.05, z); }
    const rocks: Obstacle[] = Array.from({ length: 4 }, () => {
      const x = rng() * 4, z = rng() * 4;
      return { kind: "rock", x, z, y: terrainHeight(x, z), r: 0.1 + rng() * 0.3, env: new Float32Array([0.4, 0.3, 0.2, 0.1]) };
    });
    const floor = (x: number, z: number): number => Math.max(field.surface(x, z), ...rocks.map(r => rockTopAt(r, x, z)));
    let raised = 0;
    for (let n = 0; n < 4000; n++) {
      const x = rng() * 4, z = rng() * 4, r = 0.02 + rng() * 0.2, bound = floorNear(field, rocks, x, z, r);
      // asked anywhere within r, the floor is no higher
      const far = r * Math.sqrt(rng()), round = rng() * 2 * Math.PI;
      expect(floor(x + far * Math.cos(round), z + far * Math.sin(round))).toBeLessThanOrEqual(bound);
      if (bound > terrainHeight(x, z) + SOIL_SLOPE * r + 1e-6) raised++;
    }
    // not vacuous: stones and rocks raised it often
    expect(raised).toBeGreaterThan(400);
  });
});

describe("an article over bare soil", () => {
  // level along x from (40, y, -9), 0.5 long, its gap 0.02: the soil under it bends at most SOIL_BEND,
  // so between its ends it sags at most SOIL_BEND 0.5^2 / 8 under the lower of them
  const x = 40, z = -9, len = 0.5, gap = 0.02, d = new THREE.Vector3(1, 0, 0);
  const lowest = Math.max(terrainHeight(x, z), terrainHeight(x + len, z)) + gap + (SOIL_BEND * len * len) / 8;

  test("standing clear by the soil's bend and a hair more, is judged clear without sampling the ground", () => {
    const { ground, asked } = counted(new StoneField());
    expect(turnClear(ground, [], new THREE.Vector3(x, lowest + 1e-7, z), d.clone(), len, gap)).toBe(false);
    expect(asked()).toBe(0);
  });

  test("a hair less remains clear within the surface-query ceiling and rejects a buried base", () => {
    const { ground, asked } = counted(new StoneField());
    expect(turnClear(ground, [], new THREE.Vector3(x, lowest - 1e-7, z), d.clone(), len, gap)).toBe(false);
    expect(asked()).toBeLessThanOrEqual(13);
    // Half the required gap above the analytic soil cannot clear at the base, under any turn.
    const buried = new THREE.Vector3(x, terrainHeight(x, z) + gap / 2, z);
    expect(ground.clears(buried, d, len, gap)).toBe(false);
    expect(() => turnClear(ground, [], buried, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
  });
});

describe("a tilted article over bare soil", () => {
  // from (40, y, -9) along (0.48, 0.6, 0.64), 0.5 long, gap 0.02: it crosses the ground at 0.8 of its
  // length, so the soil under it bends at most SOIL_BEND 0.64 over its length's square, and it sags
  // at most an eighth of that times 0.5^2 under its base, the lower of its ends
  const x = 40, z = -9, len = 0.5, gap = 0.02, d = new THREE.Vector3(0.48, 0.6, 0.64);
  const lowest = terrainHeight(x, z) + gap + (SOIL_BEND * 0.64 * len * len) / 8;

  test("standing clear by its own sag and a hair more, is judged clear without sampling the ground", () => {
    const { ground, asked } = counted(new StoneField());
    expect(turnClear(ground, [], new THREE.Vector3(x, lowest + 1e-7, z), d.clone(), len, gap)).toBe(false);
    expect(asked()).toBe(0);
  });

  test("a hair less remains clear within the surface-query ceiling and rejects a buried tilted base", () => {
    const { ground, asked } = counted(new StoneField());
    expect(turnClear(ground, [], new THREE.Vector3(x, lowest - 1e-7, z), d.clone(), len, gap)).toBe(false);
    expect(asked()).toBeLessThanOrEqual(13);
    const buried = new THREE.Vector3(x, terrainHeight(x, z) + gap / 2, z);
    expect(ground.clears(buried, d, len, gap)).toBe(false);
    expect(() => turnClear(ground, [], buried, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
  });
});

test("an article standing exactly its gap and the plan's 1e-9 over the soil's bound is judged clear without sampling", () => {
  // level along x from (40, 0.5, -9), 0.5 long: the gap is stepped by ulps until its sum with 1e-9 is
  // exactly the clearance of its lower end less its sag, the bound's "at least" boundary
  const x = 40, z = -9, len = 0.5, y = 0.5, d = new THREE.Vector3(1, 0, 0);
  const room = Math.min(y - terrainHeight(x, z), y - terrainHeight(x + len, z)) - (SOIL_BEND * len * len) / 8;
  let gap = room - 1e-9;
  for (let i = 0; i < 64 && gap + 1e-9 !== room; i++) gap = gap + 1e-9 < room ? gap + Number.EPSILON * gap : gap - Number.EPSILON * gap;
  expect(gap + 1e-9).toBe(room);
  const at = counted(new StoneField());
  expect(turnClear(at.ground, [], new THREE.Vector3(x, y, z), d.clone(), len, gap)).toBe(false);
  expect(at.asked()).toBe(0);
  // Crossing this sufficient bound alone does not make the article intersect the soil.
  const past = counted(new StoneField());
  expect(turnClear(past.ground, [], new THREE.Vector3(x, y, z), d.clone(), len, gap + 1e-12)).toBe(false);
  expect(past.asked()).toBeLessThanOrEqual(13);
  const buried = new THREE.Vector3(x, terrainHeight(x, z) + gap / 2, z);
  expect(past.ground.clears(buried, d, len, gap)).toBe(false);
  expect(() => turnClear(past.ground, [], buried, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
});

describe("an article over a stone", () => {
  // A plateau 0.2 in half-width, based on soil 0.25 along x from the article's origin.
  // Move the former 0.4 base offset into its local top. Float32 corners round that top first;
  // stoneShape keeps their raster peak, then StoneField.add rounds the peak plus the soil base.
  const top = 0.125 + 0.4, base = terrainHeight(0.25, 0), peak = Math.fround(Math.fround(top) + base), len = 0.5, gap = 0.02;
  const field = (): ReturnType<typeof counted> => {
    const stones = new StoneField();
    stones.add(plateau(0.2, top), 0.25, base, 0);
    return counted(stones);
  };

  test("standing exactly its gap and the plan's 1e-9 over the stone's peak, is judged clear without sampling", () => {
    const { ground, asked } = field();
    expect(turnClear(ground, [], new THREE.Vector3(0, peak + gap + 1e-9, 0), new THREE.Vector3(1, 0, 0), len, gap)).toBe(false);
    expect(asked()).toBe(0);
  });

  test("standing less than the 1e-9 over its gap above the peak stays clear but a buried base is rejected", () => {
    const { ground, asked } = field();
    expect(turnClear(ground, [], new THREE.Vector3(0, peak + gap + 5e-10, 0), new THREE.Vector3(1, 0, 0), len, gap)).toBe(false);
    expect(asked()).toBeLessThanOrEqual(13);
    // The plateau centre is at its hand-derived, Float32-rounded peak, independent of the query.
    const buried = new THREE.Vector3(0.25, peak + gap / 2, 0), d = new THREE.Vector3(1, 0, 0);
    expect(ground.clears(buried, d, len, gap)).toBe(false);
    expect(() => turnClear(ground, [], buried, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
  });

  test("rising from a base under that bound stays clear but cannot escape a buried base", () => {
    const { ground, asked } = field();
    expect(turnClear(ground, [], new THREE.Vector3(0, peak + gap + 5e-10, 0), new THREE.Vector3(0.8, 0.6, 0), len, gap)).toBe(false);
    expect(asked()).toBeLessThanOrEqual(13);
    const buried = new THREE.Vector3(0.25, peak + gap / 2, 0), d = new THREE.Vector3(0.8, 0.6, 0);
    expect(ground.clears(buried, d, len, gap)).toBe(false);
    expect(() => turnClear(ground, [], buried, d.clone(), len, gap)).toThrow("FEELER_BASE_NOT_CLEAR");
  });
});

describe("a bone chain's step", () => {
  const tuning: Tuning = { rates: [], offsets: [], omegaBase: 60, omegaTip: 30, damping: 0.18, gravity: 9.8, air: 3, friction: 6, carry: 0.5 };

  /** Step a chain of 8 articles, 0.1 long, along +z from a socket h over level floor 0, counting what is asked. */
  function stepped(h: number): { readonly floors: number; readonly nears: number; readonly contacts: number; readonly minimumGap: number } {
    const chain = new Chain(8, tuning, []);
    for (const t of chain.targets) t.set(0, -0.3, 1).normalize();
    chain.settle();
    let floors = 0, nears = 0, contacts = 0, minimumGap = Infinity;
    const floor: Floor = () => { floors++; return 0; };
    for (let s = 0; s < 30; s++) {
      moveChain(chain, new THREE.Vector3(0, h, 0), new THREE.Quaternion(), FEELER_STEP, () => 0.1, () => 0.01, floor,
        () => { nears++; return 0; }, [], () => false, () => false);
      const end = new THREE.Vector3(0, h, 0);
      chain.dirs.forEach((dir, k) => {
        end.addScaledVector(dir, 0.1);
        minimumGap = Math.min(minimumGap, end.y - 0.01);
        if (chain.touching[k]) contacts++;
      });
    }
    return { floors, nears, contacts, minimumGap };
  }

  test("well up in the air, bounds the floor once about each end a step and asks the floor nothing", () => {
    // 8 ends, 30 steps; every end hangs far above its bound, so nothing rests it
    const { minimumGap, ...counts } = stepped(5);
    expect(counts).toStrictEqual({ floors: 0, nears: 240, contacts: 0 });
    expect(minimumGap).toBeGreaterThan(4);
  });

  test("lying on the floor, asks it about the ends that rest on it", () => {
    // socketed 0.05 up and aimed 0.29 rad down, its outer ends stand under the floor from the first
    // step and are rested once per step in the single root-to-tip pass
    const { floors, nears, contacts, minimumGap } = stepped(0.05);
    expect(nears).toBe(240);
    expect(floors).toBeGreaterThanOrEqual(30);
    expect(contacts).toBeGreaterThan(0);
    expect(minimumGap).toBeGreaterThanOrEqual(-1e-12);
  });
});
