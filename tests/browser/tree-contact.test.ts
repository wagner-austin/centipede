/**
 * The centipede against the delivered tree meshes, in real games in Chromium (docs/plans/trees.md,
 * Traversal (revision 4) and Tests). The oracle reads only the built bark geometry (bark-oracle.ts):
 * it is first checked on a plane whose inside is known, then shown to fail a pose put deliberately
 * into a trunk, and then a sweep of autopilot walks begun beside the trunks must travel, plant its
 * feet beside the bark of several trees and sides, and never put a leg, body or antenna point into
 * bark, nor a leg into the ground, a stretch past its limit or a number that is not finite.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { TEMPO } from "../../src/centipede.js";
import { ROUTES } from "../../src/routes.js";
import type { StartPose } from "../../src/start.js";
import { WALL_CLEARANCE } from "../../src/steering.js";
import type { SurfaceKind } from "../../src/surface.js";
import { terrainHeight } from "../../src/terrain.js";
import { newWallHit } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { BARK_TOLERANCE, BarkOracle, bugPoints } from "./bark-oracle.js";
import { makeGame } from "./page.js";

const DT = 1 / 60;

/**
 * Where the sweep's walks begin: heads 4 off a trunk's bark in the world drawn from seed 0, heading
 * along it, the body behind more than WALL_CLEARANCE off every wall, on two opposite sides of each tree
 * (found by marching out from each foot along headings 0.3 and 0.3 + pi until the bark was 4 off, then
 * taking the first tangent whose 13 units behind the head lie more than WALL_CLEARANCE + 0.3 off every
 * wall), in the order the trees are placed. Re-derived by that rule on 2026-11-29 for the exact wall
 * field, which moved each start up to half a unit.
 */
const SWEEP: readonly StartPose[] = [
  { x: -999.7, z: -834.7, heading: 2.135 },
  { x: 894.5, z: 823.2, heading: 1.454 },
  { x: 96.4, z: -850.4, heading: -1.183 },
  { x: 19.6, z: 901.1, heading: 1.362 },
  { x: -906.2, z: 65.4, heading: -1.707 },
  { x: -972.8, z: -150.1, heading: 1.29 },
  { x: 66.3, z: 379.6, heading: 2.036 },
  { x: -47.1, z: 12.9, heading: 1.698 },
];
/** Each walk's length, in the centipede's own seconds. */
const WALK = 60;
/** A planted foot counts as beside bark within this of it (docs/plans/trees.md, Traversal (revision 4)). */
const BESIDE = 2;

/** A part as the tree field makes one: its geometry, named and marked for the oracle. */
function part(geo: THREE.BufferGeometry, tree: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geo);
  mesh.name = `tree:${tree}:trunk-low:0`;
  mesh.userData["component"] = "trunk";
  return mesh;
}

