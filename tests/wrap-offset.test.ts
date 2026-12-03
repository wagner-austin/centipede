import { describe, expect, test } from "vitest";
import { wrapOffset } from "../src/game.js";
import { WORLD_HALF, WORLD_SIZE } from "../src/terrain.js";

describe("wrapOffset", () => {
  test("moves a coordinate a whole world back from the far edge, forward from the near one, else not at all", () => {
    expect(wrapOffset(WORLD_HALF)).toBe(-WORLD_SIZE);
    expect(wrapOffset(WORLD_HALF + 3)).toBe(-WORLD_SIZE);
    expect(wrapOffset(WORLD_HALF - 1e-9)).toBe(0);
    expect(wrapOffset(-WORLD_HALF)).toBe(0);
    expect(wrapOffset(-WORLD_HALF - 1e-9)).toBe(WORLD_SIZE);
    expect(wrapOffset(0)).toBe(0);
  });
});
