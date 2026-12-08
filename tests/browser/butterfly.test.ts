/**
 * What a butterfly does, one case at a time, on a real game's centipede and world: a wild one flees
 * the head and settles where its fright ends, one with the head straight over it still gets away, a
 * companion rides on the body, and a companion the body
 * walks into is pushed clear and the brush counted.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newBarkHit } from "../../src/bark-nearest.js";
import { COMPANION_SCALE, Flight, ROAM_SPEED, WARY, WILD_SCALE, type Butterfly } from "../../src/butterfly.js";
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
  test("a shiny species' wings are glossy and metallic, a plain one's matte, each material made once", () => {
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
  // Claim f1fa2e46: 3600 real Game ticks bound this behavioral case; fleet wall time is not
  // its acceptance threshold. Keep performance measurement separate from the full cycle checks.
  test("the companion lands, hops plate to plate and takes off again, and wild ones come down to rest", { timeout: 0 }, () => {
    const g = makeGame();
    g.idle = 10;
    // Observe every individual: collection turnover can release the initial companion before its
    // hop timer expires (claim ab59df2a). One individual must still complete the entire cycle.
    const first = held(g.flock.companions[0], 0, g.flock.companions.length);
    const observed = new Set<Butterfly>();
    const changes: { frame: number; state: Flight; leaving: boolean; companion: boolean; plate: number; timer: number; counts: number[] }[] = [];
    let previous = "";
    for (let k = 0; k < Math.round(60 / DT); k++) {
      g.tick(DT);
      for (const b of g.flock.all) observed.add(b);
      const companion = g.flock.companions.includes(first), key = `${first.state}:${String(first.leaving)}:${String(companion)}`;
      if (key !== previous) {
        changes.push({ frame: k, state: first.state, leaving: first.leaving, companion, plate: first.plate, timer: first.timer,
          counts: [first.stats.landings, first.stats.hops, first.stats.takeoffs] });
        previous = key;
      }
    }
    const individuals = [...observed].map(b => b.stats);
    const cycles = individuals.filter(c => c.landings >= 1 && c.hops >= 1 && c.takeoffs >= 1);
    const rests = [...observed].reduce((n, b) => n + b.stats.rests, 0);
    const context = JSON.stringify({ first: first.stats, individuals, rests, changes });
    expect(cycles.length, context).toBeGreaterThanOrEqual(1);
    expect(rests, context).toBeGreaterThanOrEqual(1);
    for (const b of observed) expect(b.stats.nonFinite).toBe(0);
  });
});

describe("a companion", () => {
  test("let go to make room takes off from its plate, perched or hopping, and counts no takeoff from the air", () => {
    const g = makeGame();
    for (const [state, takeoffs] of [[Flight.Perch, 1], [Flight.Hop, 1], [Flight.Fly, 0], [Flight.Land, 0]] as const) {
      const b = held(g.flock.companions[0], 0, g.flock.companions.length), before = b.stats.takeoffs;
      b.state = state;
      b.release();
      expect([b.stats.takeoffs - before, b.state, b.wild, b.leaving]).toStrictEqual([takeoffs, Flight.Flee, true, true]);
    }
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

  test("aborts a plate landing back to flight when another companion claims the plate or the approach times out", () => {
    const g = makeGame();
    const b0 = held(g.flock.companions[0], 0, g.flock.companions.length);
    const b1 = held(g.flock.wild[0], 0, g.flock.wild.length);
    b1.tame();
    g.flock.companions.push(b1);
    b0.state = Flight.Land; b0.plate = 4; b0.pos.set(0, 10, 0);
    b1.state = Flight.Perch; b1.plate = 4;
    b0.update(DT);
    expect(b0.state).toBe(Flight.Fly);
    // Unclaimed plate unreachable for over 6 s also aborts back to Flight.Fly
    b1.plate = 5;
    b0.state = Flight.Land; b0.plate = 4;
    for (let k = 0; k < 370 && b0.state === Flight.Land; k++) {
      b0.pos.set(0, 20, 0);
      b0.update(DT);
    }
    expect(b0.state).toBe(Flight.Fly);
  });
});

describe("wild rarity, scale transition, tree habitat and 2-3 companion cap", () => {
  test("spawns sparse larger wild butterflies in clearings and trees, caps companions at 3, and shrinks caught butterflies to 1.0x", () => {
    expect(WILD).toBe(3);
    expect(COMPANIONS).toBe(3);
    expect(WILD_SCALE).toBeGreaterThan(2);
    expect(COMPANION_SCALE).toBe(1.0);
    expect(ROAM_SPEED).toBeGreaterThan(2.5);

    const g = makeGame();
    // Flock keeps WILD=3 sparse wild butterflies, including at least one elevated tree-canopy butterfly around the start tree
    expect(g.flock.wild.length).toBe(WILD);
    const treeWild = g.flock.wild.find(b => b.home.y > 0);
    const floorWild = g.flock.wild.find(b => b.home.y === 0);
    if (!treeWild || !floorWild) throw new Error("expected both tree-canopy and floor wild butterflies at spawn");
    expect(treeWild.pos.y).toBeGreaterThan(10);
    expect(treeWild.scale).toBe(WILD_SCALE);
    expect(floorWild.scale).toBe(WILD_SCALE);

    // Starting companion uses exact 1.0x size
    const startComp = held(g.flock.companions[0], 0, g.flock.companions.length);
    expect(startComp.scale).toBe(COMPANION_SCALE);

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

    // Taming a larger wild butterfly smoothly eases its scale down to COMPANION_SCALE (1.0x)
    g.flock.wild.splice(g.flock.wild.indexOf(floorWild), 1);
    floorWild.tame();
    for (let k = 0; k < 120; k++) floorWild.update(DT);
    expect(floorWild.scale).toBeLessThan(1.05);
    expect(floorWild.scale).toBeGreaterThanOrEqual(COMPANION_SCALE);

    // Companion lands on plate 1 (setting stay >= 12s), then with plate 2 occupied postpones its hop (timer = 0.6)
    startComp.state = Flight.Land;
    startComp.plate = 1;
    startComp.pos.setFromMatrixPosition(held(g.bug.body.plateMats[1], 1, g.bug.body.plateMats.length));
    startComp.update(DT);
    expect(startComp.state).toBe(Flight.Perch);
    startComp.timer = 0;
    floorWild.state = Flight.Perch;
    floorWild.plate = 2;
    g.flock.companions.push(floorWild);
    startComp.update(DT);
    expect(startComp.state).toBe(Flight.Perch);
    expect(startComp.timer).toBeCloseTo(0.6, 5);

    // Flying companion whose randomly chosen back plate is already occupied stays in Flight.Fly with timer = 1
    let deferred = false;
    for (let tries = 0; tries < 200 && !deferred; tries++) {
      startComp.state = Flight.Fly;
      startComp.timer = 0;
      startComp.update(DT);
      if (startComp.state === Flight.Fly) {
        expect(startComp.timer).toBe(1);
        deferred = true;
      }
    }
    expect(deferred).toBe(true);

    // A hopping companion claims its destination plate so flockmates do not land on it mid-hop
    startComp.state = Flight.Perch;
    startComp.plate = 5;
    startComp.timer = 0;
    startComp.update(DT);
    expect(startComp.state).toBe(Flight.Hop);
    expect([4, 6]).toContain(startComp.claimedPlate());
    // A flying butterfly claims no plate.
    startComp.state = Flight.Fly;
    expect(startComp.claimedPlate()).toBe(-1);

    // A released leaving butterfly carried past LET_GO * 0.6 is dropped from the flock
    floorWild.release();
    g.flock.companions.pop();
    g.flock.leaving.push(floorWild);
    floorWild.pos.set(g.bug.trail.head.x + LET_GO, floorWild.pos.y, g.bug.trail.head.z);
    g.flock.update(DT);
    expect(g.flock.leaving).not.toContain(floorWild);
  });
});
