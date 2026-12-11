/**
 * What a butterfly does, one case at a time, on a real game's centipede and world: a wild one flees
 * the head and settles where its fright ends, one with the head straight over it still gets away,
 * companions glow and continuously flutter-follow in multiples without landing on back plates, and
 * a companion the body walks into is pushed clear and the brush counted.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ProbeKind } from "../../src/antenna-sensing.js";
import { newBarkHit } from "../../src/bark-nearest.js";
import {
  BODY_REACH, CATCH_ANTENNA, CATCH_BODY, CATCH_HEAD, COMPANION_SCALE, Flight, ROAM_SPEED, WARY, WILD_SCALE,
  type Butterfly,
} from "../../src/butterfly.js";
import { COMPANIONS, LET_GO, WILD } from "../../src/flock.js";
import type { Game } from "../../src/game.js";
import { SPECIES, SpeciesId, type Species } from "../../src/species.js";
import { held } from "../../src/util.js";
import { buildButterfly } from "../../src/wings.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;

/** A wild butterfly of the first species beside the head, the game's own flock not stepping it. */
function wildBeside(g: Game, side: number): Butterfly {
  const h = g.bug.headPose;
  return g.flock.spawnAt(h.x + side, h.z, held(SPECIES[0], 0, SPECIES.length));
}

describe("a wild butterfly", () => {
  test("an unfinished landing remains active at five seconds and returns to roaming after that deadline", () => {
    const g = makeGame(), b = wildBeside(g, 20);
    b.state = Flight.RestLand;
    b.restSpot.copy(b.pos).add(new THREE.Vector3(100, 0, 0));
    for (let step = 0; step < 10; step++) b.update(0.5);
    expect(b.pos.distanceTo(b.restSpot)).toBeGreaterThan(50);
    expect(b.state).toBe(Flight.RestLand);
    b.update(DT);
    expect(b.state).toBe(Flight.Roam);
    expect(b.timer).toBe(2);
    expect(b.stats.rests).toBe(0);
  });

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
    const b = g.flock.spawnAt(h.x, h.z, held(SPECIES[0], 0, SPECIES.length));
    b.state = Flight.Flee; b.timer = 2;
    b.update(DT);
    expect(b.vel.x).toBeGreaterThan(Math.abs(b.vel.z));
    for (let k = 0; k < 60; k++) b.update(DT);
    expect(Math.hypot(b.pos.x - h.x, b.pos.z - h.z)).toBeGreaterThan(0.5);
  });
});

