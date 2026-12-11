/**
 * The forest floor's contents, made in square chunks around the centipede as it goes.
 *
 * The world is WORLD_SIZE across and wraps. A chunk's contents (boulders, seedlings, low stones,
 * grass, leaf litter, grit) are drawn from a generator seeded by its index reduced round the world,
 * so the chunk you meet after walking all the way across is the one you started beside, and the
 * world can be shifted back by WORLD_SIZE under the centipede without anything changing on screen.
 *
 * Only the chunks near the focus exist: VIEW chunks out are drawn (past that the haze has the
 * ground), SOLID chunks out also have their stones' climbing surfaces built. Building is queued and
 * done a piece per frame, nearest first, so walking never stalls on it.
 *
 * Every obstacle a chunk holds is kept at least half the gap from its sides, so two obstacles in
 * neighbouring chunks always leave a gap the centipede fits through, as two in one chunk do. Nothing a
 * chunk places stands on any tree's bark (tree-layout.ts), and a chunk a tree
 * partly covers holds that much less, so its free floor is no more crowded than open floor.
 */
import * as THREE from "three";
import { gravelMaterial, limitGravel } from "./gravel-detail.js";
import { canvasTexture } from "./canvas.js";
import { litterCanvas, litterGeometry, LITTER_TINTS } from "./litter.js";
import { grassMaterial, grassMesh, seedlingModels, type Grass, type SeedlingSet, type Tuft } from "./flora.js";
import { rockEnvelope, rockGeometry, trianglesAt, type Obstacle } from "./rocks.js";
import type { Ground } from "./ground.js";
import { startGap, type StartPose } from "./start.js";
import { WALL_CLEARANCE } from "./steering.js";
import { stoneShape, type Stone, type StoneShape } from "./stones.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "./terrain.js";
import type { TreeLayout } from "./tree-layout.js";
import { newWallHit, type WallHit } from "./tree-shape.js";
import { held, makeNoise3, mergePlaced, type Placed, type Uniform } from "./util.js";
import { fnv1a32 } from "./world/hash.js";
import { seededRandom } from "./world/random.js";

export const CHUNK = 25;
const PER_SIDE = WORLD_SIZE / CHUNK;
const VIEW = 2;          // a 5 x 5 block drawn: about 50 m out every way, where the haze is thick
const SOLID = 1;         // a 3 x 3 block climbable: the centipede is never more than a chunk from its middle
const wrapIndex = (i: number): number => ((i % PER_SIDE) + PER_SIDE) % PER_SIDE;
const keyOf = (ci: number, cj: number): string => `${ci},${cj}`;
const UP = new THREE.Vector3(0, 1, 0);
/** How far beyond its own radius a stone, or a grass tuft, keeps from any tree's bark. */
export const STONE_TREE_GAP = 0.45, TUFT_TREE_GAP = 0.3;
/** The share of a chunk a tree leaves free is read on a grid this many cells a side (2.5 units apart). */
export const FREE_GRID = 10;

/**
 * Whether a footprint of radius `r` at `(x, z)` clears tree bark (or walls only) by at least `margin`.
 *
 * Args:
 *   trees (TreeLayout): the world's trees.
 *   x (number): world x of the footprint's centre.
 *   z (number): world z of the footprint's centre.
 *   r (number): footprint radius.
 *   margin (number): required gap beyond `r`.
 *   wallOnly (boolean): true for walls (steep/tall bark) only, false for all bark.
 *   hit (WallHit): reusable wall-hit buffer.
 *
 * Returns:
 *   boolean: true when the distance is at least `r + margin`.
 */
export function clearsBark(trees: TreeLayout, x: number, z: number, r: number, margin: number, wallOnly: boolean, hit: WallHit): boolean {
  return trees.wall(x, z, wallOnly, hit).dist >= r + margin;
}

