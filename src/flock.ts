/**
 * All the butterflies: the ones keeping the centipede company, and the wild ones about the forest
 * floor waiting to be caught.
 *
 * A handful of wild butterflies are always somewhere round the centipede, each of a species drawn by
 * its rarity, spawned out of sight and let go once the centipede has left them far behind. Touch one
 * with the head or an antenna and it is caught: it joins the companions riding on the centipede's
 * back and is counted in the collection, which is kept between visits.
 */
import * as THREE from "three";
import { Butterfly, WALL_BERTH, type Host, type PlateClaims } from "./butterfly.js";
import { SPECIES, SpeciesId, type Species } from "./species.js";
import { emptyCounts, type CollectionStore } from "./store.js";
import { wrapCoord } from "./terrain.js";
import type { Point2 } from "./trail.js";
import type { PlacedTree } from "./tree-layout.js";
import { newWallHit } from "./tree-shape.js";
import { held, type Uniform } from "./util.js";
import { seededRandom } from "./world/random.js";
import type { World } from "./world.js";

/** Sparse wild butterflies spread across clearings and tree canopies. */
export const WILD = 3;
export const SPAWN_START_NEAR = 16, SPAWN_NEAR = 24, SPAWN_FAR = 78;
export const LET_GO = 115;
/** At most 3 companions ride along on the centipede's back at a time; the oldest leaves for a new one. */
export const COMPANIONS = 3;
/** Minimum tree height (units) eligible to host elevated canopy butterflies. */
const TREE_HABITAT_MIN_TOP = 20;

/** What the flock reads of the centipede: a butterfly's view, and where the head is going. */
export interface FlockHost extends Host {
  readonly trail: { readonly head: Point2; readonly heading: number };
}

/** Told of each catch: the species, how many of it have now been caught, and whether it is the first. */
export interface OnCatch { (sp: Species, n: number, isNew: boolean): void }

export class Flock implements PlateClaims {
  private readonly scene: THREE.Scene;
  private readonly bug: FlockHost;
  private readonly world: World;
  private readonly onCatch: OnCatch;
  private readonly store: CollectionStore;
  private readonly rng: Uniform;
  private readonly hit = newWallHit();
  readonly counts: Record<SpeciesId, number>;
  readonly companions: Butterfly[];
  wild: Butterfly[] = [];
  readonly leaving: Butterfly[] = [];
  caught = 0;
  spawned = 0;
  private seeds = 100;

  /**
   * Args:
   *   scene (THREE.Scene): where the butterflies go.
   *   bug (FlockHost): the centipede.
   *   world (World): the ground, rocks and tufts.
   *   store (CollectionStore): where the collection is kept.
   *   onCatch (OnCatch): told of each catch.
   *   seed (number): the flock's generator's seed.
   */
  constructor(scene: THREE.Scene, bug: FlockHost, world: World, store: CollectionStore, onCatch: OnCatch, seed = 41) {
    this.scene = scene; this.bug = bug; this.world = world;
    this.onCatch = onCatch;
    this.store = store;
    this.rng = seededRandom(seed);
    this.counts = store.load() ?? emptyCounts();
    // the monarch that has always kept it company
    this.counts[SpeciesId.Monarch] = Math.max(1, this.counts[SpeciesId.Monarch]);
    this.companions = [new Butterfly(scene, bug, world, held(SPECIES[0], 0, SPECIES.length), null, 23, this)];
    for (let k = 0; k < WILD; k++) this.spawn(true);
  }

  /** Every butterfly there is. */
  get all(): Butterfly[] { return [...this.companions, ...this.wild, ...this.leaving]; }

  plateTaken(k: number, me: Butterfly): boolean {
    return this.companions.some(b => b !== me && b.claimedPlate() === k);
  }

  /**
   * A species by its rarity, made less likely for each of it already flying about, so the wild ones
   * round the centipede are a mix rather than a crowd of the commonest.
   */
  pickSpecies(): Species {
    const about = (id: SpeciesId): number => this.wild.filter(b => b.species.id === id).length;
    const weights = SPECIES.map(sp => sp.weight / (1 + 2 * about(sp.id)));
    // the draw falls in one species' share; the last takes whatever rounding leaves past the others
    let r = this.rng() * weights.reduce((a, w) => a + w, 0), k = 0;
    while (k < SPECIES.length - 1 && (r -= held(weights[k], k, weights.length)) > 0) k++;
    return held(SPECIES[k], k, SPECIES.length);
  }

  /** Nearest tall tree within canopy-spawn range of (hx, hz), or null when on open floor. */
  private treeInRange(hx: number, hz: number): PlacedTree | null {
    let best: PlacedTree | null = null, bestDist = SPAWN_FAR + 35;
    for (const t of this.world.ground.trees.trees) {
      if (t.shape.scan.hi[1] * t.shape.k < TREE_HABITAT_MIN_TOP) continue;
      const d = Math.hypot(wrapCoord(t.x - hx), wrapCoord(t.z - hz));
      if (d < bestDist) { best = t; bestDist = d; }
    }
    return best;
  }

