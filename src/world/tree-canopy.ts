/**
 * A tree's leaves: the four canopies ``tree-gen.ts`` grows over a
 * trunk, one per :type:`CanopyKind` (``tree-shapes.ts``).
 *
 * THE DOME IS THE LUAU'S, MOVED HERE UNCHANGED. ``addDomeCanopy`` is
 * the umbral canopy of ``TreeGen.lua`` as ``tree-gen.ts`` carried it
 * until the variants (board task 77780eb2): a top dome plus two
 * underside bowls, every leaf placed by blue-noise rejection against
 * a spatial hash, drawing from the tree's stream in the same order as
 * before, so a broadleaf grown from a seed is the tree it was. The
 * tiers and the fronds are new canopies in the same style, and the
 * bare canopy is the absence of one, which a dead tree needs to be
 * able to say.
 *
 * EVERY LAYER IS ONE WALK. A dome, a bowl and a tier are all a square
 * of cells kept inside a radius re-jittered at every cell, each kept
 * cell's jittered centre offered to a :class:`LeafGrid`, and a leaf
 * placed at a height the layer's own rule gives; :func:`addLeafLayer`
 * is that walk once, with the rule as data, and the three callers
 * differ only in what they hand it. The fronds are not a disc but a
 * ring of chains and walk their own way.
 */

import { type Block, BlockMaterial, type Rgb, type Vec3 } from "./prop-blocks.js";
import type { Rng } from "./random.js";

/** How many bowl layers hang under the dome. */
export const CANOPY_BOWL_LAYERS = 2;

/** The chance a leaf is the lighter accent: one in five, as the Luau rolls it. */
export const LEAF_ACCENT_CHANCE = 0.2;

/** Where the tiers start, as a fraction of the trunk's height. */
export const TIER_START = 0.3;

/** The height between two tiers, in blocks. */
export const TIER_SPACING = 1.25;

/** The least distance between two leaves of a tier, in blocks: closer than the dome's, so a tier reads as a bough rather than a scatter. */
export const TIER_LEAF_SPACING = 1.15;

/** The narrowest tier under the tip, in blocks of radius: wider than the trunk it rings. */
export const TIER_LEAST_RADIUS = 2;

/** The fewest fronds a palm grows. */
export const MIN_FRONDS = 6;

/** The most fronds a palm grows. */
export const MAX_FRONDS = 9;

/** How flat a frond's leaf is: its height as a fraction of its width. */
export const FROND_FLATNESS = 0.45;

/** A tree's colours as its blocks carry them, converted once per tree. */
export interface TreePalette {
  /** The trunk and branches. */
  readonly trunk: Rgb;

  /** Most leaves. */
  readonly leaves: Rgb;

  /** The one leaf in five that is lighter. */
  readonly leavesAccent: Rgb;
}

/** Where a canopy grows: the trunk it crowns. */
export interface CanopySite {
  /** Where the trunk meets the ground. */
  readonly base: Vec3;

  /** The trunk's top, where it leans to. */
  readonly top: Vec3;

  /** The canopy's radius, in blocks. */
  readonly radiusBlocks: number;
}

/**
 * The blue-noise spatial hash the canopy places leaves against.
 *
 * A grid whose cell is exactly the least distance wanted, so a
 * candidate is compared only with the nine cells around it rather than
 * with every leaf already placed. Ported from the Luau's ``canAccept``
 * and ``insertGrid``, which are themselves the mining game's.
 */
export class LeafGrid {
  private readonly cells = new Map<string, { readonly x: number; readonly z: number }[]>();

  /**
   * Args:
   *   minDistanceM: The least distance between two leaves, which is
   *     also the cell's side; that equality is what makes the nine-cell
   *     window sufficient.
   */
  constructor(private readonly minDistanceM: number) {}

  /**
   * The key of the cell a place falls in.
   *
   * Args:
   *   x: Metres.
   *   z: Metres.
   *
   * Returns:
   *   The cell's key.
   */
  private keyFor(x: number, z: number): string {
    return `${String(Math.floor(x / this.minDistanceM))}:${String(Math.floor(z / this.minDistanceM))}`;
  }