/** Two low stones set just ahead of where the centipede starts: world x, z and which stone shape. */
export const START_STONES = [[0.25, 3.2, 5], [-0.4, 6.6, 11]] as const;

interface PlannedRock { readonly kind: "rock"; readonly u: number; readonly v: number; readonly r: number;
  readonly shape: number; readonly scale: number; readonly turn: number }
interface PlannedStem { readonly kind: "stem"; readonly u: number; readonly v: number; readonly r: number;
  readonly model: number; readonly turn: number }
interface PlannedStone { readonly u: number; readonly v: number; readonly r: number; readonly shape: number }

/** What a chunk holds, in the chunk's own frame (u, v from its corner). */
export interface ChunkPlan {
  readonly rng: Uniform;
  readonly ox: number;
  readonly oz: number;
  /** The share of its floor outside every tree's bark, which scales how much it holds. */
  readonly free: number;
  readonly obstacles: readonly (PlannedRock | PlannedStem)[];
  readonly stones: readonly PlannedStone[];
  readonly seedlings: readonly PlannedStem[];
  readonly tufts: readonly Tuft[];
}

/** A grass tuft in world terms (a butterfly may settle on one). */
export interface TuftSpot { x: number; z: number; readonly r: number; readonly h: number; readonly y: number }

interface ChunkStone { readonly shape: number; x: number; readonly y: number; z: number; record: Stone | null }

/** A built chunk. */
export interface Chunk {
  ci: number;
  cj: number;
  readonly group: THREE.Group;
  readonly obstacles: Obstacle[];
  readonly stones: ChunkStone[];
  readonly tufts: TuftSpot[];
  readonly disposables: { dispose(): void }[];
}

interface Job { readonly ci: number; readonly cj: number; readonly near: number; solid: boolean }

enum BuildStage { Rocks = 0, Seedlings = 1, Grass = 2, LitterAndGrit = 3 }

interface ChunkBuild {
  readonly plan: ChunkPlan;
  readonly chunk: Chunk;
  stage: BuildStage;
}

interface Boulder { readonly geo: THREE.BufferGeometry; readonly rMax: number; readonly env: Float32Array }
interface StoneModel { readonly geo: THREE.BufferGeometry; readonly height: number; readonly rMax: number; readonly grids: StoneShape }

interface ChunkTemplates {
  readonly boulders: readonly Boulder[];
  readonly stones: readonly StoneModel[];
  readonly litter: HTMLCanvasElement;
}

let templates: ChunkTemplates | null = null;

/** Build the fixed CPU shapes and litter pixels once; placements never mutate these inputs. */
export function warmChunkTemplates(): void {
  chunkTemplates();
}

function chunkTemplates(): ChunkTemplates {
  if (templates !== null) return templates;
  const rng = seededRandom(20261126), noise = makeNoise3(7);
  // Boulders at unit size, scaled where placed; their height envelope scales with them.
  const boulders = Array.from({ length: 12 }, () => {
    const geo = rockGeometry(noise, rng, 1, 5);
    return { geo, ...rockEnvelope(geo, 24) };
  });
  // Low stones keep the exact mesh-derived climbing grids used by every placement.
  const stones = Array.from({ length: 24 }, () => {
    const radius = 0.22 + Math.pow(rng(), 1.3) * 0.42;
    const height = Math.min(0.3, radius * (0.32 + rng() * 0.22));
    const geo = rockGeometry(noise, rng, radius, 4, { height, worn: true });
    const rMax = rockEnvelope(geo, 8).rMax;
    const grids = stoneShape(trianglesAt(geo, 0, 0, 0), rMax);
    return { geo: geo.toNonIndexed(), height, rMax, grids };
  });
  // Litter follows those same random draws, preserving its original pixels as well as the shapes.
  templates = { boulders, stones, litter: litterCanvas(rng) };
  return templates;
}

/** How many chunks were built and unloaded, stones made climbable, and times the world wrapped. */
export interface ChunkStats { built: number; unloaded: number; solidBuilt: number; shifts: number }

