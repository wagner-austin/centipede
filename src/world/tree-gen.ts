/**
 * The blocky tree, ported from the operator's Luau, grown to a shape.
 *
 * Ported from ``arena-game/shared/ArenaGame/Generators/TreeGen.lua``
 * (``TreeGen.generate``), which is itself a verbatim port of
 * ``mining-game/shared/MiningGame/TreeFactory.lua``, the body of
 * ``SpawnBlocky``. EVERY SHAPE TUNABLE IS THE SHAPE'S, and the
 * broadleaf shape (``tree-shapes.ts``, :data:`BROADLEAF`) keeps
 * every source value: trunk thickness 1.35, trunk variation 0.15,
 * branch start height 0.45, branch chance 0.5, trunk height 10 to 30,
 * branch length 2 to 5, canopy radius 8 to 11. Changing one of those
 * is changing the operator's tree, which is a decision to make at
 * home and port back, not a knob to turn here. The ONE exception is
 * the block size, and :interface:`TreeGenConfig` says why at length.
 *
 * THE SHAPE IS THE CALLER'S, since 2026-09-21 (board task 77780eb2).
 * The trunk's taper, its lean, how thick it is, whether it branches
 * and how, and which canopy crowns it were this module's constants
 * until the variants: a conifer, a palm and a dead tree are the same
 * generator reading a different :interface:`TreeShape`, so one
 * algorithm grows four trees, and the broadleaf grown from a seed is
 * block for block the tree it was before there were four.
 *
 * THE COLOURS ARE THE CALLER'S, since 2026-09-20. The Luau's three
 * (trunk 101/67/33, leaves 106/157/77, accent 141/190/97) were
 * constants here until the biomes (``biome.ts``): a snowfield's
 * conifer is dark and a desert's dead tree is grey, and the same
 * trunk, branch and canopy are grown in whichever colours the zone's
 * biome names, as :interface:`TreeGenConfig` carries them. The
 * grassland biome (``biomes.ts``) carries the Luau's three. A shape
 * may bleach the bark toward white (``trunkBleach``), which is how a
 * dead tree is pale in whatever wood its biome names.
 *
 * WHAT IS KEPT, which is the algorithm entire: a Box-Muller sample for
 * the trunk height, truncated to its range, so most trees are middling
 * and a tall one is an event; a trunk of stacked blocks leaning by a
 * wobble applied in proportion to how high a block sits, so it bends
 * rather than shearing off its base; branches rolled per eligible row,
 * each a chain running out in one of four cardinal directions and
 * stepping up every second block; and an umbral canopy of a top dome
 * plus two underside bowls, every leaf placed by blue-noise rejection
 * against a spatial hash so the foliage is even without comparing each
 * leaf with every leaf before it (``tree-canopy.ts``, beside the two
 * canopies that are not the Luau's).
 *
 * WHAT CHANGES, and only these:
 *   - the Luau's ``Rng`` protocol is ``world/random.ts``'s, and its
 *     ``gaussian`` lives there too, because a normal sample is not a
 *     fact about trees;
 *   - the block record is ``prop-blocks.ts``'s, shared with the rock
 *     rather than declared twice, for the reason that file gives;
 *   - the Roblox ``PointLight`` and ``ParticleEmitter`` decorations are
 *     absent, exactly as they are absent from the Luau, because they
 *     are renderer-side polish.
 *
 * Nothing here touches three.js, so a tree can be asserted block by
 * block with no browser at all (``tests/world/tree-gen.test.ts``).
 */

import { type Block, BlockMaterial, type Rgb, rgbOfHex, type Vec3 } from "./prop-blocks.js";
import { type Rng, gaussian } from "./random.js";
import { type CanopySite, type TreePalette, addDomeCanopy, addFrondCanopy, addTieredCanopy } from "./tree-canopy.js";
import { CanopyKind, type TreeShape } from "./tree-shapes.js";

/**
 * The colours a tree is grown in: a biome's (``biome.ts`` carries one
 * per biome and decodes it), or whatever a game that grows these trees
 * paints its own in. Declared here, beside the generator that reads
 * it, so the generator closes over leaf modules alone.
 */
export interface TreeLook {
  /** The trunk and branches, ``#rrggbb``. */
  readonly trunk: string;

  /** Most leaves, ``#rrggbb``. */
  readonly leaves: string;

  /** The one leaf in five that is lighter, ``#rrggbb``. */
  readonly leavesAccent: string;
}

