/**
 * The feelers' clock and state, on real games: they are stepped a FEELER_STEP of the game's clock at
 * a time, in the centipede's own sub-step that ends it, so how the frames fall never changes them; a
 * frame drawn without time passing moves
 * nothing; the world wrapping round carries them with the head and leaves their pose relative to it
 * as it was; and every fresh game stands them the same way.
 */
import { AntennalSensing } from "../../src/antenna-sensing.js";
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { SEGMENTS } from "../../src/dimensions.js";
import { ANTENNA_REACH, FEELER_RATE, FEELER_STEP, Feelers, type FeelerFrame } from "../../src/feeler-motion.js";
import { settleFeelers, stepFeelers } from "../../src/feelers.js";
import type { Game } from "../../src/game.js";
import { WORLD_SIZE } from "../../src/terrain.js";
import { poseMatrix } from "../../src/trail.js";
import type { SurfaceHit } from "../../src/surface.js";
import type { Stone } from "../../src/stones.js";
import { held } from "../../src/util.js";
import { makeGame, sceneObject } from "./page.js";

/** The walk the rate suite measures: two fifths of the stick, 22.5 degrees right of up the screen. */
const WALK = [0.4 * Math.sin(3 * Math.PI / 8), -0.4 * Math.cos(3 * Math.PI / 8)] as const;

/**
 * Lower bound on plan distance to any nonzero spline contribution, from raw body coefficients.
 * A quadratic B-spline coefficient contributes within 1.5 cells of its centre on each axis.
 * Taking every positive coefficient's enclosing square is conservative, including at cell edges.
 */
function supportDistance(stone: Stone, x: number, z: number): number {
  let near = Infinity;
  for (let j = 0; j < stone.nB; j++) for (let i = 0; i < stone.nB; i++) {
    if (held(stone.body[j * stone.nB + i], j * stone.nB + i, stone.body.length) <= 0) continue;
    const cx = stone.box + (i + 0.5) * 0.03, cz = stone.boz + (j + 0.5) * 0.03;
    near = Math.min(near, Math.hypot(Math.max(0, Math.abs(x - cx) - 0.045), Math.max(0, Math.abs(z - cz) - 0.045)));
  }
  return near;
}

/** Every feeler instance matrix and touch point the game last drew. */
function drawnFeelers(g: Game): number[] {
  const antennae = sceneObject(g, "antennae", THREE.InstancedMesh), ultimate = sceneObject(g, "ultimate", THREE.InstancedMesh);
  return [...antennae.instanceMatrix.array, ...ultimate.instanceMatrix.array, ...g.bug.antennaPoints.flatMap(p => p.toArray())];
}

/** Walk a game for `frames` frames of `dt` wall seconds. */
function walk(g: Game, frames: number, dt: number): void {
  for (let f = 0; f < frames; f++) { g.stick.updatePosition(...WALK); g.tick(dt); }
}

