/** Active sensing in real games: visible tips, a stop, and an obstacle beyond the old sensing radius. */
import * as THREE from "three";
import { expect, test } from "vitest";
import { ProbeKind } from "../../src/antenna-sensing.js";
import { ANTENNA_ARTICLES } from "../../src/dimensions.js";
import { antennaLength, antennaRadius, CLEAR_MARGIN } from "../../src/feelers.js";
import { rockClears } from "../../src/rocks.js";
import { SPECIES } from "../../src/species.js";
import { terrainHeight } from "../../src/terrain.js";
import { held } from "../../src/util.js";
import { drawn } from "./feeler-measure.js";
import { makeGame, sceneObject } from "./page.js";

const DT = 1 / 60;

/** Matched points on the fitted and physical chains, observed without changing either. */
interface ArticleTrace {
  readonly article: number;
  readonly physical: readonly number[];
  readonly target: readonly number[];
  readonly error: number;
  readonly touching: boolean;
}

test("walking antenna tips take turns touching ahead, at the endpoints that are actually drawn", () => {
  const g = makeGame(), mesh = sceneObject(g, "antennae", THREE.InstancedMesh);
  let left = 0, right = 0;
  for (let frame = 0; frame < 480; frame++) {
    g.stick.updatePosition(0, -0.25); g.tick(DT);
    const sense = g.bug.sensing;
    if (sense.grounded[0] && !sense.grounded[1]) left++;
    if (sense.grounded[1] && !sense.grounded[0]) right++;
    for (let side = 0; side < 2; side++) if (sense.grounded[side]) {
      const p = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
      expect(p.distanceTo(held(g.bug.antennaTips[side], side, g.bug.antennaTips.length))).toBeLessThan(1e-5);
      const ground = g.world.ground.stones.surface(p.x, p.z);
      expect(p.y - ground).toBeLessThan(antennaRadius(ANTENNA_ARTICLES - 1) + 0.025);
      const h = g.bug.headPose;
      expect(new THREE.Vector3(p.x - h.x, p.y - h.y, p.z - h.z).dot(h.fwd)).toBeGreaterThan(0.4);
    }
  }
  expect(left).toBeGreaterThan(5);
  expect(right).toBeGreaterThan(5);
});

test("stopping opens a brief search that settles while the animal remains stopped", () => {
  const g = makeGame();
  for (let i = 0; i < 90; i++) { g.stick.updatePosition(0, -0.3); g.tick(DT); }
  g.stick.updatePosition(0, 0);
  let peak = 0;
  for (let i = 0; i < 300; i++) { g.tick(DT); peak = Math.max(peak, g.bug.sensing.search); }
  expect(peak).toBeGreaterThan(0.5);
  expect(g.bug.sensing.search).toBeLessThan(0.01);
  expect(g.bug.steer.v).toBeLessThan(0.1);
});

