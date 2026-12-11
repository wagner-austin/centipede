/**
 * The trunk meshes as the game ships them (public/trees/trunks/*.trunk.bin), stood in the soil and
 * closed offline by scripts/trees-import.ts: each is one closed shell wound one way that never
 * passes through itself, so the bark search's side of a point, taken from the face nearest it, is
 * the side the shell puts it on. The triangle and cut counts were measured independently on the
 * stood scans by the climbing harness (board task 389b1076), each loop of n corners adding a skirt
 * of 2n triangles and a floor of n - 2 whose vertices lie BURIED under the lowest bark.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { TRUNK_DIR } from "../scripts/trees-import.js";
import { ORIGIN_START } from "../src/start.js";
import { BURIED, SCANS, TreeLayout, placeTrees } from "../src/tree-layout.js";
import { WORLD_SEED } from "../src/world.js";
import { decodeTrunk, weld, type TrunkMesh } from "../src/tree-scan.js";
import { held } from "../src/util.js";
import { crossings } from "../scripts/trunk-repair.js";
import { SOIL_LOW } from "./terrain-hand.js";

const SHIPPED = [
  { id: "island_tree_01", triangles: 33792, cut: 80 },
  { id: "quiver_tree_01", triangles: 36052, cut: 82 },
  { id: "island_tree_03", triangles: 19262, cut: 164 },
  { id: "island_tree_02", triangles: 26451, cut: 61 },
] as const;

/** How many triangles there are, the most times an edge is walked one way, the edges none walks back, and (when asked) pairs that cross. */
function shell(m: TrunkMesh, checkCrossings: boolean): { triangles: number; mostWalked: number; cut: number; crossing: number[][] } {
  const w = weld(m.positions), walked = new Map<string, number>();
  for (let t = 0; t < m.indices.length / 3; t++) {
    for (let k = 0; k < 3; k++) {
      // the welded vertex of corner c of triangle t
      const welded = (c: number): number => { const q = 3 * t + c, v = held(m.indices[q], q, m.indices.length); return held(w[v], v, w.length); };
      const edge = `${welded(k)} ${welded((k + 1) % 3)}`, times = walked.get(edge);
      walked.set(edge, times === undefined ? 1 : times + 1);
    }
  }
  const open = [...walked.keys()].filter(e => !walked.has(e.split(" ").reverse().join(" ")));
  return { triangles: m.indices.length / 3, mostWalked: Math.max(...walked.values()), cut: open.length, crossing: checkCrossings ? crossings(m, w) : [] };
}

describe("the shipped trunks", () => {
  for (const [k, s] of SHIPPED.entries()) {
    test(`${s.id} as shipped is closed, matches the static binary on disk, has its floor BURIED under its lowest bark, and crosses nothing`, () => {
      const scan = held(SCANS[k], k, SCANS.length), m = scan.mesh;
      const disk = decodeTrunk(new Uint8Array(readFileSync(join(TRUNK_DIR, `${s.id}.trunk.bin`))));
      expect(scan.id).toBe(s.id);
      expect(m).toStrictEqual(disk);
      expect(shell(m, true)).toStrictEqual({ triangles: s.triangles + 3 * s.cut - 2, mostWalked: 1, cut: 0, crossing: [] });
      const totalVerts = m.positions.length / 3;
      const stoodVerts = totalVerts - s.cut;
      let lowest = Infinity;
      for (let v = 0; v < stoodVerts; v++) lowest = Math.min(lowest, held(m.positions[3 * v + 1], 3 * v + 1, m.positions.length));
      for (let v = stoodVerts; v < totalVerts; v++) expect(held(m.positions[3 * v + 1], 3 * v + 1, m.positions.length)).toBe(Math.fround(lowest - BURIED));
    });
  }
});

describe("the closed cuts of the world's trees", () => {
  test("stand wholly under the lowest the drawn soil can be, so nothing of them is ever seen", () => {
    const layout = new TreeLayout(placeTrees(WORLD_SEED, ORIGIN_START));
    expect(layout.trees).toHaveLength(48);
    for (const t of layout.trees) {
      const scan = t.shape.scan, scanIndex = SCANS.indexOf(scan);
      const s = held(SHIPPED[scanIndex], scanIndex, SHIPPED.length);
      const from = 3 * s.triangles;
      // the 2 cut skirt and cut - 2 floor triangles' corners, all read
      expect(scan.mesh.indices.length - from).toBe(3 * (3 * s.cut - 2));
      // every corner of the skirt and floor: the cut's own, and their copies under it
      let high = -Infinity;
      for (let q = from; q < scan.mesh.indices.length; q++) {
        const index = 3 * held(scan.mesh.indices[q], q, scan.mesh.indices.length) + 1;
        high = Math.max(high, t.y + held(scan.mesh.positions[index], index, scan.mesh.positions.length) * t.shape.k);
      }
      expect(high).toBeLessThan(SOIL_LOW);
    }
  });
});