describe("its model and its own check", () => {
  test("a shiny species' wings are glossy and metallic, a plain one's matte, both softly glowing with a light-emission halo", () => {
    const wingOf = (sp: Species): THREE.MeshStandardMaterial => {
      const hinges = buildButterfly(sp).hinges;
      const children = held(hinges[0], 0, hinges.length).children;
      const wing = held(children[0], 0, children.length);
      if (!(wing instanceof THREE.Mesh) || !(wing.material instanceof THREE.MeshStandardMaterial)) throw new Error("no wing mesh");
      return wing.material;
    };
    expect(SPECIES.filter(sp => sp.shiny).map(sp => sp.id)).toStrictEqual([SpeciesId.Morpho, SpeciesId.Birdwing]);
    const shiny = SPECIES.find(sp => sp.shiny), plain = held(SPECIES[0], 0, SPECIES.length);
    if (shiny === undefined) throw new Error("no shiny species");
    const glossy = wingOf(shiny), matte = wingOf(plain);
    expect([glossy.roughness, glossy.metalness, glossy.envMapIntensity]).toStrictEqual([0.32, 0.35, 1.6]);
    expect([matte.roughness, matte.metalness, matte.envMapIntensity]).toStrictEqual([0.72, 0, 1]);
    expect(glossy.emissiveIntensity).toBeGreaterThan(1);
    expect(matte.emissiveIntensity).toBeGreaterThan(1);
    expect(glossy.emissiveMap).toBe(glossy.map);
    expect(matte.emissiveMap).toBe(matte.map);
    expect(wingOf(shiny)).toBe(glossy);

    const built = buildButterfly(shiny);
    const halo = built.root.getObjectByName("halo");
    expect(halo).toBeInstanceOf(THREE.Sprite);
    if (halo instanceof THREE.Sprite) {
      expect(halo.material.blending).toBe(THREE.AdditiveBlending);
      expect(halo.material.opacity).toBeGreaterThan(0.2);
    }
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
  test("companions continuously flutter-follow without landing on back plates, and wild ones come down to rest", { timeout: 0 }, () => {
    const g = makeGame();
    g.idle = 10;
    const first = held(g.flock.companions[0], 0, g.flock.companions.length);
    const observed = new Set<Butterfly>();
    let maxDist = 0;
    for (let k = 0; k < Math.round(25 / DT); k++) {
      g.tick(DT);
      for (const b of g.flock.all) observed.add(b);
      for (const c of g.flock.companions) {
        expect(c.state).toBe(Flight.Fly);
        expect(c.wild).toBe(false);
      }
      if (g.flock.companions.includes(first)) {
        const mid = g.bug.body.seg(7);
        maxDist = Math.max(maxDist, Math.hypot(first.pos.x - mid.x, first.pos.y - mid.y, first.pos.z - mid.z));
      }
    }
    const rests = [...observed].reduce((n, b) => n + b.stats.rests, 0);
    expect(rests).toBeGreaterThanOrEqual(1);
    expect(maxDist).toBeLessThan(12);
    for (const b of observed) expect(b.stats.nonFinite).toBe(0);
  });
});

describe("a companion", () => {
  test("let go to make room flies away as leaving without ever re-catching", () => {
    const g = makeGame();
    const b = held(g.flock.companions[0], 0, g.flock.companions.length);
    b.release();
    expect([b.state, b.wild, b.leaving]).toStrictEqual([Flight.Flee, true, true]);
  });

  test("walked into by the body is pushed up and clear, and the brush is counted", () => {
    const g = makeGame();
    const b = held(g.flock.companions[0], 0, g.flock.companions.length);
    // the first segment, which is the first pushed clear of, so nothing has moved it before its brush is judged
    const seg = held(g.bug.segPoses[0], 0, g.bug.segPoses.length);
    b.state = Flight.Fly; b.timer = 30; b.goalTimer = 30;
    b.goal.set(seg.x, seg.y, seg.z);
    b.pos.set(seg.x, seg.y, seg.z);
    b.update(DT);
    expect(b.stats.bodyHits).toBe(1);
    expect(b.pos.y).toBeGreaterThan(seg.y + 0.1);
  });
});

describe("larger glowing butterflies, wider forgiving capture, and multi-follower accumulation", () => {
  test("spawns larger wild butterflies, allows forgiving capture, accumulates multiple flutter-followers, and drops far leaving butterflies", () => {
    expect(WILD).toBe(3);
    expect(COMPANIONS).toBeGreaterThanOrEqual(6);
    expect(WILD_SCALE).toBeGreaterThan(2.5);
    expect(COMPANION_SCALE).toBeGreaterThan(1.2);
    expect(ROAM_SPEED).toBeGreaterThan(2.5);
    expect(CATCH_HEAD).toBeGreaterThan(1.5);
    expect(CATCH_ANTENNA).toBeGreaterThanOrEqual(0.9);
    expect(CATCH_BODY).toBeGreaterThanOrEqual(1.0);
    expect(BODY_REACH).toBeGreaterThanOrEqual(1.6);

    const g = makeGame();
    // Flock keeps WILD=3 sparse wild butterflies, including at least one elevated tree-canopy butterfly around the start tree
    expect(g.flock.wild.length).toBe(WILD);
    const treeWild = g.flock.wild.find(b => b.home.y > 0);
    const floorWild = g.flock.wild.find(b => b.home.y === 0);
    if (!treeWild || !floorWild) throw new Error("expected both tree-canopy and floor wild butterflies at spawn");
    expect(treeWild.pos.y).toBeGreaterThan(10);
    expect(treeWild.scale).toBe(WILD_SCALE);
    expect(floorWild.scale).toBe(WILD_SCALE);

    // Starting companion uses COMPANION_SCALE and continuously flutters in Flight.Fly
    const startComp = held(g.flock.companions[0], 0, g.flock.companions.length);
    expect(startComp.scale).toBe(COMPANION_SCALE);
    expect(startComp.state).toBe(Flight.Fly);

    // Tree butterfly roams elevated around canopy, rests beside bark when near a trunk, and keeps elevated altitude when fleeing
    treeWild.state = Flight.Roam;
    treeWild.goalTimer = 0;
    treeWild.timer = 10;
    treeWild.update(DT);
    expect(treeWild.goal.y).toBeGreaterThan(2);

    // Position ~2 units outside an actual elevated bark vertex on the start tree so chooseRest picks a bark perch
    const own = g.world.ground.trees.trees.find(t => Math.hypot(t.x, t.z) < 200);
    if (!own) throw new Error("no start tree");
    const barkPt = new THREE.Vector3();
    for (const m of g.world.trees.meshes()) {
      m.updateWorldMatrix(true, false);
      const pos = m.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        barkPt.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        if (barkPt.y > own.y + 18) break;
      }
      if (barkPt.y > own.y + 18) break;
    }
    const bh = g.world.ground.trees.woodNearest(barkPt.x, barkPt.y, barkPt.z, g.world.ground.trees.woodReach, null, newBarkHit());
    if (!Number.isFinite(bh.gap)) throw new Error("expected elevated bark hit near start tree mesh vertex");
    treeWild.pos.set(bh.x + bh.nx * 2, bh.y + bh.ny * 2, bh.z + bh.nz * 2);
    treeWild.home.copy(treeWild.pos);
    treeWild.state = Flight.Roam;
    treeWild.timer = 0;
    treeWild.update(DT);
    expect(treeWild.state).toBe(Flight.RestLand);
    expect(treeWild.restSpot.y).toBeGreaterThan(5);

    // Tree butterfly far from any bark falls back cleanly to ground rest and preserves elevated home on flee end
    treeWild.pos.set(240, 25, -250);
    treeWild.home.set(240, 25, -250);
    treeWild.state = Flight.Roam;
    treeWild.timer = 0;
    treeWild.update(DT);
    expect(treeWild.state).toBe(Flight.RestLand);
    treeWild.state = Flight.Flee;
    treeWild.timer = DT / 2;
    treeWild.update(DT);
    expect(treeWild.state).toBe(Flight.Roam);
    expect(treeWild.home.y).toBeGreaterThan(2);

    // Taming multiple larger wild butterflies accumulates >1 companions fluttering around the centipede
    const extras = [1, 2, 3].map(k => {
      const sp = held(SPECIES[k], k, SPECIES.length);
      const b = g.flock.spawnAt(g.bug.headPose.x + 1.5, g.bug.headPose.z, sp);
      expect(b.caught()).toBe(true);
      b.tame();
      g.flock.companions.push(b);
      return b;
    });
    expect(g.flock.companions.length).toBe(4);
    for (let k = 0; k < 120; k++) for (const b of extras) b.update(DT);
    for (const b of extras) {
      expect(b.state).toBe(Flight.Fly);
      expect(b.scale).toBeLessThan(COMPANION_SCALE + 0.05);
      expect(b.scale).toBeGreaterThanOrEqual(COMPANION_SCALE);
    }

    // A wild butterfly ahead to the right (beyond catch reach, within antenna probe reach) is probed by the right antenna and skipped by the left.
    const probeWild = held(g.flock.wild[0], 0, g.flock.wild.length);
    const hp = g.bug.headPose;
    probeWild.pos.set(hp.x + hp.fwd.x * 2.1 + hp.right.x * 1.3, hp.y + 0.25, hp.z + hp.fwd.z * 2.1 + hp.right.z * 1.3);
    probeWild.home.copy(probeWild.pos);
    probeWild.state = Flight.Roam;
    probeWild.timer = 10;
    g.tick(DT);
    expect(g.bug.sensing.probeKinds).toStrictEqual([ProbeKind.None, ProbeKind.Butterfly]);

    // A released leaving butterfly carried past LET_GO * 0.6 is dropped from the flock
    const released = held(extras[0], 0, extras.length);
    released.release();
    g.flock.companions.splice(g.flock.companions.indexOf(released), 1);
    g.flock.leaving.push(released);
    released.pos.set(g.bug.trail.head.x + LET_GO, released.pos.y, g.bug.trail.head.z);
    g.flock.update(DT);
    expect(g.flock.leaving).not.toContain(released);
  });
});
