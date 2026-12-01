/**
 * Moving-root and ground-contact invariants for the hierarchical bone chain (src/feeler-physics.ts):
 * retains the six real moving-root/ground fixtures and checks exact bone lengths, unit directions,
 * socket tracking, post-contact velocity recovery with ground friction, ground exposure, and max-length refusal.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { ANTENNA_ARTICLES, FEELER_ARTICLES_MAX, ULTIMATE_ARTICLES } from "../src/dimensions.js";
import { Chain, FEELER_STEP, type Tuning } from "../src/feeler-motion.js";
import { moveChain } from "../src/feeler-physics.js";
import { held } from "../src/util.js";

const TUNING: Tuning = { rates: [], offsets: [], omegaBase: 140, omegaTip: 80, damping: 0.18, gravity: 1.5, air: 3, friction: 1, carry: 0.5 };

describe.each([[4, 0.25], [7, 0.25], [ANTENNA_ARTICLES, 0.25], [ULTIMATE_ARTICLES, 0.25], [4, 3], [7, 3]])("a chain of %s articles reaching %s down", (n, down) => {
  test("keeps exact bone lengths, unit directions, ground clearance and consistent velocity recovery", () => {
    const lens = Array.from({ length: n }, (_, k) => 0.1 * 0.97 ** k), gaps = Array.from({ length: n }, (_, k) => 0.01 + 0.001 * k);
    const chain = new Chain(n, TUNING, []);
    chain.targets.forEach((t, k) => t.set(Math.sin(0.3 * k), -down - 0.02 * k, 1).normalize());
    chain.settle();
    const socket = new THREE.Vector3(0.3, 0.06, -0.2), ground = 0.01;
    let lowest = Infinity;
    for (let s = 1; s <= 40; s++) {
      socket.x += 0.004 * Math.sin(s);
      const frame = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.05 * s);
      const carry = new THREE.Quaternion().slerp(chain.frame.clone().invert().premultiply(frame), TUNING.carry);
      let prevEnd = socket.clone();
      const was = chain.dirs.map((d, k) => {
        prevEnd = prevEnd.clone().addScaledVector(d.clone().applyQuaternion(carry), held(lens[k], k, n));
        return prevEnd;
      });
      moveChain(chain, socket, frame, FEELER_STEP, k => held(lens[k], k, n), k => held(gaps[k], k, n), () => ground, () => ground, [], () => false, () => false);
      expect(chain.socket.toArray()).toStrictEqual(socket.toArray());
      let p = socket.clone();
      for (let k = 0; k < n; k++) {
        const d = held(chain.dirs[k], k, n);
        const base = p.clone();
        p.addScaledVector(d, held(lens[k], k, n));
        expect(p.distanceTo(base)).toBeCloseTo(held(lens[k], k, n), 13);
        expect(d.length()).toBeCloseTo(1, 13);
        const expected = p.clone().sub(held(was[k], k, n)).divideScalar(FEELER_STEP);
        if (held(chain.touching[k], k, n)) {
          const keep = Math.exp(-TUNING.friction * FEELER_STEP);
          expected.x *= keep; expected.z *= keep;
        }
        expect(held(chain.vels[k], k, n).distanceTo(expected)).toBeLessThan(1e-10);
        lowest = Math.min(lowest, p.y - ground - held(gaps[k], k, n));
      }
    }
    expect(lowest).toBeLessThan(0.001);
  });
});

test("a chain longer than any feeler is refused, as the step's scratch holds as many articles as the longest, an antenna's 40", () => {
  expect(FEELER_ARTICLES_MAX).toBe(Math.max(ANTENNA_ARTICLES, ULTIMATE_ARTICLES));
  const n = ANTENNA_ARTICLES + 1, chain = new Chain(n, TUNING, []);
  for (const t of chain.targets) t.set(0, 0, 1);
  chain.settle();
  expect(() => { moveChain(chain, new THREE.Vector3(), new THREE.Quaternion(), FEELER_STEP, () => 0.1, () => 0, () => -Infinity, () => -Infinity, [], () => false, () => false); })
    .toThrow("INDEX_OUT_OF_RANGE: index 40 of a list of 40");
});
