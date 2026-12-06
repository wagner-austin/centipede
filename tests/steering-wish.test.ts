/**
 * The player's push carried onto the surface under the head (src/steering.ts wishAlong; board task
 * 389b1076, A2), against the camera's own geometry worked by hand. A camera in the frame (up u, level
 * way ahead a) at height el looks along V = a cos el - u sin el, its screen-up is U = u cos el + a sin el
 * and its right V x U; on a surface it stands over, a push runs along the surface direction that the
 * camera sees where the push points on the screen, each screen axis moved along the view onto the
 * surface (U - V (n.U)/(n.V), and the right likewise) and the two mixed as the push mixes them. That
 * holds in any frame, the world's and one turned fully over under a limb alike; a trunk the frame has
 * not yet turned to is climbed by a push up; the push turns smoothly as the surface turns about the
 * frame, past straight down, where a carry from world up has no axis; and only a surface opposite
 * the frame is refused, by name.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Steering, wishAlong, type Drive } from "../src/steering.js";
import { SurfaceKind } from "../src/surface.js";
import { TreeLayout } from "../src/tree-layout.js";
import { seededRandom } from "../src/world/random.js";

const v3 = (p: THREE.Vector3): { x: number; y: number; z: number } => ({ x: p.x, y: p.y, z: p.z });
const drive = (x: number, y: number, up: THREE.Vector3, ahead: THREE.Vector3): Drive => ({ x, y, mag: 1, up: v3(up), ahead: v3(ahead) });

/** A random frame: a unit up, and a unit way ahead square to it. */
function frame(next: () => number): { up: THREE.Vector3; ahead: THREE.Vector3 } {
  const up = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5).normalize();
  const ahead = new THREE.Vector3(next() - 0.5, next() - 0.5, next() - 0.5);
  ahead.addScaledVector(up, -ahead.dot(up)).normalize();
  return { up, ahead };
}

