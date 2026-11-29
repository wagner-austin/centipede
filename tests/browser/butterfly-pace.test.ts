/**
 * How fast the butterflies fly against the centipede's quickened clock, on a real game in Chromium:
 * a companion's top speed is 6.4 of the centipede's metres a second, faster than its dash, and a
 * startled wild one's 2.0, slower than its walk, each three times as quick on the wall clock as the
 * centipede is; a wild one turns toward where it wants to go at its own unquickened rate.
 */
import { describe, expect, test } from "vitest";
import { Flight, type Butterfly } from "../../src/butterfly.js";
import type { Game } from "../../src/game.js";
import { SPECIES } from "../../src/species.js";
import { held } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
// the rules butterfly.ts states, in the centipede's own metres a second, and three of its seconds to
// each of the wall clock ("triple everything")
const TEMPO = 3, TOP = 6.4, FLEE = 2.0;
// the flutter added after the speed limit: 0.8, 0.6 and 0.8 of the flutter strength along x, y and z
// (1 for a companion flying about, 0.8 for one fleeing), so a speed is the limit give or take its length
const flutter = (strength: number): number => strength * Math.hypot(0.8, 0.6, 0.8);
const flatFlutter = (strength: number): number => strength * Math.hypot(0.8, 0.8);
const speed = (b: Butterfly): number => b.vel.length();
const flatSpeed = (b: Butterfly): number => Math.hypot(b.vel.x, b.vel.z);

function wildAt(g: Game, x: number, z: number): Butterfly {
  return g.flock.spawnAt(x, z, held(SPECIES[0], 0, SPECIES.length));
}

describe("a companion", () => {
  test("flying to somewhere far off goes at its top speed, quickened with the centipede", () => {
    const g = makeGame();
    const b = held(g.flock.companions[0], 0, g.flock.companions.length);
    b.state = Flight.Fly; b.timer = 100; b.goalTimer = 100;
    b.pos.set(b.pos.x + 30, b.pos.y, b.pos.z);
    b.goal.set(b.pos.x + 200, b.pos.y, b.pos.z);
    b.vel.set(0, 0, 0);
    // closing at 5 x 3 of its velocity's gap a second, it is at its limit well within a second
    for (let k = 0; k < 60; k++) b.update(DT);
    expect(speed(b)).toBeGreaterThan(TOP * TEMPO - flutter(1) - 1e-6);
    expect(speed(b)).toBeLessThan(TOP * TEMPO + flutter(1) + 1e-6);
  });
});

describe("a startled wild butterfly", () => {
  test("flies off at its flee speed, quickened with the centipede", () => {
    const g = makeGame();
    const h = g.bug.headPose, b = wildAt(g, h.x + 1, h.z);
    b.state = Flight.Flee; b.timer = 100;
    b.vel.set(0, 0, 0);
    for (let k = 0; k < 90; k++) b.update(DT);
    expect(speed(b)).toBeGreaterThan(FLEE * TEMPO - flutter(0.8) - 1e-6);
    expect(speed(b)).toBeLessThan(FLEE * TEMPO + flutter(0.8) + 1e-6);
  });

  test("turns toward where it flees at its own rate: a twelfth of the way in a sixtieth of a second", () => {
    const g = makeGame();
    const h = g.bug.headPose, b = wildAt(g, h.x + 1, h.z);
    b.state = Flight.Flee; b.timer = 100;
    b.vel.set(0, 0, 0);
    b.update(DT);
    // it wants its flee speed (6 on the wall clock), mostly level (its goal 3 out and at most about 1 up,
    // so at least 3 / hypot(3, 1) of it level), give or take its level flutter; from rest it covers 5 x
    // 1/60 = 1/12 of the way there in one frame
    const lo = (FLEE * TEMPO * 3 / Math.hypot(3, 1) - flatFlutter(0.8)) / 12;
    const hi = (FLEE * TEMPO + flatFlutter(0.8)) / 12;
    expect(flatSpeed(b)).toBeGreaterThan(lo);
    expect(flatSpeed(b)).toBeLessThan(hi);
  });
});
