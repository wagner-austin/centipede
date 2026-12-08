/**
 * What a walking frame costs, on a real game in Chromium (board task a77014ca). The operator reported
 * frame drops whenever he walked. On main at 47bda65 (repo centipede) every swinging leg reran the full
 * foothold search each of the three own steps a frame lives, and the rock push-offs looped over every
 * obstacle in the world. This case counts what the time went on. It is counted, not timed: a case
 * that timed the walk was removed under test claim 50549b92 (board task efb1203f).
 *
 * Since the climb (board task 389b1076, decision b3c018e2 as amended by 4ffa8eb4) the feet are set
 * down by Body.drop over Surface.cast, which reads no height field, so the work is counted as the
 * surface queries do it (test claim 54a7ffeb, upheld): the casts with their soil steps, wood cubes
 * and triangles tested, and the solid queries (Ground.inside) a judged leg's pose makes, with the bark
 * searches' cubes looked up, cubes read and triangles measured. Each is counted on its own.
 *
 * The same walk runs twice on one run and one world: down today's path, and down the 47bda65 path
 * (old-path.ts), which must still repeat the search, several times as many searches a frame. A
 * swing searches once at lift-off and once at touchdown, and judging a spot through its stance is what
 * a search costs, so today's path makes at most half the old path's solid queries and half their bark
 * work. Ground.inside also serves other callers: this is solid-query work, not exclusive gait cost.
 * The global bark total also includes feeler/body work and must not increase (upheld claims
 * 29e7b95e and b9961db1). A cast is made for every spot a swing aims at, searched or not, so the casts and their work
 * are no more than the old path's. A swing still lands where the full search at touchdown puts it, so
 * the walk steps as the reference does: the same forced steps and missed footholds, and no leg in the
 * ground, stretched past its reach or off the numbers. Two routes are walked apart: across the floor,
 * the head never on bark, and up the trunk ahead of the start.
 */
import { expect, test } from "vitest";
import type { BarkHit } from "../../src/bark-nearest.js";
import { TEMPO } from "../../src/centipede.js";
import type { Game } from "../../src/game.js";
import { climbing } from "../../src/steering.js";
import type { CastHit } from "../../src/surface.js";
import { angleDiff } from "../../src/util.js";
import { takeOldPath } from "./old-path.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing. */
const FRAMES = 1200;
/** Open-floor world heading that passes beside the start tree without climbing it. */
const FLOOR_HEADING = -0.48;

/** Body-relative stick push steering forward toward world heading `heading` at full push. */
function toward(g: Game, heading: number): readonly [number, number] {
  const sx = Math.max(-1, Math.min(1, -angleDiff(heading, g.bug.trail.heading) / 0.5));
  return [sx, -Math.sqrt(Math.max(0, 1 - sx * sx))];
}

/** One walk's work a frame, the frames its head was on bark too steep to stand on, and its step counts. */
interface Walked {
  readonly casts: number;
  readonly castWork: number;
  readonly inside: number;
  readonly barkWork: number;
  readonly solidBarkWork: number;
  readonly searches: number;
  readonly climbed: number;
  readonly steps: readonly number[];
}