describe("the feelers' clock", () => {
  test("two of its own seconds lived by a game's centipede in frames of a sixtieth and of a thirtieth, in the same sub-steps, leave the feelers drawn the same", () => {
    // a sixtieth of the wall clock is a twentieth of the centipede's own, three sub-steps of a sixtieth;
    // a thirtieth is a tenth of its own, six of them: the same sub-steps either way. The centipedes are
    // stepped as tempo.test.ts steps them, on the autopilot, over the same two of their own seconds.
    const short = makeGame(), long = makeGame();
    for (const g of [short, long]) g.bug.steer.auto = true;
    for (let k = 0; k < 40; k++) short.bug.update(1 / 60);
    for (let k = 0; k < 20; k++) long.bug.update(1 / 30);
    expect(short.bug.t).toBeCloseTo(2, 9);
    expect(long.bug.t).toBeCloseTo(2, 9);
    const a = drawnFeelers(short), b = drawnFeelers(long);
    a.forEach((v, k) => { expect(v).toBeCloseTo(held(b[k], k, b.length), 6); });
  });

  test("frames of a ninetieth, of a hundred-and-eightieth and uneven ones, every one ending where the centipede's own sub-steps do, leave its feelers as frames of a sixtieth do", () => {
    // the centipede lives a frame in its own sub-steps of at most a sixtieth (a 180th of the wall
    // clock); frames of a 90th are two of them, of a 180th one, of a 30th six, so in all of these the
    // body lives the same sub-steps and stands the same, and the feelers, which take a step of exactly
    // FEELER_STEP whenever a 60th of the game's clock has passed, take the same steps from the same
    // head, however the frames fall. Four seconds on the autopilot, as tempo.test.ts steps it.
    const run = (frames: readonly number[]): number[] => {
      const g = makeGame();
      g.bug.steer.auto = true;
      for (const dt of frames) g.bug.update(dt);
      expect(g.bug.t).toBeCloseTo(12, 9);
      return drawnFeelers(g);
    };
    const even = (dt: number): number[] => Array.from({ length: Math.round(4 / dt) }, () => dt);
    // a 60th, a 90th, a 180th, a 30th, a 180th, a 30th and a 180th: 3 + 2 + 1 + 6 + 1 + 6 + 1 = 20
    // 180ths, a ninth of a second, 36 times over
    const uneven = Array.from({ length: 36 }, () => [1 / 60, 1 / 90, 1 / 180, 1 / 30, 1 / 180, 1 / 30, 1 / 180]).flat();
    const sixtieths = run(even(1 / 60));
    for (const frames of [even(1 / 90), even(1 / 180), uneven]) expect(run(frames)).toStrictEqual(sixtieths);
  });

  test("frames of a fiftieth, whose sub-steps a 60th of the game's clock falls inside, step the feelers from the head as it stands at that instant", () => {
    // a 50th of the wall clock is four of the centipede's own sub-steps of 0.005 of the wall clock's,
    // so a 60th falls inside the fourth of the first frame, the second of the second, and so on. The
    // twin game lives the same sub-steps as frames of their own, each ending where the 50ths' sub-steps
    // end or a 60th falls, so every feeler step falls at the end of one of its frames: the two must
    // agree, where a step taken at the end of the sub-step it fell due in is that much late
    const seconds = 0.5, fiftieths = Array.from({ length: 25 }, () => 1 / 50);
    const marks = [
      ...Array.from({ length: 100 }, (_, k) => (k + 1) * 0.005),
      ...Array.from({ length: 30 }, (_, m) => (m + 1) / 60),
    ].sort((a, b) => a - b).filter((x, k, all) => k === 0 || x - held(all[k - 1], k - 1, all.length) > 1e-12);
    expect(held(marks[marks.length - 1], marks.length - 1, marks.length)).toBeCloseTo(seconds, 12);
    const own = marks.map((x, k) => x - (k === 0 ? 0 : held(marks[k - 1], k - 1, marks.length)));
    interface Snapshot { readonly time: number; readonly head: readonly number[]; readonly trail: readonly number[]; readonly dirs: readonly number[] }
    interface Trace { readonly time: number; readonly input: readonly number[]; readonly output: readonly number[] }
    const run = (frames: readonly number[]): { readonly dirs: readonly number[]; readonly snapshots: readonly Snapshot[]; readonly surface: readonly Trace[]; readonly advance: readonly Trace[]; readonly sensing: readonly Trace[] } => {
      const g = makeGame();
      g.bug.steer.auto = true;
      // Freeze the field behind f18c19dc's first divergent query without replacing or moving it.
      // Each support's plan distance alone can exclude it from a nearest-point ball; a zero
      // contribution at the query alone cannot. The game does not stream chunks in bug.update.
      const field = g.bug.body.ground.stones, qx = -0.6843412840589553, qz = 2.0552660535199605;
      const slope = { y: 0, sx: 0, sz: 0 };
      console.log("CLOCK_FIELD " + JSON.stringify(field.within(qx, qz, 0.35, []).map(s => ({
        x: s.x, z: s.z, box: s.box, boz: s.boz, nB: s.nB,
        supportDistance: supportDistance(s, qx, qz), atQuery: { ...field.partAt(s, qx, qz, slope) },
      }))));
      const snapshots: Snapshot[] = [];
      // Observe the real calls without substituting geometry or changing the update boundaries.
      const surface: Trace[] = [], advance: Trace[] = [], sensing: Trace[] = [];
      const targets = (): number[] => g.bug.feelers.antennae.flatMap(c => c.targets.flatMap(d => d.toArray()));
      const prepare = g.bug.sensing.prepare.bind(g.bug.sensing);
      g.bug.sensing.prepare = (dt, f, body, feelers, matrix): void => {
        const input = [dt, f.head.x, f.head.y, f.head.z, ...f.headQuat.toArray(), f.v, f.rear, ...targets()];
        prepare(dt, f, body, feelers, matrix);
        sensing.push({ time: g.bug.t, input, output: [...g.bug.sensing.probeDistances, ...targets()] });
      };
      const nearest = g.bug.body.surface.nearest.bind(g.bug.body.surface);
      g.bug.body.surface.nearest = (x, y, z, reach, out): SurfaceHit => {
        const hit = nearest(x, y, z, reach, out);
        surface.push({ time: g.bug.t, input: [x, y, z, reach],
          output: [hit.x, hit.y, hit.z, hit.nx, hit.ny, hit.nz, hit.gap] });
        return hit;
      };
      const tr = g.bug.trail, step = tr.advance.bind(tr);
      tr.advance = (p): void => {
        const input = [p.x, p.y, p.z, tr.head.nx, tr.head.ny, tr.head.nz, ...tr.fwd.toArray()];
        step(p);
        advance.push({ time: g.bug.t, input, output: [tr.head.x, tr.head.y, tr.head.z,
          tr.head.nx, tr.head.ny, tr.head.nz, ...tr.fwd.toArray()] });
      };
      const directions = (): number[] => g.bug.feelers.chains.flatMap(c => c.dirs.flatMap(d => d.toArray()));
      for (const dt of frames) {
        g.bug.update(dt);
        // Both schedules end a frame at each fiftieth. Observe those shared boundaries without
        // splitting an update or changing the simulation; the trace explains a final mismatch.
        const frame = g.bug.t / (3 / 50);
        if (Math.abs(frame - Math.round(frame)) < 1e-9) {
          const h = g.bug.headPose, tr = g.bug.trail;
          snapshots.push({ time: g.bug.t, head: [h.x, h.y, h.z, ...h.fwd.toArray(), ...h.up.toArray()],
            trail: [tr.head.x, tr.head.y, tr.head.z, ...tr.fwd.toArray()], dirs: directions() });
        }
      }
      expect(g.bug.t).toBeCloseTo(3 * seconds, 9);
      return { dirs: directions(), snapshots, surface, advance, sensing };
    };
    const a = run(fiftieths), b = run(own);
    // The thresholded trace below cannot establish equal inputs. Retain the first exact
    // difference and largest delta in each field before attributing a physical mismatch.
    for (const channel of ["surface", "advance", "sensing"] as const) for (const field of ["input", "output"] as const) {
      const left = a[channel], right = b[channel];
      const first = left.findIndex((s, k) => {
        const other = held(right[k], k, right.length);
        return s[field].some((v, j) => v !== held(other[field][j], j, other[field].length));
      });
      const peak = { delta: 0, index: -1, component: -1 };
      left.forEach((s, k) => {
        const other = held(right[k], k, right.length);
        s[field].forEach((v, j) => {
          const delta = Math.abs(v - held(other[field][j], j, other[field].length));
          if (delta > peak.delta) { peak.delta = delta; peak.index = k; peak.component = j; }
        });
      });
      console.log("CLOCK_EXACT_TRACE", JSON.stringify({ channel, field, first, maximum: peak.delta, left: left[first], right: right[first],
        peak, peakLeft: left[peak.index], peakRight: right[peak.index] }));
    }
    const first = a.snapshots.findIndex((s, k) => s.dirs.some((v, j) => {
      const dirs = held(b.snapshots[k], k, b.snapshots.length).dirs;
      return Math.abs(v - held(dirs[j], j, dirs.length)) >= 5e-10;
    }));
    const divergence = (left: readonly Trace[], right: readonly Trace[]): { readonly index: number; readonly left: Trace | undefined; readonly right: Trace | undefined; readonly counts: readonly number[] } => {
      const index = left.findIndex((s, k) => {
        const other = right[k];
        return other === undefined || s.output.some((v, j) => Math.abs(v - held(other.output[j], j, other.output.length)) >= 1e-10);
      });
      return { index, left: left[index], right: right[index], counts: [left.length, right.length] };
    };
    const context = JSON.stringify({ firstDivergentBoundary: first, surface: divergence(a.surface, b.surface), advance: divergence(a.advance, b.advance),
      fiftieth: a.snapshots[first], split: b.snapshots[first], counts: [a.snapshots.length, b.snapshots.length] });
    // 25 frames against 120, which round apart in the last places of the clock
    a.dirs.forEach((v, k) => { expect(v, `direction ${String(k)}; ${context}`).toBeCloseTo(held(b.dirs[k], k, b.dirs.length), 9); });
  });

  test("a game's centipede steps its feelers a sixtieth at a time from its head and its last segment, as a twin stepped beside it from them is", () => {
    // frames of 1/180 s are one sub-step of the centipede's own 1/60 each, so every third ends a 60th
    // of the game's clock and the feelers step FEELER_STEP from the head as it then stands; the twin
    // is settled and stepped from the plan's frame alone: the head as it stands, the tail's
    // orientation the last segment's, the walking speed, rear and rocks
    const g = makeGame(), bug = g.bug, twin = new Feelers(FEELER_RATE, ANTENNA_REACH), sense = new AntennalSensing(), headMat = new THREE.Matrix4(), headQuat = new THREE.Quaternion();
    const frame = (): FeelerFrame => {
      poseMatrix(bug.headPose, headMat, headQuat);
      return { head: bug.headPose, headQuat, tailQuat: held(bug.body.segQuats[SEGMENTS - 1], SEGMENTS - 1, bug.body.segQuats.length), v: bug.steer.v, rear: bug.body.trail.rear };
    };
    settleFeelers(twin, frame(), bug.body, headMat);
    bug.steer.auto = true;
    let bent = 0;
    for (let k = 0; k < 540; k++) {
      // reared for the second half, as feeler-aim.test.ts rears a body, so the rear the feelers read is not 0
      bug.body.trail.rear = k < 270 ? 0 : 0.6;
      bug.update(1 / 180);
      if (k % 3 === 2) stepFeelers(twin, FEELER_STEP, frame(), bug.body, headMat, sense);
      bent = Math.max(bent, held(bug.body.segQuats[SEGMENTS - 1], SEGMENTS - 1, bug.body.segQuats.length).angleTo(held(bug.body.segQuats[SEGMENTS - 2], SEGMENTS - 2, bug.body.segQuats.length)));
    }
    // the autopilot curves the body, so the last segment's orientation is not the one before it
    expect(bent).toBeGreaterThan(0.02);
    expect(bug.t).toBeCloseTo(9, 9);
    const mine = bug.feelers.chains.flatMap(c => c.dirs.map(d => d.toArray())), theirs = twin.chains.flatMap(c => c.dirs.map(d => d.toArray()));
    expect(mine).toStrictEqual(theirs);
  });

  test("every frame marks both pairs' instance matrices for upload, so what is drawn on the screen is what was written", () => {
    // three.js uploads an attribute when its version has moved since the last upload; needsUpdate = true moves it
    const g = makeGame(), m = { antennae: sceneObject(g, "antennae", THREE.InstancedMesh), ultimate: sceneObject(g, "ultimate", THREE.InstancedMesh) };
    for (let f = 0; f < 3; f++) {
      const before = [m.antennae.instanceMatrix.version, m.ultimate.instanceMatrix.version];
      walk(g, 1, 1 / 60);
      expect(m.antennae.instanceMatrix.version).toBeGreaterThan(held(before[0], 0, before.length));
      expect(m.ultimate.instanceMatrix.version).toBeGreaterThan(held(before[1], 1, before.length));
    }
  });

  test("a frame drawn with no time passing moves no feeler", () => {
    const g = makeGame();
    walk(g, 60, 1 / 60);
    const before = drawnFeelers(g);
    g.render(1 / 60);
    g.bug.update(0);
    expect(drawnFeelers(g)).toStrictEqual(before);
  });

  // the axis crossed, the matrix element that carries its translation, and its place in a point's x, y, z
  test.each([["x", 12, 0], ["z", 14, 2]] as const)(
    "the world wrapping round across %s carries the feelers with the head, their pose and their motion unchanged", (axis, element, coord) => {
      const g = makeGame();
      walk(g, 60, 1 / 60);
      // Carry to the same terrain one world away: a 3D path keeps its y, so an arbitrary teleport
      // could bury its sockets in unrelated soil. wrapOffset returns -WORLD_SIZE beyond the edge.
      const past = WORLD_SIZE;
      g.carry(axis === "x" ? past : 0, axis === "z" ? past : 0);
      g.bug.update(0);
      const before = drawnFeelers(g), state = g.bug.feelers.chains.flatMap(c => c.dirs.map(d => d.clone()));
      const head = g.bug.headPose[axis], wraps = g.wraps;
      g.wrapRound();
      g.bug.update(0);
      expect(g.wraps).toBe(wraps + 1);
      expect(g.bug.headPose[axis]).toBeCloseTo(head - WORLD_SIZE, 6);
      g.bug.feelers.chains.flatMap(c => c.dirs).forEach((d, k) => { expect(d.equals(held(state[k], k, state.length))).toBe(true); });
      // every matrix's translation (elements 12 to 14 of each 16) moved by -WORLD_SIZE along the axis alone; the rest is unchanged
      const after = drawnFeelers(g), matrices = sceneObject(g, "antennae", THREE.InstancedMesh).count + sceneObject(g, "ultimate", THREE.InstancedMesh).count;
      after.slice(0, 16 * matrices).forEach((v, k) => {
        expect(v).toBeCloseTo(held(before[k], k, before.length) - (k % 16 === element ? WORLD_SIZE : 0), k % 16 >= 12 ? 3 : 6);
      });
      after.slice(16 * matrices).forEach((v, k) => {
        expect(v).toBeCloseTo(held(before[16 * matrices + k], 16 * matrices + k, before.length) - (k % 3 === coord ? WORLD_SIZE : 0), 3);
      });
    });

  test("every fresh game stands its feelers the same, each oscillator at its side's starting phase", () => {
    const a = makeGame(), b = makeGame();
    expect(drawnFeelers(a)).toStrictEqual(drawnFeelers(b));
    // the left antenna's first sweep starts at -1.7 and its right one's at 1.7, the 7d94371 phases
    const leftPhases = held(a.bug.feelers.antennae[0], 0, a.bug.feelers.antennae.length).phases;
    const rightPhases = held(a.bug.feelers.antennae[1], 1, a.bug.feelers.antennae.length).phases;
    expect(held(leftPhases[0], 0, leftPhases.length)).toBe(-1.7);
    expect(held(rightPhases[0], 0, rightPhases.length)).toBe(1.7);
    walk(a, 90, 1 / 60);
    walk(b, 90, 1 / 60);
    expect(drawnFeelers(a)).toStrictEqual(drawnFeelers(b));
  });
});
