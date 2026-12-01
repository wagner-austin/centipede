/**
 * How often a swing runs the full foothold search, on real walks in Chromium (board task a77014ca).
 * The search judges each candidate spot through the whole stance it would carry, so it is the costly
 * part of a step; on main at 47bda65 (repo centipede) every swinging leg reran it on each of the three
 * own steps a frame lives. Now a swing searches on its first step, aiming the rest of its arc at the
 * spot of the shift that search chose, and once more at touchdown, which decides where it lands. A
 * swing whose first search found no foothold searches again each step until one does.
 *
 * Every call of Gait.landingShift is recorded against the swing it serves, the leg's step at the call,
 * with its answer and whether it ran at touchdown, the leg's phase at or past the swing's end. Each
 * swing that ended by touching down (planted, or swinging again from a missed foothold) must have made
 * exactly one touchdown search, its last; if its first search found a foothold, it made just that one
 * and the touchdown's; and once it found a foothold, the only search after it is the touchdown's, none
 * when the touchdown's was the one that found it (test claim b00bfac5, upheld: beside the trees
 * branch's start tree a swing finds its first foothold only at touchdown and plants on it).
 *
 * Two walks are held to that: the game's own, at full stick from its start, whose swings nearly all
 * find a foothold first; and a climb into the ell's inside crease (climb-crease.test.ts), where the
 * face across a climbing leg's stance leaves first searches with none, and a swing finds one only by
 * searching again before its touchdown (test claim dc0c749e, upheld on board task 27d49884: at the
 * nearest exposed bark the game's walk no longer meets the start tree's bark that missed there).
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { OrbitCam } from "../../src/camera.js";
import { Centipede } from "../../src/centipede.js";
import type { Gait, Leg } from "../../src/gait.js";
import { ANTENNA_REACH, FEELER_RATE, Feelers } from "../../src/feeler-motion.js";
import { Ground } from "../../src/ground.js";
import { cameraWish } from "../../src/input.js";
import { buildModel } from "../../src/model.js";
import { TreeLayout } from "../../src/tree-layout.js";
import { standTree } from "../../src/tree-shape.js";
import { SCALE, ell, tree } from "../tree-fixtures.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
/** Frames walked at full stick, after two seconds standing, as frame-cost.test.ts walks them. */
const FRAMES = 1200;

/** One call of the foothold search for a swing. */
interface Search {
  /** Whether it found a foothold. */
  readonly found: boolean;
  /** Whether it ran at touchdown, the leg's phase at or past the swing's end. */
  readonly touchdown: boolean;
}

/** How a walk's touched-down swings searched. */
interface Tally {
  /** Swings whose first search found a foothold. */
  readonly firstFound: number;
  /** Swings whose first search found none. */
  readonly firstMissed: number;
  /** Of those, the swings that found one by searching again before their touchdown. */
  readonly retried: number;
}

/**
 * Records every foothold search of gait's swings while `walk` runs, calling back after each tick to
 * see which swings ended and how, then holds each swing that touched down to the searches it made.
 */
function searched(gait: Gait, walk: (ticked: () => void) => void): Tally {
  const search = gait.landingShift.bind(gait);
  // each swing's searches, in order: whether each found a foothold, and whether it ran at touchdown
  const found = new Map<Leg["step"], Search[]>();
  gait.landingShift = (leg: Leg, remaining, S, D, out, contact): number | null => {
    const step = leg.step, shift = search(leg, remaining, S, D, out, contact), was = found.get(step) ?? [];
    found.set(step, [...was, { found: shift !== null, touchdown: step.kind === "swinging" && leg.p >= step.end }]);
    return shift;
  };
  // how each swing ended: touched down, or held up off the ground on a raised front
  const ended = new Map<Leg["step"], "touchdown" | "aerial">();
  const last = new Map(gait.legs.map(l => [l, l.step]));
  walk(() => {
    for (const leg of gait.legs) {
      const was = last.get(leg);
      if (was !== undefined && was.kind === "swinging" && was !== leg.step) ended.set(was, leg.step.kind === "aerial" ? "aerial" : "touchdown");
      last.set(leg, leg.step);
    }
  });
  let firstFound = 0, firstMissed = 0, retried = 0;
  for (const [swing, how] of ended) {
    if (how !== "touchdown") continue;
    const tries = found.get(swing) ?? [];
    // one touchdown search, and it is the last
    expect(tries.map(t => t.touchdown)).toStrictEqual([...tries.slice(1).map(() => false), true]);
    const first = tries.findIndex(t => t.found);
    if (tries[0]?.found === true) {
      firstFound++;
      expect(tries).toHaveLength(2);
    } else {
      firstMissed++;
      if (first > 0 && tries[first]?.touchdown === false) retried++;
    }
    // once a foothold is found, the one search left is the touchdown's, or none if that one found it
    if (first >= 0) expect(tries.length - first).toBe(tries[first]?.touchdown === true ? 1 : 2);
  }
  return { firstFound, firstMissed, retried };
}

test("a swing searches once at lift-off and once at touchdown, and only until a foothold is found before that", () => {
  const g = makeGame();
  for (let k = 0; k < 120; k++) g.tick(DT);
  const walked = searched(g.bug.gait, ticked => {
    g.stick.updatePosition(0, -1);
    for (let k = 0; k < FRAMES; k++) { g.tick(DT); ticked(); }
  });
  // the game's walk made many swings, most finding a foothold first
  expect(walked.firstFound).toBeGreaterThan(500);

  // the ell's crease, driven as climb-crease.test.ts drives it: four ticks a drawn frame, the stick
  // held up under an orbit camera following the body, from the open soil 62 out along x and 61 along
  // z from the corner, facing it
  const ground = new Ground(new TreeLayout([tree(standTree(ell(), SCALE, 0))]));
  const bug = new Centipede(buildModel(new THREE.Scene()), ground, [], { x: 90, z: 50, heading: -3 * Math.PI / 4 }, new Feelers(FEELER_RATE, ANTENNA_REACH));
  const cam = new OrbitCam(new THREE.PerspectiveCamera(50, 1), document.createElement("div"), () => undefined, ground);
  cam.az = Math.PI / 4; cam.el = 0.5; cam.dist = 12;
  const c = new THREE.Vector3(), u = new THREE.Vector3();
  cam.update(0, bug.centre(c), bug.groundUp(u));
  bug.steer.auto = false;
  const crease = searched(bug.gait, ticked => {
    for (let k = 0; k < 175; k++) {
      for (let i = 0; i < 4; i++) {
        bug.steer.drive = cameraWish({ x: 0, y: -1, mag: 1 }, cam);
        bug.update(DT);
        ticked();
      }
      cam.update(4 * DT, bug.centre(c), bug.groundUp(u));
    }
  });
  console.log(`SEARCHES walk ${JSON.stringify(walked)} crease ${JSON.stringify(crease)}`);
  // the crease's swings meet faces their first search finds no foothold on, and some find one by
  // searching again before their touchdown
  expect(crease.firstFound).toBeGreaterThan(0);
  expect(crease.firstMissed).toBeGreaterThan(0);
  expect(crease.retried).toBeGreaterThan(0);
});
