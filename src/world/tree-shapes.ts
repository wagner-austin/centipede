/**
 * The four trees a zone may grow, each as the rules it is grown by.
 *
 * The operator asked for varied trees (2026-09-20, board task
 * 77780eb2). Until then ``tree-gen.ts`` grew one tree, the port of
 * ``arena-game``'s ``TreeGen.lua``, in whichever colours the biome
 * named; every forest was that tree at a hundred seeds. A VARIANT IS
 * A SHAPE, NOT A MODEL FILE: each of the four below is a
 * :interface:`TreeShape`, the set of rules ``generateTree`` reads for
 * its trunk, its branches and its canopy, so a palm and a conifer are
 * the same generator told different numbers, grown block by block on
 * the server and in every browser from the prop's own seed, and
 * collided against exactly as drawn. Imported models were rejected
 * for the bodies on 2026-09-19 and are not the answer here either.
 *
 * THE BROADLEAF IS THE LUAU'S TREE, UNCHANGED. Its numbers are the
 * source's, kept to the digit, and ``generateTree`` given it draws
 * the same tree from the same seed as before the variants; the three
 * others are new shapes in the same style, each with its own reason
 * recorded beside its numbers. Changing the broadleaf's is changing
 * the operator's tree, which is a decision to make at home and port
 * back, not a knob to turn here.
 *
 * IT IMPORTS NOTHING, and how a biome mixes the four lives apart in
 * ``tree-variants.ts`` (MCPs board task e80f43c1): the mix is decoded
 * from a zone row and hashed from a prop's seed, and a game that grows
 * one of these shapes, or its own, has no zone row to decode. So the
 * generator, its canopies and these shapes close over this file,
 * ``prop-blocks.ts`` and ``random.ts`` alone, and lift whole.
 */

/** Which of the four trees a prop grows as. */
export enum TreeVariantId {
  Broadleaf = "broadleaf",
  Conifer = "conifer",
  Palm = "palm",
  Dead = "dead",
}

/** Every variant, in the order the shapes are listed. */
export const TREE_VARIANT_IDS: readonly TreeVariantId[] = [TreeVariantId.Broadleaf, TreeVariantId.Conifer, TreeVariantId.Palm, TreeVariantId.Dead];

/**
 * How a variant's canopy is grown (``tree-canopy.ts``).
 *
 * ``dome`` is the Luau's umbral canopy, a top dome over two underside
 * bowls; ``tiers`` is a stack of discs narrowing to a point; ``fronds``
 * is a ring of drooping arms from the trunk's top; ``bare`` grows no
 * leaf at all.
 */
export enum CanopyKind {
  Dome = "dome",
  Tiers = "tiers",
  Fronds = "fronds",
  Bare = "bare",
}

/**
 * The rules one variant is grown by.
 *
 * Heights, lengths and radii are in BLOCKS, as the Luau counts them,
 * and the block's side is the caller's (``tree-gen.ts``,
 * ``TreeGenConfig.blockSizeM``). Thickness and lean are multiples of
 * the block's side. The two fractions ``wideBaseTo`` and ``crossTo``
 * say how the trunk tapers: a row lower than ``wideBaseTo`` of the
 * trunk's height is a nine-block square, a row lower than ``crossTo``
 * a five-block cross, and every row above is the core alone; so a
 * shape with both at zero is a single column, which is what makes a
 * palm thin, and a shape with a high ``wideBaseTo`` is wide at the
 * base, which is what makes a conifer stand.
 */
export interface TreeShape {
  /** Which tree it is. */
  readonly variant: TreeVariantId;

  /** The shortest trunk, in blocks. */
  readonly minTrunkHeight: number;

  /** The tallest trunk, in blocks. */
  readonly maxTrunkHeight: number;

  /** The trunk's thickness as a multiple of the block size. */
  readonly trunkThickness: number;

  /** How much the thickness may vary, either way. */
  readonly trunkVariation: number;

  /** How far the top of the trunk may lean from its base, in blocks. */
  readonly trunkLean: number;

  /**
   * How far the bark is blended toward white, 0 to 1.
   *
   * Zero for living bark, which is the biome's trunk colour exactly.
   * A dead tree is bleached: the biome still names the wood, and the
   * variant says how much the weather has had of it, so one biome's
   * trunk colour serves its living and its dead trees both.
   */
  readonly trunkBleach: number;

  /** The fraction of the trunk's height up to which a row is a nine-block square. */
  readonly wideBaseTo: number;

  /** The fraction of the trunk's height up to which a row is a five-block cross. */
  readonly crossTo: number;

  /** The chance an eligible trunk row grows a branch; zero for none. */
  readonly branchChance: number;

