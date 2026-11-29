/**
 * A seedling read back from the blocks slime's tree generator grew it as. The example is a hand-built
 * tree whose stem, twigs and leaves are worked out by hand; the property grows fifty real seedlings and
 * holds every twig to what tree-gen.ts's addBranches says a branch is (its k-th block k blocks out from
 * its trunk row along one axis, rising a row every second block), so a twig split in two or two run
 * together shows as a block at the wrong distance.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { readSeedling, seedlingLeaves, SEEDLING, SEEDLING_LOOK, type PlacedLeaf } from "../src/flora.js";
import { BlockMaterial, rgbOfHex, type Block, type Rgb } from "../src/world/prop-blocks.js";
import { rngFor } from "../src/world/random.js";
import { held } from "../src/util.js";
import { generateTree } from "../src/world/tree-gen.js";

const WOOD: Rgb = { r: 107, g: 74, b: 46 };
const LEAF: Rgb = { r: 95, g: 143, b: 52 };
const ACCENT: Rgb = { r: 141, g: 176, b: 74 };

/** A block of a hand-built tree: a collidable trunk core, a branch's wood, a leaf (its colour given), or a stone. */
function block(kind: "core" | "branch" | "leaf" | "stone", x: number, y: number, z: number, side: number, colour: Rgb = WOOD): Block {
  const wood = kind === "core" || kind === "branch";
  return {
    position: { x, y, z },
    size: { x: side, y: 1, z: side },
    colour,
    material: wood ? BlockMaterial.Wood : kind === "stone" ? BlockMaterial.Slate : BlockMaterial.SmoothPlastic,
    transparency: 0,
    collidable: kind === "core",
    castShadow: true,
  };
}

const xyz = (v: { x: number; y: number; z: number }): [number, number, number] => [v.x, v.y, v.z];

/**
 * A hand-built three-row tree. Blocks one unit on a side, trunk rows centred at 0.5, 1.5 and 2.5. A branch
 * off the middle row runs out along +x: one out, two out on the same row, then up a row. A branch off the
 * top row runs one block out along -z. A slate block is neither wood nor leaf and is read as nothing. Only
 * a leaf in the accent's every channel is an accent: the three after it share one or two channels with it.
 */
const HAND_BUILT: readonly Block[] = [
  block("core", 0, 0.5, 0, 0.6), block("core", 0, 1.5, 0, 0.6), block("core", 0, 2.5, 0, 0.6),
  block("branch", 1, 1.5, 0, 0.4), block("branch", 2, 1.5, 0, 0.4), block("branch", 3, 2.5, 0, 0.4),
  block("branch", 0, 2.5, -1, 0.3),
  block("leaf", 0.5, 3.2, 0.5, 0.8, LEAF), block("leaf", -0.5, 3.4, 0, 0.7, ACCENT),
  block("leaf", 0, 3.5, 0, 0.6, { ...LEAF, r: ACCENT.r }), block("leaf", 0, 3.6, 0, 0.6, { ...LEAF, b: ACCENT.b }),
  block("leaf", 0, 3.7, 0, 0.6, { ...ACCENT, b: LEAF.b }),
  block("stone", 5, 0, 5, 1),
];

