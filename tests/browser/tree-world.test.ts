/**
 * The trees in the running world, each case through the real Game in Chromium and judged against the
 * delivered meshes (bark-oracle.ts near bark, bark-section.ts deep inside it), never the contact queries
 * under test (docs/plans/trees.md, Tests, Integration):
 * - a tree across the world's wrap edge keeps its identity as the centipede walks over the edge, and a
 *   chunk reload beside a tree brings back the same tree and the same chunks;
 * - no boulder, stem, stone or tuft is placed in bark, and no butterfly flies into it;
 * - the start is clear of every tree's bark;
 * - the camera never sits in bark, though its arm would put it there.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import type { Game } from "../../src/game.js";
import { MAX_DIST } from "../../src/camera.js";
import { ROUTES } from "../../src/routes.js";
import { ORIGIN_START, fromStart, type StartPose } from "../../src/start.js";
import { WORLD_HALF, WORLD_SIZE, terrainHeight } from "../../src/terrain.js";
import { START_CELL } from "../../src/tree-layout.js";
import { TRUNK_LOW_SECTORS, treeParts } from "../../src/tree-mesh.js";
import { CONTACT_CAP, GRID_RES, START_CLEAR, newWallHit } from "../../src/tree-shape.js";
import { held } from "../../src/util.js";
import { BARK_TOLERANCE, BarkOracle } from "./bark-oracle.js";
import { BarkSections } from "./bark-section.js";
import { disposeGames, makeGame } from "./page.js";

const DT = 1 / 60;
/**
 * A head 4 short of the world's +x edge facing over it, beside tree 0,2, whose trunk stands 33 from
 * the edge (its foot at x 967, its footprint 27, its contact grid reaching past the edge): 20.4 off
 * its bark, staying at least 20.4 off it walking on to 1040.
 */
const WRAP_START: StartPose = { x: 996, z: 104, heading: Math.PI / 2 };

interface Readers { readonly oracle: BarkOracle; readonly sections: BarkSections }

/**
 * Read into both bark readers every tree mesh the game has built since they last read: each reads a
 * mesh once, where it stands then, so readers made after the last wrap stay true while parts are added.
 */
function refresh(r: Readers, g: Game): Readers {
  const meshes = g.world.trees.meshes();
  r.oracle.index(meshes);
  r.sections.index(meshes);
  return r;
}

/** Both bark readers over the game's tree meshes as they stand now. */
const readers = (g: Game): Readers => refresh({ oracle: new BarkOracle(), sections: new BarkSections() }, g);

/** The solid p is in, near bark or deep in it, or null. */
function inBark(r: Readers, p: THREE.Vector3): string | null {
  const near = r.oracle.inside(p, BARK_TOLERANCE);
  return near !== null ? near : r.sections.inside(p);
}

/** A prop's footprint: its middle and eight points round its edge, each just above the soil there. */
function footprint(x: number, z: number, rad: number): THREE.Vector3[] {
  const out = [new THREE.Vector3(x, terrainHeight(x, z) + 0.05, z)];
  for (let k = 0; k < 8; k++) {
    const px = x + Math.cos((k * Math.PI) / 4) * rad, pz = z + Math.sin((k * Math.PI) / 4) * rad;
    out.push(new THREE.Vector3(px, terrainHeight(px, pz) + 0.05, pz));
  }
  return out;
}

/** A digest of a mesh's built positions in world space: their sum and the sum of their squares. */
function digest(m: THREE.Mesh): number[] {
  m.updateWorldMatrix(true, false);
  const pos = m.geometry.getAttribute("position"), p = new THREE.Vector3(), sum = new THREE.Vector3();
  let squares = 0;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
    sum.add(p);
    squares += p.lengthSq();
  }
  return [sum.x, sum.y, sum.z, squares];
}

