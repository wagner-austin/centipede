/**
 * The feelers kept clear of the world, on a real game: walked up to the rock nearest the start and
 * turned hard back and forth beside it, every drawn antenna and ultimate-leg article, read back from
 * its instance matrix as a segment, keeps its length and stands its own radius clear of the ground
 * and of the tops and sides of every rock at 32 points along it; the 7d94371 feelers posed from the
 * same frames fail it. Walked well away from where it started, a boulder dropped through an antenna
 * is stood clear of from the next step on, so the rocks felt are those about the head where it is. The touch points the butterflies are caught by are the drawn articles' ends,
 * and a butterfly at a drawn tip is caught through the game while one just out of reach is not.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { CATCH_ANTENNA, CATCH_HEAD, CATCH_PER_SIZE, type Butterfly } from "../../src/butterfly.js";
import { ANTENNA_ARTICLES, ULTIMATE_ARTICLES } from "../../src/dimensions.js";
import { CLEAR_MARGIN, HOVER, antennaLength, antennaRadius, ultimateLength, ultimateRadius } from "../../src/feelers.js";
import type { Game } from "../../src/game.js";
import { buildModel } from "../../src/model.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { SPECIES } from "../../src/species.js";
import { poseMatrix } from "../../src/trail.js";
import { angleDiff, held } from "../../src/util.js";
import { drawn } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";
import { referenceAntennae, referenceUltimate } from "./reference-feelers.js";

const DT = 1 / 60, SAMPLES = 32;

/** The body-relative stick push that steers the centipede forward toward world heading h at effort mag. */
function stickToward(g: Game, h: number, mag: number): readonly [number, number] {
  const diff = angleDiff(h, g.bug.trail.heading);
  const ux = Math.max(-1, Math.min(1, -diff / 0.5));
  const uy = -Math.sqrt(Math.max(0, 1 - ux * ux));
  return [ux * mag, uy * mag];
}

/** How far below clear a drawn article dips: the most its centreline falls short of floor plus radius, 0 when clear. */
function dip(g: Game, mesh: THREE.InstancedMesh, idx: number, radius: number): number {
  const a = drawn(mesh, idx), rocks = g.bug.body.rocks;
  let worst = 0;
  for (let s = 0; s <= SAMPLES; s++) {
    const q = a.start.clone().lerp(a.end, s / SAMPLES);
    const floor = Math.max(g.world.ground.surface(q.x, q.z), ...rocks.map(r => rockTopAt(r, q.x, q.z)));
    worst = Math.max(worst, floor + radius - q.y);
  }
  return worst;
}

/** The rock nearest the centipede's head. */
function nearestRock(g: Game): Obstacle {
  const h = g.bug.headPose;
  const rocks = g.world.rocks.filter(r => r.kind === "rock");
  return rocks.reduce((a, b) => (Math.hypot(b.x - h.x, b.z - h.z) - b.r < Math.hypot(a.x - h.x, a.z - h.z) - a.r ? b : a), held(rocks[0], 0, rocks.length));
}

/** Every article of both pairs, as mesh, instance, length and radius. */
function articles(antennae: THREE.InstancedMesh, ultimate: THREE.InstancedMesh): { mesh: THREE.InstancedMesh; idx: number; len: number; r: number }[] {
  return [
    ...Array.from({ length: 2 * ANTENNA_ARTICLES }, (_, i) => ({ mesh: antennae, idx: i, len: antennaLength(i % ANTENNA_ARTICLES), r: antennaRadius(i % ANTENNA_ARTICLES) })),
    ...Array.from({ length: 2 * ULTIMATE_ARTICLES }, (_, i) => ({ mesh: ultimate, idx: i, len: ultimateLength(i % ULTIMATE_ARTICLES), r: ultimateRadius(i % ULTIMATE_ARTICLES) })),
  ];
}

