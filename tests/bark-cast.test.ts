/**
 * A ray's first entry into the trees' wood (bark-cast.ts, board task 389b1076, decision post
 * 9c02ab8c), against a reference worked independently: every triangle of the tree, stood in the world
 * as standTree turns and scales it, met by the ray in world coordinates (Moller and Trumbore, "Fast,
 * Minimum Storage Ray/Triangle Intersection", 1997, written out here), and the least t kept. Over
 * generated rays round a scanned trunk, those grazing its faces among them (the rays a trace by
 * nearest-bark steps never settled on), the hash walk finds the same entry; a ray reaching a tree
 * listed only in cells away from its origin finds it, across the world's wrap too; a ray with no bound
 * in plan is refused by name.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newWoodEntry, woodEntry, type WoodEntry } from "../src/bark-cast.js";
import { WORLD_HALF, WORLD_SIZE } from "../src/terrain.js";
import { SCANS, TreeLayout, type PlacedTree } from "../src/tree-layout.js";
import { HASH_CELL, standTree } from "../src/tree-shape.js";
import { held } from "../src/util.js";
import { seededRandom } from "../src/world/random.js";
import { near } from "./cast-fixtures.js";
import { MESH, SCALE, mushroom, tree } from "./tree-fixtures.js";

/** A tree's triangle tri stood in the world: its three corners, x y z each. */
function worldCorners(t: PlacedTree, tri: number): number[] {
  const s = t.shape, c = s.scan.corners, out: number[] = [];
  for (let n = 0; n < 3; n++) {
    const u = held(c[tri * 9 + n * 3], tri * 9 + n * 3, c.length), h = held(c[tri * 9 + n * 3 + 1], tri * 9 + n * 3 + 1, c.length), v = held(c[tri * 9 + n * 3 + 2], tri * 9 + n * 3 + 2, c.length);
    out.push(t.x + (s.cos * u - s.sin * v) * s.k, t.y + h * s.k, t.z + (s.sin * u + s.cos * v) * s.k);
  }
  return out;
}

const _e1 = new THREE.Vector3(), _e2 = new THREE.Vector3(), _pv = new THREE.Vector3(), _tv = new THREE.Vector3(), _qv = new THREE.Vector3();

/** The t at which the ray o + t d meets the triangle (corners p), both faces, edges included; Infinity where it does not. */
function meet(o: THREE.Vector3, d: THREE.Vector3, p: readonly number[]): number {
  const ax = held(p[0], 0, p.length), ay = held(p[1], 1, p.length), az = held(p[2], 2, p.length);
  _e1.set(held(p[3], 3, p.length) - ax, held(p[4], 4, p.length) - ay, held(p[5], 5, p.length) - az);
  _e2.set(held(p[6], 6, p.length) - ax, held(p[7], 7, p.length) - ay, held(p[8], 8, p.length) - az);
  const det = _e1.dot(_pv.crossVectors(d, _e2));
  if (det === 0) return Infinity;
  const u = _tv.set(o.x - ax, o.y - ay, o.z - az).dot(_pv) / det;
  if (u < 0 || u > 1) return Infinity;
  const v = d.dot(_qv.crossVectors(_tv, _e1)) / det;
  if (v < 0 || u + v > 1) return Infinity;
  const t = _e2.dot(_qv) / det;
  return t >= 0 ? t : Infinity;
}

/**
 * The reference: the least t at which the ray meets any triangle of the trees, or of their twins a
 * world away each way round, within far; the triangles meeting it there to a part in a billion, each
 * as `<tree's index>/<triangle>`; and how squarely the ray meets the first of them (|d . n| for its
 * unit normal n). A twin whose plan bounds (the farthest corner of its scan's bounds from its foot)
 * the ray cannot reach is not read.
 */