describe("a tree across the world's wrap edge", () => {
  test("keeps the same meshes, moved a world over, and the same contact as the centipede walks over the edge", () => {
    const g = makeGame(undefined, WRAP_START);
    g.idle = 10;
    const field = g.world.trees, ground = g.world.ground;
    const edgeTree = [...field.instances.values()].find(i => i.tree.i === 0 && i.tree.j === START_CELL);
    if (edgeTree === undefined) throw new Error(`tree 0,${START_CELL} not built at the wrap start`);
    const before = new Map([...field.instances.values()].map(i => [i, { a: i.a, x: i.group.position.x, meshes: [...i.meshes] }]));
    // contact round the head before, at points a world width over after
    const probes = Array.from({ length: 81 }, (_, k) => [WRAP_START.x - 40 + (k % 9) * 10, WRAP_START.z - 40 + Math.floor(k / 9) * 10] as const);
    const hit = newWallHit();
    const contact = (dx: number): number[] => probes.flatMap(([x, z]) => [ground.surface(x + dx, z), ground.trees.wall(x + dx, z, true, hit).dist, ground.trees.rise(x + dx, z)]);
    const was = contact(0);
    expect(was.some(v => v > 0 && v < 60)).toBe(true);
    let k = 0;
    while (g.wraps === 0 && k++ < 600) g.tick(DT);
    expect(g.wraps).toBe(1);
    expect(g.bug.trail.head.x).toBeLessThan(-WORLD_HALF + 10);
    // every tree built before is the same object, now the twin a world back, its group moved with the world
    for (const [inst, b] of before) {
      expect(field.instances.get(`${inst.tree.i},${inst.tree.j},${b.a - 1},${inst.b}`)).toBe(inst);
      expect(inst.group.position.x).toBeCloseTo(b.x - WORLD_SIZE, 6);
      expect(inst.meshes.slice(0, b.meshes.length)).toStrictEqual(b.meshes);
    }
    // and no tree is drawn twice in one place
    const places = [...field.instances.values()].map(i => `${i.tree.i},${i.tree.j}@${i.group.position.x.toFixed(3)},${i.group.position.z.toFixed(3)}`);
    expect(new Set(places).size).toBe(places.length);
    // the same contact at each twin point, to the rounding of doubles near 1000 (a unit in the last place
    // there is 1.1e-13; the tree's local coordinates are taken from world ones a world width apart)
    const now = contact(-WORLD_SIZE);
    expect(now.length).toBe(was.length);
    now.forEach((v, i) => { expect(v, `contact value ${i}`).toBeCloseTo(held(was[i], i, was.length), 9); });
    // walking on over the edge, beside the tree's bark, nothing of the centipede goes into it;
    // read once the world has wrapped, and the parts built since added as the walk goes
    const r = readers(g);
    for (let n = 0; n < 600; n++) {
      g.tick(DT);
      if (n % 30 === 0) refresh(r, g);
      for (const leg of g.bug.gait.legs) expect(inBark(r, leg.foot), `foot at frame ${n}`).toBeNull();
    }
    const s = g.bug.stats;
    expect([s.legInSurface, s.nonFinite]).toStrictEqual([0, 0]);
    // and the edge tree was built whole as the walk went
    expect(edgeTree.pending.length).toBe(0);
    expect(edgeTree.meshes.length).toBe(treeParts(edgeTree.tree.shape, "edge").length);
  }, 600_000);
});

describe("chunk reloads beside a tree", () => {
  test("bring back the same tree and the same chunk contents when the centipede leaves and returns", () => {
    const start = ROUTES.get("crossing");
    if (start === undefined) throw new Error("no crossing route");
    const g = makeGame(undefined, start);
    g.idle = 10;
    const field = g.world.trees;
    const trunkTree = [...field.instances.values()].find(i => i.tree.i === START_CELL && i.tree.j === START_CELL);
    if (trunkTree === undefined) throw new Error("the start tree is not built");
    const meshes = new Map(trunkTree.meshes.map(m => [m.name, digest(m)]));
    const chunks = new Map([...g.world.chunks.chunks].map(([key, c]) => [key, c.obstacles.map(o => [o.x, o.z, o.r])]));
    // far enough that the start tree is dropped (900 along z puts the focus 699 outside its footprint,
    // past LOAD_MARGIN + UNLOAD_SLACK, 480), then back
    g.carry(0, -900);
    for (let n = 0; n < 60; n++) g.tick(DT);
    expect([...field.instances.values()].some(i => i.tree === trunkTree.tree)).toBe(false);
    expect([...g.world.chunks.chunks.keys()].some(key => chunks.has(key))).toBe(false);
    g.carry(0, 900);
    for (let n = 0; n < 900; n++) g.tick(DT);
    const back = [...field.instances.values()].find(i => i.tree === trunkTree.tree);
    if (back === undefined) throw new Error("the start tree did not come back");
    expect(back).not.toBe(trunkTree);
    expect(back.pending.length).toBe(0);
    expect(new Map(back.meshes.map(m => [m.name, digest(m)]))).toStrictEqual(meshes);
    for (const [key, c] of g.world.chunks.chunks) {
      const was = chunks.get(key);
      if (was !== undefined) expect(c.obstacles.map(o => [o.x, o.z, o.r])).toStrictEqual(was);
    }
    expect([...g.world.chunks.chunks.keys()].filter(key => chunks.has(key)).length).toBeGreaterThan(5);
  }, 600_000);
});

describe("what moves and stands among the trees", () => {
  test("puts no boulder, stem, stone or tuft in bark on any fixed route, and lets no butterfly fly into it", async () => {
    let near = 0, checked = 0;
    for (const start of [ORIGIN_START, ...ROUTES.values(), WRAP_START]) {
      const g = makeGame(undefined, start);
      g.idle = 10;
      const r = readers(g), hit = newWallHit();
      for (const c of g.world.chunks.chunks.values()) {
        const props = [...c.obstacles.map(o => [o.x, o.z, o.r] as const), ...c.stones.map(s => [s.x, s.z, 0.3] as const), ...c.tufts.map(t => [t.x, t.z, t.r] as const)];
        for (const [x, z, rad] of props) {
          for (const p of footprint(x, z, rad)) expect(inBark(r, p), `prop at ${x}, ${z}`).toBeNull();
          checked++;
          if (g.world.ground.trees.wall(x, z, false, hit).dist < rad + 3) near++;
        }
      }
      for (let n = 0; n < 600; n++) {
        g.tick(DT);
        if (n % 60 === 0) refresh(r, g);
        for (const b of g.flock.all) expect(inBark(r, b.pos), `butterfly at frame ${n} from ${start.x}, ${start.z}`).toBeNull();
      }
      await disposeGames();
    }
    // props stand right beside the bark, so the rule keeping them out is what is tested
    expect(checked).toBeGreaterThan(1000);
    expect(near).toBeGreaterThan(10);
  }, 900_000);
});