  /**
   * Whether a place is far enough from every leaf already placed.
   *
   * Args:
   *   x: Metres.
   *   z: Metres.
   *
   * Returns:
   *   True when nothing in the nine surrounding cells is nearer than
   *   the least distance.
   */
  accepts(x: number, z: number): boolean {
    const ix = Math.floor(x / this.minDistanceM);
    const iz = Math.floor(z / this.minDistanceM);
    const least = this.minDistanceM * this.minDistanceM;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (const at of this.cells.get(`${String(ix + dx)}:${String(iz + dz)}`) ?? []) {
          if ((x - at.x) ** 2 + (z - at.z) ** 2 < least) {
            return false;
          }
        }
      }
    }
    return true;
  }

  /**
   * Record a leaf.
   *
   * Args:
   *   x: Metres.
   *   z: Metres.
   */
  add(x: number, z: number): void {
    const key = this.keyFor(x, z);
    const cell = this.cells.get(key);
    if (cell === undefined) {
      this.cells.set(key, [{ x, z }]);
    } else {
      cell.push({ x, z });
    }
  }
}

/**
 * One leaf block.
 *
 * Args:
 *   rng: For its size jitter and whether it is an accent leaf.
 *   blockM: A block's side, metres.
 *   palette: The tree's colours.
 *   position: Where the leaf sits.
 *   transparency: How see-through it is, clamped into ``[0, 1]``.
 *   flatness: Its height as a fraction of its width, 1 for a cube.
 *
 * Returns:
 *   The block.
 */
function leafBlock(rng: Rng, blockM: number, palette: TreePalette, position: Vec3, transparency: number, flatness: number): Block {
  const side = blockM * rng.nextNumberRange(1.1, 1.35);
  // One leaf in five is the lighter accent, which is what stops a
  // canopy reading as one flat colour.
  const colour = rng.nextNumber() > 1 - LEAF_ACCENT_CHANCE ? palette.leavesAccent : palette.leaves;
  return {
    position,
    size: { x: side, y: side * flatness, z: side },
    colour,
    material: BlockMaterial.SmoothPlastic,
    transparency: Math.min(1, Math.max(0, transparency)),
    collidable: false,
    castShadow: false,
  };
}

/** How one disc of leaves is laid. */
interface LayerRule {
  /** How far the radius is re-jittered at each cell, in blocks, either way. */
  readonly radiusJitter: readonly [number, number];

  /** How far a leaf's height is jittered, in blocks, either way. */
  readonly heightJitter: number;

  /** The least distance between two leaves, in blocks. */
  readonly spacing: number;

  /**
   * Where a cell's leaf sits before its height jitter, metres.
   *
   * Handed the centre's height and summing from it in its own order,
   * rather than returning an offset for the walk to add, because
   * floating-point addition is not associative and the Luau's dome
   * adds its dome and its tilt to the centre one after the other; an
   * offset added once moved a leaf by a rounding error, and a tree
   * that is the same to the block is worth the odd signature.
   *
   * Args:
   *   centreY: The layer's centre, metres.
   *   x: The cell's column, in blocks from the centre.
   *   z: The cell's row, in blocks from the centre.
   *   ratio: How far out the cell is as a share of the radius, 0 at
   *     the centre and past 1 for a cell the jitter let in beyond the
   *     rim; unclamped, as the Luau's dome reads it.
   */
  readonly height: (centreY: number, x: number, z: number, ratio: number) => number;

  /**
   * How see-through a leaf is, before its jitter.
   *
   * Args:
   *   edge: How far out the cell is, 0 at the centre to 1 at the rim.
   */
  readonly transparency: (edge: number) => number;
}

/**
 * One disc of leaves, the walk every layered canopy shares.
 *
 * Walks a square of cells, keeps those inside a radius that is
 * re-jittered at every cell so the outline is ragged rather than
 * circular, and offers the cell's jittered centre to a blue-noise
 * grid so no leaf lands on another. The draws come in the Luau's
 * order: the radius's jitter, the two of the place, the height's, the
 * transparency's, then the leaf's own two.
 *
 * Args:
 *   into: Where the blocks are appended, in placement order.
 *   rng: For every jitter and colour.
 *   blockM: A block's side, metres.
 *   palette: The tree's colours, for the leaves.
 *   centre: The disc's centre.
 *   radiusBlocks: The disc's radius, in blocks.
 *   rule: What differs between a dome, a bowl and a tier.
 */
