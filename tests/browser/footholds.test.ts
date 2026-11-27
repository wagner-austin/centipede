/**
 * Where the feet are put down, on real games' centipedes in Chromium: a new centipede stands with every
 * foot within the reach a step lands at, so its first frame forces no step; beside a boulder whose edge
 * would put a foot in under its hip the foot lands a little along the body instead, and when no spot
 * along it is far enough out, at the farthest out of them; and walks begun at different moments never
 * leave a leg in the ground.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { segS } from "../../src/dimensions.js";
import { duty, stride, type Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import type { Obstacle } from "../../src/rocks.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Run for this many of the centipede's own seconds, TEMPO of which pass in each second of the wall clock. */
const live = (g: Game, own: number): void => { for (let k = 0; k < Math.round(own / TEMPO / DT); k++) g.tick(DT); };
// the rules the gait states: a step lands within 0.96 of its reach, and no nearer in than 0.3 where the
// ground allows; a planted foot past 0.995 is forced to step; a foot keeps 0.035 off a boulder's footprint
const LAND = 0.96, CRAMP = 0.3, STRAIN = 0.995, BERTH = 0.035;
// where a cramped landing is tried instead, in strides along the body: ahead first, then behind
const SHIFTS = [0, -0.25, 0.25, -0.5, 0.5];

function legAt(g: Game, i: number, side: number): Leg {
  const leg = g.bug.gait.legs.find(l => l.i === i && l.side === side);
  if (leg === undefined) throw new Error(`no leg ${i}/${side}`);
  return leg;
}

/** A boulder of radius r centred `edge + r + BERTH` out from the hip toward `toward`, so its kept-off edge is `edge` from the hip. */
function boulderBeside(g: Game, leg: Leg, toward: THREE.Vector3, edge: number, r: number): Obstacle {
  const dx = toward.x - leg.hip.x, dz = toward.z - leg.hip.z, d = Math.hypot(dx, dz), out = edge + BERTH + r;
  const x = leg.hip.x + (dx / d) * out, z = leg.hip.z + (dz / d) * out;
  const rock: Obstacle = { kind: "rock", x, z, y: g.world.ground.surface(x, z), r, env: new Float32Array(8) };
  g.world.rocks.push(rock);
  return rock;
}

/** Each spot tried, worked here from the neutral foothold and the boulder: pushed straight out to its kept-off edge. */
function triedSpots(g: Game, leg: Leg, rock: Obstacle): THREE.Vector3[] {
  const S = stride(0), D = duty(0), s = segS(leg.i) - S * D * (0.5 + 0.14);
  return SHIFTS.map(shift => {
    const p = g.bug.gait.neutralFoot(leg.i, leg.side, s + shift * S, new THREE.Vector3());
    const dx = p.x - rock.x, dz = p.z - rock.z, d = Math.hypot(dx, dz), min = rock.r + BERTH;
    if (d < min) p.set(rock.x + (dx / d) * min, p.y, rock.z + (dz / d) * min);
    return p;
  });
}

describe("a new centipede", () => {
  test("stands with every foot within the reach a step lands at, so its first frame forces no step", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    for (const leg of g.bug.gait.legs) expect(g.bug.gait.reach(leg, leg.foot)).toBeLessThanOrEqual(LAND + 1e-9);
    g.tick(DT);
    expect(g.bug.stats.forcedSteps).toBe(0);
    for (const leg of g.bug.gait.legs) expect(g.bug.gait.reach(leg, leg.foot)).toBeLessThan(STRAIN);
  });
});

describe("beside a boulder", () => {
  test("whose edge would put a foot in under its hip, the foot lands at the first spot along the body far enough out", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), S = stride(0), D = duty(0);
    const open = g.bug.gait.landingSpot(leg, 0, S, D, new THREE.Vector3());
    expect(g.bug.gait.reach(leg, open)).toBeGreaterThanOrEqual(CRAMP);
    const rock = boulderBeside(g, leg, open, 0.1, 1);
    const tried = triedSpots(g, leg, rock), shares = tried.map(p => g.bug.gait.reach(leg, p));
    // its own spot is pushed in under the hip, and some spot along the body clears the floor
    expect(shares[0]).toBeLessThan(CRAMP);
    const first = shares.findIndex(sh => sh >= CRAMP);
    expect(first).toBeGreaterThan(0);
    const got = g.bug.gait.landingSpot(leg, 0, S, D, new THREE.Vector3());
    const want = tried[first];
    if (want === undefined) throw new Error("no spot clears the floor");
    expect(got.x).toBeCloseTo(want.x, 9);
    expect(got.z).toBeCloseTo(want.z, 9);
    expect(got.y).toBeCloseTo(g.world.ground.surface(got.x, got.z) + 0.004, 9);
    expect(Math.hypot(got.x - rock.x, got.z - rock.z)).toBeGreaterThanOrEqual(rock.r + BERTH - 1e-9);
    expect(g.bug.gait.reach(leg, got)).toBeLessThanOrEqual(LAND + 1e-9);
  });

  test("so wide no spot along the body is far enough out, the foot lands at the farthest out of them", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), S = stride(0), D = duty(0);
    const open = g.bug.gait.landingSpot(leg, 0, S, D, new THREE.Vector3());
    const rock = boulderBeside(g, leg, open, 0.05, 6);
    const tried = triedSpots(g, leg, rock), shares = tried.map(p => g.bug.gait.reach(leg, p));
    for (const sh of shares) expect(sh).toBeLessThan(CRAMP);
    const far = shares.indexOf(Math.max(...shares));
    // the farthest is not the first or the last tried, so neither stands in for it
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(SHIFTS.length - 1);
    const got = g.bug.gait.landingSpot(leg, 0, S, D, new THREE.Vector3()), want = tried[far];
    if (want === undefined) throw new Error("no farthest spot");
    expect(got.x).toBeCloseTo(want.x, 9);
    expect(got.z).toBeCloseTo(want.z, 9);
  });
});

describe("the autopilot", () => {
  // begun at different moments the walk takes different paths past different rocks; the first of these,
  // the default, set a foot down in under its hip beside a hugged boulder 133 of its seconds in, its
  // knee forced 0.16 into the stone beyond, before landings kept clear of the hip
  test.each([0, -2.9])("begun %f s later walks four minutes of its own with no leg in the ground", idle => {
    const g = makeGame();
    g.idle = idle;
    live(g, 240);
    const s = g.bug.stats;
    expect(g.bug.steer.auto).toBe(true);
    expect(s.legInSurface).toBe(0);
    expect(s.stretchOver).toBe(0);
    expect(s.nonFinite).toBe(0);
    expect(s.minFootRock).toBeGreaterThan(0);
  });
});
