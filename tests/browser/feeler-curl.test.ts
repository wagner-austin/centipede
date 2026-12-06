import { eulerPose, heading } from "../pose-fixture.js";
import { AntennalSensing } from "../../src/antenna-sensing.js";
/**
 * How the feelers' targets are held clear of the world, against docs/plans/body-antennae.md
 * ("Clearance", the curl): a chain's targets, laid end to end from its socket, each article's elevation
 * raised by (k + 1) / n of a curl and never past straight up, stand HOVER (0.02) more than an article's
 * clearance (its radius plus 0.004) above the ground at 13 points along every article, base to end, and
 * above every rock along its whole length. Clear as aimed, they are left alone. Otherwise the curl is
 * a whole step of 4096 of a half turn at the tip, and the one taken is judged here by what it does,
 * not by how it was found: its targets are the aimed ones curled by it, they clear, and the step below
 * does not (or it is the first). Where the search tried none that clears, the targets are kept as
 * aimed and the chain's lift is null: a goal, not a pose known clear, so the most curl must have been
 * tried and failed. The sockets are where 7d94371 placed them (reference-feelers.ts).
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { Body } from "../../src/body.js";
import { ANTENNA_ARTICLES, BODY, BODY_H, BUG_SCALE, SEGMENTS, segWidth } from "../../src/dimensions.js";
import { ANTENNA_REACH, FEELER_RATE, FEELER_STEP, Feelers, type Chain, type FeelerFrame } from "../../src/feeler-motion.js";
import { CLEAR_MARGIN, HOVER, antennaLength, antennaRadius, settleFeelers, stepFeelers, ultimateLength, ultimateRadius, writeAntennae } from "../../src/feelers.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import type { StoneField } from "../../src/stones.js";
import { Ground } from "../../src/ground.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { ORIGIN_START } from "../../src/start.js";
import { terrainHeight } from "../../src/terrain.js";
import { poseMatrix, type Pose } from "../../src/trail.js";
import { held } from "../../src/util.js";
import { drawn } from "./feeler-measure.js";
import { makeGame } from "./page.js";
import { clears } from "./plan-clearance.js";

/** The gap a target keeps over an article's own, and the steps of a half turn of curl. */
const GAP = CLEAR_MARGIN + HOVER, CURLS = 4096;


/**
 * Aimed targets curled by step m of CURLS: each article's elevation raised by (k + 1) / n of m / CURLS
 * of a half turn, straight up at most; step 0 leaves them exactly as aimed.
 */
function curled(targets: readonly THREE.Vector3[], m: number): THREE.Vector3[] {
  const n = targets.length, curl = (m / CURLS) * Math.PI;
  return targets.map((d, k) => {
    if (m === 0) return d.clone();
    const heading = Math.atan2(d.x, d.z), elev = Math.min(Math.PI / 2, Math.atan2(d.y, Math.hypot(d.x, d.z)) + curl * (k + 1) / n);
    return new THREE.Vector3(Math.sin(heading) * Math.cos(elev), Math.sin(elev), Math.cos(heading) * Math.cos(elev));
  });
}

/** One chain as settling left it, beside the targets it was aimed at, its socket and its articles' lengths and radii. */
interface Settled {
  readonly chain: Chain;
  readonly aimed: readonly THREE.Vector3[];
  readonly socket: THREE.Vector3;
  readonly length: (k: number) => number;
  readonly radius: (k: number) => number;
}

/** Whether the aimed targets curled by step m, laid end to end from the socket, stand the plan's gap clear. */
function clearAt(ground: StoneField, rocks: readonly Obstacle[], s: Settled, m: number): boolean {
  const p = s.socket.clone();
  return curled(s.aimed, m).every((d, k) => {
    const fine = clears(ground, rocks, p, d, s.length(k), s.radius(k) + GAP);
    p.addScaledVector(d, s.length(k));
    return fine;
  });
}

/**
 * Judge what settling did to a chain's targets against the plan, independently of how the curl was
 * found, and say which way it went.
 */
function judge(ground: StoneField, rocks: readonly Obstacle[], s: Settled): "left" | "curled" | "missed" {
  const got = s.chain.targets.map(t => t.toArray()), lift = s.chain.lift;
  for (const t of s.chain.targets) expect(t.length()).toBeCloseTo(1, 12);
  if (lift === 0) {
    expect(clearAt(ground, rocks, s, 0)).toBe(true);
    expect(got).toStrictEqual(s.aimed.map(t => t.toArray()));
    return "left";
  }
  expect(clearAt(ground, rocks, s, 0)).toBe(false);
  if (lift === null) {
    // a miss: kept as aimed, and the search did try the most curl, which does not clear
    expect(got).toStrictEqual(s.aimed.map(t => t.toArray()));
    expect(clearAt(ground, rocks, s, CURLS)).toBe(false);
    return "missed";
  }
  expect(Number.isInteger(lift) && lift >= 1 && lift <= CURLS).toBe(true);
  expect(got).toStrictEqual(curled(s.aimed, lift).map(t => t.toArray()));
  expect(clearAt(ground, rocks, s, lift)).toBe(true);
  if (lift > 1) expect(clearAt(ground, rocks, s, lift - 1)).toBe(false);
  return "curled";
}

