/**
 * The centipede's own clock, on two real games' centipedes in Chromium: a frame of the wall clock is
 * lived as three times as many of its own seconds, in as few equal steps of at most a sixtieth of its
 * own second as cover them, so one long frame walks it exactly where the same time in short frames does.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Centipede, TEMPO } from "../../src/centipede.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../../src/feeler-motion.js";
import { writeUltimate } from "../../src/feelers.js";
import type { Game } from "../../src/game.js";
import { buildModel } from "../../src/model.js";
import { writeBody } from "../../src/skeleton.js";
import { ORIGIN_START } from "../../src/start.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

/** Where the walk has got to: the head, its heading and speed, and every foot. */
function walked(g: Game): number[] {
  const { head, heading } = g.bug.trail;
  return [g.bug.t, head.x, head.z, heading, g.bug.steer.v, ...g.bug.gait.legs.flatMap(l => [l.foot.x, l.foot.y, l.foot.z])];
}

describe("a frame of the centipede's life", () => {
  // [wall seconds in a frame, the steps it is lived in], worked by hand: TEMPO (4) of its own seconds
  // to each one of the wall clock, cut into ceil(own * 60) equal steps
  const frames: readonly (readonly [number, number])[] = [
    [1 / 240, 1],    // own 1/60: one whole step
    [1 / 239, 2],    // own 4/239, just over a sixtieth: two
    [1 / 120, 2],    // own 1/30: two of 1/60
    [1 / 60, 4],     // own 1/15: four of 1/60
    [0.045, 11],     // own 0.18, near the loop's longest frame: 10.8 sixtieths, so eleven
  ];
  test.each(frames)("of %f wall seconds is lived in %i equal steps of its own, each a sixtieth or shorter", (wall, n) => {
    const once = makeGame(), split = makeGame();
    for (const g of [once, split]) g.bug.steer.auto = true;
    // a short frame of wall/n is one step of its own on its own, so the split walk takes exactly n steps
    // a frame; two of its own seconds, short enough that rounding in the two step lengths stays unseen
    const count = Math.round(2 / (TEMPO * wall));
    for (let k = 0; k < count; k++) {
      once.bug.update(wall);
      for (let j = 0; j < n; j++) split.bug.update(wall / n);
    }
    const a = walked(once), b = walked(split);
    expect(held(a[0], 0, a.length)).toBeCloseTo(count * TEMPO * wall, 9);
    expect(held(a[4], 4, a.length)).toBeGreaterThan(0);
    a.forEach((v, k) => { expect(v).toBeCloseTo(held(b[k], k, b.length), 6); });
  });

  test("ends with the plates, the flank and the ultimate legs drawn where the body and the feelers now are, the feelers on the game's clock", () => {
    const g = makeGame(), model = buildModel(new THREE.Scene());
    const bug = new Centipede(model, g.world.ground, g.world.rocks, ORIGIN_START, new Feelers(FEELER_RATE, ANTENNA_REACH));
    bug.steer.auto = true;
    for (let k = 0; k < 30; k++) bug.update(1 / 60);
    // half a second of the wall clock: the left ultimate leg's yaw sway, tuned at 1.3 rad/s and starting
    // at -1, has turned 1.3 * 0.6 * 0.5 = 0.39 on the game's clock, not three times that on the centipede's
    const phases = held(bug.feelers.ultimate[0], 0, bug.feelers.ultimate.length).phases;
    expect(held(phases[0], 0, phases.length)).toBeCloseTo(-1 + 0.39, 9);
    expect(bug.t).toBeCloseTo(0.5 * TEMPO, 9);
    const read = (): number[] => [
      ...model.tergites.instanceMatrix.array, ...model.sternites.instanceMatrix.array,
      ...model.core.geometry.getAttribute("position").array, ...model.ultimate.instanceMatrix.array,
    ];
    const drawn = read();
    // drawing them again from the body and the feelers as the frame left them changes nothing
    writeBody(model, bug.body);
    writeUltimate(model.ultimate, bug.body, bug.feelers);
    const again = read();
    expect(again.length).toBe(drawn.length);
    let differ = 0;
    again.forEach((v, k) => { if (v !== held(drawn[k], k, drawn.length)) differ++; });
    expect(differ).toBe(0);
    // and the body did move, so a mesh left as it was drawn at the start would not pass
    expect(Math.hypot(bug.trail.head.x, bug.trail.head.z)).toBeGreaterThan(0.05);
  });
});
