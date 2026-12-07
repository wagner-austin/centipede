/**
 * The trunk meshes as the game ships them (src/assets/trees/*.trunk.bin), read through decodeTrunk and
 * stood in the soil as tree-layout.ts stands them: stood, each is one shell, open only at its cut, that
 * never passes through itself, so the bark search's side of a point, taken from the face nearest it, is
 * the side the shell puts it on. The triangle and cut counts were measured independently on the stood
 * scans by the climbing harness (board task 389b1076, tests/climb/mesh-solid.test.ts in its worktree),
 * island_tree_02's less the back-to-back pair it found at scan height 2.13 m. The game's own mesh,
 * SCANS' with its cut closed (closeCut), walks every edge once each way: a loop of n corners adds a
 * skirt of 2 n triangles and a floor of n - 2, still crossing nothing.
 */
import { describe, expect, test } from "vitest";
import islandTree01 from "../src/assets/trees/island_tree_01.trunk.bin?inline";
import islandTree02 from "../src/assets/trees/island_tree_02.trunk.bin?inline";
import islandTree03 from "../src/assets/trees/island_tree_03.trunk.bin?inline";
import quiverTree01 from "../src/assets/trees/quiver_tree_01.trunk.bin?inline";
import { ORIGIN_START } from "../src/start.js";
import { BURIED, SCANS, SOIL_LINE, TreeLayout, placeTrees } from "../src/tree-layout.js";
import { WORLD_SEED } from "../src/world.js";
import { dataUrlBytes, decodeTrunk, standInSoil, weld, type TrunkMesh } from "../src/tree-scan.js";
import { held } from "../src/util.js";
import { crossings } from "../scripts/trunk-repair.js";
import { SOIL_LOW } from "./terrain-hand.js";

const SHIPPED = [
  { id: "island_tree_01", bin: islandTree01, soil: SOIL_LINE.island_tree_01, triangles: 33792, cut: 80 },
  { id: "quiver_tree_01", bin: quiverTree01, soil: SOIL_LINE.quiver_tree_01, triangles: 36052, cut: 82 },
  { id: "island_tree_03", bin: islandTree03, soil: SOIL_LINE.island_tree_03, triangles: 19262, cut: 164 },
  { id: "island_tree_02", bin: islandTree02, soil: SOIL_LINE.island_tree_02, triangles: 26451, cut: 61 },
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
    test(`${s.id} stood is one shell wound one way, open only at its cut`, () => {
      // The stood mesh is a strict subset of the closed mesh checked for crossings below, so zero crossings on closed proves zero on stood too.
      expect(shell(standInSoil(decodeTrunk(dataUrlBytes(s.bin)), s.soil, BURIED), false))
        .toStrictEqual({ triangles: s.triangles, mostWalked: 1, cut: s.cut, crossing: [] });
    });

    test(`${s.id} as the game holds it is closed, its floor BURIED under its lowest bark, and still crosses nothing`, () => {
      const scan = held(SCANS[k], k, SCANS.length), m = scan.mesh, stood = standInSoil(decodeTrunk(dataUrlBytes(s.bin)), s.soil, BURIED);
      expect(scan.id).toBe(s.id);
      expect(shell(m, true)).toStrictEqual({ triangles: s.triangles + 3 * s.cut - 2, mostWalked: 1, cut: 0, crossing: [] });
      // the stood trunk's vertices come first, as they were, and then one copy a corner of the cut
      const n = stood.positions.length / 3;
      expect(m.positions.subarray(0, 3 * n)).toStrictEqual(stood.positions);
      expect(m.positions.length / 3).toBe(n + s.cut);
      let lowest = Infinity;
      for (let v = 0; v < n; v++) lowest = Math.min(lowest, held(stood.positions[3 * v + 1], 3 * v + 1, stood.positions.length));
      for (let v = n; v < n + s.cut; v++) expect(held(m.positions[3 * v + 1], 3 * v + 1, m.positions.length)).toBe(Math.fround(lowest - BURIED));
    });
  }
});

describe("the closed cuts of the world's trees", () => {
  test("stand wholly under the lowest the drawn soil can be, so nothing of them is ever seen", () => {
    // a skirt or floor triangle is no higher than its highest corner, and the soil never under SOIL_LOW
    const layout = new TreeLayout(placeTrees(WORLD_SEED, ORIGIN_START));
    expect(layout.trees).toHaveLength(48);
    for (const t of layout.trees) {
      const scan = t.shape.scan, scanIndex = SCANS.indexOf(scan);
      const s = held(SHIPPED[scanIndex], scanIndex, SHIPPED.length);
      const from = standInSoil(decodeTrunk(dataUrlBytes(s.bin)), s.soil, BURIED).indices.length;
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