describe("the bark oracle", () => {
  test("finds a point behind a face inside and one in front of it outside, beyond the tolerance only", () => {
    // a square 4 across in the plane y = 1, facing up, cut 4 by 4 into 32 triangles
    const mesh = part(new THREE.PlaneGeometry(4, 4, 4, 4).rotateX(-Math.PI / 2).translate(0, 1, 0), "9,9");
    const oracle = new BarkOracle();
    oracle.index([mesh]);
    expect(oracle.triangles).toBe(32);
    expect(oracle.inside(new THREE.Vector3(0.3, 0.9, 0.2), BARK_TOLERANCE)).toBe("tree:9,9:trunk");
    expect(oracle.inside(new THREE.Vector3(0.3, 1.1, 0.2), BARK_TOLERANCE)).toBeNull();
    expect(oracle.inside(new THREE.Vector3(0.3, 0.99, 0.2), BARK_TOLERANCE)).toBeNull();
    const n = oracle.nearest(new THREE.Vector3(0.3, 1.5, -0.7), 2, -Infinity);
    expect(n.map(x => [x.solid, x.distance])).toStrictEqual([["tree:9,9:trunk", 0.5]]);
    expect(n[0]?.signed).toBeCloseTo(0.5, 12);
    // nothing of it within a cell (2) of a far point, nor of one just over 2 above it
    expect(oracle.nearest(new THREE.Vector3(30, 1, 0), 2, -Infinity)).toStrictEqual([]);
    expect(oracle.nearest(new THREE.Vector3(0, 3.01, 0), 2, -Infinity)).toStrictEqual([]);
    expect(oracle.nearest(new THREE.Vector3(0, 2.99, 0), 2, -Infinity).length).toBe(1);
    // a mesh read once is not read again, and a far mesh hashed into far cells is never met near the square
    oracle.index([mesh]);
    expect(oracle.triangles).toBe(32);
    oracle.index([part(new THREE.PlaneGeometry(4, 4, 4, 4).rotateX(-Math.PI / 2).translate(4096 * 2, 1, 0), "8,8")]);
    expect(oracle.nearest(new THREE.Vector3(0.3, 1.5, 0.2), 2, -Infinity).map(x => x.solid)).toStrictEqual(["tree:9,9:trunk"]);
  });

  test("finds bark beyond one hash cell when the requested clearance needs a wider search", () => {
    const oracle = new BarkOracle();
    oracle.index([part(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2).translate(0, 1, 0), "9,9")]);
    // A horizontal plane at y=1 is exactly 2.5/3.5 below these points. Empty two-unit searches cannot
    // certify 2.805 units: the explicit four-unit query must find both, across different hash cells.
    for (const distance of [2.5, 3.5]) {
      const point = new THREE.Vector3(0, 1 + distance, 0);
      expect(oracle.nearest(point, 2, -Infinity)).toStrictEqual([]);
      const distances = oracle.nearest(point, 4, -Infinity).map(n => n.distance);
      expect(distances).toStrictEqual([distance]);
      expect(Math.min(4, ...distances) > WALL_CLEARANCE).toBe(distance > WALL_CLEARANCE);
    }
    const beyond = oracle.nearest(new THREE.Vector3(0, 6, 0), 4, -Infinity);
    expect(beyond).toStrictEqual([]);
    expect(Math.min(4, ...beyond.map(n => n.distance))).toBe(4);
  });

  test("measures retained bark across a height cut, including its edge and tangent vertex", () => {
    // Both triangles lie in y=x and straddle y=0; one has two low vertices, the other two high.
    // From (-1,0,0), the full plane's closest is (-.5,-.5,0), distance sqrt(.5). The y>=0
    // part starts at (0,0,0), distance1; y>=1 starts at (1,1,0), distance sqrt(5).
    for (const vertices of [
      [-2, -2, -2, -2, -2, 2, 2, 2, 0],
      [-2, -2, 0, 2, 2, -2, 2, 2, 2],
    ]) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex([0, 1, 2]);
      const oracle = new BarkOracle();
      oracle.index([part(geometry, "cut")]);
      const point = new THREE.Vector3(-1, 0, 0);
      for (const [minY, distance] of [[-Infinity, Math.SQRT1_2], [-3, Math.SQRT1_2], [0, 1], [1, Math.sqrt(5)], [2, Math.sqrt(13)]] as const) {
        const found = oracle.nearest(point, 4, minY);
        expect(found.length).toBe(1);
        expect(held(found[0], 0, found.length).distance).toBeCloseTo(distance, 12);
      }
      expect(oracle.nearest(point, 4, 3)).toStrictEqual([]);
      expect(oracle.nearest(point, 0.9, 0)).toStrictEqual([]);
      // On the plane itself, clipping leaves the nearest point unchanged.
      const on = oracle.nearest(new THREE.Vector3(0, 0, 0), 4, 0);
      expect(on.map(n => n.distance)).toStrictEqual([0]);
    }
    const flat = new BarkOracle();
    flat.index([part(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2).translate(0, 1, 0), "flat")]);
    expect(flat.nearest(new THREE.Vector3(0, 2, 0), 4, 1).map(n => n.distance)).toStrictEqual([1]);
  });

  test("fails a centipede's pose moved so one foot is 0.1 inside a trunk, and passes it moved 0.1 outside", () => {
    const start = ROUTES.get("crossing");
    if (start === undefined) throw new Error("no crossing route");
    const g = makeGame(undefined, start), oracle = new BarkOracle(), meshes = g.world.trees.meshes();
    oracle.index(meshes);
    // the largest triangle of the start tree's low trunk whose middle is 50 to 70 above its foot, and its face
    const own = [...g.world.trees.instances.values()].find(i => i.tree.i === 1 && i.tree.j === 1);
    if (own === undefined) throw new Error("the start tree is not built");
    let mid = new THREE.Vector3(), face = new THREE.Vector3(), best = 0;
    for (const m of own.meshes.filter(q => q.name.includes(":trunk-low:"))) {
      m.updateWorldMatrix(true, false);
      const pos = m.geometry.getAttribute("position"), idx = m.geometry.getIndex();
      if (idx === null) throw new Error(`unindexed ${m.name}`);
      for (let k = 0; k < idx.count; k += 3) {
        const [a, b, c] = [0, 1, 2].map(o => new THREE.Vector3().fromBufferAttribute(pos, idx.getX(k + o)).applyMatrix4(m.matrixWorld));
        if (a === undefined || b === undefined || c === undefined) throw new Error("a triangle of fewer than three corners");
        const centre = a.clone().add(b).add(c).divideScalar(3), n = b.clone().sub(a).cross(c.clone().sub(a)), area = n.length() / 2;
        if (centre.y - own.tree.y < 50 || centre.y - own.tree.y > 70 || area <= best) continue;
        best = area; mid = centre; face = n.normalize();
      }
    }
    expect(best).toBeGreaterThan(0.05);
    // one frame poses the legs and antennae (a new Game has placed only its body until its first tick)
    g.tick(DT);
    const pose = bugPoints(g.bug), foot = g.bug.gait.legs[0]?.foot;
    if (foot === undefined) throw new Error("no leg");
    const placed = (depth: number): THREE.Vector3[] => {
      const shift = mid.clone().addScaledVector(face, depth).sub(foot);
      return pose.map(p => p.clone().add(shift));
    };
    const inBark = (points: THREE.Vector3[]): number => points.filter(p => oracle.inside(p, BARK_TOLERANCE) !== null).length;
    expect(inBark(pose)).toBe(0);
    expect(inBark(placed(-0.1))).toBeGreaterThanOrEqual(1);
    expect(oracle.inside(mid.clone().addScaledVector(face, -0.1), BARK_TOLERANCE)).toBe("tree:1,1:trunk");
    expect(oracle.inside(mid.clone().addScaledVector(face, 0.1), BARK_TOLERANCE)).toBeNull();
  });
});

