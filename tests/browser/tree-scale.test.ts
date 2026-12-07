/**
 * The trees as delivered, measured off their built meshes in a real game in Chromium against
 * docs/plans/trees.md revision 5:
 * - each tree's trunk across against the young tree / sapling the operator chose on 2026-12-05;
 * - each tree's scale against the plan's chosen range;
 * - each trunk's cut, where the scan's own ground was removed, closed by a skirt and floor and under
 *   the soil all round, so no gap shows at its foot.
 *
 * Girth is read as a tape reads it, by the Ancient Tree Inventory's rule, "narrowest girth at or below
 * 1.5m": the least perimeter of the convex hull of the trunk's cross-section at any height from just
 * over the soil at its foot up to 200 units (1.5 m), cut from the delivered triangles
 * (bark-section.ts). At sapling scale the scans fork well below 1.5 m, so a section there takes in
 * the limbs and is no tape's reading. The trunk's across is that girth over pi.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { isBoulderId } from "../../src/boulders.js";
import { terrainHeight } from "../../src/terrain.js";
import { SCALE } from "../../src/tree-layout.js";
import { PartKind } from "../../src/tree-mesh.js";
import { METRE } from "../../src/tree-shape.js";
import { BarkSections, hullPerimeter, solidOf } from "./bark-section.js";
import { makeGame } from "./page.js";

/**
 * Smaller varied young trees / saplings across all four shipped Poly Haven species (board task 795f4884):
 * slender quiver_tree_01 (~7..12 units across), island_tree_01/02 (~20..36), wide gnarled island_tree_03 (~36..58).
 */
const SAPLING_ACROSS = { lo: 6, hi: 65 } as const;
/** Chest height, where a tape is read: 1.5 m. */
const CHEST = 1.5 * METRE;
/** The step between the heights a tape is tried at (units), from TAPE_STEP over the soil up to CHEST. */
const TAPE_STEP = 1;

/** The least hull perimeter of a tree's trunk sections from TAPE_STEP up to scaled CHEST (capped below the crown tip). */
function narrowestGirth(sections: BarkSections, foot: number, scale: number, crownHeight: number): number {
  let least = Infinity;
  const top = Math.min(CHEST, scale * CHEST, crownHeight * 0.8);
  for (let h = TAPE_STEP; h <= top; h += TAPE_STEP) {
    const cuts = sections.section(foot + h);
    expect(cuts.length, `section ${h} over the foot`).toBeGreaterThan(20);
    least = Math.min(least, hullPerimeter(cuts.flatMap(c => [[c.x0, c.z0], [c.x1, c.z1]] as const)));
  }
  return least;
}

/** A mesh as the tree field makes one, for the reader's own checks. */
function part(geo: THREE.BufferGeometry, component: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geo);
  mesh.name = `tree:9,9:${component}:0`;
  mesh.userData["component"] = component;
  mesh.userData["kind"] = PartKind.TrunkLow;
  return mesh;
}

/** Each corner of a tree's delivered triangles, in world coordinates, part by part. */
function drawnCorners(meshes: readonly THREE.Mesh[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const pos = m.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  }
  return out;
}

/** The corners of each shipped scan's cut, as tests/climb/mesh-solid.test.ts counts them. */
const CUT: Readonly<Record<string, number>> = { island_tree_01: 80, quiver_tree_01: 82, island_tree_03: 164, island_tree_02: 61 };

