/**
 * The legs at the limits of their reach, on a real game's centipede: a foot set past where the leg can
 * reach is counted as a stretch and the leg drawn reaching straight for it, a raised leg whose foot is
 * flung away is pulled back within reach, the gait's push with no foot on the ground is none, and the
 * grass drawn with nothing pressing it reads no pressers.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { LEG, legScale } from "../../src/dimensions.js";
import type { Game } from "../../src/game.js";
import { buildModel } from "../../src/model.js";
import { writeLegs } from "../../src/skeleton.js";
import { newStats } from "../../src/stats.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

describe("a leg past its reach", () => {
  test("is counted as stretched, and drawn reaching straight from the hip as far as femur and tibia go", () => {
    const g = makeGame();
    run(g, 0.5);
    const legs = g.bug.gait.legs, leg = held(legs[9], 9, legs.length);
    leg.foot.set(leg.foot.x + Math.sign(leg.side) * 4, leg.foot.y, leg.foot.z);
    const stats = newStats();
    writeLegs(buildModel(new THREE.Scene()), g.bug.body, legs, stats);
    expect(stats.stretchOver).toBe(1);
    expect(stats.maxStretch).toBeGreaterThan(1);
    const reach = (LEG.femur + LEG.tibia) * legScale(leg.i);
    expect(leg.ankle.distanceTo(leg.hip)).toBeCloseTo(reach, 9);
  });
});

describe("a raised leg", () => {
  test("whose foot is flung far out is pulled back within the leg's reach in one frame", () => {
    const g = makeGame();
    g.press.rear = true;
    run(g, 1.5);
    const leg = g.bug.gait.legs.find(l => l.step.kind === "aerial");
    if (leg === undefined) throw new Error("rearing raised no leg");
    leg.foot.set(leg.foot.x + Math.sign(leg.side) * 3, leg.foot.y + 1, leg.foot.z);
    g.tick(DT);
    const whole = (LEG.femur + LEG.tibia + LEG.tarsus) * legScale(leg.i);
    expect(leg.step.kind).toBe("aerial");
    expect(leg.foot.distanceTo(leg.hip)).toBeLessThan(whole);
  });
});

describe("the gait's push", () => {
  test("is none with no foot on the ground, and some with every foot planted", () => {
    const g = makeGame();
    run(g, 0.5);
    const gait = g.bug.gait;
    for (const leg of gait.legs) leg.step = { kind: "swinging", start: leg.p, end: leg.p + 0.3 };
    expect(gait.propulsion(0.6)).toBe(0);
    for (const leg of gait.legs) leg.step = { kind: "planted", cycle: Math.floor(leg.p) };
    expect(gait.propulsion(0.6)).toBeGreaterThan(0);
  });
});

describe("the grass", () => {
  test("drawn with pressing turned off reads no pressers, and with it on reads the centipede's", () => {
    const g = makeGame();
    run(g, 0.5);
    const u = g.world.chunks.grass.uniforms;
    g.render(DT);
    expect(u.uPressN.value).toBeGreaterThan(0);
    g.pressOff = true;
    g.render(DT);
    expect(u.uPressN.value).toBe(0);
  });
});