  /** Try spawning a wild butterfly up around a nearby tree's trunk/canopy, clear of wood and walls. */
  private spawnInTree(t: PlacedTree, hx: number, hz: number): Butterfly | null {
    const trees = this.world.ground.trees;
    const tx = hx + wrapCoord(t.x - hx), tz = hz + wrapCoord(t.z - hz);
    const top = t.shape.scan.hi[1] * t.shape.k;
    for (let tries = 0; tries < 12; tries++) {
      const a = this.rng() * Math.PI * 2;
      const rad = t.shape.footprint * (0.55 + this.rng() * 0.55);
      const x = tx + Math.cos(a) * rad, z = tz + Math.sin(a) * rad;
      const y = t.y + 10 + this.rng() * Math.max(8, top * 0.75 - 10);
      if (trees.wall(x, z, true, this.hit).dist < 0.6) continue;
      if (trees.insideWood(x, y, z, WALL_BERTH + 0.5)) continue;
      const b = this.spawnAt(x, z, this.pickSpecies(), y);
      this.wild.push(b);
      return b;
    }
    return null;
  }

  /**
   * A new wild one somewhere round the centipede: sparsely spread across clearings and up around
   * nearby trees (branches/canopy) so wild butterflies feel rare and inhabit both floor and trees.
   * Never on a boulder or inside tree walls/wood.
   *
   * Returns:
   *   Butterfly | null: the new one, or null when twelve tries all fell on rocks or walls.
   */
  spawn(start: boolean): Butterfly | null {
    const tr = this.bug.trail, h = tr.head;
    const tree = this.treeInRange(h.x, h.z);
    if (tree !== null && this.wild.length > 0 && (!this.wild.some(b => b.home.y > 0) || this.rng() < 0.5)) {
      const inTree = this.spawnInTree(tree, h.x, h.z);
      if (inTree !== null) return inTree;
    }
    const near = start ? SPAWN_START_NEAR : SPAWN_NEAR;
    for (let tries = 0; tries < 12; tries++) {
      const a = start ? this.rng() * Math.PI * 2 : tr.heading + (this.rng() - 0.5) * 2.6;
      const d = near + this.rng() * (SPAWN_FAR - near);
      const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d;
      if (this.world.rocks.some(r => Math.hypot(r.x - x, r.z - z) < r.r + 0.6)) continue;
      if (this.world.ground.trees.wall(x, z, true, this.hit).dist < 0.6) continue;
      const b = this.spawnAt(x, z, this.pickSpecies());
      this.wild.push(b);
      return b;
    }
    return null;
  }

  /** A wild one of a species, fluttering above (x, z) or at elevated canopy `altitude` (> 0); the caller keeps it. */
  spawnAt(x: number, z: number, species: Species, altitude = 0): Butterfly {
    const b = new Butterfly(this.scene, this.bug, this.world, species, new THREE.Vector3(x, altitude, z), this.seeds++, this);
    if (altitude <= 0) b.pos.set(x, this.world.ground.surface(x, z) + 0.9, z);
    this.spawned++;
    return b;
  }

  /** Advance every butterfly; catch what was touched, let go what was left far behind, spawn to make up the numbers. */
  update(dt: number): void {
    const h = this.bug.trail.head;
    const far = (b: Butterfly, limit: number): boolean => Math.hypot(b.pos.x - h.x, b.pos.z - h.z) > limit;
    for (const b of this.all) b.update(dt);
    for (const b of [...this.wild]) {
      if (b.caught()) this.catch(b);
      else if (far(b, LET_GO)) this.drop(this.wild, b);
    }
    for (const b of [...this.leaving]) if (far(b, LET_GO * 0.6)) this.drop(this.leaving, b);
    while (this.wild.length < WILD && this.spawn(false)) { /* until there are enough */ }
  }

  private drop(list: Butterfly[], b: Butterfly): void {
    list.splice(list.indexOf(b), 1);
    b.dispose();
  }

  private catch(b: Butterfly): void {
    this.wild.splice(this.wild.indexOf(b), 1);
    b.tame();
    this.companions.push(b);
    this.caught++;
    const sp = b.species;
    const n = this.counts[sp.id] + 1;
    this.counts[sp.id] = n;
    this.store.save(this.counts);
    // too many riding along: the longest companion flies off on its way, out of reach of catching
    const old = this.companions.length > COMPANIONS ? this.companions.shift() : undefined;
    if (old) {
      old.release();
      this.leaving.push(old);
    }
    this.onCatch(sp, n, n === 1);
  }

  /** The world wrapped round: carry every butterfly by (dx, dz). */
  shift(dx: number, dz: number): void { for (const b of this.all) b.shift(dx, dz); }
}
