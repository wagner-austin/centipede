/**
 * Where the feet are put down, on real games' centipedes in Chromium: a new centipede stands with every
 * foot within the reach a step lands at, so its first frame forces no step, and a body with nowhere to
 * stand is refused; beside a tall boulder whose edge would put a foot in under its hip, where the leg
 * drawn on it goes into the boulder, the foot lands at the first spot along the body where the drawn
 * leg is clear; with no such spot the foot is not set down but swings again, held up, until the way is
 * clear; and walks begun at 25 different moments never leave a leg in the ground or stretched past its
 * reach, and force no more early steps than the two-minute walk allows.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { Body } from "../../src/body.js";
import { TEMPO } from "../../src/centipede.js";
import { LEG, legScale, segS } from "../../src/dimensions.js";
import { Gait, duty, stride, type Leg } from "../../src/gait.js";
import type { Game } from "../../src/game.js";
import { buildModel } from "../../src/model.js";
import { rockTopAt, type Obstacle } from "../../src/rocks.js";
import { writeLegs } from "../../src/skeleton.js";
import { ORIGIN_START } from "../../src/start.js";
import { newStats } from "../../src/stats.js";
import { BERTH, boulderBeside } from "./boulders.js";
import { legAt, makeGame } from "./page.js";

const DT = 1 / 60;
/** Run for this many of the centipede's own seconds, TEMPO of which pass in each second of the wall clock. */
const live = (g: Game, own: number): void => { for (let k = 0; k < Math.round(own / TEMPO / DT); k++) g.tick(DT); };
// the rules the gait states: a step lands within 0.96 of its reach, a planted foot past 0.995 is forced
// to step, a foothold folds its leg no tighter than a tenth of the way from fully folded to straight,
// and a foot finding no foothold swings again over half a swing
const LAND = 0.96, STRAIN = 0.995, FOLD = 0.1, RESWING = 0.5;
// where a foot is set down instead of its own spot, in strides along the body: ahead first, then behind
const SHIFTS = [0, -0.25, 0.25, -0.5, 0.5];
const _v = new THREE.Vector3();

/** Which step the leg is in, read afresh (an update called meanwhile may have changed it). */
const stepOf = (leg: Leg): Leg["step"]["kind"] => leg.step.kind;

/** Each spot tried, worked here from the neutral foothold: pushed straight out to the boulder's kept-off edge and stood on the ground. */
function triedSpots(g: Game, leg: Leg, rock: Obstacle): THREE.Vector3[] {
  const S = stride(0), D = duty(0), s = segS(leg.i) - S * D * (0.5 + 0.14);
  return SHIFTS.map(shift => {
    const p = g.bug.gait.neutralFoot(leg.i, leg.side, s + shift * S, new THREE.Vector3());
    const dx = p.x - rock.x, dz = p.z - rock.z, d = Math.hypot(dx, dz), min = rock.r + BERTH;
    if (d < min) p.set(rock.x + (dx / d) * min, 0, rock.z + (dz / d) * min);
    p.y = g.world.ground.surface(p.x, p.z) + 0.004;
    return p;
  });
}

/**
 * Whether a foot at `foot` is no foothold for the leg as the real writeLegs draws it there: past the
 * strain reach, folded within a tenth of the way from fully folded (femur minus tibia) to straight, or
 * with femur or tibia in the ground or a boulder anywhere measure.ts samples it (a third, two thirds
 * and the whole way along each), judged here against the surface and each boulder's top. The foot is
 * put back afterwards.
 */
function unfit(g: Game, leg: Leg, foot: THREE.Vector3): boolean {
  const was = leg.foot.clone();
  leg.foot.copy(foot);
  writeLegs(buildModel(new THREE.Scene()), g.bug.body, g.bug.gait.legs, newStats());
  leg.foot.copy(was);
  const ls = legScale(leg.i), a = LEG.femur * ls, b = LEG.tibia * ls;
  const fold = (leg.hip.distanceTo(leg.ankle) - Math.abs(a - b)) / (a + b - Math.abs(a - b));
  const under = (p: THREE.Vector3): boolean => p.y < g.world.ground.surface(p.x, p.z) - 0.005
    || g.world.rocks.some(r => p.y < rockTopAt(r, p.x, p.z));
  return g.bug.gait.reach(leg, foot) > STRAIN || fold < FOLD
    || [0.35, 0.7, 1].some(f => under(_v.lerpVectors(leg.hip, leg.knee, f)) || under(_v.lerpVectors(leg.knee, leg.ankle, f)));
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

  test("is refused where the body lies inside a boulder too wide for any foot to reach past", () => {
    const g = makeGame();
    const rock: Obstacle = { kind: "rock", x: 0, z: -2, y: 0, r: 20, env: new Float32Array(8).fill(1) };
    expect(() => new Gait(new Body(g.world.ground, [rock], ORIGIN_START))).toThrow(/^NO_FOOTHOLD_AT_START: leg 0 on side -1 /);
  });
});

