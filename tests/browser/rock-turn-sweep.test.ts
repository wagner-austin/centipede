/**
 * Sixteen-direction rock-deflection sweep at full and 0.4 stick strength (board task d0267424, A2):
 * drives a real Game from ORIGIN_START along 16 evenly spaced stick directions at strength 1.0 and
 * 0.4 for 12 own seconds each (matching the travel distance of 12 s at TEMPO=1 on 917fdeb where
 * 14/16 full-stick runs exceeded 40 rad/s and 6/16 0.4-strength runs exceeded 14 rad/s). On every
 * floor frame the head's yaw rate stays within Steering's turn limit plus a small terrain-slope
 * parallel-transport allowance, and the head never enters any rock's footprint.
 */
import { expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { ORIGIN_START } from "../../src/start.js";
import { CLEARANCE, climbing } from "../../src/steering.js";
import { angleDiff } from "../../src/util.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;
const DIRECTIONS = 16;
/** 12 own seconds per direction (45+ units at full stick), enough to meet multiple rocks on every bearing. */
const OWN_SECONDS = 12;
const FRAMES = Math.round(OWN_SECONDS / TEMPO / DT);
/** Steering's turn limit (v / MIN_TURN_RADIUS + CREEP_TURN) plus 0.5 rad/s wall-clock terrain-slope margin. */
const MIN_TURN_RADIUS = 0.75;
const CREEP_TURN = 0.15;
const SLOPE_MARGIN = 0.5;

test("across 16 stick directions at full and 0.4 strength, rock deflections stay within the turn limit and out of rock footprints", () => {
  const g = makeGame();
  let worstExcess = 0;
  let worstInfo = "";
  let footprintHits = 0;
  let closePasses = 0;

  for (const strength of [1.0, 0.4] as const) {
    for (let i = 0; i < DIRECTIONS; i++) {
      g.resetToSpawn(ORIGIN_START);
      const ang = (i / DIRECTIONS) * Math.PI * 2;

      for (let k = 0; k < FRAMES; k++) {
        const diff = angleDiff(ang, g.bug.trail.heading);
        const ux = Math.max(-1, Math.min(1, -diff / 0.5));
        const uy = -Math.sqrt(Math.max(0, 1 - ux * ux));
        g.stick.updatePosition(ux * strength, uy * strength);
        const was = g.bug.trail.heading;
        const v0 = g.bug.steer.v;
        g.tick(DT);
        const h = g.bug.trail.head;
        if (climbing(h)) break;

        const rate = Math.abs(angleDiff(g.bug.trail.heading, was)) / DT;
        const bound = TEMPO * (Math.max(v0, g.bug.steer.v) / MIN_TURN_RADIUS + CREEP_TURN) + SLOPE_MARGIN;
        if (rate - bound > worstExcess) {
          worstExcess = rate - bound;
          worstInfo = `strength=${String(strength)} dir=${String(i)} frame=${String(k)}: rate=${rate.toFixed(2)} rad/s > bound=${bound.toFixed(2)} rad/s`;
        }

        for (const r of g.world.rocks) {
          const gap = Math.hypot(h.x - r.x, h.z - r.z) - r.r;
          if (gap < 0) footprintHits++;
          if (gap < CLEARANCE + 0.5) closePasses++;
        }
      }
    }
  }

  expect(closePasses).toBeGreaterThan(20);
  expect(footprintHits).toBe(0);
  expect(worstExcess, worstInfo).toBe(0);
});
