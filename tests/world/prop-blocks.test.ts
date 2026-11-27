/**
 * The block record's two functions: a ``#rrggbb`` colour read into the
 * 0 to 255 channels a block carries, so a biome's text colour can be
 * held against the Luau's triplets, and a block's box, which the
 * physics collides against whether a generator grew the block or a
 * cave laid it.
 */

// @vitest-environment node

import { describe, expect, it } from "vitest";

import { type Block, BlockMaterial, boundsOfBlock, rgbOfHex } from "../../src/world/prop-blocks.js";

describe("rgbOfHex", () => {
  it("reads each channel in turn, upper or lower case", () => {
    expect(rgbOfHex("#654321")).toStrictEqual({ r: 101, g: 67, b: 33 });
    expect(rgbOfHex("#6A9D4D")).toStrictEqual({ r: 106, g: 157, b: 77 });
    expect(rgbOfHex("#000000")).toStrictEqual({ r: 0, g: 0, b: 0 });
    expect(rgbOfHex("#ffffff")).toStrictEqual({ r: 255, g: 255, b: 255 });
    expect(rgbOfHex("#ff0080")).toStrictEqual({ r: 255, g: 0, b: 128 });
  });
});

describe("boundsOfBlock", () => {
  it("is the block's box, half its size either way from its centre", () => {
    // A slate block at (3, 4, 5), 2 wide, 1 tall and 0.5 deep: worked by
    // hand, its box runs 2 to 4 in x, 3.5 to 4.5 in y, 4.75 to 5.25 in z.
    const block: Block = {
      position: { x: 3, y: 4, z: 5 },
      size: { x: 2, y: 1, z: 0.5 },
      colour: { r: 150, g: 150, b: 150 },
      material: BlockMaterial.Slate,
      transparency: 0,
      collidable: true,
      castShadow: true,
    };

    expect(boundsOfBlock(block)).toStrictEqual({ minX: 2, maxX: 4, minY: 3.5, maxY: 4.5, minZ: 4.75, maxZ: 5.25 });
  });
});