/**
 * A head facing a delivered low bark face over soil below that tree's foot. The inherited SWEEP[1]
 * route now samples higher soil (claim 4f8c5c1c). Select geometry before running the game; do not
 * select by whether the subsequent clearance assertions pass. The shared eight-tree walk is unchanged.
 */
function lowerBarkStart(): StartPose {
  const survey = makeGame(undefined, held(SWEEP[1], 1, SWEEP.length)), hit = newWallHit();
  const counts = { triangles: 0, edgesAtSoil: 0, lower: 0, unwalled: 0, blocked: 0 };
  for (const own of survey.world.trees.instances.values()) for (const mesh of own.meshes) {
    if (!mesh.name.includes(":trunk-low:")) continue;
    mesh.updateWorldMatrix(true, false);
    const positions = mesh.geometry.getAttribute("position"), indices = mesh.geometry.getIndex();
    if (indices === null) throw new Error(`UNINDEXED_BARK: ${mesh.name}`);
    for (let t = 0; t < indices.count; t += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(positions, indices.getX(t)).applyMatrix4(mesh.matrixWorld);
      const b = new THREE.Vector3().fromBufferAttribute(positions, indices.getX(t + 1)).applyMatrix4(mesh.matrixWorld);
      const c = new THREE.Vector3().fromBufferAttribute(positions, indices.getX(t + 2)).applyMatrix4(mesh.matrixWorld);
      const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      counts.triangles++;
      if (Math.hypot(normal.x, normal.z) < 0.1) continue;
      const outward = normal.clone().setY(0).normalize();
      // Aim inside the face's exposed band, not at a triangle edge that a sweeping tip can just
      // graze. Intersect both edges with antenna height, then take their midpoint on the face.
      const crossings: THREE.Vector3[] = [];
      for (const [one, two] of [[a, b], [b, c], [c, a]] as const) {
        const height = (p: THREE.Vector3): number => p.y - terrainHeight(p.x, p.z) - 0.15;
        const h1 = height(one), h2 = height(two);
        if (h1 * h2 >= 0) continue;
        counts.edgesAtSoil++;
        let lo = 0, hi = 1;
        const point = new THREE.Vector3();
        for (let k = 0; k < 32; k++) {
          const mid = (lo + hi) / 2;
          if (height(point.lerpVectors(one, two, mid)) * h1 > 0) lo = mid; else hi = mid;
        }
        point.lerpVectors(one, two, (lo + hi) / 2);
        crossings.push(point);
      }
      if (crossings.length !== 2) continue;
      const point = held(crossings[0], 0, crossings.length).clone().lerp(held(crossings[1], 1, crossings.length), 0.5);
      const soil = terrainHeight(point.x, point.z);
      // Terrain need not be linear between the edges: the middle must still be at antenna height.
      if (Math.abs(point.y - soil - 0.15) > 0.05 || soil >= own.tree.y - 0.03) continue;
      counts.lower++;
      const head = point.clone().addScaledVector(outward, WALL_CLEARANCE + 0.3);
      // The wall is a union of marked squares, not the selected triangle. Its boundary can
      // extend past that face by more than the placement slack (seven measured head rejections).
      // Place from the actual boundary, then check the whole body against every wall below:
      // projection from one nearest square does not certify clearance from the others.
      const boundary = survey.world.ground.trees.wall(head.x, head.z, true, hit);
      if (!Number.isFinite(boundary.dist)) { counts.unwalled++; continue; }
      head.x = boundary.x + boundary.nx * (WALL_CLEARANCE + 0.3);
      head.z = boundary.z + boundary.nz * (WALL_CLEARANCE + 0.3);
      outward.copy(head).sub(point).setY(0).normalize();
      const heading = Math.atan2(-outward.x, -outward.z);
      let clear = true;
      let closest = { back: -1, x: NaN, z: NaN, wall: newWallHit() };
      for (let back = 0; back <= 13; back++) {
        const x = head.x + outward.x * back, z = head.z + outward.z * back;
        const wall = survey.world.ground.trees.wall(x, z, true, hit);
        // The query reuses hit. Keep this sample's values before the next query overwrites them.
        if (wall.dist < closest.wall.dist) closest = { back, x, z, wall: { ...wall } };
        if (wall.dist <= WALL_CLEARANCE + 0.05) clear = false;
      }
      if (!clear) {
        counts.blocked++;
        console.log("LOWER_BARK_BLOCKED", JSON.stringify({ mesh: mesh.name, triangle: t / 3,
          vertices: [a.toArray(), b.toArray(), c.toArray()], point: point.toArray(),
          head: head.toArray(), heading, normal: normal.toArray(), soil, tree: own.tree.y, closest }));
        continue;
      }
      const start = { x: head.x, z: head.z, heading };
      console.log("LOWER_BARK_GEOMETRY", JSON.stringify({ start, point: point.toArray(), normal: normal.toArray(), soil, tree: own.tree.y }));
      survey.dispose();
      return start;
    }
  }
  throw new Error(`LOWER_BARK_START_ABSENT: ${JSON.stringify(counts)}`);
}