/** How one tree is built. */
export interface TreeGenConfig {
  /**
   * A block's side, metres.
   *
   * THE ONE NUMBER THAT IS NOT PORTED. The Luau's is 8, in Roblox
   * studs, and a trunk is 10 to 30 blocks; at 8 METRES a block that is
   * a tree standing 80 to 240 m in a meadow 96 m from centre to wall.
   * Studs are not metres, so rather than bury a conversion factor
   * nobody asked for, the caller chooses a size in this game's own
   * units (``world/props.ts``) and every other value in this module
   * keeps its source value exactly. If you are ever tempted to "fix"
   * this back to 8, this paragraph is why it is not 8.
   */
  readonly blockSizeM: number;

  /** How much larger than the source tree this one is. */
  readonly scale: number;

  /** The colours it is grown in: the zone's biome's (``biome.ts``). */
  readonly look: TreeLook;

  /** Which tree it is: the rules for its trunk, branches and canopy (``tree-shapes.ts``). */
  readonly shape: TreeShape;
}

/** One tree, as a list of blocks to build. */
export interface Tree {
  /** Every block: the trunk bottom-up, then the branches, then the canopy. */
  readonly blocks: readonly Block[];

  /**
   * The index in ``blocks`` of the trunk's base block, always 0.
   *
   * Returned rather than left to be assumed, as the Luau returns its
   * ``primaryBlockIndex``, so a change to the block ordering surfaces
   * as a change to this record instead of as a tree drawn from the
   * wrong anchor.
   */
  readonly baseBlockIndex: number;
}

/**
 * A tree block's side in this game, metres.
 *
 * THE ONE VALUE CHOSEN HERE RATHER THAN PORTED, and the reason is in
 * :interface:`TreeGenConfig`: the Luau's 8 is in Roblox studs. At this
 * size a unit-scale trunk of 10 to 30 rows stands 16.5 to 49.5 m.
 * Rows taper from nine blocks to five to one. Collision and rendering
 * consume this same value. Every shape parameter stays at source value.
 */
export const TREE_BLOCK_SIZE_M = 1.65;

/**
 * A colour blended toward white.
 *
 * Args:
 *   colour: The biome's.
 *   bleach: How far toward white, 0 to 1.
 *
 * Returns:
 *   The colour, each channel moved that share of the way to 255 and
 *   rounded, so a bleach of zero is the biome's colour exactly.
 */
function bleached(colour: Rgb, bleach: number): Rgb {
  const channel = (value: number): number => Math.round(value + (255 - value) * bleach);
  return { r: channel(colour.r), g: channel(colour.g), b: channel(colour.b) };
}

/** What the trunk's draws decided, shared by its rows, its branches and its canopy. */
interface TrunkDraw {
  /** The shape it is grown to. */
  readonly shape: TreeShape;

  /** A block's side after the scale, metres. */
  readonly blockM: number;

  /** How many rows it stands. */
  readonly height: number;

  /** Its thickness, metres. */
  readonly thickness: number;

  /** How far its top leans from its base along x, metres. */
  readonly wobbleX: number;

  /** How far its top leans from its base along z, metres. */
  readonly wobbleZ: number;
}

/**
 * The trunk: stacked rows leaning in proportion to height, each row a
 * nine-block square, a five-block cross or the core alone as the
 * shape's taper says.
 *
 * Args:
 *   into: Where the blocks are appended, bottom-up, the core of each
 *     row first.
 *   base: Where the trunk meets the ground.
 *   trunk: The rows, the block, the thickness, the wobble and the
 *     shape, drawn before the rows are laid.
 *   palette: The tree's colours, for the wood.
 */
function addTrunk(into: Block[], base: Vec3, trunk: TrunkDraw, palette: TreePalette): void {
  for (let i = 0; i < trunk.height; i += 1) {
    const lean = i / trunk.height;
    const core: Block = {
      position: { x: base.x + trunk.wobbleX * lean, y: base.y + i * trunk.blockM + trunk.blockM * 0.5, z: base.z + trunk.wobbleZ * lean },
      size: { x: trunk.thickness, y: trunk.blockM, z: trunk.thickness },
      colour: palette.trunk,
      material: BlockMaterial.Wood,
      transparency: 0,
      collidable: true,
      castShadow: false,
    };
    into.push(core);
    const radius = lean < trunk.shape.crossTo ? 1 : 0;
    for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
      for (let offsetZ = -radius; offsetZ <= radius; offsetZ += 1) {
        if (offsetX === 0 && offsetZ === 0) {
          continue;
        }
        if (lean >= trunk.shape.wideBaseTo && offsetX !== 0 && offsetZ !== 0) {
          continue;
        }
        into.push({
          ...core,
          position: {
            x: core.position.x + offsetX * trunk.thickness,
            y: core.position.y,
            z: core.position.z + offsetZ * trunk.thickness,
          },
        });
      }
    }
  }
}

