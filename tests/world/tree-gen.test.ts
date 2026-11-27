/**
 * The blocky tree, held to the Luau it was ported from, and grown to
 * the three shapes that are not the Luau's.
 *
 * These cases are about the SHAPE of the port, not about pretty trees:
 * the trunk stacked bottom-up from a base at index zero, the branches
 * after it, the canopy last; the lean growing with height; the
 * thresholds at their source values; the colours the caller's; and the
 * refusals named rather than rendered. The trees are grown in the
 * Luau's own three colours, written out here (``biomes.test.ts`` holds
 * the grassland to the same three), so this suite reads only the
 * generator's leaf modules and lifts with them. Where a number is asserted it is the number
 * ``arena-game/shared/ArenaGame/Generators/TreeGen.lua`` uses, so a
 * drift away from the operator's tree fails here rather than being
 * noticed one day as "the trees look different". The shape cases at
 * the end hold each variant's trunk to its rules: the conifer's foot
 * wider than the broadleaf's, the palm one column with no branch, the
 * dead tree bleached and leafless.
 */

// @vitest-environment node

import { describe, expect, it } from "vitest";

import { type Block, BlockMaterial, rgbOfHex } from "../../src/world/prop-blocks.js";
import { rngFor } from "../../src/world/random.js";
import { LEAF_ACCENT_CHANCE } from "../../src/world/tree-canopy.js";
import { TREE_BLOCK_SIZE_M, type TreeGenConfig, type TreeLook, generateTree, treeTrunk } from "../../src/world/tree-gen.js";
import { BROADLEAF, CONIFER, DEAD, PALM, TREE_SHAPES, TREE_VARIANT_IDS, type TreeShape, TreeVariantId } from "../../src/world/tree-shapes.js";

/** The ground under a tree. */
const BASE = { x: 0, y: 0, z: 0 };

/** ``TreeGen.lua``'s three colours: trunk 101/67/33, leaves 106/157/77, accent 141/190/97. */
const LUAU_LOOK: TreeLook = { trunk: "#654321", leaves: "#6a9d4d", leavesAccent: "#8dbe61" };

/** Another wood and other leaves entirely, every channel unlike the Luau's. */
const OTHER_LOOK: TreeLook = { trunk: "#7d6b56", leaves: "#8a7a55", leavesAccent: "#a8956a" };

/** The build the game ships, in the Luau's colours, the Luau's tree. */
const SHIPPED: TreeGenConfig = { blockSizeM: TREE_BLOCK_SIZE_M, scale: 1, look: LUAU_LOOK, shape: BROADLEAF };

/** The Luau's numbers, read off the broadleaf shape. */
const {
  branchChance: BRANCH_CHANCE,
  branchStartHeight: BRANCH_START_HEIGHT,
  maxTrunkHeight: MAX_TRUNK_HEIGHT,
  minTrunkHeight: MIN_TRUNK_HEIGHT,
  trunkLean: TRUNK_LEAN,
  trunkThickness: TRUNK_THICKNESS,
  trunkVariation: TRUNK_VARIATION,
} = BROADLEAF;

/** The Luau's trunk, 101/67/33. */
const TRUNK_COLOUR = rgbOfHex(LUAU_LOOK.trunk);

/** The Luau's leaves, 106/157/77. */
const LEAVES_COLOUR = rgbOfHex(LUAU_LOOK.leaves);

/** The Luau's accent leaves, 141/190/97. */
const LEAVES_ACCENT_COLOUR = rgbOfHex(LUAU_LOOK.leavesAccent);

/** A tree grown from a seed, at the origin, at the shipped build. */
function treeFrom(seed: number, scale = 1): readonly Block[] {
  return generateTree(rngFor(seed), BASE, { ...SHIPPED, scale }).blocks;
}

/** The trunk blocks: wood, standing on the tree's own axis rather than out on a branch. */
function trunkOf(blocks: readonly Block[]): readonly Block[] {
  return blocks.filter((block) => block.material === BlockMaterial.Wood && block.collidable);
}

/** The leaves. */
function leavesOf(blocks: readonly Block[]): readonly Block[] {
  return blocks.filter((block) => block.material === BlockMaterial.SmoothPlastic);
}