describe("the antennae", () => {
  test("stay out of the bark where it rises from soil lower than its tree's foot, between the contact grid's cells", () => {
    // An antenna went 0.09 into bark while the old grid floor stood below it. The start must expose
    // bark over lower soil in the current delivered geometry, with all original checks retained.
    const start = lowerBarkStart();
    const g = makeGame(undefined, start), oracle = new BarkOracle(), inside: string[] = [];
    // Real neutral player input isolates clearance from the autopilot's deliberate wall avoidance
    // (claim 55bde418). It does not pin the head or targets, and excludes autonomous barkTurn.
    // The separate eight-tree walk still exercises autonomous travel and contact.
    g.stick.updatePosition(0, 0);
    let near = 0, lower = 0, off = 0;
    const initialLocal: THREE.Vector3[] = [];
    let excursion = 0;
    let lowestSoil = Infinity;
    const samples: { frame: number; point: number[]; soil: number; tree: number[] }[] = [];
    const motion: { frame: number; head: number[]; heading: number; speed: number; probes: number[]; turn: number; contacts: boolean[];
      rockConstraints: number; wallConstraints: number; selfConstraints: number; footing: SurfaceKind }[] = [];
    for (let k = 0; k < 300; k++) {
      g.tick(DT);
      if (k < 12 || k % 15 === 0) {
        const h = g.bug.headPose, s = g.bug.sensing;
        motion.push({ frame: k, head: [h.x, h.y, h.z], heading: g.bug.trail.heading, speed: g.bug.steer.v,
          probes: [...s.probeDistances], turn: s.response(g.bug.steer.auto), contacts: s.contacts.map(c => c !== null),
          rockConstraints: g.bug.steer.contacts, wallConstraints: g.bug.steer.wallContacts,
          selfConstraints: g.bug.steer.selfContacts, footing: g.bug.trail.head.kind });
      }
      oracle.index(g.world.trees.meshes());
      for (const [index, p] of g.bug.antennaPoints.entries()) {
        const h = g.bug.headPose, delta = p.clone().sub(new THREE.Vector3(h.x, h.y, h.z));
        const local = new THREE.Vector3(delta.dot(h.right), delta.dot(h.up), delta.dot(h.fwd));
        const first = initialLocal[index];
        if (first === undefined) initialLocal.push(local);
        else excursion = Math.max(excursion, first.distanceTo(local));
        const found = oracle.nearest(p, 2, -Infinity), nearest = Math.min(...found.map(n => n.distance));
        if (nearest < 0.2) {
          near++;
          // the tree whose bark it feels, by the solid's name, tree:<i>,<j>:trunk
          const id = found.find(n => n.distance === nearest)?.solid.split(":")[1];
          const tree = g.world.trees.layout.trees.find(t => `${String(t.i)},${String(t.j)}` === id);
          if (tree !== undefined && terrainHeight(p.x, p.z) - tree.y < lowestSoil) {
            lowestSoil = terrainHeight(p.x, p.z) - tree.y;
            samples.push({ frame: k, point: p.toArray(), soil: lowestSoil, tree: [tree.x, tree.y, tree.z] });
          }
          if (tree !== undefined && terrainHeight(p.x, p.z) < tree.y - 0.01) lower++;
        }
        if (nearest > 0.2 && nearest < 1) off++;
        const solid = oracle.inside(p, BARK_TOLERANCE);
        if (solid !== null) inside.push(`${solid} at ${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)} frame ${String(k)}`);
      }
    }
    g.dispose();
    console.log("LOWER_BARK_EXPOSURE", JSON.stringify({ start, near, lower, off, excursion, penetrations: inside.length }));
    expect(inside.slice(0, 10)).toStrictEqual([]);
    // Physical antenna geometry must move relative to the head beyond the oracle's clearance
    // tolerance: counting the same safe pose 300 times would not exercise the regression.
    expect(excursion).toBeGreaterThan(BARK_TOLERANCE);
    // and they did feel the bark, within 0.2 of it, over soil lower than the tree's foot, while points
    // farther off than the 0.01 they keep were left where the pose put them, not drawn onto the bark
    expect([near > 20, lower > 20, off > 20], JSON.stringify({ start, near, lower, off, excursion, samples, motion })).toStrictEqual([true, true, true]);
  });
});