describe("readSeedling", () => {
  test("a hand-built three-row trunk with two branches and five leaves reads back as worked by hand", () => {
    const s = readSeedling(HAND_BUILT, 1, ACCENT);
    // the stem runs from the foot block's bottom through each row's centre to the top block's top
    expect(s.stem.map(xyz)).toStrictEqual([[0, 0, 0], [0, 0.5, 0], [0, 1.5, 0], [0, 2.5, 0], [0, 3, 0]]);
    expect(xyz(s.top)).toStrictEqual([0, 3, 0]);
    expect(s.thickness).toBe(0.6);
    expect(s.twigs.map(t => t.map(xyz))).toStrictEqual([
      [[0, 1.5, 0], [1, 1.5, 0], [2, 1.5, 0], [3, 2.5, 0]],
      [[0, 2.5, 0], [0, 2.5, -1]],
    ]);
    expect(s.leaves.map(L => ({ at: xyz(L.at), size: L.size, accent: L.accent }))).toStrictEqual([
      { at: [0.5, 3.2, 0.5], size: 0.8, accent: false },
      { at: [-0.5, 3.4, 0], size: 0.7, accent: true },
      { at: [0, 3.5, 0], size: 0.6, accent: false },
      { at: [0, 3.6, 0], size: 0.6, accent: false },
      { at: [0, 3.7, 0], size: 0.6, accent: false },
    ]);
  });

  test("blocks holding no trunk row are refused by name", () => {
    expect(() => readSeedling([], 1, ACCENT)).toThrow("SEEDLING_NO_TRUNK");
    expect(() => readSeedling([block("leaf", 0, 3, 0, 1), block("branch", 1, 1.5, 0, 0.4)], 1, ACCENT)).toThrow("SEEDLING_NO_TRUNK");
  });

  test("a branch block coming before any branch has started is out of range, which tree-gen never lists", () => {
    // two out from the core: not a branch's first block, and no twig is open to continue
    expect(() => readSeedling([block("core", 0, 0.5, 0, 0.6), block("branch", 2, 0.5, 0, 0.4)], 1, ACCENT)).toThrow("INDEX_OUT_OF_RANGE");
  });

  test("every twig of fifty grown seedlings is one whole branch, and every block is read exactly once", () => {
    const blockM = 0.17, accent = rgbOfHex(SEEDLING_LOOK.leavesAccent);
    let twigs = 0, accents = 0, plain = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const tree = generateTree(rngFor(seed), { x: 0, y: 0, z: 0 }, { blockSizeM: blockM, scale: 1, look: SEEDLING_LOOK, shape: SEEDLING });
      const s = readSeedling(tree.blocks, blockM, accent);
      const cores = tree.blocks.filter(b => b.material === BlockMaterial.Wood && b.collidable);
      const branchWood = tree.blocks.filter(b => b.material === BlockMaterial.Wood && !b.collidable);
      expect(s.stem).toHaveLength(cores.length + 2);
      for (let k = 1; k < s.stem.length; k++) expect(held(s.stem[k], k, s.stem.length).y).toBeGreaterThan(held(s.stem[k - 1], k - 1, s.stem.length).y);
      // every branch block is in exactly one twig, after its root
      expect(s.twigs.reduce((n, t) => n + t.length - 1, 0)).toBe(branchWood.length);
      for (const t of s.twigs) {
        const root = held(t[0], 0, t.length);
        expect(s.stem.some(p => p.equals(root))).toBe(true);
        expect(t.length - 1).toBeGreaterThanOrEqual(SEEDLING.minBranchLength);
        expect(t.length - 1).toBeLessThanOrEqual(SEEDLING.maxBranchLength);
        for (let k = 1; k < t.length; k++) {
          const p = held(t[k], k, t.length);
          expect(Math.hypot(p.x - root.x, p.z - root.z)).toBeCloseTo(k * blockM, 9);
          expect(p.y - root.y).toBeCloseTo(Math.floor((k - 1) / 2) * blockM, 9);
          // one cardinal axis: the block moved out along x or along z, never both
          expect(Math.min(Math.abs(p.x - root.x), Math.abs(p.z - root.z))).toBeCloseTo(0, 9);
        }
      }
      expect(s.leaves).toHaveLength(tree.blocks.filter(b => b.material === BlockMaterial.SmoothPlastic).length);
      twigs += s.twigs.length;
      accents += s.leaves.filter(L => L.accent).length;
      plain += s.leaves.filter(L => !L.accent).length;
    }
    // over fifty seedlings both kinds of leaf and some branches occur, so the loops above checked something
    expect(twigs).toBeGreaterThan(50);
    expect(accents).toBeGreaterThan(0);
    expect(plain).toBeGreaterThan(accents);
  });
});

/**
 * Where a rotation of heading h about y, then tilt t about x, then roll r about z (three's "YXZ" order)
 * sends the unit leaf's length (+z) and its width (+x). Worked by multiplying the three axis rotations
 * out by hand: Ry(h)·Rx(t)·Rz(r) applied to (0, 0, 1) and to (1, 0, 0).
 */
function axes(h: number, t: number, r: number): { length: number[]; width: number[] } {
  return {
    length: [Math.sin(h) * Math.cos(t), -Math.sin(t), Math.cos(h) * Math.cos(t)],
    width: [
      Math.cos(r) * Math.cos(h) + Math.sin(r) * Math.sin(t) * Math.sin(h),
      Math.sin(r) * Math.cos(t),
      -Math.cos(r) * Math.sin(h) + Math.sin(r) * Math.sin(t) * Math.cos(h),
    ],
  };
}

/** A placed leaf read back: its petiole, its length, the unit directions of its length and width, and its shade. */
function readLeaf(leaf: PlacedLeaf): { at: number[]; len: number; length: number[]; width: number[]; hsl: number[] } {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), hsl = { h: 0, s: 0, l: 0 };
  leaf.matrix.decompose(p, q, s);
  leaf.color.getHSL(hsl, THREE.SRGBColorSpace);
  return {
    at: xyz(p), len: s.x,
    length: xyz(new THREE.Vector3(0, 0, 1).applyQuaternion(q)), width: xyz(new THREE.Vector3(1, 0, 0).applyQuaternion(q)),
    hsl: [hsl.h, hsl.s, hsl.l],
  };
}

/** Each number within half of 10^-digits of the wanted one. */
const closeTo = (got: readonly number[], want: readonly number[], digits = 6): void => {
  expect(got).toHaveLength(want.length);
  got.forEach((v, i) => expect(v).toBeCloseTo(held(want[i], i, want.length), digits));
};