function addLeafLayer(into: Block[], rng: Rng, blockM: number, palette: TreePalette, centre: Vec3, radiusBlocks: number, rule: LayerRule): void {
  const span = Math.max(1, radiusBlocks);
  const grid = new LeafGrid(rule.spacing * blockM);
  for (let x = -radiusBlocks; x <= radiusBlocks; x += 1) {
    for (let z = -radiusBlocks; z <= radiusBlocks; z += 1) {
      const d = Math.sqrt(x * x + z * z);
      if (d > radiusBlocks + rng.nextNumberRange(rule.radiusJitter[0], rule.radiusJitter[1])) {
        continue;
      }
      const xw = centre.x + x * blockM + rng.nextNumberRange(-0.6, 0.6) * blockM;
      const zw = centre.z + z * blockM + rng.nextNumberRange(-0.6, 0.6) * blockM;
      if (!grid.accepts(xw, zw)) {
        continue;
      }
      grid.add(xw, zw);
      const ratio = d / span;
      const edge = Math.min(1, Math.max(0, ratio));
      const y = rule.height(centre.y, x, z, ratio) + rng.nextNumberRange(-rule.heightJitter, rule.heightJitter) * blockM;
      const transparency = rule.transparency(edge) + rng.nextNumberRange(-0.03, 0.03);
      into.push(leafBlock(rng, blockM, palette, { x: xw, y, z: zw }, transparency, 1));
    }
  }
}

/**
 * The umbral canopy: a top dome and two underside bowl layers.
 *
 * The dome is domed by a quadratic falloff and tilted by a small
 * per-tree slope; the bowls hang under it, each narrower and lower
 * than the last. Leaves grow more transparent toward the edge, which
 * is what gives the canopy a soft outline instead of a wall.
 *
 * Args:
 *   into: Where the blocks are appended, in placement order.
 *   rng: For the jitter, the slope, the transparency and the colours.
 *   blockM: A block's side, metres.
 *   palette: The tree's colours, for the leaves.
 *   site: The trunk it crowns; the canopy's centre is its top.
 */
export function addDomeCanopy(into: Block[], rng: Rng, blockM: number, palette: TreePalette, site: CanopySite): void {
  const domeHeight = blockM * 0.5;
  const slopeX = rng.nextNumberRange(-0.03, 0.03) * blockM;
  const slopeZ = rng.nextNumberRange(-0.03, 0.03) * blockM;
  const span = Math.max(1, site.radiusBlocks);
  addLeafLayer(into, rng, blockM, palette, site.top, site.radiusBlocks, {
    radiusJitter: [-0.2, 0.2],
    heightJitter: 0.15,
    spacing: 1.5,
    height: (centreY, x, z, ratio) => centreY + domeHeight * (1 - ratio ** 2) + (x * slopeX + z * slopeZ) / span,
    transparency: (edge) => 0.05 + 0.55 * edge,
  });

  for (let layer = 1; layer <= CANOPY_BOWL_LAYERS; layer += 1) {
    const fraction = layer / CANOPY_BOWL_LAYERS;
    const radius = Math.max(1, site.radiusBlocks - Math.floor(fraction * (site.radiusBlocks * 0.6)));
    const centre = { x: site.top.x, y: site.top.y - blockM * (layer * 0.6), z: site.top.z };
    addLeafLayer(into, rng, blockM, palette, centre, radius, {
      radiusJitter: [-0.25, 0.15],
      heightJitter: 0.3,
      spacing: 1.7,
      height: (centreY) => centreY,
      transparency: (edge) => 0.07 + 0.43 * edge,
    });
  }
}

/**
 * The tiered canopy: discs stacked up the trunk, each narrower than
 * the one under it, to a point past the top.
 *
 * The tiers start at :data:`TIER_START` of the trunk's height and
 * climb by :data:`TIER_SPACING` blocks, each centred on the trunk
 * where it leans to at that height, and each disc's radius shrinks
 * from the canopy's at the bottom to :data:`TIER_LEAST_RADIUS` just
 * under the top, with the last tier, a block past the top, a single
 * leaf for the tip. A tier's rim droops a little below its middle, which is what a
 * fir's boughs do.
 *
 * Args:
 *   into: Where the blocks are appended, in placement order.
 *   rng: For the jitter, the transparency and the colours.
 *   blockM: A block's side, metres.
 *   palette: The tree's colours, for the leaves.
 *   site: The trunk it crowns, from its base to its top.
 */
