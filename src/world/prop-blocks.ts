/**
 * What the prop generators emit: a prop described as blocks, never
 * built.
 *
 * ``tree-gen.ts`` and ``rock-gen.ts`` are ports of the operator's Luau
 * (``arena-game/shared/ArenaGame/Generators``), and the shape they
 * emit is the shape those already emit: an ordered list of boxes, each
 * carrying every property a renderer needs to set, so the renderer is
 * a loop and the generator is testable with no graphics at all. Not
 * one line here touches three.js; ``props-mesh.ts`` is the only module
 * that turns a block into something on screen.
 *
 * WHY ONE RECORD RATHER THAN ONE PER GENERATOR. The Luau declares
 * ``Vec3`` and ``Block`` separately inside TreeGen and RockGen, and
 * RockGen says why in its own words: not to take a dependency on a
 * sibling module "just for the shared three-line type". That is right
 * in Luau, where typing is structural, so the two records ARE the same
 * type and values flow between them for free. It does not survive the
 * port. Here the two would be different types with different material
 * unions, ``"Slate"`` would not fit the tree's, and the renderer,
 * which has to instance both from one list, would need a union or a
 * cast to hold them together. So the record has one home, and both
 * generators import it.
 *
 * IT IMPORTS NOTHING. The axis-aligned box a block collides as is
 * declared here beside :func:`boundsOfBlock`, which makes one, rather
 * than in ``zone-surfaces.ts``, which sorts them into cells: so the
 * generators close over this file alone and a game that grows the
 * same trees lifts them without the zone machinery.
 */

/** A generated solid's axis-aligned world bounds. */
export interface SolidBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A point or a size, metres. */
export interface Vec3 {
  /** Right-positive. */
  readonly x: number;

  /** Up-positive. */
  readonly y: number;

  /** Toward-camera-positive. */
  readonly z: number;
}

/**
 * A colour, 0 to 255 per channel.
 *
 * The Luau's ``ThemePacks.RGB``, carried through in its own units
 * rather than converted here, so a block's colour can be read against
 * the Luau's triplets without arithmetic in between. The colours a
 * prop is grown in come from the zone's biome as ``#rrggbb`` text
 * (``biome.ts``) and are converted once at the generator by
 * :func:`rgbOfHex`; ``props-mesh.ts`` converts the other way at the
 * boundary, as the Luau converts to ``Color3`` at its own.
 */
export interface Rgb {
  /** Red, 0 to 255. */
  readonly r: number;

  /** Green, 0 to 255. */
  readonly g: number;

  /** Blue, 0 to 255. */
  readonly b: number;
}

/**
 * A ``#rrggbb`` colour as a block carries it.
 *
 * Args:
 *   hex: The colour, already held to ``requireHexColour``
 *     (``validate.ts``): every caller reads it off a decoded biome.
 *
 * Returns:
 *   Its channels, 0 to 255 each.
 */
export function rgbOfHex(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff };
}

/**
 * What a block is made of.
 *
 * The Roblox material names the two generators use, carried through
 * untranslated so a block here can be read against the Luau line that
 * produced it: ``Wood`` for a trunk or branch, ``SmoothPlastic`` for a
 * leaf, ``Slate`` for a rock. The renderer decides what each one looks
 * like in this game's lighting; nothing outside it should read these
 * as three.js material names, because they are not.
 */
export enum BlockMaterial {
  Wood = "Wood",
  SmoothPlastic = "SmoothPlastic",
  Slate = "Slate",
}

/** One block of a prop, described rather than built. */
export interface Block {
  /** Its centre. */
  readonly position: Vec3;

  /** Its extent on each axis, metres. */
  readonly size: Vec3;

  /** Its colour. */
  readonly colour: Rgb;

  /** What it is made of. */
  readonly material: BlockMaterial;

  /** 0 opaque to 1 invisible. */
  readonly transparency: number;

  /**
   * Whether a body would be stopped by it.
   *
   * Carried because the source carries it, and read by nothing in the
   * simulation: a slime is stopped by the prop's CIRCLE
   * (``world/props.ts``), which the server knows without generating a
   * single block. A renderer may use it to decide what casts a
   * shadow or what a ray hits.
   */
  readonly collidable: boolean;

  /** Whether it casts a shadow. */
  readonly castShadow: boolean;
}

/**
 * The bounds of one block: what the physics collides against for it
 * (``zone-surfaces.ts``), whether a generator grew it or the cave laid
 * it (``cave-blocks.ts``).
 *
 * Args:
 *   block: The block, in world coordinates.
 *
 * Returns:
 *   Its axis-aligned box.
 */
export function boundsOfBlock(block: Block): SolidBounds {
  return {
    minX: block.position.x - block.size.x / 2, maxX: block.position.x + block.size.x / 2,
    minY: block.position.y - block.size.y / 2, maxY: block.position.y + block.size.y / 2,
    minZ: block.position.z - block.size.z / 2, maxZ: block.position.z + block.size.z / 2,
  };
}