describe("beside a tall boulder", () => {
  test("whose edge would put a foot in under its hip, the foot lands at the first spot along the body where the leg drawn on it is clear", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), S = stride(0), D = duty(0), open = new THREE.Vector3();
    expect(g.bug.gait.landingSpot(leg, 0, S, D, open)).toBe(true);
    expect(unfit(g, leg, open)).toBe(false);
    const rock = boulderBeside(g, leg, open, 0.15, 1, 0.3);
    const tried = triedSpots(g, leg, rock), clear = tried.map(p => !unfit(g, leg, p));
    // its own spot, pushed in under the hip, is no foothold for the drawn leg; a spot along the body is
    expect(clear[0]).toBe(false);
    const first = clear.indexOf(true), want = tried[first];
    expect(first).toBeGreaterThan(0);
    if (want === undefined) throw new Error("no clear spot");
    const got = new THREE.Vector3();
    expect(g.bug.gait.landingSpot(leg, 0, S, D, got)).toBe(true);
    expect(got.x).toBeCloseTo(want.x, 9);
    expect(got.z).toBeCloseTo(want.z, 9);
    expect(got.y).toBeCloseTo(g.world.ground.surface(got.x, got.z) + 0.004, 9);
    expect(unfit(g, leg, got)).toBe(false);
    expect(Math.hypot(got.x - rock.x, got.z - rock.z)).toBeGreaterThanOrEqual(rock.r + BERTH - 1e-9);
  });

  test("so wide no spot along the body is clear, the foot is not set down but swings again, held up, until the way is clear", () => {
    const g = makeGame();
    g.bug.update(1e-6);
    const leg = legAt(g, 8, 1), S = stride(0), D = duty(0), open = new THREE.Vector3();
    g.bug.gait.landingSpot(leg, 0, S, D, open);
    // its kept-off edge at the hip itself (claim 621e3292, upheld): 0.02 out, a turned knee clears the own spot
    const rock = boulderBeside(g, leg, open, 0, 6, 1.2);
    for (const p of triedSpots(g, leg, rock)) expect(unfit(g, leg, p)).toBe(true);
    // with none clear the spot given is its own, for the raised foot to keep heading toward
    const own = new THREE.Vector3();
    expect(g.bug.gait.landingSpot(leg, 0, S, D, own)).toBe(false);
    const ownTried = triedSpots(g, leg, rock)[0];
    if (ownTried === undefined) throw new Error("no own spot");
    expect(own.x).toBeCloseTo(ownTried.x, 9);
    expect(own.z).toBeCloseTo(ownTried.z, 9);
    // a swing that has just ended there
    leg.lift.copy(leg.foot);
    leg.step = { kind: "swinging", start: leg.p - 0.2, end: leg.p };
    const stats = newStats();
    g.bug.gait.update(DT, 0, 0, 0, 0, S, D, stats);
    const again = leg.step;
    if (again.kind !== "swinging") throw new Error(`the foot came down: ${again.kind}`);
    expect(stats.missedFootholds).toBe(1);
    expect(again.start).toBe(leg.p);
    expect(again.end - leg.p).toBeCloseTo(RESWING * (1 - D), 12);
    // the boulder gone, the next swing to end sets the foot down where the drawn leg is clear
    g.world.rocks.splice(g.world.rocks.indexOf(rock), 1);
    g.bug.body.findNearRocks();
    for (let k = 0; k < 60 && stepOf(leg) !== "planted"; k++) g.bug.gait.update(DT, 0, 0, 0, 0, S, D, stats);
    expect(stepOf(leg)).toBe("planted");
    expect(stats.missedFootholds).toBe(1);
    expect(unfit(g, leg, leg.foot)).toBe(false);
  });
});

// The autopilot begun a quarter second apart over its first six seconds, and 2.9 s late. On these walks
// the gait of d343145 put a leg in the ground (begun 4.25 s late), stretched one past its reach (5.25 s
// late), and forced 7 to 9 early steps on five more (0, 0.5, 2.25, 2.75 and 4.75 s late).
const STARTS = [-2.9, ...Array.from({ length: 24 }, (_, n) => -0.25 * n)];

describe("the autopilot", () => {
  // begun at different moments the walk takes different paths past different rocks; the first of these,
  // the default, set a foot down in under its hip beside a hugged boulder 133 of its seconds in, its
  // knee forced 0.16 into the stone beyond, before landings were judged by the leg drawn on them
  // Upheld claim f60d0a6a: judge all 4800 updates per start, independently of host elapsed time.
  test.each(STARTS)("begun %f s later walks four minutes of its own with no leg in the ground and few forced steps", { timeout: 0 }, idle => {
    const g = makeGame();
    g.idle = idle;
    live(g, 240);
    const s = g.bug.stats;
    expect(g.bug.steer.auto).toBe(true);
    expect(s.legInSurface).toBe(0);
    expect(s.stretchOver).toBe(0);
    expect(s.nonFinite).toBe(0);
    expect(s.minFootRock).toBeGreaterThan(0);
    // a forced early step is a rare rescue, as the two-minute walk of scenarios.test.ts holds it: at
    // most 2 in 120 of its seconds, so 4 in these 240
    expect(s.forcedSteps).toBeLessThanOrEqual(4);
  });
});