export class ChunkField {
  private readonly scene: THREE.Scene;
  private readonly rocks: Obstacle[];
  readonly ground: Ground;
  /** How far a point is from this game's starting body. */
  private readonly fromStart: (x: number, z: number) => number;
  private readonly hit = newWallHit();
  private readonly gap: number;
  /** How far an obstacle stands off a wall beyond its radius, so the head can pass between them. */
  private readonly wallGap: number;
  private readonly edgeInset: number;
  private readonly seed: number;
  readonly chunks = new Map<string, Chunk>();
  queue: Job[] = [];
  private building: ChunkBuild | null = null;
  private lastFi = NaN;
  private lastFj = NaN;
  private staleLeft = false;
  private readonly rockMat: THREE.MeshStandardMaterial;
  private readonly boulders: readonly Boulder[];
  private readonly stoneModels: readonly StoneModel[];
  private readonly seedlings: SeedlingSet;
  readonly grass: Grass;
  private readonly litter: { readonly geo: THREE.BufferGeometry; readonly mat: THREE.Material };
  private readonly grit: { readonly geo: THREE.BufferGeometry; readonly mat: THREE.Material };
  readonly stats: ChunkStats = { built: 0, unloaded: 0, solidBuilt: 0, shifts: 0 };

  /**
   * Args:
   *   scene (THREE.Scene): where chunks are added.
   *   rocks (Obstacle[]): the shared obstacle list (steering, legs and the butterflies read it).
   *   clearance (number): how far the head keeps outside an obstacle, which sets the gap two obstacles leave.
   *   bumpTex (THREE.Texture): the rocks' bump map.
   *   seed (number): which world: every chunk's layout is drawn from it and the chunk's place.
   *   ground (Ground): soil, stones and trees: chunks add their stones to it and place nothing in a tree.
   *   start (StartPose): where this game's centipede starts: nothing is placed on its body.
   */
  constructor(scene: THREE.Scene, rocks: Obstacle[], clearance: number, bumpTex: THREE.Texture, seed: number, ground: Ground, start: StartPose) {
    this.scene = scene;
    this.rocks = rocks;
    this.ground = ground;
    this.fromStart = startGap(start);
    this.seed = seed;
    this.gap = 2 * clearance + 0.25;
    // the gap less one obstacle's clearance is the other's clearance and the spare; a wall's replaces it
    this.wallGap = this.gap - clearance + WALL_CLEARANCE;
    this.edgeInset = this.gap / 2;
    const fixed = chunkTemplates();
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0,
      bumpMap: bumpTex, bumpScale: 1.2 });
    this.boulders = fixed.boulders;
    this.stoneModels = fixed.stones;
    this.seedlings = seedlingModels(8);
    this.grass = grassMaterial();
    this.litter = { geo: litterGeometry(), mat: new THREE.MeshStandardMaterial({ map: canvasTexture(fixed.litter, true, 1), alphaTest: 0.5,
      side: THREE.DoubleSide, roughness: 0.8 }) };
    this.grit = { geo: new THREE.IcosahedronGeometry(1, 0), mat: gravelMaterial() };
  }

  /**
   * What chunk (ci, cj) holds: a pure function of its index reduced round the world.
   *
   * Args:
   *   ci (number): the chunk's index along x.
   *   cj (number): the chunk's index along z.
   *
   * Returns:
   *   ChunkPlan: its obstacles, stones, seedlings and tufts, and the generator left to draw the rest.
   */
  plan(ci: number, cj: number): ChunkPlan {
    const rng = seededRandom(fnv1a32(`chunk:${wrapIndex(ci)}:${wrapIndex(cj)}`) ^ this.seed);
    const ox = ci * CHUNK, oz = cj * CHUNK;
    // the chunk's corner in the world's own coordinates, for the few rules tied to the starting place
    const wox = wrapCoord(ox), woz = wrapCoord(oz);
    const inset = this.edgeInset;
    const { fromStart } = this;
    const obstacles: (PlannedRock | PlannedStem)[] = [], stones: PlannedStone[] = [], seedlings: PlannedStem[] = [], tufts: Tuft[] = [];
    // nothing stands on the starting body or just ahead of it
    const startClear = (u: number, v: number, r: number): boolean => fromStart(wox + u, woz + v) >= r + this.gap / 2 + 0.4;
    // nor on any tree's bark, by at least `margin` beyond its own radius
    const treeClear = (u: number, v: number, r: number, margin: number): boolean =>
      clearsBark(this.ground.trees, ox + u, oz + v, r, margin, false, this.hit);
    // and an obstacle leaves the head a way between it and a wall (bark too tall or steep to stand on), as
    // between two obstacles: its own clearance and the wall's, with the same to spare
    const wallClear = (u: number, v: number, r: number): boolean =>
      clearsBark(this.ground.trees, ox + u, oz + v, r, this.wallGap, true, this.hit);
    const gapClear = (u: number, v: number, r: number): boolean => !obstacles.some(o => Math.hypot(o.u - u, o.v - v) < o.r + r + this.gap);
    const inside = (u: number, v: number, r: number): boolean => u - r >= inset && v - r >= inset && u + r <= CHUNK - inset && v + r <= CHUNK - inset;
    const placeable = (u: number, v: number, r: number): boolean =>
      inside(u, v, r) && startClear(u, v, r) && treeClear(u, v, r, this.gap / 2) && wallClear(u, v, r) && gapClear(u, v, r);

    // a tree's footprint takes its share of the chunk's floor and the chunk holds that much less, so
    // every unit of free floor holds as many boulders, seedlings and stones as an open chunk's does
    const free = this.freeShare(ox, oz), share = (n: number): number => Math.round(n * free);
    const nBoulders = share(3 + Math.floor(rng() * 3));
    for (let tries = 0; obstacles.length < nBoulders && tries < 200; tries++) {
      const shape = Math.floor(rng() * this.boulders.length), scale = 0.7 + Math.pow(rng(), 2.2) * 1.6;
      const r = held(this.boulders[shape], shape, this.boulders.length).rMax * scale, u = rng() * CHUNK, v = rng() * CHUNK, turn = rng() * Math.PI * 2;
      if (placeable(u, v, r)) obstacles.push({ kind: "rock", u, v, r, shape, scale, turn });
    }
    const nSeedlings = share(2 + Math.floor(rng() * 3));
    for (let tries = 0; seedlings.length < nSeedlings && tries < 200; tries++) {
      const u = rng() * CHUNK, v = rng() * CHUNK, r = 0.07, model = Math.floor(rng() * this.seedlings.models.length);
      if (!placeable(u, v, r)) continue;
      const s: PlannedStem = { kind: "stem", u, v, r, model, turn: rng() * Math.PI * 2 };
      obstacles.push(s);
      seedlings.push(s);
    }
    for (const [x, z, shape] of START_STONES) {
      if (x >= wox && x < wox + CHUNK && z >= woz && z < woz + CHUNK) {
        stones.push({ u: x - wox, v: z - woz, r: held(this.stoneModels[shape], shape, this.stoneModels.length).rMax, shape });
      }
    }
    const nStones = stones.length + share(8 + Math.floor(rng() * 5));
    for (let tries = 0; stones.length < nStones && tries < 400; tries++) {
      const shape = Math.floor(rng() * this.stoneModels.length), r = held(this.stoneModels[shape], shape, this.stoneModels.length).rMax;
      const u = rng() * CHUNK, v = rng() * CHUNK;
      if (u - r < 0.1 || v - r < 0.1 || u + r > CHUNK - 0.1 || v + r > CHUNK - 0.1) continue;
      if (fromStart(wox + u, woz + v) < r + 0.45) continue;
      if (!treeClear(u, v, r, STONE_TREE_GAP)) continue;
      if (stones.some(s => Math.hypot(s.u - u, s.v - v) < s.r + r + 0.15)) continue;
      if (obstacles.some(o => Math.hypot(o.u - u, o.v - v) < o.r + r + (o.kind === "stem" ? 0.2 : 0.3))) continue;
      stones.push({ u, v, r, shape });
    }
    // grass: tufts at the foot of every boulder, and patches scattered between, kept only where each
    // stands TUFT_TREE_GAP off every tree's bark.
    for (const o of obstacles) {
      if (o.kind !== "rock") continue;
      for (let k = 3 + Math.floor(rng() * 3); k > 0; k--) {
        const a = rng() * Math.PI * 2, d = o.r * (0.85 + rng() * 0.25);
        tufts.push({ x: o.u + Math.cos(a) * d, z: o.v + Math.sin(a) * d, r: 0.18 + rng() * 0.22, n: 26 + Math.floor(rng() * 30), h: 0.7 + rng() * 0.7 });
      }
    }
    for (let k = 14 + Math.floor(rng() * 11); k > 0; k--) {
      const u = rng() * CHUNK, v = rng() * CHUNK;
      if (fromStart(wox + u, woz + v) < 0.8) continue;
      tufts.push({ x: u, z: v, r: 0.2 + rng() * 0.35, n: 30 + Math.floor(rng() * 40), h: 0.8 + rng() * 0.9 });
    }
    const keptTufts = tufts.filter(t => treeClear(t.x, t.z, t.r, TUFT_TREE_GAP));
    return { rng, ox, oz, free, obstacles, stones, seedlings, tufts: keptTufts };
  }

  /**
   * The share of the chunk with corner (ox, oz) outside every tree's bark, read at the
   * middles of a FREE_GRID by FREE_GRID grid of its cells: 1 for a chunk no tree reaches.
   */
  private freeShare(ox: number, oz: number): number {
    let free = 0;
    for (let i = 0; i < FREE_GRID; i++) for (let j = 0; j < FREE_GRID; j++) {
      if (this.ground.trees.wall(ox + ((i + 0.5) * CHUNK) / FREE_GRID, oz + ((j + 0.5) * CHUNK) / FREE_GRID, false, this.hit).dist > 0) free++;
    }
    return free / (FREE_GRID * FREE_GRID);
  }

  /** Build chunk (ci, cj), add it to the scene and its obstacles to the shared list. */
  build(ci: number, cj: number): Chunk {
    const state = this.startBuild(ci, cj);
    while (!this.stepBuild(state)) { /* run every incremental stage synchronously */ }
    this.lastFi = NaN;
    return state.chunk;
  }

  /** Begin an incremental chunk build (stage 0: deterministic layout plan and group shell). */
  private startBuild(ci: number, cj: number): ChunkBuild {
    const plan = this.plan(ci, cj);
    const { ox, oz } = plan;
    const group = new THREE.Group();
    group.position.set(ox, 0, oz);
    const chunk: Chunk = {
      ci, cj, group, obstacles: [], stones: [], disposables: [],
      tufts: plan.tufts.map(t => ({ x: ox + t.x, z: oz + t.z, r: t.r, h: t.h, y: terrainHeight(ox + t.x, oz + t.z) })),
    };
    return { plan, chunk, stage: BuildStage.Rocks };
  }

  /**
   * Execute one incremental stage of an in-progress chunk build so chunk creation stays within
   * per-frame time budgets while producing bit-for-bit identical output to build(ci, cj) (819fce0f).
   * Returns true once the final stage commits the chunk to the scene and shared obstacle list.
   */
  private stepBuild(b: ChunkBuild): boolean {
    const { plan, chunk } = b;
    const { rng, ox, oz } = plan;
    const { group } = chunk;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const height = (u: number, v: number): number => terrainHeight(ox + u, oz + v);

    if (b.stage === BuildStage.Rocks) {
      // rocks: boulders and stones as one mesh
      const rockParts: Placed[] = [];
      for (const o of plan.obstacles) {
        if (o.kind !== "rock") continue;
        const B = held(this.boulders[o.shape], o.shape, this.boulders.length);
        const y = height(o.u, o.v) - 0.06 * o.scale;
        rockParts.push({ geo: B.geo, matrix: new THREE.Matrix4().compose(p.set(o.u, y, o.v), q.setFromAxisAngle(UP, o.turn), s.setScalar(o.scale)) });
        chunk.obstacles.push({ kind: "rock", x: ox + o.u, z: oz + o.v, y, r: o.r, env: B.env.map(h => h * o.scale) });
      }
      for (const st of plan.stones) {
        // sit it on the lowest soil under its footprint, a little sunk, so no edge floats
        let base = height(st.u, st.v);
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          base = Math.min(base, height(st.u + Math.cos(a) * st.r, st.v + Math.sin(a) * st.r));
        }
        base -= 0.025;
        rockParts.push({ geo: held(this.stoneModels[st.shape], st.shape, this.stoneModels.length).geo, matrix: new THREE.Matrix4().makeTranslation(st.u, base, st.v) });
        chunk.stones.push({ shape: st.shape, x: ox + st.u, y: base, z: oz + st.v, record: null });
      }
      const rockGeo = mergePlaced(rockParts);
      const rockMesh = new THREE.Mesh(rockGeo, this.rockMat);
      rockMesh.castShadow = rockMesh.receiveShadow = true;
      group.add(rockMesh);
      chunk.disposables.push(rockGeo);
      b.stage = BuildStage.Seedlings;
      return false;
    }

    if (b.stage === BuildStage.Seedlings) {
      // seedlings: their wood as one mesh, their leaves as one instanced mesh
      const woodParts: Placed[] = [], leafMats: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
      for (const sd of plan.seedlings) {
        const M = held(this.seedlings.models[sd.model], sd.model, this.seedlings.models.length);
        const place = new THREE.Matrix4().compose(p.set(sd.u, height(sd.u, sd.v), sd.v), q.setFromAxisAngle(UP, sd.turn), s.setScalar(1));
        woodParts.push({ geo: M.wood, matrix: place });
        for (const L of M.leaves) leafMats.push({ matrix: new THREE.Matrix4().multiplyMatrices(place, L.matrix), color: L.color });
        chunk.obstacles.push({ kind: "stem", x: ox + sd.u, z: oz + sd.v, y: height(sd.u, sd.v), r: sd.r, env: new Float32Array(24).fill(M.top) });
      }
      const woodGeo = mergePlaced(woodParts);
      const wood = new THREE.Mesh(woodGeo, this.seedlings.woodMaterial);
      wood.castShadow = wood.receiveShadow = true;
      const leaves = new THREE.InstancedMesh(this.seedlings.leafGeometry, this.seedlings.leafMaterial, leafMats.length);
      leafMats.forEach((L, k) => { leaves.setMatrixAt(k, L.matrix); leaves.setColorAt(k, L.color); });
      leaves.castShadow = leaves.receiveShadow = true;
      leaves.computeBoundingSphere();
      group.add(wood, leaves);
      chunk.disposables.push(woodGeo, leaves);
      b.stage = BuildStage.Grass;
      return false;
    }

    if (b.stage === BuildStage.Grass) {
      const grass = grassMesh(this.grass, plan.tufts, rng, height);
      group.add(grass);
      chunk.disposables.push(grass);
      b.stage = BuildStage.LitterAndGrit;
      return false;
    }

    // leaf litter lying on the soil (walked over, not around)
    const nLitter = 22 + Math.floor(rng() * 12);
    const litter = new THREE.InstancedMesh(this.litter.geo, this.litter.mat, nLitter);
    const c = new THREE.Color();
    for (let i = 0; i < nLitter; i++) {
      const u = rng() * CHUNK, v = rng() * CHUNK, sz = 0.6 + rng() * 0.9;
      e.set((rng() - 0.5) * 0.15, rng() * Math.PI * 2, (rng() - 0.5) * 0.15);
      m.compose(p.set(u, height(u, v), v), q.setFromEuler(e), s.set(sz, sz * (0.6 + rng() * 0.5), sz));
      litter.setMatrixAt(i, m);
      const tint = Math.floor(rng() * LITTER_TINTS.length);
      const [tr, tg, tb] = held(LITTER_TINTS[tint], tint, LITTER_TINTS.length), bShade = 0.85 + rng() * 0.3;
      litter.setColorAt(i, c.setRGB(tr * bShade, tg * bShade, tb * bShade));
    }
    litter.receiveShadow = true;
    litter.computeBoundingSphere();
    group.add(litter);
    chunk.disposables.push(litter);

    // grit: hundreds of tiny stones, too small to steer around
    const nGrit = 360;
    const grit = new THREE.InstancedMesh(this.grit.geo, this.grit.mat, nGrit);
    for (let i = 0; i < nGrit; i++) {
      const u = rng() * CHUNK, v = rng() * CHUNK, sz = 0.008 + Math.pow(rng(), 3) * 0.04;
      e.set(rng() * 6, rng() * 6, rng() * 6);
      m.compose(p.set(u, height(u, v) - sz * 0.3, v), q.setFromEuler(e),
        s.set(sz * (0.8 + rng() * 0.6), sz * (0.5 + rng() * 0.4), sz * (0.8 + rng() * 0.6)));
      grit.setMatrixAt(i, m);
      grit.setColorAt(i, c.setHSL(0.07 + rng() * 0.06, 0.08 + rng() * 0.15, 0.2 + rng() * 0.3, THREE.SRGBColorSpace));
    }
    grit.receiveShadow = true;
    grit.computeBoundingSphere();
    limitGravel(grit, CHUNK);
    group.add(grit);
    chunk.disposables.push(grit);

    this.scene.add(group);
    for (const o of chunk.obstacles) this.rocks.push(o);
    this.chunks.set(keyOf(chunk.ci, chunk.cj), chunk);
    this.stats.built++;
    return true;
  }

  private cancelBuilding(): void {
    if (this.building === null) return;
    for (const d of this.building.chunk.disposables) d.dispose();
    this.building = null;
  }

  /** Give one of a chunk's stones its climbing surface; false when none was left to do. */
  private solidifyOne(chunk: Chunk): boolean {
    const st = chunk.stones.find(x => !x.record);
    if (!st) return false;
    st.record = this.ground.stones.add(held(this.stoneModels[st.shape], st.shape, this.stoneModels.length).grids, st.x, st.y, st.z);
    this.stats.solidBuilt++;
    return true;
  }

  private unload(chunk: Chunk): void {
    this.scene.remove(chunk.group);
    for (const d of chunk.disposables) d.dispose();
    for (const o of chunk.obstacles) this.rocks.splice(this.rocks.indexOf(o), 1);
    for (const st of chunk.stones) if (st.record) this.ground.stones.remove(st.record);
    this.chunks.delete(keyOf(chunk.ci, chunk.cj));
    this.stats.unloaded++;
  }

  /** Decide what should exist around (fx, fz): drop at most one stale chunk per frame, and queue missing chunks nearest first. */
  update(fx: number, fz: number): void {
    const fi = Math.floor(fx / CHUNK), fj = Math.floor(fz / CHUNK);
    const sameCell = fi === this.lastFi && fj === this.lastFj;
    if (sameCell && !this.staleLeft) return;
    if (this.building !== null && (Math.abs(this.building.chunk.ci - fi) > VIEW + 1 || Math.abs(this.building.chunk.cj - fj) > VIEW + 1)) {
      this.cancelBuilding();
    }
    let unloaded = false;
    this.staleLeft = false;
    for (const chunk of this.chunks.values()) {
      if (Math.abs(chunk.ci - fi) > VIEW + 1 || Math.abs(chunk.cj - fj) > VIEW + 1) {
        if (!unloaded) {
          this.unload(chunk);
          unloaded = true;
        } else {
          this.staleLeft = true;
          break;
        }
      }
    }
    if (sameCell) return;
    this.lastFi = fi;
    this.lastFj = fj;
    this.queue = [];
    for (let di = -VIEW; di <= VIEW; di++) for (let dj = -VIEW; dj <= VIEW; dj++) {
      const ci = fi + di, cj = fj + dj, chunk = this.chunks.get(keyOf(ci, cj));
      const near = Math.max(Math.abs(di), Math.abs(dj));
      if (!chunk) this.queue.push({ ci, cj, near, solid: false });
      else if (near <= SOLID && chunk.stones.some(st => !st.record)) this.queue.push({ ci, cj, near, solid: true });
    }
    // climbing surfaces near the centipede first, then the nearest missing chunks
    this.queue.sort((a, b) => a.near - b.near || Number(b.solid) - Number(a.solid));
  }

  /** Do one piece of queued work (one incremental chunk build stage, or one stone's climbing surface); whether any was done. */
  work(): boolean {
    if (this.building !== null) {
      const b = this.building;
      if (this.stepBuild(b)) {
        this.building = null;
        const job = this.queue[0];
        if (job && job.ci === b.chunk.ci && job.cj === b.chunk.cj) {
          if (job.near <= SOLID) job.solid = true; else this.queue.shift();
        }
      }
      return true;
    }
    for (let job = this.queue[0]; job; job = this.queue[0]) {
      const chunk = this.chunks.get(keyOf(job.ci, job.cj));
      if (!chunk) {
        this.building = this.startBuild(job.ci, job.cj);
        return true;
      }
      if (job.solid && this.solidifyOne(chunk)) return true;
      this.queue.shift();
    }
    return false;
  }

  /** Everything around (fx, fz) at once (at load, and in tests). */
  fill(fx: number, fz: number): void {
    do { this.update(fx, fz); } while (this.staleLeft);
    while (this.work()) { /* until the queue is empty */ }
  }

  /**
   * The world wrapped round under the centipede: move every chunk, obstacle, stone and tuft by
   * (dx, dz), whole multiples of WORLD_SIZE, so each chunk now sits at its twin's index. The work
   * queue is left alone: the update that follows every wrap in Game.tick rebuilds it from the chunks.
   */
  shift(dx: number, dz: number): void {
    this.cancelBuilding();
    this.lastFi = NaN;
    this.lastFj = NaN;
    this.staleLeft = false;
    const di = Math.round(dx / CHUNK), dj = Math.round(dz / CHUNK);
    const moved = [...this.chunks.values()];
    this.chunks.clear();
    for (const chunk of moved) {
      chunk.ci += di; chunk.cj += dj;
      chunk.group.position.x += dx; chunk.group.position.z += dz;
      for (const o of chunk.obstacles) { o.x += dx; o.z += dz; }
      for (const st of chunk.stones) { st.x += dx; st.z += dz; }
      for (const t of chunk.tufts) { t.x += dx; t.z += dz; }
      this.chunks.set(keyOf(chunk.ci, chunk.cj), chunk);
    }
    this.ground.stones.shift(dx, dz);
    this.stats.shifts++;
  }

  /** The grass tufts standing within `radius` of (x, z), nearest first. */
  tuftsNear(x: number, z: number, radius: number): TuftSpot[] {
    const out: { tuft: TuftSpot; d: number }[] = [];
    for (const chunk of this.chunks.values()) {
      for (const t of chunk.tufts) {
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < radius) out.push({ tuft: t, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).map(o => o.tuft);
  }
}
