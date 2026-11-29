/**
 * The trunk meshes as the game ships them (src/assets/trees/*.trunk.bin), read through decodeTrunk and
 * stood in the soil as tree-layout.ts stands them: each is one shell, open only at its cut, that never
 * passes through itself, so the bark search's side of a point, taken from the face nearest it, is the
 * side the shell puts it on. The triangle and cut counts were measured independently on the stood
 * scans by the climbing harness (board task 389b1076, tests/climb/mesh-solid.test.ts in its worktree),
 * island_tree_02's less the back-to-back pair it found at scan height 2.13 m.
 */
import { describe, expect, test } from "vitest";
import islandTree01 from "../src/assets/trees/island_tree_01.trunk.bin?inline";
import islandTree02 from "../src/assets/trees/island_tree_02.trunk.bin?inline";
import { BURIED, SOIL_LINE } from "../src/tree-layout.js";
import { dataUrlBytes, decodeTrunk, standInSoil } from "../src/tree-scan.js";
import { held } from "../src/util.js";
import { crossings, weld } from "../scripts/trunk-repair.js";

const SHIPPED = [
  { id: "island_tree_01", bin: islandTree01, soil: SOIL_LINE.island_tree_01, triangles: 33608, cut: 72 },
  { id: "island_tree_02", bin: islandTree02, soil: SOIL_LINE.island_tree_02, triangles: 26322 - 2, cut: 64 },
] as const;

describe("the shipped trunks", () => {
  for (const s of SHIPPED) {
    test(`${s.id} is one shell wound one way, open only at its cut, that never crosses itself`, () => {
      const m = standInSoil(decodeTrunk(dataUrlBytes(s.bin)), s.soil, BURIED), w = weld(m.positions), walked = new Map<string, number>();
      for (let t = 0; t < m.indices.length / 3; t++) {
        for (let k = 0; k < 3; k++) {
          // the welded vertex of corner c of triangle t
          const welded = (c: number): number => { const q = 3 * t + c, v = held(m.indices[q], q, m.indices.length); return held(w[v], v, w.length); };
          const edge = `${welded(k)} ${welded((k + 1) % 3)}`, times = walked.get(edge);
          walked.set(edge, times === undefined ? 1 : times + 1);
        }
      }
      const open = [...walked.keys()].filter(e => !walked.has(e.split(" ").reverse().join(" ")));
      expect({ triangles: m.indices.length / 3, mostWalked: Math.max(...walked.values()), cut: open.length, crossing: crossings(m, w) })
        .toStrictEqual({ triangles: s.triangles, mostWalked: 1, cut: s.cut, crossing: [] });
    });
  }
});
