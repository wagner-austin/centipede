/**
 * The head bends round a rock's clearance ring before it reaches it, so the hard limit has nothing
 * left to set straight (board task 27d49884). Walked as the centipede walks it (src/centipede.ts
 * step): the turn rate over a step, a move at the speed the legs push, which is up to
 * PROPULSION_MOST times the speed asked for and varies stroke to stroke, then the hard limits. Over
 * generated rocks, speeds, strokes, steps and wishes, at every step the head stays out of every ring,
 * the hard limit never meets it, and its heading turns by no more than the turn limit allows.
 *
 * Red at 29d04ce (repo centipede), where only the player's soft avoidance bent the head and the hard
 * limit set it along a ring it ran into.
 */
import { beforeEach, describe, expect, test } from "vitest";
import { PROPULSION_MOST } from "../src/gait.js";
import type { Obstacle } from "../src/rocks.js";
import { CLEARANCE, OWN_STEP, Steering } from "../src/steering.js";
import type { TreeLayout } from "../src/tree-layout.js";
import { angleDiff } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { headingDrive } from "./drive-fixtures.js";
import { openTrees } from "./tree-fixtures.js";

// open floor, the real ground with no trees and so no walls, made afresh for each case
// (tests/tree-fixtures.ts says why)
let OPEN: TreeLayout;
beforeEach(() => { OPEN = openTrees(); });
const rock = (x: number, z: number, r: number): Obstacle => ({ kind: "rock", x, z, y: 0, r, env: new Float32Array(8) });
/** Steering's tightest turn and what it adds for a near-stationary head (src/steering.ts turnRate). */
const MIN_TURN_RADIUS = 0.75, CREEP_TURN = 0.15;

/** One walk's worst: how far past the turn limit a step turned, how far inside a ring the head came, the hard limit's meetings, and how often a turn one way followed one the other. */
interface Worst { readonly over: number; readonly inside: number; readonly contacts: number; readonly passed: boolean; readonly swings: number }

/**
 * Walk a head from the origin, heading `wish`, with the stick held that way at full, past the rocks:
 * each step the speed eased toward the stick's (Steering.updateBehaviour), the heading turned by the
 * turn rate over `dt`, a move along it at that speed times a stroke drawn from `stroke`, and the hard
 * limits. Stops once the head is 12 out from where it began, or after 20 own seconds.
 */
function walk(rocks: Obstacle[], wish: number, dt: number, dash: boolean, stroke: () => number, auto: boolean): Worst {
  const st = new Steering(rocks, OPEN, seededRandom(7));
  st.auto = auto; st.drive = headingDrive(wish, 1); st.dash = dash;
  const pos = { x: 0, y: 0, z: 0 };
  let h = wish, t = 0, over = 0, inside = 0, swings = 0, way = 0;
  for (let k = 0; k < Math.round(20 / dt) && Math.hypot(pos.x, pos.z) < 12; k++) {
    t += dt;
    const v0 = st.v, want = st.updateBehaviour(dt, t), was = h;
    h += st.turnRate(pos.x, pos.z, h, t, []) * dt;
    const v = want * stroke();
    pos.x += Math.sin(h) * v * dt; pos.z += Math.cos(h) * v * dt;
    h = st.constrain(pos, h, []);
    over = Math.max(over, Math.abs(angleDiff(h, was)) - (Math.max(v0, st.v) / MIN_TURN_RADIUS + CREEP_TURN) * dt);
    const step = angleDiff(h, was);
    if (step !== 0) { if (Math.sign(step) === -way) swings++; way = Math.sign(step); }
    for (const r of rocks) inside = Math.max(inside, r.r + CLEARANCE - Math.hypot(pos.x - r.x, pos.z - r.z));
  }
  return { over, inside, contacts: st.contacts, passed: Math.hypot(pos.x, pos.z) >= 12, swings };
}

describe("a head walked at a rock", () => {
  const rng = seededRandom(27_884);
  const cases = Array.from({ length: 160 }, (_, k) => {
    // a rock of radius 0.2 to 1.4 whose ring's edge lies 1.2 to 4 ahead, up to half its ring off the
    // heading either side, at a walk or a dash, a step of OWN_STEP or less
    const r = 0.2 + 1.2 * rng(), ahead = r + CLEARANCE + 1.2 + 2.8 * rng(), off = (rng() - 0.5) * (r + CLEARANCE);
    const wish = (rng() - 0.5) * 0.6, dt = OWN_STEP / (1 + Math.floor(rng() * 4)), dash = rng() < 0.5;
    const seed = Math.floor(rng() * 1e9);
    return { k, r, ahead, off, wish, dt, dash, seed };
  });

  test.each(cases)("$k: a rock of radius $r, $ahead ahead and $off off, wished at $wish, stepped $dt, dash $dash: driven, never into its ring", c => {
    const strokes = seededRandom(c.seed);
    const w = walk([rock(c.off, c.ahead, c.r)], c.wish, c.dt, c.dash, () => PROPULSION_MOST * (0.4 + 0.6 * strokes()), false);
    expect(w.passed).toBe(true);
    expect(w.contacts).toBe(0);
    expect(w.inside).toBeLessThanOrEqual(0);
    expect(w.over).toBeLessThanOrEqual(1e-12);
  });

  test.each(cases.slice(0, 40))("$k: a rock of radius $r, $ahead ahead and $off off, stepped $dt: the autopilot never into its ring either", c => {
    const strokes = seededRandom(c.seed);
    const w = walk([rock(c.off, c.ahead, c.r)], c.wish, c.dt, c.dash, () => PROPULSION_MOST * (0.4 + 0.6 * strokes()), true);
    expect(w.contacts).toBe(0);
    expect(w.inside).toBeLessThanOrEqual(0);
    expect(w.over).toBeLessThanOrEqual(1e-12);
  });
});