/** A fresh animal's frame with its head at `head`, and the matrices its sockets are placed by. */
function frameAt(body: Body, head: Pose): { readonly frame: FeelerFrame; readonly headMat: THREE.Matrix4; readonly tailMat: THREE.Matrix4 } {
  const headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
  poseMatrix(head, headMat, headQuat);
  const tailMat = body.segMat(SEGMENTS - 1), tailQuat = held(body.segQuats[SEGMENTS - 1], SEGMENTS - 1, body.segQuats.length);
  return { frame: { head, headQuat, tailQuat, v: 0.8 }, headMat, tailMat };
}

/** Where antenna `side` (-1 left, 1 right) is socketed. */
const antennaSocket = (headMat: THREE.Matrix4, side: number): THREE.Vector3 => new THREE.Vector3(side * 0.07 * BUG_SCALE, 0.06 * BUG_SCALE, 0.2 * BUG_SCALE).applyMatrix4(headMat);

test("settling the feelers leaves targets clear as aimed alone, curls the rest by a step that clears, and keeps a miss as aimed; every outcome occurs", () => {
  const g = makeGame(), body = g.bug.body, h = g.bug.headPose, ground = g.world.ground;
  const rocks = body.rocks.filter(r => r.kind === "rock");
  const rock = held(rocks[0], 0, rocks.length);
  const besideRock = (yaw: number): Pose => {
    const x = rock.x - (rock.r + 0.3) * Math.sin(yaw), z = rock.z - (rock.r + 0.3) * Math.cos(yaw);
    return eulerPose(x, ground.surface(x, z) + 0.15, z, yaw, 0.05, 0);
  };
  const heads: readonly Pose[] = [
    // held well up: clear as aimed
    { ...h, y: h.y + 3 },
    // as the animal stands, and pitched down at the ground
    h, eulerPose(h.x, h.y, h.z, heading(h), -0.4, 0),
    // low beside a rock, heading at it
    besideRock(0.3),
    // the head sunk into the ground, its sockets with it: no curl can clear them
    { ...h, y: ground.surface(h.x, h.z) - 0.3 },
  ];
  const seen = new Set<string>();
  for (const head of heads) {
    const { frame, headMat, tailMat } = frameAt(body, head);
    const aimed = new Feelers(FEELER_RATE, ANTENNA_REACH), feelers = new Feelers(FEELER_RATE, ANTENNA_REACH);
    aimed.aim(0, frame);
    settleFeelers(feelers, frame, body, headMat);
    const pairs = [
      { mine: feelers.antennae, theirs: aimed.antennae, name: "antenna", length: antennaLength, radius: antennaRadius,
        socket: (side: number): THREE.Vector3 => antennaSocket(headMat, side) },
      { mine: feelers.ultimate, theirs: aimed.ultimate, name: "ultimate", length: ultimateLength, radius: ultimateRadius,
        socket: (side: number): THREE.Vector3 => new THREE.Vector3(side * segWidth(SEGMENTS - 1) * 0.55, BODY.hipY, -0.06 * BUG_SCALE).applyMatrix4(tailMat) },
    ];
    for (const { mine, theirs, name, length, radius, socket } of pairs) {
      mine.forEach((chain, s) => {
        seen.add(`${name} ${judge(ground.stones, body.rocks, { chain, aimed: held(theirs[s], s, theirs.length).targets, socket: socket(2 * s - 1), length, radius })}`);
        // a fresh animal stands on its targets, at rest
        chain.dirs.forEach((d, k) => { expect(d.toArray()).toStrictEqual(held(chain.targets[k], k, chain.targets.length).toArray()); });
        for (const w of chain.vels) expect(w.toArray()).toStrictEqual([0, 0, 0]);
      });
    }
  }
  // the ultimate legs reach back from the tail, which every head here leaves where it was: some clear
  // as aimed and some curled, never missed
  expect([...seen].sort()).toStrictEqual(["antenna curled", "antenna left", "antenna missed", "ultimate curled", "ultimate left"]);
});

/** A measured physical scene and three increasing curls that clear, collide, then clear again. */
interface CurlScene {
  readonly body: Body;
  readonly frame: FeelerFrame;
  readonly headMat: THREE.Matrix4;
  readonly feelers: Feelers;
  readonly left: Settled;
  readonly witness: readonly [number, number, number];
}

/**
 * Physical scene from fleet3043cece, translated under upheld claim e5741e28 for tube-width clearance.
 * Its fixed rock obstructs curl 512 while curl 280 passes beside it. Those are input probes, not
 * expected production outputs: clearAt judges both independently and judge verifies the actual curl.
 */
