// All the butterflies: the ones keeping the centipede company, and the wild ones about the forest
// floor waiting to be caught.
//
// A handful of wild butterflies are always somewhere round the centipede, each of a species drawn by
// its rarity, spawned out of sight and let go once the centipede has left them far behind. Touch one
// with the head or an antenna and it is caught: it joins the companions riding on the centipede's
// back and is counted in the collection, which is kept in this browser between visits.
import * as THREE from "three";
import { Butterfly } from "./butterfly.js";
import { SPECIES } from "./wings.js";
import { mulberry32 } from "./util.js";

const WILD = 6;                  // wild butterflies kept about
const SPAWN_NEAR = 8, SPAWN_FAR = 20, LET_GO = 38;
const COMPANIONS = 7;              // at most this many ride along (one per back plate); the oldest goes its way for a new one
const STORE = "centipede.butterflies.v1";

function loadCounts() {
  try {
    const raw = localStorage.getItem(STORE);
    const parsed = raw ? JSON.parse(raw) : {};
    const out = {};
    for (const sp of SPECIES) out[sp.id] = Number.isInteger(parsed[sp.id]) && parsed[sp.id] > 0 ? parsed[sp.id] : 0;
    return out;
  } catch {
    return Object.fromEntries(SPECIES.map(sp => [sp.id, 0]));
  }
}

function saveCounts(counts) {
  try { localStorage.setItem(STORE, JSON.stringify(counts)); } catch { /* private window: the session still counts */ }
}

export class Flock {
  // onCatch(species, count, isNew) is told of each catch, for the collection's display
  constructor(scene, bug, world, { onCatch = () => {}, seed = 41, persist = true } = {}) {
    this.scene = scene; this.bug = bug; this.world = world;
    this.onCatch = onCatch;
    this.persist = persist;
    this.rng = mulberry32(seed);
    this.counts = persist ? loadCounts() : Object.fromEntries(SPECIES.map(sp => [sp.id, 0]));
    // the monarch that has always kept it company
    if (this.counts.monarch === 0) this.counts.monarch = 1;
    this.companions = [new Butterfly(scene, bug, world, SPECIES[0], { seed: 23, flock: this })];
    this.wild = [];
    this.leaving = [];
    this.caught = 0;
    this.spawned = 0;
    this.seeds = 100;
    for (let k = 0; k < WILD; k++) this.spawn(true);
  }

  get all() { return [...this.companions, ...this.wild, ...this.leaving]; }

  found() { return SPECIES.filter(sp => this.counts[sp.id] > 0).length; }

  plateTaken(k, me) {
    for (const b of this.companions) if (b !== me && b.claimedPlate() === k) return true;
    return false;
  }

  // A species by its rarity, made less likely for each of it already flying about, so the wild ones
  // round the centipede are a mix rather than a crowd of the commonest.
  pickSpecies() {
    const about = id => this.wild.filter(b => b.species.id === id).length;
    const weights = SPECIES.map(sp => sp.weight / (1 + 2 * about(sp.id)));
    let r = this.rng() * weights.reduce((a, w) => a + w, 0);
    for (let k = 0; k < SPECIES.length; k++) { r -= weights[k]; if (r <= 0) return SPECIES[k]; }
    return SPECIES[SPECIES.length - 1];
  }

  // A new wild one, somewhere round the centipede: at first anywhere in range, later out ahead or to
  // the side, where the centipede is going, so it comes upon them.
  spawn(start) {
    const tr = this.bug.trail, h = tr.head;
    for (let tries = 0; tries < 12; tries++) {
      const a = start ? this.rng() * Math.PI * 2 : tr.heading + (this.rng() - 0.5) * 2.6;
      const d = (start ? 5 : SPAWN_NEAR) + this.rng() * (SPAWN_FAR - (start ? 5 : SPAWN_NEAR));
      const x = h.x + Math.sin(a) * d, z = h.z + Math.cos(a) * d;
      if (this.world.rocks.some(r => Math.hypot(r.x - x, r.z - z) < r.r + 0.6)) continue;
      const b = this.spawnAt(x, z, this.pickSpecies());
      this.wild.push(b);
      return b;
    }
    return null;
  }

  // a wild one of `species`, fluttering a little above (x, z); the caller keeps it
  spawnAt(x, z, species) {
    const b = new Butterfly(this.scene, this.bug, this.world, species,
      { wild: true, home: new THREE.Vector3(x, 0, z), seed: this.seeds++, flock: this });
    b.pos.set(x, this.world.ground.surface(x, z) + 0.9, z);
    this.spawned++;
    return b;
  }

  update(dt) {
    const h = this.bug.trail.head;
    for (const b of this.all) b.update(dt);

    for (let k = this.wild.length - 1; k >= 0; k--) {
      const b = this.wild[k];
      if (b.caught()) {
        this.wild.splice(k, 1);
        this.catch(b);
      } else if (Math.hypot(b.pos.x - h.x, b.pos.z - h.z) > LET_GO) {
        this.wild.splice(k, 1);
        b.dispose();
      }
    }
    for (let k = this.leaving.length - 1; k >= 0; k--) {
      const b = this.leaving[k];
      if (Math.hypot(b.pos.x - h.x, b.pos.z - h.z) > LET_GO * 0.6) { this.leaving.splice(k, 1); b.dispose(); }
    }
    while (this.wild.length < WILD) if (!this.spawn(false)) break;
  }

  catch(b) {
    b.tame();
    this.companions.push(b);
    this.caught++;
    const sp = b.species;
    const isNew = this.counts[sp.id] === 0;
    this.counts[sp.id]++;
    if (this.persist) saveCounts(this.counts);
    // too many riding along: the longest companion flies off on its way, out of reach of catching
    if (this.companions.length > COMPANIONS) {
      const old = this.companions.shift();
      old.wild = true;
      old.leaving = true;
      old.state = "flee";
      old.timer = 1e9;
      this.leaving.push(old);
    }
    this.onCatch(sp, this.counts[sp.id], isNew);
  }

  shift(dx, dz) { for (const b of this.all) b.shift(dx, dz); }

  summary() {
    return {
      companions: this.companions.map(b => `${b.species.id}:${b.state}`),
      wild: this.wild.map(b => {
        const h = this.bug.trail.head;
        return `${b.species.id}:${b.state}:${Math.hypot(b.pos.x - h.x, b.pos.z - h.z).toFixed(1)}`;
      }),
      leaving: this.leaving.length, caught: this.caught, spawned: this.spawned, found: this.found(), counts: { ...this.counts },
    };
  }
}