/**
 * The margin under which a ring forbids the head to turn nearer it, worked from the speeds it is
 * built of (src/steering.ts RING_SAFE): the legs' most push, 1.25 times the driven dash of 5.2, plus
 * the tightest turn of 0.75 * 1.25 swinging at the creep of 0.15, over a step of 1/60.
 */
const RING_SAFE = (1.25 * 5.2 + 0.75 * 1.25 * 0.15) / 60;
/** The circle a turn away at the limit draws, across: the tightest turn of 0.75 at the legs' most push of 1.25. */
const WIDEST_TURN = 0.75 * 1.25;

describe("a head whose line ahead runs into a ring either side", () => {
  // At the origin heading +z, at v 3 (limit 3 / 0.75 + 0.15), with two rings of radius 0.5 + CLEARANCE
  // ahead, their centres 0.2 either side of its line: its line ahead runs into both, so each demands
  // it turn away, one each way, and no turn heeds both. A ring whose centre is (a, D) off the head,
  // a under the ring, is turned from along a circle WIDEST_TURN across whose centre stands WIDEST_TURN
  // the other way: it misses the ring by hypot(WIDEST_TURN + a, D) - ring - WIDEST_TURN. At D 1.5 that
  // is under 0, so that ring demands the whole limit; at D chosen for a miss of 0.05, inside RING_SAFE,
  // the other demands the limit times 1 - 0.05 / RING_SAFE, less. The head heeds the one demanding more.
  const ring = 0.5 + CLEARANCE, a = 0.2, near = 1.5;
  const far = Math.sqrt((ring + WIDEST_TURN + 0.05) ** 2 - (WIDEST_TURN + a) ** 2);
  const limit = 3 / MIN_TURN_RADIUS + CREEP_TURN;

  test("the rings' geometry is as worked: the head outside both, its line into both, the near one's away circle into it and the far one's 0.05 clear", () => {
    for (const d of [near, far]) {
      expect(Math.hypot(a, d)).toBeGreaterThan(ring);
      expect(a - ring).toBeLessThan(0);
    }
    expect(Math.hypot(WIDEST_TURN + a, near) - ring - WIDEST_TURN).toBeLessThan(0);
    expect(Math.hypot(WIDEST_TURN + a, far) - ring - WIDEST_TURN).toBeCloseTo(0.05, 12);
    expect(0.05).toBeLessThan(RING_SAFE);
  });

  test.each([
    { name: "the nearer on its right", right: near, left: far, turn: -limit },
    { name: "the nearer on its left", right: far, left: near, turn: limit },
  ])("with $name, turns away from it at the whole limit, by player or autopilot", c => {
    for (const auto of [false, true]) {
      const st = new Steering([rock(a, c.right, 0.5), rock(-a, c.left, 0.5)], OPEN, seededRandom(3));
      st.auto = auto; st.drive = headingDrive(0, 1); st.v = 3;
      expect(st.turnRate(0, 0, 0, 0, [])).toBe(c.turn);
    }
  });
});

describe("a head driven between two rocks", () => {
  // two rocks either side of the line the stick drives along, the head between their rings g - off
  // from one and g + off from the other: going straight on misses both, so a way through exists, and
  // each ring bounds the turn, one each way. The rings stand 0.02 to 0.92 apart, so that passages
  // where both lie under RING_SAFE of the line ahead and ones where both lie past RING_SAFE + 0.05,
  // bounding nothing, are both met
  const rng = seededRandom(389_107);
  const cases = Array.from({ length: 120 }, (_, k) => {
    const r = 0.2 + 1.2 * rng(), g = 0.01 + 0.45 * rng(), off = (rng() - 0.5) * g, ahead = 1.5 + 3 * rng();
    const dt = OWN_STEP / (1 + Math.floor(rng() * 4)), dash = rng() < 0.5, seed = Math.floor(rng() * 1e9);
    return { k, r, g, off, ahead, dt, dash, seed };
  });

  test.each(cases)("$k: rocks of radius $r, $g either side of a line $off off the head's, $ahead ahead, stepped $dt, dash $dash: through them, never into either ring", c => {
    const strokes = seededRandom(c.seed), side = c.r + CLEARANCE + c.g;
    const w = walk([rock(c.off - side, c.ahead, c.r), rock(c.off + side, c.ahead, c.r)], 0, c.dt, c.dash, () => PROPULSION_MOST * (0.4 + 0.6 * strokes()), false);
    expect(w.passed).toBe(true);
    expect(w.contacts).toBe(0);
    expect(w.inside).toBeLessThanOrEqual(0);
    expect(w.over).toBeLessThanOrEqual(1e-12);
    // both rings under RING_SAFE of its line ahead: once both bound its turn, neither lets it turn
    // nearer, so it goes straight on. Before, the soft avoidance may have bent it off the nearer rock,
    // and back: a turn either way, one swing. Never from one ring's demand to turn away to the other's
    if (c.g + Math.abs(c.off) < RING_SAFE) expect(w.swings).toBeLessThanOrEqual(1);
  });

  test("the generated passages include ones where both rings bound the turn, and ones where neither does", () => {
    const narrow = cases.filter(c => c.g + Math.abs(c.off) < RING_SAFE).length;
    const wide = cases.filter(c => c.g - Math.abs(c.off) > RING_SAFE + 0.05).length;
    expect([narrow >= 20, wide >= 20]).toStrictEqual([true, true]);
  });
});
