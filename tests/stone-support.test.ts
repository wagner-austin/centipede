/**
 * Parts offered to the shared height-field reader (board task 8323859c). A stone with no body
 * height anywhere is redundant, but a zero reading at a query cannot hide nearby positive support.
 * These use real plateau grids and compare inclusion with their raw, nonnegative coefficients.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { pyramidMax, spline } from "../src/grid.js";
import { StoneField, newStoneHit, stoneShape } from "../src/stones.js";
import { TERRAIN_BEND, terrainClears, terrainHeight, terrainRise } from "../src/terrain.js";
import { held } from "../src/util.js";
import { R, plateau } from "./cast-fixtures.js";

const shape = stoneShape(plateau, R);

describe("a stone's nonzero support", () => {
  test("an entirely buried stone offers no part even inside its body-grid square", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0) - 10, 0);
    expect(s.body.every(v => v === 0)).toBe(true);
    for (const r of [0, 0.03, 0.35, 2]) expect(field.within(0, 0, r, [])).toStrictEqual([]);
  });

  test("a zero centre reading cannot remove the part when positive support lies within the disc", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    // The first column lies beyond the blurred ramp; the disc extends from it to the plateau.
    const x = s.box + 0.015, z = 0, r = -x + 0.03;
    expect(field.partAt(s, x, z, { y: 0, sx: 0, sz: 0 }).y).toBe(terrainHeight(x, z));
    expect(field.body(0, 0)).toBeGreaterThan(terrainHeight(0, 0));
    expect(field.within(x, z, r, [])).toContain(s);
    // Nor can the grid's boundary exclude a disc centred just outside it that reaches the plateau.
    expect(field.within(s.box - 0.03, z, -s.box + 0.06, [])).toContain(s);
  });

  test("positive spline coefficients remain reachable through their support, including off their cell centres", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    // spline clips at the grid square. Nonnegative coefficients and a zero outer row/column
    // guarantee every positive coefficient's full 1.5-cell support lies inside that square.
    for (let j = 0; j < s.nB; j++) for (let i = 0; i < s.nB; i++) {
      const coefficient = held(s.body[j * s.nB + i], j * s.nB + i, s.body.length);
      const context = JSON.stringify({ i, j, coefficient, n: s.nB });
      expect(coefficient, context).toBeGreaterThanOrEqual(0);
      if (i === 0 || j === 0 || i === s.nB - 1 || j === s.nB - 1) expect(coefficient, context).toBe(0);
    }
    let points = 0;
    for (let j = 0; j < s.nB; j++) for (let i = 0; i < s.nB; i++) {
      if (held(s.body[j * s.nB + i], j * s.nB + i, s.body.length) <= 0) continue;
      const cx = s.box + (i + 0.5) * 0.03, cz = s.boz + (j + 0.5) * 0.03;
      // Quadratic basis weights are positive at these offsets strictly inside the 1.5-cell
      // support. One positive coefficient proves positive spline height without reading spline.
      for (const [dx, dz] of [[0, 0], [-0.04, 0.04], [0.04, -0.04]] as const) {
        const x = cx + dx, z = cz + dz;
        const context = JSON.stringify({ i, j, coefficient: s.body[j * s.nB + i], x, z,
          box: s.box, boz: s.boz, n: s.nB, dx, dz });
        expect(field.within(x, z, 0, []), context).toContain(s);
        // A disc tangent to this positive point must retain it as well.
        expect(field.within(x + 0.06, z, 0.06, []), context).toContain(s);
        points++;
      }
    }
    expect(points).toBeGreaterThan(100);
  });

  test("riseWithin and fallWithin return TERRAIN_BEND for base and add stone curvature bounds for a stone", () => {
    const field = new StoneField(), s = field.add(shape, 0, terrainHeight(0, 0), 0);
    expect(field.riseWithin(null, 0, 0, 0.5)).toBe(TERRAIN_BEND);
    expect(field.fallWithin(null, 0, 0, 0.5)).toBe(TERRAIN_BEND);
    expect(field.riseWithin(s, 0, 0, 0.5)).toBeGreaterThan(TERRAIN_BEND);
    expect(field.fallWithin(s, 0, 0, 0.5)).toBeGreaterThan(TERRAIN_BEND);

    // partAt(null, x, z, out) returns the bare soil height and slope
    const soil = field.partAt(null, 1.5, -2.5, { y: 0, sx: 0, sz: 0 });
    expect(soil.y).toBeCloseTo(terrainHeight(1.5, -2.5), 12);
    const e = 1e-6;
    expect(soil.sx).toBeCloseTo((terrainHeight(1.5 + e, -2.5) - terrainHeight(1.5 - e, -2.5)) / (2 * e), 6);
    expect(soil.sz).toBeCloseTo((terrainHeight(1.5, -2.5 + e) - terrainHeight(1.5, -2.5 - e)) / (2 * e), 6);
  });

  test("castTop returns the nearest hit across multiple stones and Infinity on a miss", () => {
    const field = new StoneField();
    const y0 = terrainHeight(0, 0), y3 = terrainHeight(3, 0);
    const farStone = field.add(shape, 3, y3, 0);
    const nearStone = field.add(shape, 0, y0, 0);
    const hit = newStoneHit();

    // ray from (-2, y0 + 0.1, 0) along +x enters nearStone before farStone
    const ray = new THREE.Ray(new THREE.Vector3(-2, y0 + 0.1, 0), new THREE.Vector3(1, 0, 0));
    field.castTop(ray, 10, hit);
    expect(hit.stone).toBe(nearStone);
    expect(hit.t).toBeGreaterThan(1);
    expect(hit.t).toBeLessThan(2);
    expect(hit.nx).toBeCloseTo(-1, 6);
    expect([hit.ny, hit.nz]).toStrictEqual([0, 0]);

    // ray from above hits the plateau top with +y normal
    const down = new THREE.Ray(new THREE.Vector3(3, y3 + 1, 0), new THREE.Vector3(0, -1, 0));
    field.castTop(down, 5, hit);
    expect(hit.stone).toBe(farStone);
    expect(hit.t).toBeCloseTo(1 - 0.15, 3);
    expect([hit.nx + 0, hit.ny + 0, hit.nz + 0]).toStrictEqual([0, 1, 0]);

    // ray too short to reach any stone misses with t = Infinity, stone = null
    field.castTop(new THREE.Ray(new THREE.Vector3(-5, y0 + 0.1, 0), new THREE.Vector3(1, 0, 0)), 1, hit);
    expect(hit.t).toBe(Infinity);
    expect(hit.stone).toBeNull();

    // diagonal ray across multiple CELL=4 buckets hits a stone solely in bucket (2, 2)
    const y10 = terrainHeight(10, 10);
    const farDiag = field.add(shape, 10, y10, 10);
    field.castTop(new THREE.Ray(new THREE.Vector3(1, y10 + 0.1, 1), new THREE.Vector3(1, 0, 1)), 12, hit);
    expect(hit.stone).toBe(farDiag);
    expect(hit.t).toBeGreaterThan(8);
    expect(hit.t).toBeLessThan(10);
  });

  test("bodyAt and partAt add stone slope to terrainRise, pick the strictly higher overlapping stone, and keep first on a tie", () => {
    const field = new StoneField();
    const sA = field.add(shape, -0.35, terrainHeight(-0.35, 0), 0);
    const sB = field.add(shape, 0.35, terrainHeight(0.35, 0), 0);
    const out = { y: 0, sx: 0, sz: 0 };
    const e = 1e-6;

    // On sA's flank (where sA dominates sB), bodyAt and partAt match finite differences of body() in both x and z
    const px = -0.75, pz = 0.45;
    field.bodyAt(px, pz, out);
    const fdX = (field.body(px + e, pz) - field.body(px - e, pz)) / (2 * e);
    const fdZ = (field.body(px, pz + e) - field.body(px, pz - e)) / (2 * e);
    expect(Math.abs(out.sx - terrainRise(px, pz, 1, 0))).toBeGreaterThan(0.05);
    expect(Math.abs(out.sz - terrainRise(px, pz, 0, 1))).toBeGreaterThan(0.05);
    expect(out.sx).toBeCloseTo(fdX, 5);
    expect(out.sz).toBeCloseTo(fdZ, 5);

    const part = field.partAt(sA, px, pz, { y: 0, sx: 0, sz: 0 });
    expect(part.sx).toBeCloseTo(fdX, 5);
    expect(part.sz).toBeCloseTo(fdZ, 5);

    // At sA's centre, sB is lower than sA, so sB does not overwrite sA
    const atA = field.bodyAt(-0.35, 0, { y: 0, sx: 0, sz: 0 });
    const partA = field.partAt(sA, -0.35, 0, { y: 0, sx: 0, sz: 0 });
    const partB = field.partAt(sB, -0.35, 0, { y: 0, sx: 0, sz: 0 });
    expect(partA.y).toBeGreaterThan(partB.y);
    expect(atA).toStrictEqual(partA);

    // Find an exact floating-point tie in raw spline height between sA and sB where their x-slopes differ; strict > keeps sA
    const aOut = { y: 0, sx: 0, sz: 0 }, bOut = { y: 0, sx: 0, sz: 0 };
    let tied = false;
    for (let zi = 0; zi < 120 && !tied; zi++) {
      const z = zi * 0.002;
      let lo = -0.35, hi = 0.35;
      for (let step = 0; step < 64; step++) {
        const mid = (lo + hi) / 2;
        spline(sA.body, sA.box, sA.boz, sA.nB, 0.03, mid, z, aOut);
        spline(sB.body, sB.box, sB.boz, sB.nB, 0.03, mid, z, bOut);
        if (aOut.y > 0 && aOut.y === bOut.y && aOut.sx !== bOut.sx) {
          const got = field.bodyAt(mid, z, { y: 0, sx: 0, sz: 0 });
          const wantA = field.partAt(sA, mid, z, { y: 0, sx: 0, sz: 0 });
          const wantB = field.partAt(sB, mid, z, { y: 0, sx: 0, sz: 0 });
          expect(got.sx).toBe(wantA.sx);
          expect(got.sx).not.toBe(wantB.sx);
          tied = true;
          break;
        }
        if (aOut.y > bOut.y) lo = mid; else hi = mid;
      }
    }
    expect(tied).toBe(true);
  });

  test("clears and crossed find stones across CELL=4 bucket boundaries in all directions and with margin", () => {
    // Tall 0.45m plateau so stone top strictly exceeds soil everywhere while half < 2 keeps each stone in a single CELL=4 bucket
    const tallTris = plateau.map((v, idx) => (idx % 3 === 1 && v > 0 ? 0.45 : v));
    const tallShape = stoneShape(tallTris, R);
    const field = new StoneField();
    // Stone strictly inside bucket (2, 2) = [8, 12)^2
    const yHi = terrainHeight(10, 10);
    const sHi = field.add(tallShape, 10, yHi, 10);
    expect(sHi.box).toBeGreaterThanOrEqual(8);
    expect(sHi.boz).toBeGreaterThanOrEqual(8);
    // Stone strictly inside bucket (1, 1) = [4, 8)^2
    const yLo = terrainHeight(6, 6);
    const sLo = field.add(tallShape, 6, yLo, 6);
    expect(sLo.box + sLo.nB * 0.03).toBeLessThan(8);
    expect(sLo.boz + sLo.nB * 0.03).toBeLessThan(8);
    // Stone strictly inside negative bucket (-3, -3) = [-12, -8)^2
    const yNeg = terrainHeight(-10, -10);
    field.add(tallShape, -10, yNeg, -10);

    // Every test asserts terrainClears === true first so crossed() alone is responsible for rejecting the segment.
    const up = new THREE.Vector3(0, 1, 0);
    // Diagonal +x/+z from bucket (0, 0) to bucket (2, 2) hits sHi; -x/-z from (2, 2) to (1, 1) hits sLo
    const pPos = new THREE.Vector3(1, yHi + 0.35, 1), dPos = new THREE.Vector3(1, 0, 1);
    expect(terrainClears(pPos, dPos, 9, 0.02)).toBe(true);
    expect(field.clears(pPos, dPos, 9, 0.02)).toBe(false);
    const pBack = new THREE.Vector3(9.5, yLo + 0.35, 9.5), dBack = new THREE.Vector3(-1, 0, -1);
    expect(terrainClears(pBack, dBack, 4, 0.02)).toBe(true);
    expect(field.clears(pBack, dBack, 4, 0.02)).toBe(false);
    // Negative coordinates: horizontal span from (-10, y, -10) to (-1, y, -1) clears soil everywhere and hits stone at (-10, -10)
    const pNeg = new THREE.Vector3(-10, yNeg + 0.35, -10), dNeg = new THREE.Vector3(1, 0, 1);
    expect(terrainClears(pNeg, dNeg, 9, 0.02)).toBe(true);
    expect(field.clears(pNeg, dNeg, 9, 0.02)).toBe(false);

    // Zero-length tubes reaching sHi in bucket (2, 2) solely via margin = gap = 2.1 along +x (from x=7.9) and +z (from z=7.9)
    const pMaxX = new THREE.Vector3(7.9, terrainHeight(7.9, 10) + 2.1 + 0.02, 10);
    expect(terrainClears(pMaxX, up, 0, 2.1)).toBe(true);
    expect(field.clears(pMaxX, up, 0, 2.1)).toBe(false);
    const pMaxZ = new THREE.Vector3(10, terrainHeight(10, 7.9) + 2.1 + 0.02, 7.9);
    expect(terrainClears(pMaxZ, up, 0, 2.1)).toBe(true);
    expect(field.clears(pMaxZ, up, 0, 2.1)).toBe(false);

    // Zero-length tubes reaching sLo in bucket (1, 1) solely via margin = gap = 2.1 along -x (from x=8.1) and -z (from z=8.1)
    const pMinX = new THREE.Vector3(8.1, terrainHeight(8.1, 6) + 2.1 + 0.02, 6);
    expect(terrainClears(pMinX, up, 0, 2.1)).toBe(true);
    expect(field.clears(pMinX, up, 0, 2.1)).toBe(false);
    const pMinZ = new THREE.Vector3(6, terrainHeight(6, 8.1) + 2.1 + 0.02, 8.1);
    expect(terrainClears(pMinZ, up, 0, 2.1)).toBe(true);
    expect(field.clears(pMinZ, up, 0, 2.1)).toBe(false);
  });

  test("within respects bucket bounds, circular disc vs box corners, deduplication, and 1-cell bentWithin borders", () => {
    const field = new StoneField();
    // s22 strictly in bucket (2, 2); s11 strictly in bucket (1, 1); sSpan straddles x = 4 (buckets (0,0) and (1,0))
    const s22 = field.add(shape, 9.8, terrainHeight(9.8, 9.8), 9.8);
    const s11 = field.add(shape, 6.5, terrainHeight(6.5, 6.5), 6.5);
    const sSpan = field.add(shape, 4, terrainHeight(4, 0), 0);

    // Reaches s22 from bucket (1, 1) via x + r and z + r; reaches s11 from bucket (2, 2) via x - r and z - r
    expect(field.within(7.5, 7.5, 3.0, [])).toContain(s22);
    expect(field.within(8.5, 8.5, 3.0, [])).toContain(s11);
    // Deduplicates a stone straddling two buckets
    expect(field.within(4, 0, 1, [])).toStrictEqual([sSpan]);

    // Circular disc vs axis-aligned box corner around s22:
    // At offset (3.6, 3.6) from a square corner with r = 5.0: hypot ~ 5.09 > 5.0 (outside circle, inside AABB!)
    const side = s22.nB * 0.03;
    const dOut = 3.6, dIn = 3.3, r = 5.0;
    expect(field.within(s22.box - dOut, s22.boz - dOut, r, [])).not.toContain(s22);
    expect(field.within(s22.box - dIn, s22.boz - dIn, r, [])).toContain(s22);
    expect(field.within(s22.box + side + dOut, s22.boz + side + dOut, r, [])).not.toContain(s22);
    expect(field.within(s22.box + side + dIn, s22.boz + side + dIn, r, [])).toContain(s22);

    // 1-cell border of bentWithin: find exact bounding indices along the centre row and centre column
    const mid = Math.floor(s22.nB / 2);
    let minI = s22.nB, maxI = -1, minJ = s22.nB, maxJ = -1;
    for (let i = 0; i < s22.nB; i++) {
      if (held(s22.body[mid * s22.nB + i], mid * s22.nB + i, s22.body.length) > 0) {
        minI = Math.min(minI, i); maxI = Math.max(maxI, i);
      }
    }
    for (let j = 0; j < s22.nB; j++) {
      if (held(s22.body[j * s22.nB + mid], j * s22.nB + mid, s22.body.length) > 0) {
        minJ = Math.min(minJ, j); maxJ = Math.max(maxJ, j);
      }
    }
    const midX = s22.box + (mid + 0.5) * 0.03;
    const midZ = s22.boz + (mid + 0.5) * 0.03;
    // Querying one cell outside each edge with r = 0 still includes the boundary cell via cell(...) ± 1
    // Using +0.25 offset on maxI+1 / maxJ+1 also distinguishes (v - o) / BODY_RES - 0.5 from + 0.5
    expect(field.within(s22.box + (minI - 1 + 0.5) * 0.03, midZ, 0, [])).toContain(s22);
    expect(field.within(s22.box + (maxI + 1 + 0.25) * 0.03, midZ, 0, [])).toContain(s22);
    expect(field.within(midX, s22.boz + (minJ - 1 + 0.5) * 0.03, 0, [])).toContain(s22);
    expect(field.within(midX, s22.boz + (maxJ + 1 + 0.25) * 0.03, 0, [])).toContain(s22);
    // Exact bentWithin bounds: at an off-centre flank cell (i + 0.25, j + 0.25), riseWithin matches
    // pyramidMax over [i-1..i+1] x [j-1..j+1], distinguishing -0.5 from +0.5 and every ±1 offset
    const flankI = minI + 4, flankJ = minJ + 4;
    const fx = s22.box + (flankI + 0.25) * 0.03, fz = s22.boz + (flankJ + 0.25) * 0.03;
    const wantRise = TERRAIN_BEND + pyramidMax(s22.rises, s22.nB, flankI - 1, flankJ - 1, flankI + 1, flankJ + 1);
    expect(field.riseWithin(s22, fx, fz, 0)).toBe(wantRise);
    // And four cells outside each edge (past the level-1 2x2 pyramid block) excludes it
    expect(field.within(s22.box + (minI - 4 + 0.5) * 0.03, midZ, 0, [])).not.toContain(s22);
    expect(field.within(s22.box + (maxI + 4 + 0.5) * 0.03, midZ, 0, [])).not.toContain(s22);
    expect(field.within(midX, s22.boz + (minJ - 4 + 0.5) * 0.03, 0, [])).not.toContain(s22);
    expect(field.within(midX, s22.boz + (maxJ + 4 + 0.5) * 0.03, 0, [])).not.toContain(s22);
  });
});