describe("the start", () => {
  test("is clear of every tree's bark: none above the soil comes within START_CLEAR of the starting body, less a cell", () => {
    const g = makeGame(), { sections } = readers(g);
    // each bark cell's middle stands START_CLEAR (25) plus half a cell off the body; bark over a cell
    // reaches its corners, half a diagonal from its middle, and the bark runs on under the soil, which
    // shows it where the soil lies lower than at the tree's foot: so none above the soil within 25 less
    // one cell at the start tree's scale (1.12)
    expect(START_CLEAR).toBe(25);
    const own = g.world.ground.trees.trees.find(t => t.i === START_CELL && t.j === START_CELL);
    if (own === undefined) throw new Error("no start tree");
    const clear = START_CLEAR - GRID_RES * own.shape.k;
    // bark up to the contact cap over the soil (some 5 units): the limbs high over the start are not
    // what it keeps clear of
    const band = CONTACT_CAP * own.shape.k;
    let probed = 0, near = Infinity;
    for (let x = -30; x <= 30; x += 0.25) for (let z = -40; z <= 30; z += 0.25) {
      const gap = fromStart(x, z), over = sections.barkOver(x, z, terrainHeight(x, z) + band);
      if (over !== null && over.y > terrainHeight(x, z)) near = Math.min(near, gap);
      if (gap > clear) continue;
      probed++;
      expect(sections.inTrunk(x, terrainHeight(x, z) + 0.5, z)).toBeNull();
    }
    expect(probed).toBeGreaterThan(5000);
    expect(near).toBeGreaterThan(clear);
    // and the start tree stands in view ahead, built (how near its bark cells stand is held to within a
    // cell of START_CLEAR by tests/tree-layout.test.ts; soil higher than its foot hides some of them)
    expect(g.world.trees.meshes().filter(m => m.name.startsWith(`tree:${START_CELL},${START_CELL}:trunk-low:`)).length).toBe(TRUNK_LOW_SECTORS);
    for (const leg of g.bug.gait.legs) expect(leg.foot.y - terrainHeight(leg.foot.x, leg.foot.z)).toBeLessThan(0.5);
  });
});

describe("the camera", () => {
  test("never sits in bark, orbiting at full zoom beside the trunk and facing it, though its arm would put it there", async () => {
    // two starts at a bark cliff, on two trees: the foot route, 5 off the start tree's bark, and a head 4
    // off tree 0,0's, across the wrap (tree-contact.test.ts's first sweep start). The crossing route stands 20 off, inside
    // MAX_DIST (26), and its arm was measured never to reach the bark in two turns, so it tests no rule.
    const foot = ROUTES.get("foot");
    if (foot === undefined) throw new Error("no foot route");
    const starts = new Map<string, StartPose>([["foot", foot], ["tree 0,0", { x: 974.1, z: 971.3, heading: -0.314 }]]);
    const wouldBe = new Set<string>();
    for (const [name, start] of starts) {
      const g = makeGame(undefined, start);
      g.idle = 10;
      g.cam.dist = MAX_DIST;
      // the camera moves only when the game draws (render updates it), so every place it ever sits is
      // a drawn frame's: two whole turns at either height, 120 drawn frames on each route
      const r = readers(g), arm = new THREE.Vector3();
      for (let n = 0; n < 120; n++) {
        g.tick(DT);
        g.cam.az = (n / 120) * 4 * Math.PI;
        g.cam.el = n % 30 < 15 ? 0.08 : 0.5;
        g.render(DT);
        if (n % 15 === 0) refresh(r, g);
        expect(inBark(r, g.camera.position), `camera at frame ${n} on ${name}`).toBeNull();
        // where the arm alone would have passed through bark (at MAX_DIST the far end can exit a sapling trunk)
        arm.set(Math.cos(g.cam.el) * Math.sin(g.cam.az), Math.sin(g.cam.el), Math.cos(g.cam.el) * Math.cos(g.cam.az));
        if (!wouldBe.has(name)) {
          for (let t = 4; t <= g.cam.dist; t += 4) {
            if (inBark(r, g.cam.target.clone().addScaledVector(arm, t)) !== null) {
              wouldBe.add(name);
              break;
            }
          }
        }
      }
      await disposeGames();
    }
    // on each route the arm alone would have put it in bark, so the rule holding it out is what is tested
    expect([...wouldBe].sort()).toStrictEqual(["foot", "tree 0,0"]);
  }, 600_000);
});