/** Each edge of a tree's delivered triangles that only one triangle uses, its ends welded by position across parts. */
function openEdges(meshes: readonly THREE.Mesh[]): [THREE.Vector3, THREE.Vector3][] {
  const count = new Map<string, { n: number; a: THREE.Vector3; b: THREE.Vector3 }>(), p = new THREE.Vector3();
  const name = (v: THREE.Vector3): string => `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const pos = m.geometry.getAttribute("position"), idx = m.geometry.getIndex();
    if (idx === null) throw new Error(`BARK_MESH_UNINDEXED: ${m.name}`);
    const v = (i: number): THREE.Vector3 => p.fromBufferAttribute(pos, idx.getX(i)).applyMatrix4(m.matrixWorld).clone();
    for (let t = 0; t < idx.count; t += 3) for (let c = 0; c < 3; c++) {
      const a = v(t + c), b = v(t + ((c + 1) % 3)), ka = name(a), kb = name(b), k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const held = count.get(k);
      if (held) held.n++; else count.set(k, { n: 1, a, b });
    }
  }
  return [...count.values()].filter(e => e.n === 1).map(e => [e.a, e.b]);
}

describe("the cross-section reader", () => {
  test("reads a 64-sided tube's girth and inside, and the bark over a point in plan, from their triangles", () => {
    // a tube of radius 10 round the y axis from 0 to 20, its vertices on the circle: a regular 64-gon
    // in section, whose perimeter is 64 x 2 x 10 sin(pi / 64) and whose inradius is 10 cos(pi / 64);
    // each of its 64 sides is two triangles, each cut once
    const tube = part(new THREE.CylinderGeometry(10, 10, 20, 64, 1, true).translate(0, 10, 0), "trunk");
    // a flat sheet of bark 3 up over the square x, z in [20, 24]
    const sheet = part(new THREE.PlaneGeometry(4, 4, 4, 4).rotateX(-Math.PI / 2).translate(22, 3, 22), "sheet");
    const s = new BarkSections();
    s.index([tube, sheet]);
    const cuts = s.section(7).filter(c => c.solid === "tree:9,9:trunk");
    expect(cuts.length).toBe(128);
    expect(hullPerimeter(cuts.flatMap(c => [[c.x0, c.z0], [c.x1, c.z1]] as const))).toBeCloseTo(1280 * Math.sin(Math.PI / 64), 4);
    expect(s.inTrunk(0, 7, 0)).toBe("tree:9,9:trunk");
    expect(s.inTrunk(9.98, 7, 0)).toBe("tree:9,9:trunk");
    expect(s.inTrunk(-9.98, 7, 0.3)).toBe("tree:9,9:trunk");
    expect(s.inTrunk(10.01, 7, 0)).toBeNull();
    expect(s.inTrunk(0, 21, 0)).toBeNull();
    expect(s.inTrunk(0, -1, 0)).toBeNull();
    expect(s.inside(new THREE.Vector3(1, 15, 1))).toBe("tree:9,9:trunk");
    expect(s.inside(new THREE.Vector3(30, 1, 30))).toBeNull();
    expect(s.barkOver(21.5, 22.25)).toStrictEqual({ y: 3, solid: "tree:9,9:sheet" });
    expect(s.barkOver(25, 22)).toBeNull();
    expect(solidOf(sheet)).toBe("tree:9,9:sheet");
    // the hull of a square's corners and a point inside it is the square
    expect(hullPerimeter([[0, 0], [2, 0], [2, 2], [0, 2], [1, 1], [1, 0]])).toBe(8);
  });
});

describe("every tree of the world", () => {
  test("stands a varied sapling trunk across, at its chosen scale, its trunk's cut under the soil all round", () => {
    const g = makeGame(), field = g.world.trees;
    const treesOnly = field.layout.trees.filter(t => !isBoulderId(t.shape.scan.id));
    expect(treesOnly.length).toBe(48);
    // At least 3 distinct tree species stand inside LOAD_MARGIN from spawn (visible multi-species grove on frame 1)
    expect(new Set([...field.instances.values()].filter(i => !isBoulderId(i.tree.shape.scan.id)).map(i => i.tree.shape.scan.id)).size).toBeGreaterThanOrEqual(3);
    const checkedOpen = new Set<string>();
    for (const t of treesOnly) {
      field.fill(t.x, t.z);
      const inst = field.instances.get(`${t.i},${t.j},0,0`);
      if (inst === undefined) throw new Error(`tree ${t.i},${t.j} not built`);
      const name = `tree ${t.i},${t.j} (${t.shape.scan.id})`;
      // its scale, drawn for it from the plan's range
      expect(t.shape.scale).toBeGreaterThanOrEqual(SCALE.lo);
      expect(t.shape.scale).toBeLessThan(SCALE.hi);

      // Verify closed edges and narrowest trunk girth on the first delivered instance of every species (and start tree)
      if (!checkedOpen.has(t.shape.scan.id)) {
        checkedOpen.add(t.shape.scan.id);
        const sections = new BarkSections();
        sections.index(inst.meshes);
        const across = narrowestGirth(sections, t.y, t.shape.scale, t.shape.scan.hi[1] * t.shape.k) / Math.PI;
        expect(across, `${name} across`).toBeGreaterThanOrEqual(SAPLING_ACROSS.lo);
        expect(across, `${name} across`).toBeLessThanOrEqual(SAPLING_ACROSS.hi);
        expect(openEdges(inst.meshes), `${name} is open`).toStrictEqual([]);
      }

      // Every tree's cut floor and skirt lie strictly under the soil at every floor corner (O(N) lookup)
      const corners = drawnCorners(inst.meshes), low = corners.reduce((y, q) => Math.min(y, q.y), Infinity);
      const floor = new Map<string, THREE.Vector3>(), over = new Map<string, number>();
      for (const q of corners) {
        const key = `${q.x} ${q.z}`;
        if (q.y === low) { if (!floor.has(key)) floor.set(key, q); }
        else { const prev = over.get(key); if (prev === undefined || q.y < prev) over.set(key, q.y); }
      }
      expect(floor.size, `${name} floor corners`).toBe(CUT[t.shape.scan.id]);
      for (const [key, f] of floor) {
        const cut = over.get(key) ?? Infinity;
        expect(cut, `${name} cut over ${f.x.toFixed(1)}, ${f.z.toFixed(1)}`).toBeLessThan(terrainHeight(f.x, f.z));
        expect(f.y, `${name} floor at ${f.x.toFixed(1)}, ${f.z.toFixed(1)}`).toBeLessThan(cut);
      }
    }
    expect(checkedOpen.size).toBe(4);
  }, 600_000);
});