  /** How far up the trunk branches may start, as a fraction of its height. */
  readonly branchStartHeight: number;

  /** The shortest branch, in blocks. */
  readonly minBranchLength: number;

  /** The longest branch, in blocks. */
  readonly maxBranchLength: number;

  /** How the canopy is grown. */
  readonly canopy: CanopyKind;

  /** The narrowest canopy, in blocks of radius. */
  readonly minCanopyRadius: number;

  /** The widest canopy, in blocks of radius. */
  readonly maxCanopyRadius: number;
}

/**
 * Broadleaf: the Luau's tree, every number the source's.
 *
 * Trunk thickness 1.35, variation 0.15, lean 0.6, height 10 to 30,
 * the nine-block base to a quarter of the height and the cross to
 * seven tenths, branches at one in two from 0.45 of the height and 2
 * to 5 blocks long, the umbral dome-and-bowls canopy at radius 8 to
 * 11. ``TreeGen.lua`` names each of these; a drift here is a drift
 * from the operator's tree.
 */
export const BROADLEAF: TreeShape = {
  variant: TreeVariantId.Broadleaf,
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
  canopy: CanopyKind.Dome,
  minCanopyRadius: 8,
  maxCanopyRadius: 11,
};

/**
 * Conifer: a straighter, thicker trunk wide at the base, under a
 * tapered tiered canopy.
 *
 * Thicker (1.5) and with its nine-block base up to three tenths of
 * its height, so its foot is the widest of the four and its collision
 * circle the largest, which is what a slime meets walking into a fir.
 * It leans half as far as the broadleaf, since a conifer grows to the
 * light straight up. Its branches are short and few because the tiers
 * hide them; its canopy is narrow, radius 5 to 7, and stacked from
 * three tenths of the trunk to a point past its top.
 */
export const CONIFER: TreeShape = {
  variant: TreeVariantId.Conifer,
  minTrunkHeight: 14,
  maxTrunkHeight: 30,
  trunkThickness: 1.5,
  trunkVariation: 0.15,
  trunkLean: 0.3,
  trunkBleach: 0,
  wideBaseTo: 0.3,
  crossTo: 0.65,
  branchChance: 0.35,
  branchStartHeight: 0.3,
  minBranchLength: 1,
  maxBranchLength: 3,
  canopy: CanopyKind.Tiers,
  minCanopyRadius: 5,
  maxCanopyRadius: 7,
};

/**
 * Palm: a tall bare trunk, one column thick, curving, with fronds.
 *
 * No base and no cross, so every row is the core alone, at a
 * thickness under one block: the thinnest trunk of the four, and the
 * smallest circle. It leans twice as far as the broadleaf because a
 * palm curves, and it grows no branch at all; the fronds, radius 5 to
 * 8 blocks, are the whole of its crown.
 */
export const PALM: TreeShape = {
  variant: TreeVariantId.Palm,
  minTrunkHeight: 16,
  maxTrunkHeight: 30,
  trunkThickness: 0.95,
  trunkVariation: 0.1,
  trunkLean: 1.2,
  trunkBleach: 0,
  wideBaseTo: 0,
  crossTo: 0,
  branchChance: 0,
  branchStartHeight: 0.5,
  minBranchLength: 1,
  maxBranchLength: 1,
  canopy: CanopyKind.Fronds,
  minCanopyRadius: 5,
  maxCanopyRadius: 8,
};

/**
 * Dead: a shorter, slimmer, bleached trunk thick with bare branches
 * and no canopy.
 *
 * Its bark is blended a third of the way to white, so it reads as
 * weathered wood in whatever colour the biome names. It keeps a
 * small base, to a tenth of its height, and a cross to four tenths,
 * so it stands; three rows in four from three tenths up grow a
 * branch, and the branches reach 2 to 6 blocks, which is what a dead
 * tree is: the branches with nothing on them.
 */
export const DEAD: TreeShape = {
  variant: TreeVariantId.Dead,
  minTrunkHeight: 8,
  maxTrunkHeight: 22,
  trunkThickness: 1.1,
  trunkVariation: 0.2,
  trunkLean: 0.8,
  trunkBleach: 0.35,
  wideBaseTo: 0.12,
  crossTo: 0.4,
  branchChance: 0.75,
  branchStartHeight: 0.3,
  minBranchLength: 2,
  maxBranchLength: 6,
  canopy: CanopyKind.Bare,
  minCanopyRadius: 0,
  maxCanopyRadius: 0,
};

/** Every shape by its variant. */
export const TREE_SHAPES: Readonly<Record<TreeVariantId, TreeShape>> = {
  broadleaf: BROADLEAF,
  conifer: CONIFER,
  palm: PALM,
  dead: DEAD,
};