/**
 * The branches: rolled per eligible row, each a chain running out
 * along one cardinal direction and stepping up every second block.
 *
 * Args:
 *   into: Where the blocks are appended, in trunk-row order.
 *   rng: For the roll, the direction and the length of each.
 *   base: Where the trunk meets the ground.
 *   trunk: The rows, the block, the thickness, the wobble and the
 *     shape.
 *   palette: The tree's colours, for the wood.
 *   scale: How much larger than the source tree this one is, which
 *     lengthens each branch.
 */
function addBranches(into: Block[], rng: Rng, base: Vec3, trunk: TrunkDraw, palette: TreePalette, scale: number): void {
  const { shape, blockM } = trunk;
  for (let i = Math.floor(trunk.height * shape.branchStartHeight); i <= trunk.height - 2; i += 1) {
    if (rng.nextNumber() >= shape.branchChance) {
      continue;
    }
    const direction = rng.nextInteger(1, 4);
    const length = Math.max(1, Math.floor(rng.nextInteger(shape.minBranchLength, shape.maxBranchLength) * scale + 0.5));
    const thickness = Math.max(blockM * 0.8, trunk.thickness * 0.7);
    const lean = i / trunk.height;
    for (let j = 0; j < length; j += 1) {
      const step = j + 1;
      const outX = direction === 1 ? step : direction === 2 ? -step : 0;
      const outZ = direction === 3 ? step : direction === 4 ? -step : 0;
      into.push({
        position: {
          x: base.x + trunk.wobbleX * lean + outX * blockM,
          // Every second block rises, so a branch climbs as it reaches.
          y: base.y + i * blockM + blockM * 0.5 + Math.floor(j / 2) * blockM,
          z: base.z + trunk.wobbleZ * lean + outZ * blockM,
        },
        size: { x: thickness, y: blockM, z: thickness },
        colour: palette.trunk,
        material: BlockMaterial.Wood,
        transparency: 0,
        // A branch is scenery: only the trunk is a wall, and in this
        // game not even that, since the prop's circle is what stops a
        // slime (``world/props.ts``).
        collidable: false,
        castShadow: false,
      });
    }
  }
}

/** A tree grown as far as its trunk: everything the branches and the canopy then build on. */
interface GrownTrunk {
  /** The trunk's blocks, bottom-up, the core of each row first; the branches and canopy are appended to this same list. */
  readonly blocks: Block[];

  /** What the trunk's draws decided. */
  readonly trunk: TrunkDraw;

  /** The tree's colours. */
  readonly palette: TreePalette;

  /** A block's side after the scale, metres. */
  readonly blockM: number;
}

/**
 * A tree's trunk: its draws taken from the stream and its rows laid.
 *
 * The first half of :func:`generateTree`, standing on its own because
 * the trunk is the tree's whole COLLIDABLE part — its branches and
 * its canopy are scenery (see :func:`addBranches`,
 * ``tree-canopy.ts``) — and the layout measures every tree it places
 * to find its circle (``props.ts``, :func:`propRadiusM`). Measuring a
 * whole tree to read its trunk generated the glade's 150 thousand
 * blocks to keep 60 thousand of them, 109 ms of a page start.
 *
 * Args:
 *   rng: The tree's stream. Only the trunk's draws are taken, and
 *     they come first, so a trunk grown alone is the same trunk the
 *     whole tree grows.
 *   base: Where the trunk meets the ground.
 *   config: A block's side, the scale, the colours and the shape.
 *
 * Returns:
 *   The trunk's blocks and what the branches and the canopy need.
 *
 * Raises:
 *   Error: If the block size or the scale is not positive. A
 *     zero-sided block is invisible and a negative scale turns the
 *     tree inside out; both are caller bugs worth naming rather than
 *     rendering.
 */