/** A screen axis moved along the view onto the plane through the origin whose way out is n, unit. */
const onto = (axis: THREE.Vector3, view: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 =>
  axis.clone().addScaledVector(view, -axis.dot(n) / view.dot(n)).normalize();

describe("a push on the surface the camera's frame stands on", () => {
  test("runs along the surface where the camera sees it point on the screen, at any height of the camera, in any frame", () => {
    const next = seededRandom(389_201), out = new THREE.Vector3();
    let n = 0;
    for (let k = 0; k < 400; k++) {
      const { up, ahead } = frame(next), el = 0.06 + next() * (Math.PI / 2 - 0.06);
      const view = ahead.clone().multiplyScalar(Math.cos(el)).addScaledVector(up, -Math.sin(el));
      const screenUp = up.clone().multiplyScalar(Math.cos(el)).addScaledVector(ahead, Math.sin(el)), right = new THREE.Vector3().crossVectors(view, screenUp);
      const a = next() * 2 * Math.PI, x = Math.sin(a), y = -Math.cos(a);
      wishAlong(drive(x, y, up, ahead), up, out);
      const want = onto(right, view, up).multiplyScalar(x).addScaledVector(onto(screenUp, view, up), -y).normalize();
      expect(out.distanceTo(want)).toBeLessThan(1e-9);
      n++;
    }
    expect(n).toBe(400);
  });

  test("under a limb, the frame turned over and the camera looking up at it, a push up the screen runs ahead and a push right along the screen's right", () => {
    // the frame's up -y and its way ahead +z: the camera stands below and behind, and its right is
    // V x U, (0, s, c) x (0, -c, s) = (1, 0, 0) for its view (0, s, c) and screen-up (0, -c, s)
    const up = new THREE.Vector3(0, -1, 0), ahead = new THREE.Vector3(0, 0, 1), out = new THREE.Vector3();
    // (+ 0 reads a negative zero as zero)
    expect(wishAlong(drive(0, -1, up, ahead), up, out).toArray().map(v => v + 0)).toStrictEqual([0, 0, 1]);
    expect(wishAlong(drive(1, 0, up, ahead), up, out).toArray().map(v => v + 0)).toStrictEqual([1, 0, 0]);
    expect(wishAlong(drive(0, 1, up, ahead), up, out).toArray().map(v => v + 0)).toStrictEqual([0, 0, -1]);
  });
});

describe("a push on a surface the frame has not turned to", () => {
  test("on a trunk the camera faces, its frame still level, runs up it pushed up and across it pushed right", () => {
    // the frame is the world's, its way ahead +z into the bark, which faces -z back at the camera:
    // pushed up the wish runs up the bark, and pushed right along the camera's right, -x
    const up = new THREE.Vector3(0, 1, 0), ahead = new THREE.Vector3(0, 0, 1), n = new THREE.Vector3(0, 0, -1), out = new THREE.Vector3();
    const near = (v: THREE.Vector3): number[] => v.toArray().map(c => Number(c.toFixed(12)) + 0);
    expect(near(wishAlong(drive(0, -1, up, ahead), n, out))).toStrictEqual([0, 1, 0]);
    expect(near(wishAlong(drive(1, 0, up, ahead), n, out))).toStrictEqual([-1, 0, 0]);
  });

  test("turns smoothly as the surface turns about a frame turned over under a limb, past straight down", () => {
    // the frame's up -y: the way out swept on circles through -y in three planes, each step of 0.001
    // rad turning the wish by no more than about that. A carry from world up turns it half round at -y
    const up = new THREE.Vector3(0, -1, 0), ahead = new THREE.Vector3(0, 0, 1), was = new THREE.Vector3(), out = new THREE.Vector3();
    let most = 0, steps = 0;
    for (const axis of [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 1).normalize()]) {
      for (const [x, y] of [[0, -1], [1, 0], [0.6, 0.8]] as const) {
        for (let i = 0; i <= 2400; i++) {
          wishAlong(drive(x, y, up, ahead), new THREE.Vector3(0, -1, 0).applyAxisAngle(axis, -1.2 + i * 0.001), out);
          if (i > 0) { most = Math.max(most, out.angleTo(was)); steps++; }
          was.copy(out);
        }
      }
    }
    expect(steps).toBe(9 * 2400);
    expect(most).toBeLessThan(0.0011);
  });

  test("answers, continuously, where a forward taken along the camera's screen-up and view summed has none", () => {
    // the case on post 389b1076's 11:30 review: screen-up U (0, 1, 0) and view V (0, 0, -1), so a level
    // camera (el 0) in the world's frame, its way ahead V; n (0, -1, 1) / sqrt 2 faces it (n . V < 0)
    // yet U + V lies along -n, so a forward made from U + V on the surface has no length there. Swept
    // through it in steps of 0.001 rad about x, the wish keeps its length and turns by about the step;
    // pushed up the screen it runs along the surface where the screen's up falls on it along the
    // view, U - V (n.U)/(n.V) = (0, 1, 1), up the overhang and out toward the camera
    const up = new THREE.Vector3(0, 1, 0), ahead = new THREE.Vector3(0, 0, -1), out = new THREE.Vector3(), was = new THREE.Vector3();
    const exact = new THREE.Vector3(0, -1, 1).normalize();
    expect(up.clone().add(ahead).addScaledVector(exact, -up.clone().add(ahead).dot(exact)).length()).toBeLessThan(1e-15);
    wishAlong(drive(0, -1, up, ahead), exact, out);
    expect(out.distanceTo(onto(up, ahead, exact))).toBeLessThan(1e-12);
    expect(out.distanceTo(new THREE.Vector3(0, 1, 1).normalize())).toBeLessThan(1e-12);
    let most = 0, steps = 0;
    for (let i = 0; i <= 400; i++) {
      wishAlong(drive(0, -1, up, ahead), exact.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.2 + i * 0.001), out);
      expect(out.length()).toBeCloseTo(1, 12);
      if (i > 0) { most = Math.max(most, out.angleTo(was)); steps++; }
      was.copy(out);
    }
    expect(steps).toBe(400);
    expect(most).toBeLessThan(0.0011);
  });

  test("is refused by name opposite the frame's up, where no least rotation is one, and answers a hair off it", () => {
    const up = new THREE.Vector3(0, 1, 0), ahead = new THREE.Vector3(0, 0, 1), out = new THREE.Vector3();
    expect(() => wishAlong(drive(0, -1, up, ahead), new THREE.Vector3(0, -1, 0), out)).toThrow(/^STEER_WISH_OPPOSED: /);
    // a neighbourhood is refused, not the one direction: 0.0014 off, 1 + up.n is 1 - 1 / sqrt(1 +
    // 0.0014^2), 0.98e-6, under 1e-6; 0.002 off it is 2.0e-6
    expect(() => wishAlong(drive(0, -1, up, ahead), new THREE.Vector3(0.0014, -1, 0).normalize(), out)).toThrow(/^STEER_WISH_OPPOSED: /);
    expect(wishAlong(drive(0, -1, up, ahead), new THREE.Vector3(0.002, -1, 0).normalize(), out).length()).toBeCloseTo(1, 12);
  });

  test("Steering.turnRate projects screen push onto the bark plane instead of crashing when the head normal opposes camera up", () => {
    const steer = new Steering([], new TreeLayout([]), seededRandom(7));
    steer.auto = false;
    steer.v = 3;
    const up = new THREE.Vector3(0, 1, 0), ahead = new THREE.Vector3(0, 0, 1);
    steer.drive = drive(1, 0, up, ahead);
    steer.bark = {
      head: { x: 0, y: 120, z: 0, nx: 0, ny: -1, nz: 0, kind: SurfaceKind.Bark },
      fwd: new THREE.Vector3(0, 0, 1),
      overHead: (v: THREE.Vector3): THREE.Vector3 => v.set(0, 120, 0),
    };
    const rate = steer.turnRate(0, 0, 0, 1, []);
    expect(Number.isFinite(rate)).toBe(true);
    expect(Math.abs(rate)).toBeGreaterThan(0);
  });
});
