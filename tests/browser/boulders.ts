/**
 * Boulders placed beside a leg, for tests of where the feet go near one: flat-topped, at a stated
 * distance from the leg's hip, and known to the body's near-rock list at once.
 */
import type * as THREE from "three";
import type { Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import type { Obstacle } from "../../src/rocks.js";

/** How far a foot keeps off a boulder's footprint, as body.ts's offRocks states it. */
export const BERTH = 0.035;

/**
 * A flat-topped boulder `height` tall and of radius r, centred so its kept-off edge is `edge` from the
 * leg's hip toward `toward`, added to the game's world and its centipede's near rocks.
 *
 * Args:
 *   g (Game): the game.
 *   leg (Leg): the leg whose hip it is placed from (its hip as last drawn).
 *   toward (THREE.Vector3): the direction from the hip to place it in.
 *   edge (number): from the hip to the kept-off edge.
 *   r (number): the boulder's radius.
 *   height (number): its height above the ground at its centre.
 *
 * Returns:
 *   Obstacle: the boulder.
 */
export function boulderBeside(g: Game, leg: Leg, toward: THREE.Vector3, edge: number, r: number, height: number): Obstacle {
  const dx = toward.x - leg.hip.x, dz = toward.z - leg.hip.z, d = Math.hypot(dx, dz), out = edge + BERTH + r;
  const x = leg.hip.x + (dx / d) * out, z = leg.hip.z + (dz / d) * out;
  const rock: Obstacle = { kind: "rock", x, z, y: g.world.ground.surface(x, z), r, env: new Float32Array(8).fill(height) };
  g.world.rocks.push(rock);
  g.bug.body.findNearRocks();
  return rock;
}