test("probes a rock beyond 1.8, then a physical contact contributes steering before the head reaches it", () => {
  const g = makeGame(), h = g.bug.headPose, mesh = sceneObject(g, "antennae", THREE.InstancedMesh);
  const rock = { kind: "rock" as const, x: h.x + 0.6, z: h.z + 3.2, y: terrainHeight(h.x + 0.6, h.z + 3.2), r: 0.45, env: new Float32Array(8).fill(0.7) };
  g.world.rocks.push(rock);
  let far = 0, contacts = 0, turns = 0, changed = 0, pathTurns = 0, maxReaction = 0;
  let closestTip = Infinity, physicalTips = 0;
  let closestPhysical = Infinity;
  const nearest: { frame: number; side: number; gap: number; above: number; touching: boolean; point: number[];
    physical: number[]; target: number[]; probe: number; blockedTargets: number[];
    curve: ArticleTrace[] }[] = [];
  for (let i = 0; i < 180; i++) {
    const heading = g.bug.trail.heading, contactTurn = g.bug.sensing.turn;
    g.stick.updatePosition(0, -0.2); g.tick(DT);
    const angle = g.bug.trail.heading - heading;
    if (contactTurn * Math.atan2(Math.sin(angle), Math.cos(angle)) > 1e-6) pathTurns++;
    const s = g.bug.sensing;
    far = Math.max(far, ...s.probeDistances);
    maxReaction = Math.max(maxReaction, ...s.contactReactions);
    for (const [side, chain] of g.bug.feelers.antennae.entries()) {
      const touching = held(chain.touching[chain.touching.length - 1], chain.touching.length - 1, chain.touching.length);
      if (touching) physicalTips++;
      const tip = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
      const gap = Math.hypot(tip.x - rock.x, tip.z - rock.z) - rock.r;
      if (gap < closestTip || (touching && gap < closestPhysical)) {
        const physical = chain.socket.clone(), target = chain.socket.clone();
        const blockedTargets: number[] = [];
        const curve: ArticleTrace[] = [];
        chain.targets.forEach((dir, k) => {
          // Observe the fitted target curve using the collision owner's exact envelope predicate.
          // A blocked final article can merely express the intended surface contact; earlier
          // crossings distinguish an obstructed route from a clear target the rope trails.
          if (!rockClears(rock, target, dir, antennaLength(k), antennaRadius(k) + CLEAR_MARGIN, antennaRadius(k) + CLEAR_MARGIN)) blockedTargets.push(k);
          target.addScaledVector(dir, antennaLength(k));
          physical.addScaledVector(held(chain.dirs[k], k, chain.dirs.length), antennaLength(k));
          if (k === 0 || (k + 1) % (ANTENNA_ARTICLES / 4) === 0) {
            curve.push({ article: k, physical: physical.toArray(), target: target.toArray(), error: physical.distanceTo(target),
              touching: held(chain.touching[k], k, chain.touching.length) });
          }
        });
        nearest.push({ frame: i, side, gap, above: tip.y - rock.y - 0.7, touching, point: tip.toArray(),
          physical: physical.toArray(), target: target.toArray(), probe: held(s.probeDistances[side], side, s.probeDistances.length),
          blockedTargets, curve });
      }
      closestTip = Math.min(closestTip, gap);
      if (touching) closestPhysical = Math.min(closestPhysical, gap);
    }
    s.contacts.forEach((c, side) => {
      if (c === null || c.bark) return;
      contacts++;
      const tip = drawn(mesh, (side + 1) * ANTENNA_ARTICLES - 1).end;
      expect(c.point.distanceTo(tip)).toBeLessThan(1e-5);
      expect(Math.hypot(g.bug.headPose.x - rock.x, g.bug.headPose.z - rock.z) - rock.r).toBeGreaterThan(0.3);
      if (s.turn !== 0) turns++;
      const steer = g.bug.steer, tr = g.bug.trail, sensed = steer.antennaTurn;
      const rate = (): number => steer.turnRate(tr.head.x, tr.head.z, tr.heading, g.bug.t, g.bug.segPoses);
      const responding = rate();
      steer.antennaTurn = 0;
      const withoutContact = rate();
      steer.antennaTurn = sensed;
      if (Math.abs(responding - withoutContact) > 0.01) changed++;
    });
  }
  const context = JSON.stringify({ far, contacts, turns, changed, pathTurns, closestTip, physicalTips, closestPhysical,
    closest: [...nearest].sort((a, b) => a.gap - b.gap).slice(0, 6), nearest: nearest.slice(-12),
    head: [g.bug.headPose.x, g.bug.headPose.y, g.bug.headPose.z], speed: g.bug.steer.v });
  expect(far, context).toBeGreaterThan(1.8);
  expect(contacts, context).toBeGreaterThan(0);
  expect(turns, context).toBeGreaterThan(0);
  expect(changed, context).toBeGreaterThan(0);
  expect(pathTurns, context).toBeGreaterThan(0);
  expect(maxReaction, context).toBeGreaterThan(0.5);
  expect(g.bug.steer.contacts).toBe(0);
});

test("reaches out to inspect a wild butterfly fluttering ahead of the head", () => {
  const g = makeGame(), twin = makeGame();
  const h = g.bug.headPose;
  const target = new THREE.Vector3(h.x + 0.5, h.y + 0.25, h.z + 2.4);
  const butterfly = g.flock.spawnAt(target.x, target.z, held(SPECIES[0], 0, SPECIES.length));
  butterfly.pos.copy(target);
  butterfly.home.copy(target);
  g.flock.wild.push(butterfly);
  const meshG = sceneObject(g, "antennae", THREE.InstancedMesh);
  const meshT = sceneObject(twin, "antennae", THREE.InstancedMesh);
  let sawProbe = false, bestGain = -Infinity;
  for (let i = 0; i < 45; i++) {
    g.stick.updatePosition(0, 0);
    twin.stick.updatePosition(0, 0);
    g.tick(DT);
    twin.tick(DT);
    if (g.bug.sensing.probeKinds[1] === ProbeKind.Butterfly) {
      sawProbe = true;
      const tipG = drawn(meshG, 2 * ANTENNA_ARTICLES - 1).end;
      const tipT = drawn(meshT, 2 * ANTENNA_ARTICLES - 1).end;
      bestGain = Math.max(bestGain, tipT.distanceTo(butterfly.pos) - tipG.distanceTo(butterfly.pos));
    }
  }
  expect(sawProbe).toBe(true);
  expect(bestGain).toBeGreaterThan(0.15);
});
