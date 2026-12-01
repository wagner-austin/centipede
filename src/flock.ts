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
import { Butterfly, type Host, type PlateClaims } from "./butterfly.js";
import { SPECIES, SpeciesId, type Species } from "./species.js";
import { emptyCounts, type CollectionStore } from "./store.js";
import type { Point2 } from "./trail.js";
import { newWallHit } from "./tree-shape.js";
import { held, type Uniform } from "./util.js";
import { seededRandom } from "./world/random.js";
import type { World } from "./world.js";

export const WILD = 6;                     // wild butterflies kept about
const SPAWN_NEAR = 8, SPAWN_FAR = 20;
export const LET_GO = 38;
export const COMPANIONS = 7;               // at most this many ride along (one per back plate); the oldest goes its way for a new one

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

  /**
   * A new wild one somewhere round the centipede: at first anywhere in range, later out ahead or to
   * the side, where the centipede is going, so it comes upon them. Never on a boulder or on bark too
   * tall or steep to stand on.
   *
   * Returns:
   *   Butterfly | null: the new one, or null when twelve tries all fell on rocks or walls.
   */
  spawn(start: boolean): Butterfly | null {
    const tr = this.bug.trail, h = tr.head;
    const near = start ? 5 : SPAWN_NEAR;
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

  /** A wild one of a species, fluttering a little above (x, z); the caller keeps it. */
  spawnAt(x: number, z: number, species: Species): Butterfly {
    const b = new Butterfly(this.scene, this.bug, this.world, species, new THREE.Vector3(x, 0, z), this.seeds++, this);
    b.pos.set(x, this.world.ground.surface(x, z) + 0.9, z);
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
