/**
 * Climbable boulders of varying sizes (src/boulders.ts, board task fa24658b): closed manifold shell
 * topology, varied size progression, start/route/tree clearance, and SurfaceKind.Boulder queries.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { crossings } from "../scripts/trunk-repair.js";
import {
  BOULDER_BURIAL, BOULDER_ID_BASE, BOULDER_SPECS, boulderScans, isBoulderId, placeBoulders,
} from "../src/boulders.js";
import { Ground } from "../src/ground.js";
import { ROUTES } from "../src/routes.js";
import { ORIGIN_START } from "../src/start.js";
import { Surface, SurfaceKind, climbKind, isClimbSurface, newCastHit, newSurfaceHit } from "../src/surface.js";
import { wrapCoord } from "../src/terrain.js";
import { LOAD_MARGIN } from "../src/tree-field.js";
import { TreeLayout, blocksStart, placeTrees } from "../src/tree-layout.js";
import { treeParts } from "../src/tree-mesh.js";
import { weld } from "../src/tree-scan.js";
import { newWallHit, standTree } from "../src/tree-shape.js";
import { held } from "../src/util.js";

describe("climbable boulder scans and placement", () => {
  test("every boulder archetype is one closed, manifold, non-self-intersecting shell buried below soil", () => {
    const scans = boulderScans();
    expect(scans.length).toBe(BOULDER_SPECS.length);
    const heights: number[] = [];
    for (const [k, scan] of scans.entries()) {
      const spec = held(BOULDER_SPECS[k], k, BOULDER_SPECS.length);
      expect(scan.id).toBe(spec.id);
      expect(isBoulderId(scan.id)).toBe(true);
      expect(isBoulderId("island_tree_01")).toBe(false);
      const m = scan.mesh;
      const w = weld(m.positions);
      const walked = new Map<string, number>();
      for (let t = 0; t < m.indices.length / 3; t++) {
        for (let c = 0; c < 3; c++) {
          const a = held(w[held(m.indices[t * 3 + c], t * 3 + c, m.indices.length)], 0, w.length);
          const b = held(w[held(m.indices[t * 3 + ((c + 1) % 3)], t * 3 + ((c + 1) % 3), m.indices.length)], 0, w.length);
          const key = `${a} ${b}`;
          walked.set(key, (walked.get(key) ?? 0) + 1);
        }
      }
      const open = [...walked.keys()].filter(e => !walked.has(e.split(" ").reverse().join(" ")));
      expect(open).toStrictEqual([]);
      expect(Math.max(...walked.values())).toBe(1);
      expect(crossings(m, w)).toStrictEqual([]);
      expect(scan.lo[1]).toBeCloseTo(-BOULDER_BURIAL, 5);
      expect(scan.hi[1]).toBeCloseTo(spec.height, 5);
      heights.push(scan.hi[1]);
    }
    // Varying sizes from medium boulder to giant outcrop (strictly ascending heights)
    expect(heights[3]).toBeGreaterThan(held(heights[0], 0, heights.length) * 2.5);
    for (let i = 1; i < heights.length; i++) {
      expect(held(heights[i], i, heights.length)).toBeGreaterThan(held(heights[i - 1], i - 1, heights.length));
    }
  });

  test("places varied boulders across groves and around spawn while clearing routes, open floor, trees, and each other", () => {
    const trees = placeTrees(0, ORIGIN_START);
    const boulders = placeBoulders(0, ORIGIN_START, trees);
    expect(boulders.length).toBeGreaterThanOrEqual(30);
    // All four varied archetypes are placed near spawn
    const nearSpawn = boulders.filter(b => Math.hypot(b.x, b.z) < 85);
    expect(new Set(nearSpawn.map(b => b.shape.scan.id)).size).toBe(4);
    expect(held(boulders[0], 0, boulders.length).i).toBe(BOULDER_ID_BASE);

    const treeLayout = new TreeLayout(trees);
    const hit = newWallHit();
    const open = ROUTES.get("open");
    if (open === undefined) throw new Error("missing open route");
    for (const [idx, b] of boulders.entries()) {
      expect(blocksStart(Math.hypot(b.x, b.z), b.shape.footprint)).toBe(false);
      expect(Math.hypot(wrapCoord(b.x - open.x), wrapCoord(b.z - open.z)) - b.shape.footprint).toBeGreaterThan(LOAD_MARGIN);
      expect(treeLayout.wall(b.x, b.z, false, hit).dist).toBeGreaterThanOrEqual(b.shape.footprint + 8);
      for (let j = idx + 1; j < boulders.length; j++) {
        const other = held(boulders[j], j, boulders.length);
        expect(Math.hypot(wrapCoord(b.x - other.x), wrapCoord(b.z - other.z))).toBeGreaterThanOrEqual(b.shape.footprint + other.shape.footprint + 10);
      }
    }

    // Skipping branches when a showcase candidate overlaps open route, non-open routes, start clearance, trees, or another boulder
    const nearOpen = placeBoulders(0, open, trees);
    expect(nearOpen.filter(b => Math.hypot(wrapCoord(b.x - open.x), wrapCoord(b.z - open.z)) < 100).length).toBe(0);
    const crossing = ROUTES.get("crossing");
    if (crossing === undefined) throw new Error("missing crossing route");
    // Place start so START_BOULDERS[0] (angle -0.95, dist 38) lands directly on crossing route
    const hitsCrossing = placeBoulders(0, {
      x: crossing.x - Math.sin(-0.95) * 38,
      z: crossing.z - Math.cos(-0.95) * 38,
      heading: 0,
    }, []);
    expect(hitsCrossing.some(b => Math.hypot(wrapCoord(b.x - crossing.x), wrapCoord(b.z - crossing.z)) < 5)).toBe(false);
    const otherPrimary = trees.find(t => t.i < 4 && !(t.i === 2 && t.j === 2));
    if (otherPrimary === undefined) throw new Error("missing non-start primary tree");
    // Duplicate grove primary exercises boulder-vs-boulder spacing rejection; placing start nearby exercises blocksStart
    const dup = placeBoulders(0, { x: otherPrimary.x + 55, z: otherPrimary.z, heading: 0 }, [otherPrimary, otherPrimary]);
    expect(dup.length).toBeGreaterThan(0);
    const own = held(trees[0], 0, trees.length);
    const crowded = placeBoulders(0, { x: own.x + 25, z: own.z + 25, heading: 0 }, trees);
    expect(crowded.length).toBeGreaterThan(0);
  });

  test("Surface.nearest, Surface.cast, and treeParts classify boulders as SurfaceKind.Boulder single-part meshes", () => {
    const scans = boulderScans();
    const scan = held(scans[0], 0, scans.length);
    const boulder = { i: BOULDER_ID_BASE, j: 0, x: 40, y: 0, z: 40, shape: standTree(scan, 0.5, 0) };
    const layout = new TreeLayout([boulder]);
    const ground = new Ground(layout);
    const surface = new Surface(ground);
    const topY = scan.hi[1] * boulder.shape.k;

    const near = surface.nearest(40, topY + 0.4, 40, 2, newSurfaceHit());
    expect(near.kind).toBe(SurfaceKind.Boulder);
    expect(near.gap).toBeGreaterThan(0);
    expect(near.gap).toBeLessThan(1);

    const ray = new THREE.Ray(new THREE.Vector3(40, topY + 2, 40), new THREE.Vector3(0, -1, 0));
    const cast = surface.cast(ray, 6, newCastHit());
    if (cast === null) throw new Error("expected boulder cast hit");
    expect(cast.kind).toBe(SurfaceKind.Boulder);
    expect(cast.tree).toBe(boulder);

    expect(isClimbSurface(SurfaceKind.Boulder)).toBe(true);
    expect(isClimbSurface(SurfaceKind.Bark)).toBe(true);
    expect(isClimbSurface(SurfaceKind.Soil)).toBe(false);
    expect(climbKind(boulder)).toBe(SurfaceKind.Boulder);
    expect(climbKind(null)).toBe(SurfaceKind.Bark);

    const parts = treeParts(boulder.shape, "tree:1000,0");
    expect(parts.length).toBe(1);
    const first = held(parts[0], 0, parts.length);
    expect(first.component).toBe("boulder");
    expect(first.name).toBe("tree:1000,0:boulder");
    const geo = first.build();
    expect(geo.getIndex()?.count).toBe(scan.mesh.indices.length);
    geo.dispose();
  });
});