describe("generateTree", () => {
  it("grows the same tree from the same seed, and a different one from another", () => {
    const once = treeFrom(7);
    const again = treeFrom(7);
    const other = treeFrom(8);

    // Deterministic to the block, because the server and every browser
    // work the forest out rather than being told it.
    expect(again).toStrictEqual(once);
    expect(other).not.toStrictEqual(once);
  });

  it("puts the trunk's base first, so index zero is the block on the ground", () => {
    const tree = generateTree(rngFor(11), BASE, SHIPPED);
    const first = tree.blocks[tree.baseBlockIndex];

    expect(tree.baseBlockIndex).toBe(0);
    expect(first?.material).toBe("Wood");
    // Its centre is half a block up, so it SITS on the ground rather
    // than being buried to its middle in it.
    expect(first?.position.y).toBeCloseTo(TREE_BLOCK_SIZE_M * 0.5, 10);
    expect(first?.colour).toStrictEqual(TRUNK_COLOUR);
  });

  it("stacks trunk rows within the source's height range", () => {
    for (const seed of [1, 2, 3, 40, 500, 6000]) {
      const trunk = trunkOf(treeFrom(seed));
      const heights = [...new Set(trunk.map((block) => block.position.y))].sort((left, right) => left - right);

      expect(heights.length).toBeGreaterThanOrEqual(MIN_TRUNK_HEIGHT);
      expect(heights.length).toBeLessThanOrEqual(MAX_TRUNK_HEIGHT);
      for (const [index, y] of heights.entries()) {
        expect(y).toBeCloseTo(TREE_BLOCK_SIZE_M * (index + 0.5), 10);
      }
    }
  });

  it("tapers touching multi-block rows from a nine-block base through five to one", () => {
    const trunk = trunkOf(treeFrom(7));
    const heights = [...new Set(trunk.map((block) => block.position.y))];
    for (const [index, height] of heights.entries()) {
      const row = trunk.filter((block) => block.position.y === height);
      const core = row[0];
      if (core === undefined) {
        throw new Error("TREE_TEST_ROW_EMPTY: a measured row must contain its core");
      }
      const fraction = index / heights.length;
      expect(row).toHaveLength(fraction < 0.25 ? 9 : fraction < 0.7 ? 5 : 1);
      const cells = row.map((block) => ({
        x: Math.round((block.position.x - core.position.x) / core.size.x),
        z: Math.round((block.position.z - core.position.z) / core.size.z),
      }));
      expect(new Set(cells.map((cell) => `${String(cell.x)},${String(cell.z)}`)).size).toBe(row.length);
      for (const [cellIndex, block] of row.entries()) {
        const cell = cells[cellIndex];
        if (cell === undefined) {
          throw new Error("TREE_TEST_CELL_MISSING: each block must have a measured cell");
        }
        expect(block.position.x).toBeCloseTo(core.position.x + cell.x * core.size.x, 10);
        expect(block.position.z).toBeCloseTo(core.position.z + cell.z * core.size.z, 10);
        expect(Math.max(Math.abs(cell.x), Math.abs(cell.z))).toBeLessThanOrEqual(fraction < 0.7 ? 1 : 0);
        expect(Math.abs(cell.x) + Math.abs(cell.z)).toBeLessThanOrEqual(fraction < 0.25 ? 2 : 1);
      }
    }
  });

  it("leans the trunk in proportion to height, so it bends instead of shearing", () => {
    const trunk = [...trunkOf(treeFrom(3))].sort((a, b) => a.position.y - b.position.y);
    const lowest = trunk[0];
    const highest = trunk[trunk.length - 1];
    if (lowest === undefined || highest === undefined) {
      throw new Error("a tree has a trunk");
    }

    // The base is on the tree's own spot and the top is offset; the
    // lean is at most six tenths of a block, which is the source's.
    expect(Math.hypot(lowest.position.x, lowest.position.z)).toBeCloseTo(0, 10);
    const leanedBy = Math.hypot(highest.position.x, highest.position.z);
    expect(leanedBy).toBeGreaterThan(0);
    expect(leanedBy).toBeLessThanOrEqual(TREE_BLOCK_SIZE_M * TRUNK_LEAN * Math.SQRT2);
  });

  it("gives the trunk a square section within the source's thickness and variation", () => {
    const trunk = trunkOf(treeFrom(21));
    const widest = TREE_BLOCK_SIZE_M * (TRUNK_THICKNESS + TRUNK_VARIATION);
    const narrowest = TREE_BLOCK_SIZE_M * (TRUNK_THICKNESS - TRUNK_VARIATION);

    for (const block of trunk) {
      expect(block.size.x).toBe(block.size.z);
      expect(block.size.x).toBeGreaterThanOrEqual(narrowest);
      expect(block.size.x).toBeLessThanOrEqual(widest);
      expect(block.size.y).toBeCloseTo(TREE_BLOCK_SIZE_M, 10);
    }
  });

  it("starts branches no lower than the source's fraction of the trunk, and never at the very top", () => {
    const blocks = treeFrom(5);
    const trunkHeight = new Set(trunkOf(blocks).map((block) => block.position.y)).size;
    const branches = blocks.filter((block) => block.material === BlockMaterial.Wood && !block.collidable);
    const lowestRow = Math.floor(trunkHeight * BRANCH_START_HEIGHT);

    expect(branches.length).toBeGreaterThan(0);
    for (const branch of branches) {
      // A branch block sits at its row's height or above it, having
      // stepped up every second block along its length.
      expect(branch.position.y).toBeGreaterThanOrEqual(TREE_BLOCK_SIZE_M * (lowestRow + 0.5) - 1e-9);
      expect(branch.colour).toStrictEqual(TRUNK_COLOUR);
      // Scenery: the prop's own circle is what stops a slime.
      expect(branch.collidable).toBe(false);
    }
  });

  it("runs every branch out along ONE cardinal direction, never diagonally", () => {
    const blocks = treeFrom(13);
    const branches = blocks.filter((block) => block.material === BlockMaterial.Wood && !block.collidable);
    const trunk = [...trunkOf(blocks)].sort((a, b) => a.position.y - b.position.y);
    const lean = (y: number): { readonly x: number; readonly z: number } => {
      const at = trunk.find((block) => Math.abs(block.position.y - y) < TREE_BLOCK_SIZE_M * 0.5);
      return { x: at?.position.x ?? 0, z: at?.position.z ?? 0 };
    };

    expect(branches.length).toBeGreaterThan(0);
    for (const branch of branches) {
      const from = lean(branch.position.y);
      const out = { x: branch.position.x - from.x, z: branch.position.z - from.z };
      // One axis carries the whole offset; the other is the trunk's own.
      expect(Math.min(Math.abs(out.x), Math.abs(out.z))).toBeLessThan(TREE_BLOCK_SIZE_M);
    }
  });

  it("caps the canopy at the caller's palette, most leaves plain and the rest accent", () => {
    const leaves = leavesOf(treeFrom(29));
    const accents = leaves.filter((leaf) => leaf.colour.g === LEAVES_ACCENT_COLOUR.g);

    expect(leaves.length).toBeGreaterThan(0);
    for (const leaf of leaves) {
      expect([LEAVES_COLOUR, LEAVES_ACCENT_COLOUR]).toContainEqual(leaf.colour);
      // Leaves are see-through toward the canopy's edge, and never
      // outside the range a transparency may take.
      expect(leaf.transparency).toBeGreaterThanOrEqual(0);
      expect(leaf.transparency).toBeLessThanOrEqual(1);
      // Overhead, so nothing walks into them.
      expect(leaf.collidable).toBe(false);
    }
    // The accent is the minority at roughly one in five; asserting it
    // is a minority rather than an exact count keeps this about the
    // palette rather than about one seed's draws.
    expect(LEAF_ACCENT_CHANCE).toBe(0.2);
    expect(accents.length).toBeGreaterThan(0);
    expect(accents.length).toBeLessThan(leaves.length / 2);
  });

  it("grows in the Luau's three colours, and the same shape in any other three", () => {
    expect(TRUNK_COLOUR).toStrictEqual({ r: 101, g: 67, b: 33 });
    expect(LEAVES_COLOUR).toStrictEqual({ r: 106, g: 157, b: 77 });
    expect(LEAVES_ACCENT_COLOUR).toStrictEqual({ r: 141, g: 190, b: 97 });
    const luau = treeFrom(29);
    const other = generateTree(rngFor(29), BASE, { ...SHIPPED, look: OTHER_LOOK }).blocks;
    expect(other.length).toBe(luau.length);
    const recoloured = luau.map((block): Block => ({
      ...block,
      colour: block.colour.r === TRUNK_COLOUR.r ? rgbOfHex(OTHER_LOOK.trunk)
        : block.colour.r === LEAVES_COLOUR.r ? rgbOfHex(OTHER_LOOK.leaves)
          : rgbOfHex(OTHER_LOOK.leavesAccent),
    }));
    // Block for block the same tree: the look names the colours and
    // nothing else, so the server's circle around a desert tree is the
    // circle around the grassland's.
    expect(other).toStrictEqual(recoloured);
    expect(new Set(other.map((block) => block.colour.r)).size).toBe(3);
  });

  it("hangs the canopy over the trunk's top rather than around its base", () => {
    const blocks = treeFrom(31);
    const trunkTop = Math.max(...trunkOf(blocks).map((block) => block.position.y));
    const leaves = leavesOf(blocks);
    const lowestLeaf = Math.min(...leaves.map((leaf) => leaf.position.y));

    // Even the lowest bowl layer hangs in the trunk's upper reaches,
    // not down at the ground where a slime walks.
    expect(lowestLeaf).toBeGreaterThan(trunkTop * 0.5);
  });

  it("spaces canopy leaves apart, which is what the blue-noise hash is for", () => {
    const leaves = leavesOf(treeFrom(43));
    let nearest = Infinity;
    for (let i = 0; i < leaves.length; i += 1) {
      for (let j = i + 1; j < leaves.length; j += 1) {
        const a = leaves[i];
        const b = leaves[j];
        if (a === undefined || b === undefined) {
          throw new Error("the loop indexes leaves it has");
        }
        // Compared on the ground plane, since the hash is a 2D grid and
        // the dome and the bowls are separate layers of it.
        nearest = Math.min(nearest, Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z));
      }
    }

    expect(leaves.length).toBeGreaterThan(20);
    // Two leaves never land on one another, which is the whole point of
    // rejecting a candidate against its neighbouring cells.
    expect(nearest).toBeGreaterThan(0);
  });

  it("grows a bigger tree for a bigger scale", () => {
    const small = treeFrom(17, 1);
    const large = treeFrom(17, 1.5);
    const topOf = (blocks: readonly Block[]): number => Math.max(...blocks.map((b) => b.position.y));

    expect(topOf(large)).toBeGreaterThan(topOf(small));
  });

  it("names a block size or a scale that cannot make a tree, rather than drawing nothing", () => {
    expect(() => generateTree(rngFor(1), BASE, { ...SHIPPED, blockSizeM: 0 }))
      .toThrow("generateTree: blockSizeM must be positive, got 0");
    expect(() => generateTree(rngFor(1), BASE, { ...SHIPPED, blockSizeM: -1 }))
      .toThrow("generateTree: blockSizeM must be positive, got -1");
    expect(() => generateTree(rngFor(1), BASE, { ...SHIPPED, scale: 0 }))
      .toThrow("generateTree: scale must be positive, got 0");
    expect(() => generateTree(rngFor(1), BASE, { ...SHIPPED, scale: -2 }))
      .toThrow("generateTree: scale must be positive, got -2");
  });

  it("stands where it is put", () => {
    const here = generateTree(rngFor(19), { x: 12, y: 3, z: -8 }, SHIPPED).blocks;
    const there = generateTree(rngFor(19), BASE, SHIPPED).blocks;

    expect(here.length).toBe(there.length);
    for (const [index, block] of here.entries()) {
      const origin = there[index];
      if (origin === undefined) {
        throw new Error("the two trees have the same blocks");
      }
      expect(block.position.x).toBeCloseTo(origin.position.x + 12, 10);
      expect(block.position.y).toBeCloseTo(origin.position.y + 3, 10);
      expect(block.position.z).toBeCloseTo(origin.position.z - 8, 10);
    }
  });

  it("keeps the source's branch chance, which is what makes a tree look grown", () => {
    // Not a claim about one tree: over many seeds the fraction of
    // eligible rows carrying a branch sits near the source's 0.5, and a
    // drift in that constant moves it.
    let rows = 0;
    let branched = 0;
    for (let seed = 0; seed < 60; seed += 1) {
      const blocks = treeFrom(seed);
      const trunkHeight = new Set(trunkOf(blocks).map((block) => block.position.y)).size;
      const eligible = trunkHeight - 1 - Math.floor(trunkHeight * BRANCH_START_HEIGHT);
      const withBranches = new Set(
        blocks.filter((b) => b.material === BlockMaterial.Wood && !b.collidable)
          .map((b) => Math.round(b.position.y / TREE_BLOCK_SIZE_M)),
      ).size;
      rows += Math.max(0, eligible);
      branched += withBranches;
    }

    expect(rows).toBeGreaterThan(200);
    expect(branched / rows).toBeGreaterThan(BRANCH_CHANCE * 0.5);
    expect(branched / rows).toBeLessThan(BRANCH_CHANCE * 1.8);
  });
});