describe("seedlingLeaves", () => {
  // The hand-built tree's crown is (0, 3, 0). Each canopy leaf heads from it to the leaf, tilted 0.15
  // plus 0.6 per unit out; each twig-tip leaf heads along its last block's step, tilted 0.3, 2.4 blocks long.
  const DARK = [0.27, 0.35, 0.5], LIGHT = [0.24, 0.45, 0.62];
  const WANT = [
    { at: [0.5, 3.2, 0.5], h: Math.PI / 4, t: 0.15 + 0.6 * Math.SQRT1_2, len: 0.8 * 2.7, hsl: DARK },
    { at: [-0.5, 3.4, 0], h: -Math.PI / 2, t: 0.15 + 0.6 * 0.5, len: 0.7 * 2.7, hsl: LIGHT },
    { at: [0, 3.5, 0], h: 0, t: 0.15, len: 0.6 * 2.7, hsl: DARK },
    { at: [0, 3.6, 0], h: 0, t: 0.15, len: 0.6 * 2.7, hsl: DARK },
    { at: [0, 3.7, 0], h: 0, t: 0.15, len: 0.6 * 2.7, hsl: DARK },
    // the +x branch's last step is from (2, 1.5, 0) up to (3, 2.5, 0): heading +x
    { at: [3, 2.5, 0], h: Math.PI / 2, t: 0.3, len: 2.4, hsl: DARK },
    // the -z branch's step is from (0, 2.5, 0) to (0, 2.5, -1): heading -z
    { at: [0, 2.5, -1], h: Math.PI, t: 0.3, len: 2.4, hsl: DARK },
  ];
  const seedling = readSeedling(HAND_BUILT, 1, ACCENT);

  test("unjittered, each leaf sits, heads, tilts, sizes and shades as worked by hand", () => {
    const leaves = seedlingLeaves(seedling, 1, () => 0.5).map(readLeaf);
    expect(leaves).toHaveLength(WANT.length);
    leaves.forEach((got, i) => {
      const want = held(WANT[i], i, WANT.length), dir = axes(want.h, want.t, 0);
      closeTo(got.at, want.at);
      expect(got.len).toBeCloseTo(want.len, 6);
      closeTo(got.length, dir.length);
      closeTo(got.width, dir.width);
      // a shade is stored linear and read back through sRGB, which costs up to about 5e-6; the two
      // shades differ by 0.03 or more in every component, so 5e-5 still tells them apart
      closeTo(got.hsl, want.hsl, 4);
    });
  });

  test("the same tree moved anywhere grows the same leaves, moved with it", () => {
    // Moved off the origin to the -x, +z side, a sum where a difference belongs no longer cancels: the
    // crown is at (-10, 3, 3), and the +x twig steps from x = -8 to x = -7, whose sum points the other way.
    const moved = HAND_BUILT.map((b): Block => ({ ...b, position: { x: b.position.x - 10, y: b.position.y, z: b.position.z + 3 } }));
    const leaves = seedlingLeaves(readSeedling(moved, 1, ACCENT), 1, () => 0.5).map(readLeaf);
    expect(leaves).toHaveLength(WANT.length);
    leaves.forEach((got, i) => {
      const want = held(WANT[i], i, WANT.length), dir = axes(want.h, want.t, 0);
      closeTo(got.at, [held(want.at[0], 0, want.at.length) - 10, held(want.at[1], 1, want.at.length), held(want.at[2], 2, want.at.length) + 3]);
      closeTo(got.length, dir.length);
      closeTo(got.width, dir.width);
    });
  });

  test("the jitter's three draws reach 0.45 of heading, 0.2 of tilt and 0.25 of roll either way, in that order", () => {
    for (const [draw, sign] of [[0, -1], [1, 1]] as const) {
      const leaves = seedlingLeaves(seedling, 1, () => draw).map(readLeaf);
      leaves.forEach((got, i) => {
        const want = held(WANT[i], i, WANT.length), dir = axes(want.h + sign * 0.45, want.t + sign * 0.2, sign * 0.25);
        closeTo(got.length, dir.length);
        closeTo(got.width, dir.width);
      });
    }
    // a different value at each of the three draws shows which draw feeds which angle
    const draws = [0.9, 0.2, 0.7];
    let k = 0;
    const leaves = seedlingLeaves(seedling, 1, () => {
      const d = k++ % 3;
      return held(draws[d], d, draws.length);
    });
    const got = readLeaf(held(leaves[0], 0, leaves.length));
    const dir = axes(Math.PI / 4 + 0.4 * 0.9, 0.15 + 0.6 * Math.SQRT1_2 - 0.3 * 0.4, 0.2 * 0.5);
    closeTo(got.length, dir.length);
    closeTo(got.width, dir.width);
  });

  test("a twig of one point has no step to carry on along, which readSeedling never reads", () => {
    expect(() => seedlingLeaves({ ...seedling, twigs: [[new THREE.Vector3()]] }, 1, () => 0.5)).toThrow("INDEX_OUT_OF_RANGE");
  });
});
