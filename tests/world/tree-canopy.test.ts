/**
 * The four canopies, each held to what it is for: the dome the Luau's
 * umbral canopy over the trunk's top; the tiers a cone that narrows
 * as it climbs to a single leaf past the top; the fronds a ring of
 * drooping arms with a crown; and the leaf grid that keeps every
 * layer's leaves apart.
 */

// @vitest-environment node

import { describe, expect, it } from "vitest";

import type { Block } from "../../src/world/prop-blocks.js";
import { rngFor } from "../../src/world/random.js";
import {
  type CanopySite,
  FROND_FLATNESS,
  LeafGrid,
  MAX_FRONDS,
  MIN_FRONDS,
  TIER_LEAST_RADIUS,
  TIER_SPACING,
  TIER_START,
  type TreePalette,
  addDomeCanopy,
  addFrondCanopy,
  addTieredCanopy,
} from "../../src/world/tree-canopy.js";

/** A block's side, metres. */
const BLOCK_M = 1.65;

/** ``TreeGen.lua``'s wood and leaves, as blocks carry them. */
const PALETTE: TreePalette = {
  trunk: { r: 101, g: 67, b: 33 },
  leaves: { r: 106, g: 157, b: 77 },
  leavesAccent: { r: 141, g: 190, b: 97 },
};

/** A twenty-row trunk leaning a block to the right, crowned at radius six. */
const SITE: CanopySite = {
  base: { x: 0, y: 0, z: 0 },
  top: { x: BLOCK_M, y: 20 * BLOCK_M, z: 0 },
  radiusBlocks: 6,
};

/** A canopy grown by one of the three growers, from a seed. */
function canopyOf(grow: typeof addDomeCanopy, seed: number, site = SITE): readonly Block[] {
  const blocks: Block[] = [];
  grow(blocks, rngFor(seed), BLOCK_M, PALETTE, site);
  return blocks;
}

/** The distinct heights of a canopy's leaves, lowest first, rounded to a hundredth. */
function heightsOf(blocks: readonly Block[]): readonly number[] {
  return [...new Set(blocks.map((block) => Math.round(block.position.y * 100) / 100))].sort((a, b) => a - b);
}

describe("LeafGrid", () => {
  it("accepts a place until a leaf is within the least distance, in any of the nine cells round it", () => {
    const grid = new LeafGrid(2);

    expect(grid.accepts(1, 1)).toBe(true);
    grid.add(1, 1);
    // On the leaf itself, beside it inside the distance, and beside it
    // just past the distance.
    expect(grid.accepts(1, 1)).toBe(false);
    expect(grid.accepts(2.5, 1)).toBe(false);
    expect(grid.accepts(3.1, 1)).toBe(true);
    // Across a cell boundary: the leaf at (1, 1) is in cell (0, 0), and
    // a place in cell (1, 1) still sees it.
    expect(grid.accepts(2.2, 2.2)).toBe(false);
    // Two cells away it is out of the window and accepted whatever the
    // distance, which is why the cell's side is the least distance.
    expect(grid.accepts(5, 1)).toBe(true);
  });

  it("keeps more than one leaf in a cell, since a cell's diagonal is longer than the least distance", () => {
    const grid = new LeafGrid(2);
    grid.add(0.1, 0.1);
    grid.add(1.9, 1.9);

    expect(grid.accepts(1, 1)).toBe(false);
    expect(grid.accepts(0.1, 1.9)).toBe(false);
  });
});