describe("treeTrunk", () => {
  it("is the trunk the whole tree grows, block for block, for every shape and scale", () => {
    for (const variant of TREE_VARIANT_IDS) {
      for (const seed of [1, 2, 3, 17, 4242]) {
        for (const scale of [0.5, 1, 2.75]) {
          const config = { ...SHIPPED, shape: TREE_SHAPES[variant], scale };
          const whole = generateTree(rngFor(seed), BASE, config).blocks;

          expect(treeTrunk(rngFor(seed), BASE, config))
            .toStrictEqual(whole.slice(0, treeTrunk(rngFor(seed), BASE, config).length));
        }
      }
    }
  });

  it("is exactly the tree's collidable blocks: the branches and the canopy stop nobody", () => {
    for (const variant of TREE_VARIANT_IDS) {
      for (const seed of [5, 6, 7, 99]) {
        const config = { ...SHIPPED, shape: TREE_SHAPES[variant] };
        const whole = generateTree(rngFor(seed), BASE, config).blocks;

        expect(treeTrunk(rngFor(seed), BASE, config)).toStrictEqual(whole.filter((block) => block.collidable));
      }
    }
  });

  it("grows a fraction of the blocks a whole tree does, which is the point of it", () => {
    let trunk = 0;
    let whole = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      trunk += treeTrunk(rngFor(seed), BASE, SHIPPED).length;
      whole += generateTree(rngFor(seed), BASE, SHIPPED).blocks.length;
    }

    expect(whole).toBeGreaterThan(1000);
    expect(trunk).toBeLessThan(whole * 0.5);
  });

  it("names the same refusals a whole tree does, since it is the same first half", () => {
    expect(() => treeTrunk(rngFor(1), BASE, { ...SHIPPED, blockSizeM: 0 }))
      .toThrow("generateTree: blockSizeM must be positive, got 0");
    expect(() => treeTrunk(rngFor(1), BASE, { ...SHIPPED, scale: -1 }))
      .toThrow("generateTree: scale must be positive, got -1");
  });
});