describe("walking past trees", () => {
  test("plants its feet beside the bark of several trees and sides, and keeps every point out of the bark and every leg out of the ground", () => {
    let beside = 0, travel = 0;
    const sides = new Set<string>(), inside: string[] = [];
    for (const start of SWEEP) {
      const g = makeGame(undefined, start), hit = newWallHit();
      // the whole body starts clear of every wall by more than the head keeps
      for (let b = 0; b <= 13; b++) {
        expect(g.world.ground.trees.wall(start.x - Math.sin(start.heading) * b, start.z - Math.cos(start.heading) * b, true, hit).dist).toBeGreaterThan(WALL_CLEARANCE);
      }
      g.idle = 10;
      const oracle = new BarkOracle();
      let hx = g.bug.trail.head.x, hz = g.bug.trail.head.z;
      for (let k = 0; k < Math.round(WALK / TEMPO / DT); k++) {
        g.tick(DT);
        oracle.index(g.world.trees.meshes());
        const h = g.bug.trail.head;
        travel += Math.hypot(h.x - hx, h.z - hz); hx = h.x; hz = h.z;
        // a frame beside bark: some planted foot within BESIDE of a tree's built surface; the side is
        // which quarter round that tree's foot the foot is in
        let near: { solid: string; x: number; z: number } | null = null;
        for (const leg of g.bug.gait.legs) {
          if (leg.step.kind !== "planted") continue;
          for (const n of oracle.nearest(leg.foot, 2, -Infinity)) if (n.distance <= BESIDE) near = { solid: n.solid, x: leg.foot.x, z: leg.foot.z };
        }
        if (near !== null) {
          beside++;
          const ij = near.solid.split(":")[1];
          const tree = g.world.ground.trees.trees.find(t => `${t.i},${t.j}` === ij);
          if (tree === undefined) throw new Error(`no tree ${near.solid}`);
          const quarter = Math.floor((Math.atan2(near.z - tree.z, near.x - tree.x) + Math.PI) / (Math.PI / 2));
          sides.add(`${near.solid}:${quarter}`);
        }
        if (k % 2 === 0) {
          for (const p of bugPoints(g.bug)) {
            const solid = oracle.inside(p, BARK_TOLERANCE);
            if (solid !== null) inside.push(`${solid} at ${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)} frame ${k} from ${start.x},${start.z}`);
          }
        }
      }
      const s = g.bug.stats;
      expect([s.legInSurface, s.stretchOver, s.nonFinite]).toStrictEqual([0, 0, 0]);
      expect(s.minBodyWall).toBeGreaterThan(WALL_CLEARANCE - 0.1);
      g.dispose();
    }
    expect(inside.slice(0, 20)).toStrictEqual([]);
    expect(beside).toBeGreaterThanOrEqual(300);
    expect(sides.size).toBeGreaterThanOrEqual(3);
    expect(travel).toBeGreaterThanOrEqual(400);
  }, 900_000);
});