describe("addDomeCanopy", () => {
  it("hangs a dome over the top and two bowls under it, every leaf a cube within its transparency", () => {
    const blocks = canopyOf(addDomeCanopy, 3);
    const heights = heightsOf(blocks);

    expect(blocks.length).toBeGreaterThan(40);
    // The bowls hang below the top by six tenths of a block per layer,
    // the dome rises above it by up to half a block.
    expect(heights[0] ?? 0).toBeLessThan(SITE.top.y - BLOCK_M);
    expect(heights[heights.length - 1] ?? 0).toBeGreaterThan(SITE.top.y);
    for (const block of blocks) {
      expect(block.size.y).toBe(block.size.x);
      expect(block.material).toBe("SmoothPlastic");
      expect(block.collidable).toBe(false);
      expect(block.transparency).toBeGreaterThanOrEqual(0);
      expect(block.transparency).toBeLessThanOrEqual(1);
    }
  });

  it("clamps a leaf's transparency into [0, 1] whatever the jitter adds at the rim", () => {
    // The rim of a wide dome sits at 0.6 plus jitter, well inside; a
    // canopy of radius zero is one cell at the centre, at 0.05 minus
    // up to 0.03, still inside. The clamp is asserted over many seeds
    // rather than reasoned about.
    for (let seed = 0; seed < 30; seed += 1) {
      for (const leaf of canopyOf(addDomeCanopy, seed, { ...SITE, radiusBlocks: 11 })) {
        expect(leaf.transparency).toBeGreaterThanOrEqual(0);
        expect(leaf.transparency).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("addTieredCanopy", () => {
  it("stacks tiers from the start fraction to a single leaf past the top, each narrower than the one below", () => {
    const blocks = canopyOf(addTieredCanopy, 5);
    const bottom = SITE.base.y + (SITE.top.y - SITE.base.y) * TIER_START;
    const span = SITE.top.y + BLOCK_M - bottom;
    const tiers = Math.floor(span / (TIER_SPACING * BLOCK_M));

    expect(tiers).toBeGreaterThan(5);
    // Leaves are jittered a fifth of a block either way, so a tier's
    // leaves sit within that of its centre; sort them into tiers by
    // the nearest centre and read each tier's reach.
    const reaches = Array.from({ length: tiers }, () => 0);
    const counts = Array.from({ length: tiers }, () => 0);
    for (const leaf of blocks) {
      const tier = Math.round(((leaf.position.y - bottom) / span) * (tiers - 1));
      expect(tier).toBeGreaterThanOrEqual(0);
      expect(tier).toBeLessThan(tiers);
      const centreY = bottom + (tier / (tiers - 1)) * span;
      expect(Math.abs(leaf.position.y - centreY)).toBeLessThan(BLOCK_M * 0.6);
      const along = Math.min(1, (centreY - SITE.base.y) / (SITE.top.y - SITE.base.y));
      const centreX = SITE.base.x + (SITE.top.x - SITE.base.x) * along;
      reaches[tier] = Math.max(reaches[tier] ?? 0, Math.hypot(leaf.position.x - centreX, leaf.position.z));
      counts[tier] = (counts[tier] ?? 0) + 1;
    }
    // Every tier has leaves, the last is the one leaf at the tip, and
    // the bottom is the widest.
    for (const count of counts) {
      expect(count).toBeGreaterThan(0);
    }
    expect(counts[tiers - 1]).toBe(1);
    expect(reaches[0]).toBeGreaterThan((SITE.radiusBlocks - 1) * BLOCK_M);
    expect(reaches[0]).toBeGreaterThan(reaches[tiers - 2] ?? 0);
    // Under the tip a tier is never narrower than the least radius,
    // which is what keeps the trunk's top inside the foliage.
    expect(reaches[tiers - 2]).toBeGreaterThan((TIER_LEAST_RADIUS - 1) * BLOCK_M);
    // The tip stands past the trunk's top.
    expect(Math.max(...blocks.map((leaf) => leaf.position.y))).toBeGreaterThan(SITE.top.y);
  });

  it("centres each tier on the leaning trunk rather than on its base", () => {
    const blocks = canopyOf(addTieredCanopy, 8);
    const upper = blocks.filter((leaf) => leaf.position.y > SITE.top.y - BLOCK_M * 2);
    const lower = blocks.filter((leaf) => leaf.position.y < SITE.base.y + (SITE.top.y - SITE.base.y) * (TIER_START + 0.1));
    const meanX = (leaves: readonly Block[]): number => leaves.reduce((sum, leaf) => sum + leaf.position.x, 0) / leaves.length;

    expect(upper.length).toBeGreaterThan(3);
    expect(lower.length).toBeGreaterThan(3);
    // The trunk leans a block to the right: the upper tiers sit
    // rightward of the lower ones.
    expect(meanX(upper)).toBeGreaterThan(meanX(lower) + BLOCK_M * 0.3);
  });

  it("stacks at least two tiers however short the trunk", () => {
    const stub = canopyOf(addTieredCanopy, 2, { base: { x: 0, y: 0, z: 0 }, top: { x: 0, y: BLOCK_M, z: 0 }, radiusBlocks: 2 });
    const heights = heightsOf(stub);

    expect(stub.length).toBeGreaterThan(1);
    expect(heights[heights.length - 1] ?? 0).toBeGreaterThan(heights[0] ?? 0);
  });
});

describe("addFrondCanopy", () => {
  it("grows a ring of fronds from the top, each rising then drooping below it, of flat leaves, under a crown", () => {
    for (const seed of [1, 2, 3]) {
      const blocks = canopyOf(addFrondCanopy, seed);
      const fronds = blocks.filter((leaf) => leaf.size.y < leaf.size.x);
      const crown = blocks.filter((leaf) => leaf.size.y === leaf.size.x);

      expect(fronds.length).toBeGreaterThanOrEqual(MIN_FRONDS * SITE.radiusBlocks);
      expect(fronds.length).toBeLessThanOrEqual(MAX_FRONDS * SITE.radiusBlocks);
      expect(fronds.length % SITE.radiusBlocks).toBe(0);
      expect(crown.length).toBeGreaterThan(0);
      for (const leaf of fronds) {
        expect(leaf.size.y).toBeCloseTo(leaf.size.x * FROND_FLATNESS, 10);
        expect(leaf.material).toBe("SmoothPlastic");
        expect(leaf.collidable).toBe(false);
      }
      // The tips, the furthest leaves out, hang below the top; the
      // nearest leaves rise above it.
      const reach = (leaf: Block): number => Math.hypot(leaf.position.x - SITE.top.x, leaf.position.z - SITE.top.z);
      const furthest = Math.max(...fronds.map(reach));
      const tips = fronds.filter((leaf) => reach(leaf) > furthest - BLOCK_M * 0.5);
      const roots = fronds.filter((leaf) => reach(leaf) < BLOCK_M * 1.2);
      expect(tips.length).toBeGreaterThan(0);
      expect(roots.length).toBeGreaterThan(0);
      for (const tip of tips) {
        expect(tip.position.y).toBeLessThan(SITE.top.y);
      }
      for (const root of roots) {
        expect(root.position.y).toBeGreaterThan(SITE.top.y);
      }
      // The crown sits over the top.
      for (const leaf of crown) {
        expect(leaf.position.y).toBeGreaterThan(SITE.top.y);
        expect(reach(leaf)).toBeLessThan(BLOCK_M * 2.5);
      }
    }
  });

  it("spaces the fronds round the whole circle", () => {
    const fronds = canopyOf(addFrondCanopy, 4).filter((leaf) => leaf.size.y < leaf.size.x);
    const angles = fronds.map((leaf) => Math.atan2(leaf.position.z - SITE.top.z, leaf.position.x - SITE.top.x));
    const quadrants = new Set(angles.map((angle) => Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 4)));

    expect(quadrants.size).toBe(4);
  });
});