describe("beside a rock, turned hard back and forth", () => {
  // at 60 frames a second the feelers step in every frame; at 120 every other frame draws them from
  // sockets the body has carried on since their last step, with no step of theirs in it
  test.each([60, 120])("at %i frames a second, every drawn feeler article keeps its length and stays clear, where the 7d94371 feelers did not", fps => {
    const g = makeGame(), rock = nearestRock(g), ref = buildModel(new THREE.Scene());
    const antennae = sceneObject(g, "antennae", THREE.InstancedMesh), ultimate = sceneObject(g, "ultimate", THREE.InstancedMesh);
    const headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
    const scratch = { points: Array.from({ length: 20 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] };
    let worstDip = 0, refWorstDip = 0, refWorstStretch = 0, closest = Infinity, frames = 0, drawnTurn = 0;
    let peakTurn = "no positive drawn turn";
    // walk up to it, then for four seconds swing the heading a right angle either side of it every 0.3 s
    for (let f = 0; f < fps * 14 && frames < 4 * fps; f++) {
      const h = g.bug.headPose, toward = Math.atan2(rock.x - h.x, rock.z - h.z);
      const near = Math.hypot(rock.x - h.x, rock.z - h.z) - rock.r < 0.8 || frames > 0;
      g.stick.updatePosition(...stickToward(g, near ? toward + (Math.floor(frames / (0.3 * fps)) % 2 === 0 ? 1 : -1) * Math.PI / 2 : toward, 0.6));
      g.tick(1 / fps);
      if (!near) continue;
      frames++;
      poseMatrix(g.bug.headPose, headMat, headQuat);
      referenceAntennae({ mesh: ref.antennae, body: g.bug.body, headPose: g.bug.headPose, headMat, headQuat, t: g.bug.t, v: g.bug.steer.v, ...scratch });
      referenceUltimate(ref.ultimate, g.bug.body, g.bug.t);
      for (const a of articles(antennae, ultimate)) {
        const d = drawn(a.mesh, a.idx);
        expect(d.end.distanceTo(d.start)).toBeCloseTo(a.len, 5);
        worstDip = Math.max(worstDip, dip(g, a.mesh, a.idx, a.r));
        closest = Math.min(closest, Math.hypot(d.end.x - rock.x, d.end.z - rock.z) - rock.r);
        const n = a.mesh === antennae ? ANTENNA_ARTICLES : ULTIMATE_ARTICLES;
        const chains = a.mesh === antennae ? g.bug.feelers.antennae : g.bug.feelers.ultimate;
        const chainIndex = Math.floor(a.idx / n);
        const chain = held(chains[chainIndex], chainIndex, chains.length);
        const turn = d.dir.angleTo(held(chain.dirs[a.idx % n], a.idx % n, chain.dirs.length));
        if (turn > drawnTurn || !Number.isFinite(turn)) {
          peakTurn = JSON.stringify({ frame: f, ownTime: g.bug.t, pair: a.mesh.name, article: a.idx,
            turn, motion: held(chain.dirs[a.idx % n], a.idx % n, chain.dirs.length).toArray(), drawn: d.dir.toArray(),
            steppedSocket: chain.socket.toArray(),
            drawnSocketFloat32: drawn(a.mesh, Math.floor(a.idx / n) * n).start.toArray(),
            headMatrix: headMat.toArray(), tailMatrix: g.bug.body.segMat(g.bug.body.segPoses.length - 1).toArray() });
        }
        drawnTurn = Math.max(drawnTurn, turn);
      }
      for (const a of articles(ref.antennae, ref.ultimate)) {
        const d = drawn(a.mesh, a.idx);
        refWorstStretch = Math.max(refWorstStretch, Math.abs(d.end.distanceTo(d.start) - a.len));
        refWorstDip = Math.max(refWorstDip, dip(g, a.mesh, a.idx, a.r));
      }
    }
    const context = JSON.stringify({ fps, frames, closest, drawnTurn, worstDip, refWorstStretch, refWorstDip, peakTurn });
    expect(frames, context).toBe(4 * fps);
    // the feelers did come over the rock: some article's end within its footprint
    expect(closest, context).toBeLessThan(0);
    // what is drawn is the motion laid clear from the sockets as they now stand. At 60 a second every
    // frame ends on a step of the feelers, which left the motion clear from those very sockets, so
    // the drawing is the motion as the step left it, to the float32 matrices' rounding; at 120 every
    // other frame draws from sockets carried on since, and laying them clear does turn some article
    if (fps === 60) expect(drawnTurn, context).toBeLessThan(1e-4); else expect(drawnTurn, context).toBeGreaterThan(0.01);
    expect(worstDip, context).toBe(0);
    // The old endpoint lifting still stretches on this route. Its clipping counterexample now has
    // explicit geometry in feeler-counterexample.test.ts: changing the gait can avoid that old flaw
    // on a particular route (upheld test claim 6eb95b8b), without changing any current invariant here.
    expect(refWorstStretch, context).toBeGreaterThan(0.01);
  });

  test("walked well away from where it started, the antennae stay clear of a tall boulder put in their way", () => {
    const g = makeGame(), start = { ...g.bug.headPose };
    for (let f = 0; f < 60 * 30 && Math.hypot(g.bug.headPose.x - start.x, g.bug.headPose.z - start.z) < 7.5; f++) {
      g.stick.updatePosition(...stickToward(g, 0.7, 0.8));
      g.tick(DT);
    }
    const h = g.bug.headPose;
    expect(Math.hypot(h.x - start.x, h.z - start.z)).toBeGreaterThanOrEqual(7.5);
    for (let f = 0; f < 30; f++) { g.stick.updatePosition(0, 0); g.tick(DT); }
    // a boulder 0.25 across dropped through the left antenna's 26th article, standing 0.3 over it:
    // in the outer half of the antenna, so its base and the articles near the head stay out of it
    const antennae = sceneObject(g, "antennae", THREE.InstancedMesh);
    const through = drawn(antennae, 25).end, x = through.x, z = through.z, ground = g.world.ground.surface(x, z);
    const boulder: Obstacle = { kind: "rock", x, z, y: ground, r: 0.25, env: new Float32Array(8).fill(through.y - ground + 0.3) };
    expect(Math.hypot(drawn(antennae, 0).start.x - x, drawn(antennae, 0).start.z - z)).toBeGreaterThan(1);
    g.world.rocks.push(boulder);
    g.bug.body.findNearRocks();
    // judged against the boulder 1e-4 narrower: the articles are read back from single-precision
    // matrices, and one resting on its vertical side reads that much inside it
    const judged: Obstacle = { ...boulder, r: boulder.r - 1e-4 };
    const antennaDip = (): number => Math.max(...Array.from({ length: 2 * ANTENNA_ARTICLES }, (_, i) => {
      const a = drawn(antennae, i), radius = antennaRadius(i % ANTENNA_ARTICLES);
      return Math.max(0, ...Array.from({ length: SAMPLES + 1 }, (_, s) => {
        const q = a.start.clone().lerp(a.end, s / SAMPLES);
        return rockTopAt(judged, q.x, q.z) + radius - q.y;
      }));
    }));
    // as dropped it is in the antenna's way; from the next step on every article stands clear of it
    expect(antennaDip()).toBeGreaterThan(0.2);
    let worstDip = 0;
    for (let f = 0; f < 60; f++) {
      g.stick.updatePosition(0, 0);
      g.tick(DT);
      worstDip = Math.max(worstDip, antennaDip());
    }
    expect(worstDip).toBe(0);
  });

  test("a fresh centipede's feelers stand on targets held 2 cm above what is under them, so some rest exactly that high", () => {
    // the plan: an article stands its radius plus 0.004 clear, judged at 12 points along it, and its
    // target is laid 0.02 higher still; a fresh animal stands on its targets
    const g = makeGame(), rocks = g.bug.body.rocks;
    g.bug.update(0);
    let lowest = Infinity;
    for (const a of articles(sceneObject(g, "antennae", THREE.InstancedMesh), sceneObject(g, "ultimate", THREE.InstancedMesh))) {
      const d = drawn(a.mesh, a.idx);
      for (let s = 1; s <= 12; s++) {
        const q = d.start.clone().lerp(d.end, s / 12);
        const floor = Math.max(g.world.ground.surface(q.x, q.z), ...rocks.map(r => rockTopAt(r, q.x, q.z)));
        lowest = Math.min(lowest, q.y - floor - (a.r + CLEAR_MARGIN + HOVER));
      }
    }
    // read back from single-precision matrices; and some article does rest on the ground at the start
    expect(lowest).toBeGreaterThan(-1e-5);
    expect(lowest).toBeLessThan(1e-3);
  });

  test("the touch points the butterflies feel are the drawn articles' ends, every fourth one's, and the tips the last's", () => {
    const g = makeGame(), m = sceneObject(g, "antennae", THREE.InstancedMesh);
    for (let f = 0; f < 120; f++) {
      g.stick.updatePosition(...stickToward(g, f < 60 ? 0 : Math.PI / 2, 0.6));
      g.tick(DT);
      // the matrices hold single-precision floats, the points doubles: equal to within that rounding
      g.bug.antennaPoints.forEach((p, j) => { expect(p.distanceTo(drawn(m, 4 * j + 3).end)).toBeLessThan(1e-5); });
      g.bug.antennaTips.forEach((p, s) => { expect(p.distanceTo(drawn(m, s * ANTENNA_ARTICLES + ANTENNA_ARTICLES - 1).end)).toBeLessThan(1e-5); });
    }
  });
});

describe("a butterfly", () => {
  const reach = CATCH_ANTENNA + CATCH_PER_SIZE * held(SPECIES[0], 0, SPECIES.length).size;

  /** A game walked a second, and a wild butterfly of the first species put at p in its flock. */
  /** A game stood a second, a wild butterfly of the first species put at p in its flock, and one more frame. */
  function withButterflyAt(p: (g: Game) => THREE.Vector3): { readonly g: Game; readonly b: Butterfly } {
    const g = makeGame();
    for (let f = 0; f < 60; f++) { g.stick.updatePosition(0, 0); g.tick(DT); }
    const at0 = p(g), b = g.flock.spawnAt(at0.x, at0.z, held(SPECIES[0], 0, SPECIES.length));
    b.pos.copy(at0);
    g.flock.wild.push(b);
    g.tick(DT);
    return { g, b };
  }

  test("at the drawn tip of the left antenna, far from the head and body, is caught through the game", () => {
    const { g, b } = withButterflyAt(h => drawn(sceneObject(h, "antennae", THREE.InstancedMesh), ANTENNA_ARTICLES - 1).end);
    // beyond the head's own reach, so the antenna caught it
    expect(b.headDistance()).toBeGreaterThan(CATCH_HEAD + CATCH_PER_SIZE * held(SPECIES[0], 0, SPECIES.length).size);
    expect(g.flock.companions).toContain(b);
  });

  test("past the drawn tip by more than an antenna's reach is not", () => {
    const { g, b } = withButterflyAt(h => {
      const tip = drawn(sceneObject(h, "antennae", THREE.InstancedMesh), ANTENNA_ARTICLES - 1);
      return tip.end.clone().addScaledVector(tip.dir, reach + 0.3);
    });
    const p = b.pos;
    expect(Math.min(...g.bug.antennaPoints.map(a => Math.hypot(p.x - a.x, (p.y - a.y) * 0.5, p.z - a.z)))).toBeGreaterThan(reach);
    expect(g.flock.wild).toContain(b);
  });
});
