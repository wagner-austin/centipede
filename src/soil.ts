/**
 * The soil's colour on the GPU, one definition for everything drawn as soil or meeting it: the ground
 * (world.ts) and the foot of every trunk (tree-bark.ts), so bark fades into exactly the soil it stands
 * in. The colour at a world point (x, z) is the soil texture at (x, z) / SOIL_TILE, times soilShade's
 * damp and dry patches, times SOIL_TINT.
 */
import { glslFloat, wrapK } from "./terrain.js";

/** Units per repeat of the soil texture: 250 repeats across the world. */
export const SOIL_TILE = 8;

/** The soil's warm tint over the texture and its patches, as a GLSL vec3. */
export const SOIL_TINT_GLSL = "vec3( 1.0, 0.98, 0.95 )";

/** Damp and dry patches over the soil: a sum of waves with whole cycles across the world. */
export const SOIL_SHADE_GLSL = `
float soilShade(vec2 p) {
  float damp = 0.6 * (0.7 * sin(${glslFloat(wrapK(0.18))} * p.x + 1.3) * sin(${glslFloat(wrapK(0.21))} * p.y + 0.4)
      + 0.3 * sin(${glslFloat(wrapK(0.13))} * p.x - ${glslFloat(wrapK(0.16))} * p.y + 2.2))
    + 0.25 * sin(${glslFloat(wrapK(0.6))} * p.x + 2.1) * sin(${glslFloat(wrapK(0.55))} * p.y + 0.9);
  return clamp(0.92 + damp * 0.35, 0.6, 1.15);
}
`;
