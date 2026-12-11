/** Visible exploration and early trunk touch, measured from the real game's delivered geometry. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { ProbeKind } from "../../src/antenna-sensing.js";
import { ANTENNA_ARTICLES } from "../../src/dimensions.js";
import { antennaLength, antennaRadius } from "../../src/feelers.js";
import { ROUTES } from "../../src/routes.js";
import { WALL_CLEARANCE, Pace } from "../../src/steering.js";
import { SurfaceKind, type CastHit } from "../../src/surface.js";
import { newWallHit } from "../../src/tree-shape.js";
import { SOIL_LOW } from "../terrain-hand.js";
import { BarkOracle } from "./bark-oracle.js";
import { chord, drawn } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";

const DT = 1 / 60;

test("the drawn antennae open a wider search after stopping and narrow again at steady idle", () => {
  const g = makeGame(), mesh = sceneObject(g, "antennae", THREE.InstancedMesh);
  for (let k = 0; k < 90; k++) { g.stick.updatePosition(0, -0.3); g.tick(DT); }
  g.stick.updatePosition(0, 0);
  let searching = 0, settled = 0, early = 0, late = 0;
  const samples: { frame: number; width: number; search: number; speed: number; probes: number[] }[] = [];
  for (let k = 0; k < 360; k++) {
    g.tick(DT);
    const h = g.bug.headPose;
    const yaw = (side: number): number => {
      const dir = chord(mesh, side * ANTENNA_ARTICLES, (side + 1) * ANTENNA_ARTICLES - 1);
      return Math.atan2(dir.dot(h.right), dir.dot(h.fwd));
    };
    const width = yaw(1) - yaw(0);
    if ([15, 60, 104, 240, 359].includes(k)) samples.push({ frame: k, width,
      search: g.bug.sensing.search, speed: g.bug.steer.v, probes: [...g.bug.sensing.probeDistances] });
    if (k >= 15 && k < 105) { searching += width; early++; }
    if (k >= 240) { settled += width; late++; }
  }
  expect(early).toBe(90);
  expect(late).toBe(120);
  expect(searching / early - settled / late, JSON.stringify({ samples, searching: searching / early, settled: settled / late })).toBeGreaterThan(0.05);
  expect(g.bug.steer.v).toBeLessThan(0.1);
});

test("a drawn tip touches a scanned trunk while the head is still beyond its clearance", () => {
  const start = ROUTES.get("foot");
  if (start === undefined) throw new Error("MISSING_FOOT_ROUTE");
  const g = makeGame(undefined, start), mesh = sceneObject(g, "antennae", THREE.InstancedMesh), oracle = new BarkOracle();
  let far = 0, touched = false, headRoom = 0;
  let nearestTip = Infinity, physicalTips = 0, travel = 0;
  const probeReach = Array.from({ length: ANTENNA_ARTICLES }, (_, k) => antennaLength(k)).reduce((sum, len) => sum + len, 0);
  const surface = g.bug.body.surface, cast = surface.cast.bind(surface);
  const rays: { frame: number; origin: number[]; direction: number[]; kind: string; distance: number | null; normal: number[] }[] = [];
  let frame = 0;
  const touches: { frame: number; point: number[]; normal: number[]; head: number[]; wall: number; toContact: number;
    nearest: { distance: number; normal: number[]; vertices: number[][] }[] }[] = [];
  surface.cast = (ray, far, out): CastHit | null => {
    const hit = cast(ray, far, out);
    if (far === probeReach && (frame % 30 === 0 || hit?.kind === "bark")) {
      rays.push({ frame, origin: ray.origin.toArray(), direction: ray.direction.toArray(), kind: hit?.kind ?? "none",
        distance: hit?.t ?? null, normal: hit === null ? [] : [hit.nx, hit.ny, hit.nz] });
    }
    return hit;
  };
  const previous = new THREE.Vector3(g.bug.headPose.x, g.bug.headPose.y, g.bug.headPose.z);
  for (let k = 0; k < 600 && !touched; k++) {
    frame = k;
    // Head toward the fixed route's trunk, undoing the camera's azimuth as the real controls do.
    const az = g.cam.az, dx = Math.sin(start.heading), dz = Math.cos(start.heading);
    g.stick.updatePosition(0.3 * (dx * Math.cos(az) - dz * Math.sin(az)), 0.3 * (dx * Math.sin(az) + dz * Math.cos(az)));
    g.tick(DT);
    far = Math.max(far, ...g.bug.sensing.probeDistances);
    oracle.index(g.world.trees.meshes());
    const head = g.bug.headPose, position = new THREE.Vector3(head.x, head.y, head.z);
    travel += previous.distanceTo(position);
    previous.copy(position);
    for (const [side, chain] of g.bug.feelers.antennae.entries()) {
      if (chain.touching[chain.touching.length - 1]) physicalTips++;
      const tip = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
      for (const hit of oracle.nearest(tip, 2, -Infinity)) nearestTip = Math.min(nearestTip, hit.distance);
    }
    for (const [side, contact] of g.bug.sensing.contacts.entries()) {
      if (contact === null || !contact.bark) continue;
      const tip = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
      expect(tip.distanceTo(contact.point)).toBeLessThan(1e-4);
      const nearest = oracle.nearest(tip, 2, -Infinity);
      expect(nearest.length).toBeGreaterThan(0);
      expect(Math.min(...nearest.map(n => n.distance))).toBeLessThan(antennaRadius(ANTENNA_ARTICLES - 1) + 0.03);
      const h = g.bug.headPose;
      // Keep a superset of all exposed bark: the shared hand-derived soil lower bound, rounded
      // outward by 1e-9. Buried portions below that cannot obstruct the head (claim 4a957a8d).
      const headPoint = new THREE.Vector3(h.x, h.y, h.z), nearHead = oracle.nearest(headPoint, 4, SOIL_LOW - 1e-9);
      touches.push({ frame: k, point: contact.point.toArray(), normal: contact.normal.toArray(), head: headPoint.toArray(),
        wall: g.world.ground.trees.wall(h.x, h.z, true, newWallHit()).dist, toContact: headPoint.distanceTo(contact.point),
        nearest: nearHead.map(n => ({ distance: n.distance, normal: n.tri.n.toArray(),
          vertices: [n.tri.a.toArray(), n.tri.b.toArray(), n.tri.c.toArray()] })) });
      // No triangle within four establishes at least four units, not an unbounded distance.
      headRoom = Math.min(4, ...nearHead.map(n => n.distance));
      touched = true;
    }
    // Read every drawn article, including between its ends, against delivered bark triangles.
    for (let i = 0; i < 2 * ANTENNA_ARTICLES; i++) {
      const a = drawn(mesh, i), radius = antennaRadius(i % ANTENNA_ARTICLES);
      for (let s = 0; s <= 4; s++) {
        const p = a.start.clone().lerp(a.end, s / 4);
        for (const near of oracle.nearest(p, 2, -Infinity)) expect(near.signed).toBeGreaterThanOrEqual(radius - 0.001);
      }
    }
  }
  const context = JSON.stringify({ far, touched, headRoom, nearestTip: Number.isFinite(nearestTip) ? nearestTip : "outside oracle cells",
    physicalTips, travel, rays, touches, head: previous.toArray(), speed: g.bug.steer.v, heading: g.bug.trail.heading });
  expect(far, context).toBeGreaterThan(1.8);
  expect(touched, context).toBe(true);
  expect(headRoom, context).toBeGreaterThan(WALL_CLEARANCE);
});

test("actively taps and probes climbed bark on a trunk while keeping every drawn article clear", () => {
  const start = ROUTES.get("foot");
  if (start === undefined) throw new Error("MISSING_FOOT_ROUTE");
  const g = makeGame(undefined, start), mesh = sceneObject(g, "antennae", THREE.InstancedMesh), oracle = new BarkOracle();
  let barkProbes = 0, barkTouches = 0, climbedFrames = 0, minForward = Infinity;
  for (let k = 0; k < 300; k++) {
    g.stick.updatePosition(0, -1);
    g.tick(DT);
    const h = g.bug.trail.head;
    if (h.kind === SurfaceKind.Bark && h.y > 4) {
      climbedFrames++;
      const hp = g.bug.headPose;
      for (let side = 0; side < 2; side++) {
        const tip = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
        minForward = Math.min(minForward, (tip.x - hp.x) * hp.fwd.x + (tip.y - hp.y) * hp.fwd.y + (tip.z - hp.z) * hp.fwd.z);
      }
      if (g.bug.sensing.probeKinds.includes(ProbeKind.Bark)) barkProbes++;
      if (g.bug.sensing.grounded[0] || g.bug.sensing.grounded[1] || g.bug.sensing.contacts.some(c => c !== null && c.bark)) barkTouches++;
      if (climbedFrames % 20 === 0) {
        oracle.index(g.world.trees.meshes());
        for (let i = 0; i < 2 * ANTENNA_ARTICLES; i++) {
          const a = drawn(mesh, i), radius = antennaRadius(i % ANTENNA_ARTICLES);
          for (let s = 0; s <= 4; s++) {
            const p = a.start.clone().lerp(a.end, s / 4);
            for (const near of oracle.nearest(p, 2, -Infinity)) expect(near.signed).toBeGreaterThanOrEqual(radius - 0.001);
          }
        }
      }
    }
  }
  expect(climbedFrames).toBeGreaterThan(40);
  expect(minForward).toBeGreaterThan(0);
  expect(barkProbes).toBeGreaterThan(10);
  expect(barkTouches).toBeGreaterThan(5);
});

test("idle autopilot enters calm standing-still rests and subtly grooms its front legs while keeping antennae clear", () => {
  const g = makeGame(), mesh = sceneObject(g, "antennae", THREE.InstancedMesh);
  // Let the autopilot take over and run for 20 wall seconds (80 own seconds) so it enters calm rests.
  g.idle = 5;
  let pausedFrames = 0, groomFrames = 0, worstDip = 0;
  for (let k = 0; k < 1200; k++) {
    g.tick(DT);
    if (g.bug.steer.state === Pace.Pause && g.bug.steer.v < 0.05) pausedFrames++;
    if (g.bug.sensing.probeKinds.includes(ProbeKind.Groom)) {
      groomFrames++;
      for (let i = 0; i < 2 * ANTENNA_ARTICLES; i++) {
        const a = drawn(mesh, i), r = antennaRadius(i % ANTENNA_ARTICLES);
        const floor = g.world.ground.surface(a.end.x, a.end.z);
        worstDip = Math.max(worstDip, floor + r - a.end.y);
      }
    }
  }
  // At least 1.5 real seconds spent standing still, with subtle antenna grooming and zero ground dips.
  expect(pausedFrames).toBeGreaterThan(90);
  expect(groomFrames).toBeGreaterThan(20);
  expect(worstDip).toBe(0);
});
