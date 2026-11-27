/**
 * The four trees' shapes.
 *
 * These cases hold the shapes to what each was made for: the broadleaf
 * to the Luau's numbers, the conifer wide at the foot, the palm a
 * single column, the dead tree bare and bleached, and every one to
 * ranges the generator can grow.
 */

// @vitest-environment node

import { describe, expect, it } from "vitest";

import { BROADLEAF, CONIFER, DEAD, PALM, TREE_SHAPES, TREE_VARIANT_IDS } from "../../src/world/tree-shapes.js";

describe("the shapes", () => {
  it("names every variant once, each shape carrying its own id", () => {
    expect(TREE_VARIANT_IDS).toStrictEqual(["broadleaf", "conifer", "palm", "dead"]);
    for (const variant of TREE_VARIANT_IDS) {
      expect(TREE_SHAPES[variant].variant).toBe(variant);
    }
    expect(TREE_SHAPES).toStrictEqual({ broadleaf: BROADLEAF, conifer: CONIFER, palm: PALM, dead: DEAD });
  });

  it("keeps the broadleaf at the Luau's numbers", () => {
    expect(BROADLEAF).toStrictEqual({
      variant: "broadleaf",
      minTrunkHeight: 10,
      maxTrunkHeight: 30,
      trunkThickness: 1.35,
      trunkVariation: 0.15,
      trunkLean: 0.6,
      trunkBleach: 0,
      wideBaseTo: 0.25,
      crossTo: 0.7,
      branchChance: 0.5,
      branchStartHeight: 0.45,
      minBranchLength: 2,
      maxBranchLength: 5,
      canopy: "dome",
      minCanopyRadius: 8,
      maxCanopyRadius: 11,
    });
  });

  it("makes the conifer the widest at the foot and the palm a single column", () => {
    // The foot is what a slime meets: thickness times the columns a
    // row spans, plus the lean.
    expect(CONIFER.trunkThickness).toBeGreaterThan(BROADLEAF.trunkThickness);
    expect(CONIFER.wideBaseTo).toBeGreaterThan(BROADLEAF.wideBaseTo);
    expect(CONIFER.canopy).toBe("tiers");
    expect(PALM.wideBaseTo).toBe(0);
    expect(PALM.crossTo).toBe(0);
    expect(PALM.trunkThickness).toBeLessThan(1);
    expect(PALM.branchChance).toBe(0);
    expect(PALM.canopy).toBe("fronds");
  });

  it("makes the dead tree bare, bleached and the most branched", () => {
    expect(DEAD.canopy).toBe("bare");
    expect(DEAD.minCanopyRadius).toBe(0);
    expect(DEAD.maxCanopyRadius).toBe(0);
    expect(DEAD.trunkBleach).toBeGreaterThan(0);
    for (const living of [BROADLEAF, CONIFER, PALM]) {
      expect(living.trunkBleach).toBe(0);
      expect(DEAD.branchChance).toBeGreaterThan(living.branchChance);
    }
  });

  it("holds every shape to ranges the generator can grow", () => {
    for (const variant of TREE_VARIANT_IDS) {
      const shape = TREE_SHAPES[variant];
      expect(shape.minTrunkHeight).toBeGreaterThanOrEqual(1);
      expect(shape.maxTrunkHeight).toBeGreaterThanOrEqual(shape.minTrunkHeight);
      expect(shape.trunkThickness - shape.trunkVariation).toBeGreaterThan(0);
      expect(shape.trunkLean).toBeGreaterThanOrEqual(0);
      expect(shape.trunkBleach).toBeGreaterThanOrEqual(0);
      expect(shape.trunkBleach).toBeLessThanOrEqual(1);
      expect(shape.wideBaseTo).toBeGreaterThanOrEqual(0);
      expect(shape.crossTo).toBeGreaterThanOrEqual(shape.wideBaseTo);
      expect(shape.crossTo).toBeLessThanOrEqual(1);
      expect(shape.branchChance).toBeGreaterThanOrEqual(0);
      expect(shape.branchChance).toBeLessThanOrEqual(1);
      expect(shape.branchStartHeight).toBeGreaterThan(0);
      expect(shape.branchStartHeight).toBeLessThan(1);
      expect(shape.minBranchLength).toBeGreaterThanOrEqual(1);
      expect(shape.maxBranchLength).toBeGreaterThanOrEqual(shape.minBranchLength);
      expect(shape.minCanopyRadius).toBeGreaterThanOrEqual(0);
      expect(shape.maxCanopyRadius).toBeGreaterThanOrEqual(shape.minCanopyRadius);
    }
  });
});