function reference(trees: readonly PlacedTree[], o: THREE.Vector3, d: THREE.Vector3, far: number): { t: number; tris: Set<string>; square: number } {
  let best = Infinity, tris = new Set<string>(), square = NaN;
  trees.forEach((placed, index) => {
    const s = placed.shape, [lu, , lv] = s.scan.lo, [hu, , hv] = s.scan.hi;
    const radius = Math.hypot(Math.max(-lu, hu), Math.max(-lv, hv)) * s.k;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
      const t = { ...placed, x: placed.x + a * WORLD_SIZE, z: placed.z + b * WORLD_SIZE };
      if (Math.hypot(t.x - o.x, t.z - o.z) - radius > far * Math.hypot(d.x, d.z)) continue;
      for (let tri = 0; tri < s.scan.corners.length / 9; tri++) {
        const p = worldCorners(t, tri), m = meet(o, d, p);
        if (m > far) continue;
        if (best === Infinity || m < best - 1e-9 * best) {
          best = m; tris = new Set([`${String(index)}/${String(tri)}`]);
          square = Math.abs(d.dot(_pv.crossVectors(_e1, _e2).normalize()));
        } else if (Math.abs(m - best) <= 1e-9 * Math.max(1, best)) tris.add(`${String(index)}/${String(tri)}`);
      }
    }
  });
  return { t: best, tris, square };
}

/**
 * Whether woodEntry finds the ray an entry, which must be the reference's: within a part in a billion
 * of its t across the face (along a ray grazing it, rounding across moves the entry along by as much
 * over how squarely it meets it), on one of the triangles meeting it there; and a miss where the
 * reference has none.
 */
function agrees(layout: TreeLayout, o: THREE.Vector3, d: THREE.Vector3, far: number): boolean {
  const want = reference(layout.trees, o, d, far), out = woodEntry(layout, new THREE.Ray(o.clone(), d.clone()), far, newWoodEntry());
  if (want.t === Infinity) {
    expect([out.t, out.tree, out.tri]).toStrictEqual([Infinity, null, -1]);
    return false;
  }
  expect(Math.abs(out.t - want.t) * want.square).toBeLessThanOrEqual(1e-9 * Math.max(1, want.t));
  expect(out.tree).not.toBeNull();
  expect(want.tris.has(`${String(layout.trees.findIndex(t => t === out.tree))}/${String(out.tri)}`)).toBe(true);
  return true;
}