/** A tree of a shape, at the origin, at the shipped block, in the grassland's colours. */
function shaped(shape: TreeShape, seed: number): readonly Block[] {
  return generateTree(rngFor(seed), BASE, { ...SHIPPED, shape }).blocks;
}

/** The trunk's rows, lowest first, each the blocks at one height. */
function rowsOf(blocks: readonly Block[]): readonly (readonly Block[])[] {
  const trunk = trunkOf(blocks);
  const heights = [...new Set(trunk.map((block) => block.position.y))].sort((left, right) => left - right);
  return heights.map((height) => trunk.filter((block) => block.position.y === height));
}

/** How far a row reaches from the tree's axis, to a block's corner, metres. */
function reachOf(row: readonly Block[]): number {
  return Math.max(...row.map((block) => Math.hypot(block.position.x, block.position.z) + Math.hypot(block.size.x, block.size.z) * 0.5));
}

describe("generateTree, given a shape", () => {
  it("grows every shape from the same seed as a different tree, each deterministic", () => {
    const trees = TREE_VARIANT_IDS.map((variant) => shaped(TREE_SHAPES[variant], 7));
    for (const [index, tree] of trees.entries()) {
      expect(tree.length).toBeGreaterThan(0);
      expect(tree[0]?.material).toBe("Wood");
      expect(shaped(TREE_SHAPES[TREE_VARIANT_IDS[index] ?? TreeVariantId.Broadleaf], 7)).toStrictEqual(tree);
      for (const other of trees.slice(index + 1)) {
        expect(other).not.toStrictEqual(tree);
      }
    }
  });

  it("tapers each trunk as its shape says: nine blocks below the base fraction, five below the cross, one above", () => {
    for (const variant of TREE_VARIANT_IDS) {
      const shape = TREE_SHAPES[variant];
      const rows = rowsOf(shaped(shape, 11));
      expect(rows.length).toBeGreaterThanOrEqual(shape.minTrunkHeight);
      expect(rows.length).toBeLessThanOrEqual(shape.maxTrunkHeight);
      for (const [index, row] of rows.entries()) {
        const fraction = index / rows.length;
        expect(row).toHaveLength(fraction < shape.wideBaseTo ? 9 : fraction < shape.crossTo ? 5 : 1);
      }
    }
  });

  it("stands the palm as a single column from the ground up, and the conifer wider at the foot than the broadleaf", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const palm = rowsOf(shaped(PALM, seed));
      for (const row of palm) {
        expect(row).toHaveLength(1);
      }
      const palmFoot = reachOf(palm[0] ?? []);
      const broadleafFoot = reachOf(rowsOf(shaped(BROADLEAF, seed))[0] ?? []);
      const coniferFoot = reachOf(rowsOf(shaped(CONIFER, seed))[0] ?? []);
      // The palm's whole foot is narrower than one of the broadleaf's
      // three columns; the conifer's is the broadest, since its bark
      // is thicker and its nine-block base the same.
      expect(palmFoot).toBeLessThan(broadleafFoot / 2);
      expect(coniferFoot).toBeGreaterThan(broadleafFoot);
    }
  });

  it("holds each trunk's thickness and lean to its shape's", () => {
    for (const variant of TREE_VARIANT_IDS) {
      const shape = TREE_SHAPES[variant];
      const rows = rowsOf(shaped(shape, 21));
      const core = rows[0]?.[0];
      const top = rows[rows.length - 1]?.[0];
      if (core === undefined || top === undefined) {
        throw new Error("TREE_TEST_TRUNK_EMPTY: every shape stands a trunk");
      }
      expect(core.size.x).toBeGreaterThanOrEqual(TREE_BLOCK_SIZE_M * (shape.trunkThickness - shape.trunkVariation) - 1e-9);
      expect(core.size.x).toBeLessThanOrEqual(TREE_BLOCK_SIZE_M * (shape.trunkThickness + shape.trunkVariation) + 1e-9);
      expect(Math.hypot(top.position.x, top.position.z)).toBeLessThanOrEqual(TREE_BLOCK_SIZE_M * shape.trunkLean * Math.SQRT2 + 1e-9);
    }
  });

  it("grows the palm no branch and the dead tree the most, at their shapes' chances", () => {
    let deadRows = 0;
    let deadBranched = 0;
    for (let seed = 0; seed < 40; seed += 1) {
      expect(shaped(PALM, seed).filter((block) => block.material === BlockMaterial.Wood && !block.collidable)).toHaveLength(0);
      const dead = shaped(DEAD, seed);
      const height = rowsOf(dead).length;
      deadRows += Math.max(0, height - 1 - Math.floor(height * DEAD.branchStartHeight));
      deadBranched += new Set(dead.filter((block) => block.material === BlockMaterial.Wood && !block.collidable)
        .map((block) => Math.round(block.position.y / TREE_BLOCK_SIZE_M))).size;
    }
    expect(deadRows).toBeGreaterThan(100);
    expect(deadBranched / deadRows).toBeGreaterThan(DEAD.branchChance * 0.6);
    expect(deadBranched / deadRows).toBeLessThan(DEAD.branchChance * 1.4);
  });

  it("bleaches the dead tree's bark toward white from the look's wood, and no living tree's", () => {
    const wood = rgbOfHex(LUAU_LOOK.trunk);
    const dead = trunkOf(shaped(DEAD, 5))[0]?.colour;
    if (dead === undefined) {
      throw new Error("TREE_TEST_TRUNK_EMPTY: a dead tree stands a trunk");
    }
    for (const channel of ["r", "g", "b"] as const) {
      expect(dead[channel]).toBe(Math.round(wood[channel] + (255 - wood[channel]) * DEAD.trunkBleach));
      expect(dead[channel]).toBeGreaterThan(wood[channel]);
    }
    for (const living of [BROADLEAF, CONIFER, PALM]) {
      expect(trunkOf(shaped(living, 5))[0]?.colour).toStrictEqual(wood);
    }
    // The branches are the same wood as the trunk, bleached alike.
    for (const branch of shaped(DEAD, 5).filter((block) => block.material === BlockMaterial.Wood && !block.collidable)) {
      expect(branch.colour).toStrictEqual(dead);
    }
  });

  it("crowns each shape with its own canopy, and the dead tree with none", () => {
    expect(leavesOf(shaped(DEAD, 9))).toHaveLength(0);
    for (const living of [BROADLEAF, CONIFER, PALM]) {
      const blocks = shaped(living, 9);
      const leaves = leavesOf(blocks);
      const trunkTop = Math.max(...trunkOf(blocks).map((block) => block.position.y));
      expect(leaves.length).toBeGreaterThan(20);
      // Every leaf hangs in the trunk's upper reaches, never at the
      // ground where a slime walks.
      expect(Math.min(...leaves.map((leaf) => leaf.position.y))).toBeGreaterThan(trunkTop * 0.25);
      for (const leaf of leaves) {
        expect(leaf.collidable).toBe(false);
        expect([LEAVES_COLOUR, LEAVES_ACCENT_COLOUR]).toContainEqual(leaf.colour);
      }
    }
  });
});