function growTrunk(rng: Rng, base: Vec3, config: TreeGenConfig): GrownTrunk {
  if (config.blockSizeM <= 0) {
    throw new Error(`generateTree: blockSizeM must be positive, got ${String(config.blockSizeM)}`);
  }
  if (config.scale <= 0) {
    throw new Error(`generateTree: scale must be positive, got ${String(config.scale)}`);
  }
  const { shape } = config;
  const blockM = config.blockSizeM * Math.max(config.scale, 0.1);
  // Converted once per tree rather than once per block: a canopy is
  // hundreds of leaves, and every one of them shares the same object.
  const palette: TreePalette = {
    trunk: bleached(rgbOfHex(config.look.trunk), shape.trunkBleach),
    leaves: rgbOfHex(config.look.leaves),
    leavesAccent: rgbOfHex(config.look.leavesAccent),
  };
  const mean = (shape.minTrunkHeight + shape.maxTrunkHeight) * 0.5;
  const spread = Math.max(1, (shape.maxTrunkHeight - shape.minTrunkHeight) / 6);
  const sampled = Math.min(shape.maxTrunkHeight, Math.max(shape.minTrunkHeight, gaussian(rng, mean, spread)));
  const trunk: TrunkDraw = {
    shape,
    blockM,
    height: Math.max(1, Math.floor(sampled * config.scale + 0.5)),
    thickness: blockM * (shape.trunkThickness + rng.nextNumberRange(-shape.trunkVariation, shape.trunkVariation)),
    wobbleX: rng.nextNumberRange(-blockM * shape.trunkLean, blockM * shape.trunkLean),
    wobbleZ: rng.nextNumberRange(-blockM * shape.trunkLean, blockM * shape.trunkLean),
  };
  const blocks: Block[] = [];
  addTrunk(blocks, base, trunk, palette);
  return { blocks, trunk, palette, blockM };
}

/**
 * A tree's trunk alone: every block of it that stops a slime, and
 * nothing that does not.
 *
 * What the layout measures a placed tree's circle from and what the
 * client's collision index is built of (``props.ts``,
 * ``elevation.ts``): the branches and the canopy are not collidable,
 * so generating them to throw them away is the largest single cost of
 * showing a zone.
 *
 * Args:
 *   rng: The tree's stream, as :func:`generateTree` would be given.
 *   base: Where the trunk meets the ground.
 *   config: A block's side, the scale, the colours and the shape.
 *
 * Returns:
 *   The trunk's blocks, bottom-up, the core of each row first: block
 *   for block the ones :func:`generateTree` returns before its
 *   branches, in the same order.
 *
 * Raises:
 *   Error: If the block size or the scale is not positive.
 */
export function treeTrunk(rng: Rng, base: Vec3, config: TreeGenConfig): readonly Block[] {
  return growTrunk(rng, base, config).blocks;
}

/**
 * One tree.
 *
 * Args:
 *   rng: Its whole shape comes from this one stream, so the same seed
 *     is the same tree, every time, in every browser.
 *   base: Where the trunk meets the ground.
 *   config: A block's side, how much larger than the source tree
 *     this one is, the colours it is grown in and the shape it is
 *     grown to.
 *
 * Returns:
 *   The tree: its trunk bottom-up, then its branches in trunk-row
 *   order, then its canopy.
 *
 * Raises:
 *   Error: If the block size or the scale is not positive. A
 *     zero-sided block is invisible and a negative scale turns the
 *     tree inside out; both are caller bugs worth naming rather than
 *     rendering.
 */
export function generateTree(rng: Rng, base: Vec3, config: TreeGenConfig): Tree {
  const { blocks, trunk, palette, blockM } = growTrunk(rng, base, config);
  const { shape } = config;
  addBranches(blocks, rng, base, trunk, palette, config.scale);

  const site: CanopySite = {
    base,
    top: { x: base.x + trunk.wobbleX, y: base.y + trunk.height * blockM, z: base.z + trunk.wobbleZ },
    radiusBlocks: Math.floor(rng.nextNumberRange(shape.minCanopyRadius, shape.maxCanopyRadius) * Math.max(config.scale, 1)),
  };
  switch (shape.canopy) {
    case CanopyKind.Dome:
      addDomeCanopy(blocks, rng, blockM, palette, site);
      break;
    case CanopyKind.Tiers:
      addTieredCanopy(blocks, rng, blockM, palette, site);
      break;
    case CanopyKind.Fronds:
      addFrondCanopy(blocks, rng, blockM, palette, site);
      break;
    case CanopyKind.Bare:
      break;
  }

  return { blocks, baseBlockIndex: 0 };
}
