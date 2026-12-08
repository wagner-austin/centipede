/**
 * The player's controls on the bark (board task 389b1076, A3), through a real Game's own loop: four
 * ticks of 1/60 s and a drawn frame of their length, as the page's loop runs, so the camera's frame
 * follows the body onto the trunk and every push is made in it (decision b811500b). The keys climb the
 * trunk ahead of the start and come back down it; the camera orbited round the body on the trunk
 * stays out of the wood and a push still runs where it shows; and a stick let go on the trunk hands
 * the walk to the autopilot there, which keeps it whole.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { IDLE_TO_AUTO, type Game } from "../../src/game.js";
import { ROUTES } from "../../src/routes.js";
import { climbing } from "../../src/steering.js";
import { angleDiff } from "../../src/util.js";
import { makeGame } from "./page.js";

/** Ticks drawn as one frame, each 1/60 s of the wall clock. */
const TICKS = 4, DT = 1 / 60;
/** Wall seconds a drawn frame spans: 4/60, so 0.2 of the centipede's own. */
const FRAME = TICKS * DT;

/** One drawn frame of the page's loop. */
function frame(g: Game): void {
  for (let i = 0; i < TICKS; i++) g.tick(DT);
  g.render(FRAME);
}

/** Drawn frames until the head rides bark, at most `most`; how many it took. */
function untilBark(g: Game, most: number): number {
  let k = 0;
  while (k < most && !climbing(g.bug.trail.head)) { frame(g); k++; }
  expect(climbing(g.bug.trail.head)).toBe(true);
  return k;
}

/** The walk kept whole: no unfinished number, no leg in the ground, none stretched past its reach. */
function expectWhole(g: Game): void {
  const s = g.bug.stats;
  expect(s.nonFinite).toBe(0);
  expect(s.legInSurface).toBe(0);
  expect(s.stretchOver).toBe(0);
}

const key = (type: "keydown" | "keyup", k: string): void => { window.dispatchEvent(new KeyboardEvent(type, { key: k })); };

test("W climbs the trunk ahead of the start and S brings it back down onto the soil", () => {
  const g = makeGame();
  key("keydown", "w");
  untilBark(g, 150);
  const foot = g.bug.trail.head.y;
  // 15 of its own seconds up the trunk: it gains height, stays on the bark, keeps world-up level, and stays zoomed out
  const prevUp = g.cam.up.clone();
  let maxUpTurn = 0, minDist = Infinity;
  for (let k = 0; k < 75; k++) {
    frame(g);
    expect(climbing(g.bug.trail.head)).toBe(true);
    maxUpTurn = Math.max(maxUpTurn, g.cam.up.angleTo(prevUp));
    prevUp.copy(g.cam.up);
    minDist = Math.min(minDist, g.camera.position.distanceTo(g.cam.target));
  }
  expect(maxUpTurn).toBe(0);
  expect(g.camera.up.toArray()).toStrictEqual([0, 1, 0]);
  expect(minDist).toBeGreaterThan(8);
  const top = g.bug.trail.head.y;
  expect(top - foot).toBeGreaterThan(10);
  key("keyup", "w");
  key("keydown", "s");
  let low = top, k = 0;
  while (k < 500 && climbing(g.bug.trail.head)) { frame(g); low = Math.min(low, g.bug.trail.head.y); k++; }
  key("keyup", "s");
  // off the trunk's foot onto the soil, below where it set off up the bark
  expect(climbing(g.bug.trail.head)).toBe(false);
  expect(low).toBeLessThan(foot + 1);
  expect(g.bug.steer.auto).toBe(false);
  expectWhole(g);
});

test("holding W up the start sapling climbs straight up without spiraling around the trunk (dc9d41ca)", () => {
  const g = makeGame();
  const h0 = g.bug.trail.head;
  const nearTree = g.world.ground.trees.trees.reduce((best, t) => (
    Math.hypot(t.x - h0.x, t.z - h0.z) < Math.hypot(best.x - h0.x, best.z - h0.z) ? t : best
  ));
  key("keydown", "w");
  untilBark(g, 150);
  // Offset the camera 35 degrees off-axis to expose any pitch-induced lateral twist
  g.cam.az += 0.6;
  const azAt = (): number => Math.atan2(g.bug.trail.head.x - nearTree.x, g.bug.trail.head.z - nearTree.z);
  const startY = g.bug.trail.head.y, startAz = azAt();
  let totalTurn = 0, prevAz = startAz;
  for (let k = 0; k < 60; k++) {
    frame(g);
    expect(climbing(g.bug.trail.head)).toBe(true);
    const nowAz = azAt();
    totalTurn += Math.abs(angleDiff(nowAz, prevAz));
    prevAz = nowAz;
  }
  key("keyup", "w");
  expect(g.bug.trail.head.y - startY).toBeGreaterThan(12);
  // Previously spiraled ~270 deg (~4.7 rad) around the trunk; straight climb over 50+ units stays near 1 rad
  expect(totalTurn).toBeLessThan(1.2);
  expect(Math.abs(angleDiff(azAt(), startAz))).toBeLessThan(1.1);
  expectWhole(g);
});

