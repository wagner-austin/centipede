/**
 * The centipede walks a limb's underside, upside down, and comes back (board task 389b1076, A2), in a
 * real Game on the real start tree. The player's stick is the only control: it is held up the screen
 * until the head climbs the trunk, then aimed each tick at the next point of a route planned over the
 * tree's delivered mesh (inverted-route.ts), by asking the game's own input path which stick push
 * runs toward that point on the bark under the head, as a player reads it off the screen. The walk
 * goes from the trunk onto a limb, round its side and along its underside to the limb's far end,
 * then the same way back onto the stem below the limb's bough (LIMB_BACK), where the plain descent
 * that climb-controls.test.ts holds begins.
 *
 * Near the limb every tick is FINE_DT long, so the recorders see each swing (recorders.ts); on the
 * trunk a tick is 1/60 s. Each way the body must hang fully inverted (every segment's up at most
 * INVERTED_UP in world y) for a stated 1.5 s on end while its head travels the limb, every leg
 * stepping throughout on feet whose contacts face down and do not slide; no leg may enter the bark,
 * stretch past its reach or drag the belly through it; and the camera, drawn every fourth tick, must
 * stay out of the wood, well back from the body, with nothing between them.
 *
 * Measured in Chromium on 2026-12-06 at this commit's simulation, out and back: inverted 1.88 s and
 * 1.73 s on end, the head 27.7 and 25.7 units along, 20 and 18 swings of the slowest leg, never fewer
 * than 11 feet planted, at least 5 of them on bark facing more than 0.5 down and none on bark facing
 * up at all (the highest contact normal y -0.32), no planted foot moved, and the camera never nearer
 * than 18.7 units. The bounds below stand inside those.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import type { Game } from "../../src/game.js";
import { cameraWish } from "../../src/input.js";
import { occlusionFade } from "../../src/occlusion.js";
import { ROUTES } from "../../src/routes.js";
import { climbing, wishAlong, type Drive } from "../../src/steering.js";
import { FINE_DT, INVERTED_UP, InvertedRecorder, SlipRecorder, type InvertedWindow, type LegFrame, type Slip } from "../climb/recorders.js";
import type { P3 } from "../climb/tri-contact.js";
import { LIMB_BACK, LIMB_FAR, LIMB_FROM, LIMB_NEAR, LIMB_ROUTE } from "./inverted-route.js";
import { makeGame } from "./page.js";

/** A tick on the trunk, the ticks drawn as one frame, and how near the head comes to a point to have reached it. */
const COARSE_DT = 1 / 60, TICKS_A_FRAME = 4, REACHED = 2.5;
/** More ticks than either way takes (1201 out and 749 back as measured). */
const MOST = 4000;

/** What one way along the route showed. */
interface Walked {
  /** How many of the route's points the head reached. */
  readonly reached: number;
  readonly window: InvertedWindow;
  /** Over the inverted fine frames: the fewest feet planted, the fewest planted on bark facing more than 0.5 down, and the highest planted contact normal y. */
  readonly fewestPlanted: number;
  readonly fewestDown: number;
  readonly highestNy: number;
  /** Over the drawn frames: how many had the camera in wood, and while inverted its least distance from what it looks at and how many occluded sightline points were not opened by the cutout shader. */
  readonly cameraInWood: number;
  readonly cameraNearest: number;
  readonly unoccludedSight: number;
  readonly slip: Slip;
}

const _n = new THREE.Vector3(), _to = new THREE.Vector3(), _right = new THREE.Vector3(), _ahead = new THREE.Vector3(), _sight = new THREE.Vector3();

/** The game's wish for a full push (x right, y down the screen) in its camera now. */
function wish(g: Game, x: number, y: number): Drive {
  const d = cameraWish({ x, y, mag: 1 }, g.cam);
  if (d === null) throw new Error("INVERTED_WISH_MISSING: a push gave no wish");
  return d;
}

/**
 * Push the stick the way that runs from the head toward `to` along the bark under it: the game carries
 * a push right and a push up the screen onto that surface as two square directions (wishAlong), so
 * the push wanted is the way to the point measured along each.
 */
function aim(g: Game, to: P3): void {
  const h = g.bug.trail.head;
  _n.set(h.nx, h.ny, h.nz);
  _to.set(to.x - h.x, to.y - h.y, to.z - h.z);
  _to.addScaledVector(_n, -_to.dot(_n)).normalize();
  wishAlong(wish(g, 1, 0), _n, _right);
  wishAlong(wish(g, 0, -1), _n, _ahead);
  g.stick.updatePosition(_to.dot(_right), -_to.dot(_ahead));
}

/** The legs as the recorders read them. */
function legFrames(g: Game): LegFrame[] {
  return g.bug.gait.legs.map(l => ({
    id: `${String(l.i)}/${String(l.side)}`, kind: l.step.kind, cycle: l.step.kind === "planted" ? l.step.cycle : -1,
    foot: { x: l.foot.x, y: l.foot.y, z: l.foot.z },
  }));
}

/**
 * Walk the route by the stick, a point at a time, recording as the header says.
 *
 * Args:
 *   g (Game): the game, its head on the bark.
 *   route (readonly P3[]): the points to reach in turn.
 *   fine ((i: number) => boolean): whether the tick toward point i is a fine one, recorded for swings.
 *
 * Returns:
 *   Walked: what the way showed.
 */