function nonmonotoneScene(): CurlScene {
  const ground = new Ground(new TreeLayout([]));
  // Preserve d2fe987 src/trail.ts:234-241's searched physical head pose. The old trail sampled pitch over
  // 0.3 and roll over 0.5, then applied the extra yaw about world Y in Euler YXZ order. The climbing
  // trail offsets along its surface normal, so using its new pose would silently move this fixture.
  const pitch = Math.atan2(terrainHeight(0, -0.15) - terrainHeight(0, 0.15), 0.3);
  const roll = Math.atan2(terrainHeight(0.25, 0) - terrainHeight(-0.25, 0), 0.5);
  const head = eulerPose(0, terrainHeight(0, 0) + BODY_H, 0, 0.96, pitch, roll);
  const body = new Body(ground, [], ORIGIN_START);
  body.refreshPoses();
  const { frame, headMat } = frameAt(body, head), aimed = new Feelers(FEELER_RATE, ANTENNA_REACH);
  aimed.aim(0, frame);
  const targets = held(aimed.antennae[0], 0, aimed.antennae.length).targets, socket = antennaSocket(headMat, -1);
  // Lavender2ebd CURL_INPUTS, independently evaluated against the expanded cylinder: translating
  // the old rock by(.03,.005) gives clear280, blocked512 and clear548. Runtime judges every probe.
  const y0 = terrainHeight(0, 0);
  const rocks: Obstacle[] = [{ kind: "rock", x: 0.2922757332009076 * BUG_SCALE, z: 2.426527122318075 * BUG_SCALE,
    y: y0, r: 0.001, env: new Float32Array(8).fill((0.09524556433761455 + 0.41179215908050537 - y0) * BUG_SCALE) }];
  const feelers = new Feelers(FEELER_RATE, ANTENNA_REACH);
  const left: Settled = { chain: held(feelers.antennae[0], 0, feelers.antennae.length), aimed: targets, socket, length: antennaLength, radius: antennaRadius };
  const placed = new Body(ground, rocks, ORIGIN_START);
  placed.refreshPoses();
  placed.findNearRocks();
  settleFeelers(feelers, frame, placed, headMat);
  const taken = left.chain.lift;
  if (taken === null) throw new Error("CURL_MISSED: the measured physical scene found no clear curl");
  return { body: placed, frame, headMat, feelers, left, witness: [280, 512, taken] };
}

test("before rocks a curled chain passes back over, the curl settling takes clears though a smaller one does too, and the stepped and drawn antennae stay clear", () => {
  const { body, frame, headMat, feelers, left, witness } = nonmonotoneScene();
  const rocks = body.rocks;
  console.info("CURL_GEOMETRY", JSON.stringify({ witness, rocks }));
  expect(witness[0]).toBeLessThan(witness[1]);
  expect(witness[1]).toBeLessThan(witness[2]);
  expect(witness.map(m => clearAt(body.ground.stones, rocks, left, m))).toStrictEqual([true, false, true]);
  expect(judge(body.ground.stones, rocks, left)).toBe("curled");
  const taken = left.chain.lift;
  if (taken === null) throw new Error("CURL_MISSED: the left antenna's search tried no curl that clears");
  // the clearance is not monotone in the curl: a smaller step than the one taken clears too
  expect(Array.from({ length: taken - 1 }, (_, m) => m + 1).some(m => clearAt(body.ground.stones, rocks, left, m))).toBe(true);
  // stepped and drawn there, the head still, every drawn antenna article keeps its length, stands its
  // radius clear of the soil and the rocks at 32 points along it, and gives the touch points their ends
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2 * ANTENNA_ARTICLES);
  const out = { points: Array.from({ length: 2 * ANTENNA_ARTICLES / 4 }, () => new THREE.Vector3()), tips: [new THREE.Vector3(), new THREE.Vector3()] };
  const sensing = new AntennalSensing();
  for (let step = 0; step <= 120; step++) {
    if (step > 0) stepFeelers(feelers, FEELER_STEP, frame, body, headMat, sensing);
    writeAntennae(mesh, headMat, body, feelers, out);
    for (let i = 0; i < 2 * ANTENNA_ARTICLES; i++) {
      const a = drawn(mesh, i), radius = antennaRadius(i % ANTENNA_ARTICLES);
      expect(a.end.distanceTo(a.start)).toBeCloseTo(antennaLength(i % ANTENNA_ARTICLES), 5);
      for (let s = 0; s <= 32; s++) {
        const q = a.start.clone().lerp(a.end, s / 32);
        const floor = Math.max(body.ground.surface(q.x, q.z), ...rocks.map(r => rockTopAt(r, q.x, q.z)));
        expect(q.y - floor - radius).toBeGreaterThanOrEqual(-1e-6);
      }
    }
    out.points.forEach((p, j) => { expect(p.distanceTo(drawn(mesh, 4 * j + 3).end)).toBeLessThan(1e-5); });
  }
});