describe("over generated rays round a scanned trunk, the hash walk meets the reference", () => {
  // the first scan, turned, at the scale the world draws it; a ray from round it to every side, a third
  // of them grazing its bark: from a bark point nudged out along the face, along the face with a
  // shade of it inward or outward
  const placed: PlacedTree = { i: 0, j: 0, x: 3, y: -0.4, z: -2, shape: standTree(held(SCANS[0], 0, SCANS.length), SCALE, 0.7) };
  const layout = new TreeLayout([placed]), s = placed.shape, rnd = seededRandom(1129);
  const span = Math.max(...s.scan.hi.map((h, k) => Math.abs(h - held(s.scan.lo[k], k, s.scan.lo.length)))) * s.k;

  test("every ray's entry is the reference's to a part in a billion, on a triangle meeting it there, and misses are misses", () => {
    let hits = 0, misses = 0, grazes = 0;
    const o = new THREE.Vector3(), d = new THREE.Vector3();
    for (let n = 0; n < 240; n++) {
      if (n % 3 === 0) {
        // a bark point: a corner-weighted point of a random triangle, nudged out along its face
        const tri = Math.floor(rnd() * (s.scan.corners.length / 9)), p = worldCorners(placed, tri);
        const a = rnd(), b = rnd() * (1 - a), w = (k: number): number => held(p[k], k, p.length) * (1 - a - b) + held(p[3 + k], 3 + k, p.length) * a + held(p[6 + k], 6 + k, p.length) * b;
        const f = held(s.scan.normals[tri * 3], tri * 3, s.scan.normals.length), fh = held(s.scan.normals[tri * 3 + 1], tri * 3 + 1, s.scan.normals.length), fv = held(s.scan.normals[tri * 3 + 2], tri * 3 + 2, s.scan.normals.length);
        const face = new THREE.Vector3(s.cos * f - s.sin * fv, fh, s.sin * f + s.cos * fv);
        const nudge = 1e-6 + rnd() * 1e-3;
        o.set(w(0), w(1), w(2)).addScaledVector(face, nudge);
        // along the face, a shade inward or outward of it
        d.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
        d.addScaledVector(face, -d.dot(face)).normalize().addScaledVector(face, (rnd() - 0.5) * 0.02);
      } else {
        const r = span * (0.6 + rnd()), a = rnd() * 2 * Math.PI;
        o.set(placed.x + r * Math.cos(a), placed.y + rnd() * span, placed.z + r * Math.sin(a));
        d.set(placed.x - o.x + (rnd() - 0.5) * span, placed.y + rnd() * span - o.y, placed.z - o.z + (rnd() - 0.5) * span).normalize();
      }
      if (layout.insideWood(o.x, o.y, o.z, 0)) continue;
      if (n % 3 === 0) grazes++;
      // within the reach woodEntry answers: half the world in plan
      if (agrees(layout, o, d, Math.min(span * 2, WORLD_HALF / Math.hypot(d.x, d.z)) * rnd())) hits++;
      else misses++;
    }
    expect(hits).toBeGreaterThan(40);
    expect(misses).toBeGreaterThan(20);
    expect(grazes).toBeGreaterThan(40);
  });

  test("rays along the axes from the hash's cube faces, edges and corners, round the scan unturned at another scale", () => {
    // Codex's review of 02:05: a ray with zero direction components, from a point on a cube's face
    // (one coordinate on a cube boundary), edge (two) or corner (three), walks the cubes along those
    // boundaries. Unturned, the scan's axes are the world's, so a world boundary is a scan one
    const flat: PlacedTree = { i: 0, j: 0, x: -7, y: 0.3, z: 11, shape: standTree(held(SCANS[0], 0, SCANS.length), 3.9, 0) };
    const one = new TreeLayout([flat]), f = flat.shape, foot = [flat.x, flat.y, flat.z];
    const boundary = (k: number, q: number): number => held(foot[k], k, foot.length) + Math.round((q - held(foot[k], k, foot.length)) / (HASH_CELL * f.k)) * HASH_CELL * f.k;
    let hits = 0, misses = 0;
    for (let n = 0; n < 240; n++) {
      // along one axis or two, either way
      const axis = Math.floor(rnd() * 3), axes = n % 2 === 0 ? [axis] : [0, 1, 2].filter(k => k !== axis);
      const d = new THREE.Vector3(...[0, 1, 2].map(k => (axes.includes(k) ? (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd()) : 0)));
      // from up to 0.3 scan metres back along it from a corner-weighted point of a random triangle,
      // then n % 3 + 1 of its coordinates moved onto the nearest cube boundary: along the ray where d
      // runs that way, else across it by up to half a cube, so the ray lies in that boundary's plane
      const tri = Math.floor(rnd() * (f.scan.corners.length / 9)), p = worldCorners(flat, tri), a = rnd(), b = rnd() * (1 - a);
      const q = [0, 1, 2].map(k => held(p[k], k, p.length) * (1 - a - b) + held(p[3 + k], 3 + k, p.length) * a + held(p[6 + k], 6 + k, p.length) * b - d.getComponent(k) * rnd() * 0.3 * f.k);
      const on = new Set([0, 1, 2].sort(() => rnd() - 0.5).slice(0, (n % 3) + 1));
      const o = new THREE.Vector3(...q.map((v, k) => (on.has(k) ? boundary(k, v) : v)));
      if (one.insideWood(o.x, o.y, o.z, 0)) continue;
      // up to 4 scan metres along, within half the world in plan
      const far = Math.min(4 * f.k, WORLD_HALF / Math.hypot(d.x, d.z)) * rnd();
      if (agrees(one, o, d, far)) hits++;
      else misses++;
    }
    expect(hits).toBeGreaterThan(40);
    expect(misses).toBeGreaterThan(20);
  });
});