export function addTieredCanopy(into: Block[], rng: Rng, blockM: number, palette: TreePalette, site: CanopySite): void {
  const trunkM = site.top.y - site.base.y;
  const bottomY = site.base.y + trunkM * TIER_START;
  const span = site.top.y + blockM - bottomY;
  const tiers = Math.max(2, Math.floor(span / (TIER_SPACING * blockM)));
  for (let tier = 0; tier < tiers; tier += 1) {
    const climb = tier / (tiers - 1);
    const y = bottomY + climb * span;
    // Where the trunk is at this height: it leans in proportion to
    // how high a row sits, so the tier sits on the leaning trunk
    // rather than beside it.
    const along = Math.min(1, (y - site.base.y) / trunkM);
    const centre = { x: site.base.x + (site.top.x - site.base.x) * along, y, z: site.base.z + (site.top.z - site.base.z) * along };
    // Never narrower than two blocks under the tip: the trunk is a
    // block and a half thick to the top, and a one-block ring of
    // leaves sat inside it and left the bare column poking out.
    const radius = climb === 1 ? 0 : Math.max(TIER_LEAST_RADIUS, Math.round(site.radiusBlocks * (1 - climb)));
    addLeafLayer(into, rng, blockM, palette, centre, radius, {
      radiusJitter: [-0.25, 0.15],
      heightJitter: 0.2,
      spacing: TIER_LEAF_SPACING,
      height: (centreY, _x, _z, ratio) => centreY - 0.35 * blockM * Math.min(1, ratio),
      transparency: (edge) => 0.05 + 0.45 * edge,
    });
  }
}

/**
 * The fronds: a ring of arms from the trunk's top, each a chain of
 * flat leaves that rises then droops as it reaches out.
 *
 * Between :data:`MIN_FRONDS` and :data:`MAX_FRONDS` of them, spaced
 * evenly round the top with each turned a little off its place, and
 * each as long as the canopy's radius in blocks. A frond's height
 * along its length is a bow, up by a third of a block near the trunk
 * and down by seven tenths at its tip, and its leaves grow more
 * see-through toward the tip. A small crown of leaves sits over the
 * top, so the trunk does not end in a hole between the fronds.
 *
 * Args:
 *   into: Where the blocks are appended, in placement order.
 *   rng: For the count, the turns, the transparency and the colours.
 *   blockM: A block's side, metres.
 *   palette: The tree's colours, for the leaves.
 *   site: The trunk it crowns; the fronds spring from its top.
 */
export function addFrondCanopy(into: Block[], rng: Rng, blockM: number, palette: TreePalette, site: CanopySite): void {
  const fronds = rng.nextInteger(MIN_FRONDS, MAX_FRONDS);
  const length = Math.max(1, site.radiusBlocks);
  for (let frond = 0; frond < fronds; frond += 1) {
    const angle = (frond / fronds) * Math.PI * 2 + rng.nextNumberRange(-0.15, 0.15);
    for (let step = 1; step <= length; step += 1) {
      const reach = step / length;
      const out = step * blockM * 0.9;
      const position = {
        x: site.top.x + Math.cos(angle) * out,
        y: site.top.y + blockM * (1.5 * reach - 2.2 * reach * reach),
        z: site.top.z + Math.sin(angle) * out,
      };
      into.push(leafBlock(rng, blockM, palette, position, 0.05 + 0.35 * reach + rng.nextNumberRange(-0.03, 0.03), FROND_FLATNESS));
    }
  }
  const crown = { x: site.top.x, y: site.top.y + blockM * 0.3, z: site.top.z };
  addLeafLayer(into, rng, blockM, palette, crown, 1, {
    radiusJitter: [-0.2, 0.2],
    heightJitter: 0.15,
    spacing: 1.2,
    height: (centreY) => centreY,
    transparency: () => 0.05,
  });
}