test("orbited round the body on the trunk, the camera stays out of the wood and holding up continues along body forward", () => {
  const g = makeGame(), ground = g.bug.body.ground;
  g.stick.updatePosition(0, -1);
  untilBark(g, 150);
  for (let k = 0; k < 50; k++) frame(g);
  // a whole turn round it, a twentieth of a radian a frame, the stick held up
  let inWood = 0;
  for (let k = 0; k < 126; k++) {
    g.cam.az += 0.05;
    frame(g);
    const c = g.camera.position;
    if (ground.trees.woodGap(c.x, c.y, c.z) <= 0) inWood++;
  }
  expect(inWood).toBe(0);
  // held straight up, the head continues along its own body forward regardless of camera orbit azimuth
  for (let k = 0; k < 25; k++) frame(g);
  const h = g.bug.trail.head, was = new THREE.Vector3(h.x, h.y, h.z);
  const bodyFwd = g.bug.trail.fwd.clone();
  frame(g);
  const moved = new THREE.Vector3(g.bug.trail.head.x, g.bug.trail.head.y, g.bug.trail.head.z).sub(was);
  expect(climbing(g.bug.trail.head)).toBe(true);
  expect(moved.normalize().angleTo(bodyFwd)).toBeLessThan(0.35);
  expectWhole(g);
});

test("let go on the trunk, the walk passes to the autopilot there and stays whole", () => {
  const g = makeGame();
  g.stick.updatePosition(0, -1);
  untilBark(g, 150);
  for (let k = 0; k < 50; k++) frame(g);
  g.stick.release();
  // the idle wait, and the frame it ends in
  for (let k = 0; k <= Math.ceil(IDLE_TO_AUTO / FRAME); k++) frame(g);
  expect(g.bug.steer.auto).toBe(true);
  expect(g.bug.steer.drive).toBeNull();
  expect(climbing(g.bug.trail.head)).toBe(true);
  // 10 of its own seconds on its own from there: it walks, and keeps every leg whole
  const h = g.bug.trail.head, was = new THREE.Vector3(h.x, h.y, h.z);
  for (let k = 0; k < 50; k++) frame(g);
  const now = g.bug.trail.head;
  expect(was.distanceTo(new THREE.Vector3(now.x, now.y, now.z))).toBeGreaterThan(3);
  expectWhole(g);
});

test("long W-held climb on route=foot keeps footholds planted, holds camera azimuth fixed, never knots, and S descends cleanly", () => {
  const footStart = ROUTES.get("foot");
  if (footStart === undefined) throw new Error("TEST_ROUTE_MISSING");
  const g = makeGame(undefined, footStart);
  g.cam.az = 0.5;
  const stepDt = 1 / 40, centre = new THREE.Vector3();
  let minAz = g.cam.az, maxAz = g.cam.az, maxY = -Infinity, minPlanted = Infinity;
  const runPhase = (keys: readonly string[], secs: number): void => {
    for (const k of keys) key("keydown", k);
    const steps = Math.round(secs / stepDt);
    for (let i = 0; i < steps; i++) {
      g.tick(stepDt);
      g.cam.update(stepDt, g.bug.centre(centre));
      if (g.cam.az < minAz) minAz = g.cam.az;
      if (g.cam.az > maxAz) maxAz = g.cam.az;
      if (g.bug.trail.head.y > maxY) maxY = g.bug.trail.head.y;
      if (g.bug.plantedCount() < minPlanted) minPlanted = g.bug.plantedCount();
    }
    for (const k of keys) key("keyup", k);
  };
  // Climb up the trunk past y = 105 while still heading upward, then slow-reverse down > 10 units,
  // then sweep right across the bark with W+D.
  key("keydown", "w");
  for (let i = 0; i < Math.round(25 / stepDt) && g.bug.trail.head.y < 105; i++) {
    g.tick(stepDt);
    g.cam.update(stepDt, g.bug.centre(centre));
    if (g.cam.az < minAz) minAz = g.cam.az;
    if (g.cam.az > maxAz) maxAz = g.cam.az;
    if (g.bug.trail.head.y > maxY) maxY = g.bug.trail.head.y;
    if (g.bug.plantedCount() < minPlanted) minPlanted = g.bug.plantedCount();
  }
  key("keyup", "w");
  key("keydown", "s");
  for (let i = 0; i < Math.round(12 / stepDt) && g.bug.trail.head.y > maxY - 15; i++) {
    g.tick(stepDt);
    g.cam.update(stepDt, g.bug.centre(centre));
    if (g.cam.az < minAz) minAz = g.cam.az;
    if (g.cam.az > maxAz) maxAz = g.cam.az;
    if (g.bug.plantedCount() < minPlanted) minPlanted = g.bug.plantedCount();
  }
  key("keyup", "s");
  const afterReverseY = g.bug.trail.head.y;
  runPhase(["w", "d"], 8);
  g.render(stepDt);
  expect(maxY).toBeGreaterThan(100);
  expect(afterReverseY).toBeLessThan(maxY - 10);
  expect(minPlanted).toBeGreaterThan(0);
  expect(maxAz - minAz).toBe(0);
  expect(g.bug.steer.selfContacts).toBe(0);
  expectWhole(g);
}, 120_000);