describe("the trees a ray is asked of", () => {
  test("a ray from a cell no tree is listed in reaches a tree two cells along it", () => {
    // the mushroom's wood spans 0.2 scan metres, some 112 units at SCALE, so a tree 400 along x is
    // listed nowhere near the origin's cell
    const far = { ...tree(standTree(mushroom(), SCALE, 0)), x: 400 }, layout = new TreeLayout([far]);
    expect(layout.nearWood(0, 0)).toStrictEqual([]);
    const out = woodEntry(layout, new THREE.Ray(new THREE.Vector3(0, 30, 0), new THREE.Vector3(1, 0, 0)), 500, newWoodEntry());
    // the post's -x face stands 28 short of the tree's foot
    expect(out.tree).toBe(far);
    // its corners are float32s: the face lies fround(0.05) scan metres out, some 4e-7 past 28
    expect(Math.abs(out.t - (400 - Math.fround(0.05) * far.shape.k))).toBeLessThan(1e-9 * 372);
    expect(near([out.fx, out.fy, out.fz], [-1, 0, 0], MESH)).toBe(true);
    expect(out.cubes).toBeGreaterThan(0);
    expect(out.tested).toBeGreaterThan(0);
  });

  test("across the world's wrap: a tree just inside one edge, from a point just inside the other, the nearer way round", () => {
    const half = WORLD_SIZE / 2, edge = { ...tree(standTree(mushroom(), SCALE, 0)), x: half - 40 }, layout = new TreeLayout([edge]);
    // 5 inside the -x edge, looking -x: the tree's twin's +x face is 40 - 28 + 5 = 17 along
    const out = woodEntry(layout, new THREE.Ray(new THREE.Vector3(-half + 5, 30, 0), new THREE.Vector3(-1, 0, 0)), 60, newWoodEntry());
    expect(out.tree).toBe(edge);
    expect(Math.abs(out.t - (45 - Math.fround(0.05) * edge.shape.k))).toBeLessThan(1e-9 * 17);
    expect(near([out.fx, out.fy, out.fz], [1, 0, 0], MESH)).toBe(true);
  });

  test("across the wrap the other way, and along z both ways: the tree's twin met the nearer way round", () => {
    const half = WORLD_SIZE / 2, k = Math.fround(0.05) * standTree(mushroom(), SCALE, 0).k;
    // just inside the -x edge, from 5 inside the +x edge looking +x: the twin's -x face 17 along
    const west = { ...tree(standTree(mushroom(), SCALE, 0)), x: -half + 40 }, w = new TreeLayout([west]);
    const east = woodEntry(w, new THREE.Ray(new THREE.Vector3(half - 5, 30, 0), new THREE.Vector3(1, 0, 0)), 60, newWoodEntry());
    expect(east.tree).toBe(west);
    expect(Math.abs(east.t - (45 - k))).toBeLessThan(1e-9 * 17);
    expect(near([east.fx, east.fy, east.fz], [-1, 0, 0], MESH)).toBe(true);
    // the same along z, each way
    for (const [z, way] of [[half - 40, -1], [-half + 40, 1]] as const) {
      const at = { ...tree(standTree(mushroom(), SCALE, 0)), z }, layout = new TreeLayout([at]);
      const out = woodEntry(layout, new THREE.Ray(new THREE.Vector3(0, 30, way * (half - 5)), new THREE.Vector3(0, 0, way)), 60, newWoodEntry());
      expect(out.tree).toBe(at);
      expect(Math.abs(out.t - (45 - k))).toBeLessThan(1e-9 * 17);
      expect(near([out.fx, out.fy, out.fz], [0, 0, -way], MESH)).toBe(true);
    }
  });

  test("of trees standing along the ray, the nearest entered, each way along it, against the reference", () => {
    // three mushrooms along x, turned and scaled apart, their posts at 200, 400 and 600: from 0 along +x
    // the first is entered at its post's -x face, 28 short of its foot unturned; from 700 along -x the
    // last at its +x face
    const trees = ([[200, 0, SCALE], [400, 0.5, 3.9], [600, 1.1, 4.4]] as const).map(([x, turn, scale]) => ({ ...tree(standTree(mushroom(), scale, turn)), x }));
    const layout = new TreeLayout(trees);
    const ahead = woodEntry(layout, new THREE.Ray(new THREE.Vector3(0, 30, 0), new THREE.Vector3(1, 0, 0)), 800, newWoodEntry());
    expect(ahead.tree).toBe(trees[0]);
    expect(Math.abs(ahead.t - (200 - Math.fround(0.05) * held(trees[0], 0, trees.length).shape.k))).toBeLessThan(1e-9 * 172);
    expect(agrees(layout, new THREE.Vector3(0, 30, 0), new THREE.Vector3(1, 0, 0), 800)).toBe(true);
    const back = woodEntry(layout, new THREE.Ray(new THREE.Vector3(700, 30, 0), new THREE.Vector3(-1, 0, 0)), 800, newWoodEntry());
    expect(back.tree).toBe(trees[2]);
    expect(agrees(layout, new THREE.Vector3(700, 30, 0), new THREE.Vector3(-1, 0, 0), 800)).toBe(true);
    // off the posts' line, under the caps, slanting across all three
    expect(agrees(layout, new THREE.Vector3(0, 90, 40), new THREE.Vector3(1, 0.01, -0.05), 800)).toBe(true);
  });

  test("no tree, no entry, and no work", () => {
    const out = woodEntry(new TreeLayout([]), new THREE.Ray(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, -1, 0)), 10, newWoodEntry());
    expect([out.t, out.tree, out.tri, out.cubes, out.tested]).toStrictEqual([Infinity, null, -1, 0, 0]);
  });

  test("a ray reaching past half the world in plan is refused by name, its direction's length counted; one straight down with none is asked at its origin", () => {
    const layout = new TreeLayout([tree(standTree(mushroom(), SCALE, 0))]);
    const reach = (o: THREE.Vector3, d: THREE.Vector3, far: number): (() => WoodEntry) => () => woodEntry(layout, new THREE.Ray(o, d), far, newWoodEntry());
    expect(reach(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), Infinity))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching Infinity along (1, 0, 0) runs Infinity in plan, past half the world's 1000");
    // Codex's review of 02:05: from beside the post along +x for 2000, which would next enter the
    // tree's twin a world along, at x 1972
    expect(reach(new THREE.Vector3(28.3, 40, 0), new THREE.Vector3(1, 0, 0), 2000))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching 2000 along (1, 0, 0) runs 2000 in plan, past half the world's 1000");
    // a direction of length 5 in plan (3, 4) reaching 200.5 runs 1002.5; reaching 200, exactly 1000, is asked
    expect(reach(new THREE.Vector3(28.3, 40, 0), new THREE.Vector3(3, -1, 4), 200.5))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching 200.5 along (3, -1, 4) runs 1002.5 in plan, past half the world's 1000");
    expect(reach(new THREE.Vector3(28.3, 40, 0), new THREE.Vector3(3, -1, 4), 200)().t).toBe(Infinity);
    expect(reach(new THREE.Vector3(28.3, 40, 0), new THREE.Vector3(1, 0, 0), NaN))
      .toThrow("WOOD_ENTRY_PAST_HALF_WORLD: a ray reaching NaN along (1, 0, 0) runs NaN in plan, past half the world's 1000");
    // up the post's axis from under the cap's middle: inside the post, so from beside it, at x 30
    const up = woodEntry(layout, new THREE.Ray(new THREE.Vector3(30, 40, 0), new THREE.Vector3(0, 1, 0)), 60, newWoodEntry());
    expect(Math.abs(up.t - (Math.fround(0.15) * held(layout.trees[0], 0, layout.trees.length).shape.k - 40))).toBeLessThan(1e-9 * 44);
    expect(near([up.fx, up.fy, up.fz], [0, -1, 0], MESH)).toBe(true);
  });
});