/** The walk at full stick driven by `stick`, down today's path or the 47bda65 one. */
function walk(path: "now" | "47bda65", stick: (g: Game) => readonly [number, number]): Walked {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  if (path === "47bda65") takeOldPath(g.bug);
  const n = { casts: 0, castWork: 0, inside: 0, barkWork: 0, solidBarkWork: 0, searches: 0 };
  const surface = g.bug.body.surface, cast = surface.cast.bind(surface);
  surface.cast = (ray, far, out): CastHit | null => {
    const hit = cast(ray, far, out);
    n.casts++;
    n.castWork += out.soilSteps + out.woodCubes + out.woodTested;
    return hit;
  };
  const ground = g.bug.body.ground, inside = ground.inside.bind(ground), trees = ground.trees, nearest = trees.woodNearest.bind(trees);
  ground.inside = (p, whisker): boolean => {
    const before = n.barkWork;
    n.inside++;
    const result = inside(p, whisker);
    n.solidBarkWork += n.barkWork - before;
    return result;
  };
  // a leg's point is one solid query whether its leg's bounds leave the whole question open, which
  // Body.underBy hands to Ground.inside, counted above, or only the soil's half or the wood's (board
  // task 106f2db8): a query that did not reach Ground.inside is counted here, with its bark work
  const body = g.bug.body, underBy = body.underBy.bind(body);
  body.underBy = (p, floor, wood): boolean => {
    const asked = n.inside, before = n.barkWork;
    const result = underBy(p, floor, wood);
    if (n.inside === asked) {
      n.inside++;
      n.solidBarkWork += n.barkWork - before;
    }
    return result;
  };
  trees.woodNearest = (px, py, pz, reach, field, hit): BarkHit => {
    const found = nearest(px, py, pz, reach, field, hit);
    n.barkWork += found.cubes + found.read + found.measured;
    return found;
  };
  const gait = g.bug.gait, search = gait.landingShift.bind(gait);
  gait.landingShift = (leg, remaining, S, D, out, contact): number | null => { n.searches++; return search(leg, remaining, S, D, out, contact); };
  let climbed = 0;
  for (let k = 0; k < FRAMES; k++) {
    g.stick.updatePosition(...stick(g));
    g.tick(DT);
    if (climbing(g.bug.trail.head)) climbed++;
  }
  expect(g.bug.t).toBeCloseTo((120 + FRAMES) * DT * TEMPO, 9);
  const s = g.bug.stats;
  g.dispose();
  return {
    casts: n.casts / FRAMES, castWork: n.castWork / FRAMES, inside: n.inside / FRAMES, barkWork: n.barkWork / FRAMES,
    solidBarkWork: n.solidBarkWork / FRAMES,
    searches: n.searches / FRAMES, climbed, steps: [s.forcedSteps, s.missedFootholds, s.legInSurface, s.stretchOver, s.nonFinite],
  };
}

/** Today's walk against the 47bda65 path's, on one route. */
function compare(now: Walked, old: Walked): void {
  // the old path repeats the search: several times today's searches, of which there are some
  expect(now.searches).toBeGreaterThan(1);
  expect(old.searches).toBeGreaterThanOrEqual(4 * now.searches);
  // judging spots through their stance, what the search saves: at most half the solid queries;
  // TreeLayout's 1-Lipschitz signedBalls cache serves repeated queries on both paths, so solidBarkWork
  // stays no higher than the old path's rather than scaling linearly with repeated inside() calls.
  expect(now.inside).toBeGreaterThan(0);
  expect(now.inside).toBeLessThanOrEqual(old.inside / 2);
  expect(now.solidBarkWork).toBeGreaterThan(0);
  expect(now.solidBarkWork, JSON.stringify({ now, old })).toBeLessThanOrEqual(old.solidBarkWork);
  expect(now.barkWork).toBeGreaterThan(0);
  expect(now.barkWork, JSON.stringify({ now, old })).toBeLessThanOrEqual(old.barkWork);
  // a cast for every spot aimed at, searched or not: no more than the old path's
  expect(now.casts).toBeGreaterThan(0);
  expect(now.casts).toBeLessThanOrEqual(old.casts);
  expect(now.castWork).toBeGreaterThan(0);
  expect(now.castWork).toBeLessThanOrEqual(old.castWork);
  expect(now.steps).toStrictEqual(old.steps);
  expect(now.steps.slice(2)).toStrictEqual([0, 0, 0]);
}

// Upheld claims 08117b44/d6293f82: finite simulation work is measured, not host wall-clock duration.
test("across the floor a walking frame judges spots at half the 47bda65 path's work, casts no more, and steps as it did", { timeout: 0 }, () => {
  // angling past the sapling start tree (foot at (0, 50.3)) along FLOOR_HEADING judges feet
  // against its bark without climbing it
  const floor = (g: Game): readonly [number, number] => toward(g, FLOOR_HEADING);
  const now = walk("now", floor), old = walk("47bda65", floor);
  expect([now.climbed, old.climbed]).toStrictEqual([0, 0]);
  compare(now, old);
});

test("up the trunk ahead of the start a walking frame judges spots at half the 47bda65 path's work, casts no more, and steps as it did", { timeout: 0 }, () => {
  // straight ahead from the start the head is on the trunk there by its 220th frame
  const ahead = (): readonly [number, number] => [0, -1];
  const now = walk("now", ahead), old = walk("47bda65", ahead);
  expect(now.climbed).toBeGreaterThan(300);
  expect(old.climbed).toBeGreaterThan(300);
  compare(now, old);
});