function walk(g: Game, route: readonly P3[], fine: (i: number) => boolean): Walked {
  const along = new THREE.Vector3(LIMB_FAR.x - LIMB_NEAR.x, LIMB_FAR.y - LIMB_NEAR.y, LIMB_FAR.z - LIMB_NEAR.z).normalize();
  const inverted = new InvertedRecorder({ x: along.x, y: along.y, z: along.z }), slips = new SlipRecorder(), wood = g.bug.body.ground.trees;
  let i = 0, t = 0, ticks = 0, fewestPlanted = Infinity, fewestDown = Infinity, highestNy = -Infinity;
  let cameraInWood = 0, cameraNearest = Infinity, unoccludedSight = 0;
  while (i < route.length && ticks < MOST) {
    const h = g.bug.trail.head, to = route[i];
    if (to === undefined) throw new Error("INVERTED_ROUTE_SHORT");
    if (Math.hypot(to.x - h.x, to.y - h.y, to.z - h.z) < REACHED) { i++; continue; }
    aim(g, to);
    const isFine = fine(i), dt = isFine ? FINE_DT : COARSE_DT;
    g.tick(dt);
    t += dt;
    ticks++;
    const ups = g.bug.segPoses.map(p => p.up.y), hanging = ups.every(u => u <= INVERTED_UP), legs = legFrames(g);
    slips.add(t, legs);
    if (ticks % TICKS_A_FRAME === 0) {
      g.render(dt * TICKS_A_FRAME);
      const c = g.camera.position;
      if (wood.woodGap(c.x, c.y, c.z) <= 0) cameraInWood++;
      if (hanging) {
        cameraNearest = Math.min(cameraNearest, c.distanceTo(g.cam.target));
        // nine points of the sight line, from a twelfth to three quarters of the way to the body:
        // any intervening limb wood must be opened by the active occlusion cutout uniforms.
        const occCam = g.world.occlusion.uCutoutCam.value, occTarget = g.world.occlusion.uCutoutTarget.value;
        for (let s = 1; s < 10; s++) {
          _sight.lerpVectors(c, g.cam.target, s / 12);
          if (wood.woodGap(_sight.x, _sight.y, _sight.z) <= 0 && occlusionFade(_sight, occCam, occTarget) > 0.01) unoccludedSight++;
        }
      }
    }
    if (!isFine) continue;
    inverted.add(t, ups, { x: h.x, y: h.y, z: h.z }, legs);
    if (!hanging) continue;
    const planted = g.bug.gait.legs.filter(l => l.step.kind === "planted");
    fewestPlanted = Math.min(fewestPlanted, planted.length);
    fewestDown = Math.min(fewestDown, planted.filter(l => l.contact.ny < -0.5).length);
    highestNy = Math.max(highestNy, ...planted.map(l => l.contact.ny));
  }
  return { reached: i, window: inverted.window(), fewestPlanted, fewestDown, highestNy, cameraInWood, cameraNearest, unoccludedSight, slip: slips.slip() };
}

/** Hold one way along the route to the bounds the header states. */
function expectInvertedWalk(g: Game, w: Walked, points: number): void {
  expect(w.reached).toBe(points);
  expect(w.window.end - w.window.start).toBeGreaterThanOrEqual(1.25);
  expect(w.window.along).toBeGreaterThan(18);
  for (const leg of g.bug.gait.legs) expect(w.window.swings.get(`${String(leg.i)}/${String(leg.side)}`) ?? 0).toBeGreaterThanOrEqual(12);
  expect(w.fewestPlanted).toBeGreaterThanOrEqual(8);
  expect(w.fewestDown).toBeGreaterThanOrEqual(4);
  // every planted foot stands on bark facing down: none of them is held as if a contact faced up
  expect(w.highestNy).toBeLessThan(0);
  expect(w.slip.excursion).toBeLessThan(1e-3);
  expect(w.cameraInWood).toBe(0);
  expect(w.cameraNearest).toBeGreaterThan(10);
  expect(w.unoccludedSight).toBe(0);
  const s = g.bug.stats;
  expect([s.nonFinite, s.legInSurface, s.bellyClip, s.stretchOver]).toStrictEqual([0, 0, 0, 0]);
}

test("the stick drives it up the trunk, round a limb and along its underside fully inverted, and back, feet planted and camera clear", () => {
  const foot = ROUTES.get("foot");
  if (foot === undefined) throw new Error("INVERTED_ROUTE_START: no route named foot");
  const g = makeGame(undefined, foot);
  // up the screen until the head is on the trunk, as a player starts the climb
  g.stick.updatePosition(0, -1);
  let k = 0;
  while (k < 150 && !climbing(g.bug.trail.head)) {
    g.tick(COARSE_DT);
    if (++k % TICKS_A_FRAME === 0) g.render(COARSE_DT * TICKS_A_FRAME);
  }
  expect(climbing(g.bug.trail.head)).toBe(true);
  const out = walk(g, LIMB_ROUTE, i => i >= LIMB_FROM);
  expectInvertedWalk(g, out, LIMB_ROUTE.length);
  // at the limb's far end it hangs under it
  expect(g.bug.trail.head.ny).toBeLessThan(INVERTED_UP);
  // the same points in turn the other way, as far back as the stem
  const way = LIMB_ROUTE.slice(LIMB_BACK).reverse(), stem = way[way.length - 1];
  if (stem === undefined) throw new Error("INVERTED_ROUTE_SHORT");
  const back = walk(g, way, i => i <= LIMB_ROUTE.length - LIMB_FROM);
  expectInvertedWalk(g, back, way.length);
  // and it is back on the stem's bark, off the limb, within reach of the point it made for
  const head = g.bug.trail.head;
  expect(climbing(head)).toBe(true);
  expect(Math.hypot(head.x - stem.x, head.y - stem.y, head.z - stem.z)).toBeLessThan(REACHED);
});
