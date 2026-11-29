/**
 * What a butterfly does, one case at a time, on a real game's centipede and world: a wild one flees
 * the head and settles where its fright ends, one with the head straight over it still gets away, a
 * companion is startled off a plate that rears and gives up landing on one, and a companion the body
 * walks into is pushed clear and the brush counted.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Flight, WARY, type Butterfly } from "../../src/butterfly.js";
import type { Game } from "../../src/game.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { at } from "../../src/util.js";
import { buildButterfly } from "../../src/wings.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const run = (g: Game, seconds: number): void => { for (let k = 0; k < Math.round(seconds / DT); k++) g.tick(DT); };

/** A wild butterfly of the first species beside the head, the game's own flock not stepping it. */
function wildBeside(g: Game, side: number): Butterfly {
  const h = g.bug.headPose;
  return g.flock.spawnAt(h.x + side, h.z, at(SPECIES, 0));
}

describe("a wild butterfly", () => {
  test("flees a head that comes near, and when its fright is over roams from where it got to", () => {
    const g = makeGame();
    const b = wildBeside(g, 1.6);
    b.update(DT);
    expect(b.state).toBe(Flight.Flee);
    expect(b.stats.flees).toBe(1);
    let frames = 0;
    while (b.state === Flight.Flee && frames < 600) { b.update(DT); frames++; }
    expect(b.state).toBe(Flight.Roam);
    // its fright lasts 1.4 to 2.2 seconds
    expect(frames * DT).toBeGreaterThan(1.4 - 2 * DT);
    expect(frames * DT).toBeLessThan(2.2 + 2 * DT);
    expect([b.home.x, b.home.z]).toStrictEqual([b.pos.x, b.pos.z]);
    expect(b.headDistance()).toBeGreaterThan(WARY);
    expect(b.stats.flees).toBe(1);
  });

  test("with the head straight over it, still flies off one way rather than nowhere", () => {
    const g = makeGame();
    const h = g.bug.headPose;
    const b = g.flock.spawnAt(h.x, h.z, at(SPECIES, 0));
    b.state = Flight.Flee; b.timer = 2;
    b.update(DT);
    expect(b.vel.x).toBeGreaterThan(Math.abs(b.vel.z));
    for (let k = 0; k < 60; k++) b.update(DT);
    expect(Math.hypot(b.pos.x - h.x, b.pos.z - h.z)).toBeGreaterThan(0.5);
  });
});

describe("its model and its own check", () => {
  test("a shiny species' wings are glossy and metallic, a plain one's matte, each material made once", () => {
    const wingOf = (sp: Species): THREE.MeshStandardMaterial => {
      const wing = at(at(buildButterfly(sp).hinges, 0).children, 0);
      if (!(wing instanceof THREE.Mesh) || !(wing.material instanceof THREE.MeshStandardMaterial)) throw new Error("no wing mesh");
      return wing.material;
    };
    expect(SPECIES.filter(sp => sp.shiny).map(sp => sp.id)).toStrictEqual([SpeciesId.Morpho, SpeciesId.Birdwing]);
    const shiny = SPECIES.find(sp => sp.shiny), plain = at(SPECIES, 0);
    if (shiny === undefined) throw new Error("no shiny species");
    const glossy = wingOf(shiny), matte = wingOf(plain);
    expect([glossy.roughness, glossy.metalness, glossy.envMapIntensity]).toStrictEqual([0.32, 0.35, 1.6]);
    expect([matte.roughness, matte.metalness, matte.envMapIntensity]).toStrictEqual([0.72, 0, 1]);
    expect(wingOf(shiny)).toBe(glossy);
  });

  test("a position that is not a number is counted not finite", () => {
    const g = makeGame();
    const b = wildBeside(g, 6);
    b.pos.x = Number.NaN;
    b.update(DT);
    expect(b.stats.nonFinite).toBe(1);
  });
});

describe("left to themselves", () => {
  test("the companion lands, hops plate to plate and takes off again, and wild ones come down to rest", () => {
    const g = makeGame();
    g.idle = 10;
    // the companion it starts with, followed by name, and every butterfly the flock holds at any frame:
    // in a minute the walk meets, catches and leaves behind many, so who is in the flock at the end is
    // not who did the landing, hopping and resting
    const first = at(g.flock.companions, 0);
    const held = new Set<Butterfly>();
    for (let k = 0; k < Math.round(60 / DT); k++) { g.tick(DT); for (const b of g.flock.all) held.add(b); }
    const c = first.stats;
    expect(c.landings).toBeGreaterThanOrEqual(1);
    expect(c.hops).toBeGreaterThanOrEqual(1);
    expect(c.takeoffs).toBeGreaterThanOrEqual(1);
    expect([...held].reduce((n, b) => n + b.stats.rests, 0)).toBeGreaterThanOrEqual(1);
    for (const b of held) expect(b.stats.nonFinite).toBe(0);
  });
});

describe("a companion", () => {
  test("let go to make room takes off from its plate, perched or hopping, and counts no takeoff from the air", () => {
    const g = makeGame();
    for (const [state, takeoffs] of [[Flight.Perch, 1], [Flight.Hop, 1], [Flight.Fly, 0], [Flight.Land, 0]] as const) {
      const b = at(g.flock.companions, 0), before = b.stats.takeoffs;
      b.state = state;
      b.release();
      expect([b.stats.takeoffs - before, b.state, b.wild, b.leaving]).toStrictEqual([takeoffs, Flight.Flee, true, true]);
    }
  });

  test("perched on a plate that rears up is startled off it", () => {
    const g = makeGame();
    const b = at(g.flock.companions, 0);
    b.state = Flight.Perch; b.plate = 1; b.timer = 30;
    g.press.rear = true;
    run(g, 1.5);
    expect(b.stats.startled).toBe(1);
    expect(b.stats.takeoffs).toBeGreaterThanOrEqual(1);
    expect(b.state).not.toBe(Flight.Perch);
  });

  test("coming down on a plate that is up gives up and flies on", () => {
    const g = makeGame();
    g.press.rear = true;
    run(g, 1.5);
    const b = at(g.flock.companions, 0);
    b.state = Flight.Land; b.plate = 1;
    g.tick(DT);
    expect(b.state).toBe(Flight.Fly);
    // two seconds' more flying before it tries another plate
    expect(b.timer).toBe(2);
  });

  test("walked into by the body is pushed up and clear, and the brush is counted", () => {
    const g = makeGame();
    const b = at(g.flock.companions, 0);
    // the first segment, which is the first pushed clear of, so nothing has moved it before its brush is judged
    const seg = at(g.bug.segPoses, 0);
    b.state = Flight.Fly; b.timer = 30; b.goalTimer = 30;
    b.goal.set(seg.x, seg.y, seg.z);
    b.pos.set(seg.x, seg.y, seg.z);
    b.update(DT);
    expect(b.stats.bodyHits).toBe(1);
    expect(b.pos.y).toBeGreaterThan(seg.y + 0.1);
  });
});
