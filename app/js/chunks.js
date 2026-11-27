// The forest floor's contents, made in square chunks around the centipede as it goes.
//
// The world is WORLD_SIZE across and wraps. A chunk's contents (boulders, seedlings, low stones,
// grass, leaf litter, grit) are drawn from a generator seeded by its index reduced round the world,
// so the chunk you meet after walking all the way across is the one you started beside, and the
// world can be shifted back by WORLD_SIZE under the centipede without anything changing on screen.
//
// Only the chunks near the focus exist: VIEW chunks out are drawn (past that the haze has the
// ground), SOLID chunks out also have their stones' climbing surfaces built. Building is queued and
// done a piece per frame, nearest first, so walking never stalls on it.
//
// Every obstacle a chunk holds is kept at least EDGE_INSET from its sides, so two obstacles in
// neighbouring chunks always leave a gap the centipede fits through, as two in one chunk do.
import * as THREE from "three";
import { grassMaterial, grassMesh, seedlingModels } from "./flora.js";
import { rockEnvelope, rockGeometry, trianglesAt } from "./rocks.js";
import { StoneField, stoneShape } from "./stones.js";
import { WORLD_SIZE, terrainHeight, wrapCoord } from "./terrain.js";
import { clamp, hashSeed, makeNoise3, mergePlaced, mulberry32 } from "./util.js";

export const CHUNK = 25;
const PER_SIDE = WORLD_SIZE / CHUNK;
const VIEW = 2;          // a 5 x 5 block drawn: about 50 m out every way, where the haze is thick
const SOLID = 1;         // a 3 x 3 block climbable: the centipede is never more than a chunk from its middle
const wrapIndex = i => ((i % PER_SIDE) + PER_SIDE) % PER_SIDE;
const keyOf = (ci, cj) => `${ci},${cj}`;

// ---------- shared pieces ----------

function litterCanvas(rng) {
  const w = 256, h = 384, c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  const outline = () => {
    g.beginPath();
    g.moveTo(w / 2, h * 0.04);
    g.bezierCurveTo(w * 0.98, h * 0.3, w * 0.86, h * 0.78, w / 2, h * 0.92);
    g.bezierCurveTo(w * 0.14, h * 0.78, w * 0.02, h * 0.3, w / 2, h * 0.04);
    g.closePath();
  };
  outline();
  // a pale, warm leaf: each one is tinted to its own shade of brown, rust or ochre by instance colour
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "hsl(30, 52%, 44%)");
  grad.addColorStop(1, "hsl(22, 46%, 30%)");
  g.fillStyle = grad; g.fill();
  g.save(); outline(); g.clip();
  for (let i = 0; i < 40; i++) {     // blotches of decay
    g.fillStyle = `rgba(${rng() < 0.5 ? "40,24,10" : "120,80,30"},${0.08 + rng() * 0.14})`;
    g.beginPath(); g.arc(rng() * w, rng() * h, 4 + rng() * 22, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(240,210,150,0.55)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(w / 2, h * 0.04); g.lineTo(w / 2, h); g.stroke();       // midrib + stem
  g.lineWidth = 1.4; g.strokeStyle = "rgba(230,200,140,0.4)";
  for (let k = 1; k < 9; k++) {
    const y = h * (0.1 + k * 0.085);
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(w / 2, y);
      g.quadraticCurveTo(w / 2 + s * w * 0.2, y - h * 0.03, w / 2 + s * w * 0.4, y - h * 0.09);
      g.stroke();
    }
  }
  g.restore();
  return c;
}

function litterGeometry() {
  const g = new THREE.PlaneGeometry(0.62, 0.93, 8, 12);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, 0.22 * x * x + 0.05 * Math.cos(z * 3.3) + 0.04);   // curled edges, gentle arch
  }
  g.computeVertexNormals();
  return g;
}

function distToSegment(px, pz, ax, az, bx, bz) {
  const vx = bx - ax, vz = bz - az;
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

// two low stones set just ahead of where the centipede starts, so it meets one straight away:
// world x, z and which stone shape
const START_STONES = [[0.25, 3.2, 5], [-0.4, 6.6, 11]];

// multipliers on the leaf's warm brown: rust, chestnut, ochre, dark umber, tan
const LITTER_TINTS = [[1, 0.8, 0.62], [0.9, 0.66, 0.5], [1, 0.92, 0.66], [0.62, 0.48, 0.38], [0.95, 0.85, 0.7]];

export class ChunkField {
  // rocks: the shared obstacle list (steering, legs and the butterfly all read it); clearance: how far
  // the head keeps outside an obstacle, which sets the gap two obstacles must leave between them.
  constructor(scene, { rocks, clearance, bumpTex }) {
    this.scene = scene;
    this.rocks = rocks;
    this.ground = new StoneField();
    this.gap = 2 * clearance + 0.25;
    this.edgeInset = this.gap / 2;
    this.chunks = new Map();
    this.queue = [];
    const rng = mulberry32(20261126), noise = makeNoise3(7);
    this.rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0,
      bumpMap: bumpTex, bumpScale: 1.2 });
    // boulders at unit size, scaled where placed; their height envelope scales with them
    this.boulders = Array.from({ length: 12 }, () => {
      const geo = rockGeometry(noise, rng, 1, 5);
      return { geo, ...rockEnvelope(geo, 24) };
    });
    // low stones, each its own size and height; their climbing surface is built from the real mesh,
    // once per shape here at load, so placing one while walking only blends it into the soil
    this.stones = Array.from({ length: 24 }, () => {
      const radius = 0.22 + Math.pow(rng(), 1.3) * 0.42;
      const height = Math.min(0.3, radius * (0.32 + rng() * 0.22));
      const geo = rockGeometry(noise, rng, radius, 4, { height, worn: true });
      const rMax = rockEnvelope(geo, 8).rMax;
      return { geo, height, rMax, grids: stoneShape(trianglesAt(geo, 0, 0, 0), rMax, height) };
    });
    this.seedlings = seedlingModels(8);
    this.grass = grassMaterial();
    const litterTex = new THREE.CanvasTexture(litterCanvas(rng));
    litterTex.colorSpace = THREE.SRGBColorSpace;
    this.litter = { geo: litterGeometry(), mat: new THREE.MeshStandardMaterial({ map: litterTex, alphaTest: 0.5,
      side: THREE.DoubleSide, roughness: 0.8 }) };
    this.grit = { geo: new THREE.DodecahedronGeometry(1, 0), mat: new THREE.MeshStandardMaterial({ roughness: 0.9 }) };
    // slowest single build of a chunk and of one stone's climbing surface (each is one frame's
    // work), and the time spent on each in all
    this.stats = { built: 0, unloaded: 0, solidBuilt: 0, shifts: 0, buildMs: 0, solidMs: 0, buildMsTotal: 0, solidMsTotal: 0 };
  }

  // ---------- what a chunk holds (a pure function of its index round the world) ----------

  plan(ci, cj) {
    const wi = wrapIndex(ci), wj = wrapIndex(cj);
    const rng = mulberry32(hashSeed("chunk", wi, wj));
    const ox = ci * CHUNK, oz = cj * CHUNK;
    // the chunk's corner in the world's own coordinates, for the few rules tied to the starting place
    const wox = wrapCoord(ox), woz = wrapCoord(oz);
    const inset = this.edgeInset;
    const obstacles = [], stones = [], seedlings = [], tufts = [];
    // the starting body lies along -z from the origin: nothing stands on it or just ahead of it
    const startClear = (u, v, r) => distToSegment(wox + u, woz + v, 0, 1, 0, -12) >= r + this.gap / 2 + 0.4;
    const gapClear = (u, v, r) => !obstacles.some(o => Math.hypot(o.u - u, o.v - v) < o.r + r + this.gap);
    const inside = (u, v, r) => u - r >= inset && v - r >= inset && u + r <= CHUNK - inset && v + r <= CHUNK - inset;

    const nBoulders = 3 + Math.floor(rng() * 3);
    for (let tries = 0; obstacles.length < nBoulders && tries < 200; tries++) {
      const shape = Math.floor(rng() * this.boulders.length), scale = 0.7 + Math.pow(rng(), 2.2) * 1.6;
      const r = this.boulders[shape].rMax * scale, u = rng() * CHUNK, v = rng() * CHUNK, turn = rng() * Math.PI * 2;
      if (!inside(u, v, r) || !startClear(u, v, r) || !gapClear(u, v, r)) continue;
      obstacles.push({ kind: "rock", u, v, r, shape, scale, turn });
    }
    const nSeedlings = 2 + Math.floor(rng() * 3);
    for (let tries = 0; seedlings.length < nSeedlings && tries < 200; tries++) {
      const u = rng() * CHUNK, v = rng() * CHUNK, r = 0.07, model = Math.floor(rng() * this.seedlings.models.length);
      if (!inside(u, v, r) || !startClear(u, v, r) || !gapClear(u, v, r)) continue;
      const s = { kind: "stem", u, v, r, model, turn: rng() * Math.PI * 2 };
      obstacles.push(s);
      seedlings.push(s);
    }
    // low stones: two set just ahead of where the centipede starts, so it meets one straight away
    for (const [x, z, shape] of START_STONES) {
      if (x >= wox && x < wox + CHUNK && z >= woz && z < woz + CHUNK) stones.push({ u: x - wox, v: z - woz, r: this.stones[shape].rMax, shape });
    }
    const nStones = stones.length + 8 + Math.floor(rng() * 5);
    for (let tries = 0; stones.length < nStones && tries < 400; tries++) {
      const shape = Math.floor(rng() * this.stones.length), r = this.stones[shape].rMax;
      const u = rng() * CHUNK, v = rng() * CHUNK;
      if (u - r < 0.1 || v - r < 0.1 || u + r > CHUNK - 0.1 || v + r > CHUNK - 0.1) continue;
      if (distToSegment(wox + u, woz + v, 0, 1, 0, -12) < r + 0.45) continue;
      if (stones.some(s => Math.hypot(s.u - u, s.v - v) < s.r + r + 0.15)) continue;
      if (obstacles.some(o => Math.hypot(o.u - u, o.v - v) < o.r + r + (o.kind === "stem" ? 0.2 : 0.3))) continue;
      stones.push({ u, v, r, shape });
    }
    // grass: tufts at the foot of every boulder, and patches scattered between
    for (const o of obstacles) {
      if (o.kind !== "rock") continue;
      for (let k = 3 + Math.floor(rng() * 3); k > 0; k--) {
        const a = rng() * Math.PI * 2, d = o.r * (0.85 + rng() * 0.25);
        tufts.push({ x: o.u + Math.cos(a) * d, z: o.v + Math.sin(a) * d, r: 0.18 + rng() * 0.22, n: 26 + Math.floor(rng() * 30), h: 0.7 + rng() * 0.7 });
      }
    }
    for (let k = 14 + Math.floor(rng() * 11); k > 0; k--) {
      const u = rng() * CHUNK, v = rng() * CHUNK;
      if (distToSegment(wox + u, woz + v, 0, 1, 0, -12) < 0.8) continue;
      tufts.push({ x: u, z: v, r: 0.2 + rng() * 0.35, n: 30 + Math.floor(rng() * 40), h: 0.8 + rng() * 0.9 });
    }
    return { rng, ox, oz, obstacles, stones, seedlings, tufts };
  }

  // ---------- making one ----------

  build(ci, cj) {
    const plan = this.plan(ci, cj);
    const { rng, ox, oz } = plan;
    const group = new THREE.Group();
    group.position.set(ox, 0, oz);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const height = (u, v) => terrainHeight(ox + u, oz + v);
    const chunk = { ci, cj, group, obstacles: [], stones: [], solid: false, disposables: [] };

    // rocks: boulders and stones as one mesh
    const rockParts = [];
    for (const o of plan.obstacles) {
      if (o.kind !== "rock") continue;
      const B = this.boulders[o.shape];
      const y = height(o.u, o.v) - 0.06 * o.scale;
      m.compose(p.set(o.u, y, o.v), q.setFromAxisAngle(UP, o.turn), s.setScalar(o.scale));
      rockParts.push({ geo: B.geo, matrix: m.clone() });
      const env = B.env.map(h => h * o.scale);
      chunk.obstacles.push({ kind: "rock", x: ox + o.u, z: oz + o.v, y, r: o.r, env });
    }
    for (const st of plan.stones) {
      const S = this.stones[st.shape];
      // sit it on the lowest soil under its footprint, a little sunk, so no edge floats
      let base = height(st.u, st.v);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        base = Math.min(base, height(st.u + Math.cos(a) * st.r, st.v + Math.sin(a) * st.r));
      }
      base -= 0.025;
      rockParts.push({ geo: S.geo, matrix: new THREE.Matrix4().makeTranslation(st.u, base, st.v) });
      chunk.stones.push({ shape: st.shape, x: ox + st.u, y: base, z: oz + st.v, record: null });
    }
    if (rockParts.length) {
      const geo = mergePlaced(rockParts);
      const mesh = new THREE.Mesh(geo, this.rockMat);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      chunk.disposables.push(geo);
    }

    // seedlings: their wood as one mesh, their leaves as one instanced mesh
    if (plan.seedlings.length) {
      const woodParts = [], leafMats = [];
      for (const sd of plan.seedlings) {
        const M = this.seedlings.models[sd.model];
        const place = new THREE.Matrix4().compose(p.set(sd.u, height(sd.u, sd.v), sd.v), q.setFromAxisAngle(UP, sd.turn), s.setScalar(1));
        woodParts.push({ geo: M.wood, matrix: place });
        for (const L of M.leaves) leafMats.push({ matrix: new THREE.Matrix4().multiplyMatrices(place, L.matrix), color: L.color });
        const env = new Float32Array(24).fill(M.top);
        chunk.obstacles.push({ kind: "stem", x: ox + sd.u, z: oz + sd.v, y: height(sd.u, sd.v), r: sd.r, env });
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
    }

    const grass = grassMesh(this.grass, plan.tufts, rng, height);
    group.add(grass);
    // where the tufts stand, in world terms (a butterfly may settle on one)
    chunk.tufts = plan.tufts.map(t => ({ x: ox + t.x, z: oz + t.z, r: t.r, h: t.h, y: height(t.x, t.z) }));
    chunk.disposables.push(grass);

    // leaf litter lying on the soil (walked over, not around)
    const nLitter = 22 + Math.floor(rng() * 12);
    const litter = new THREE.InstancedMesh(this.litter.geo, this.litter.mat, nLitter);
    const c = new THREE.Color();
    for (let i = 0; i < nLitter; i++) {
      const u = rng() * CHUNK, v = rng() * CHUNK, sz = 0.6 + rng() * 0.9;
      e.set((rng() - 0.5) * 0.15, rng() * Math.PI * 2, (rng() - 0.5) * 0.15);
      m.compose(p.set(u, height(u, v), v), q.setFromEuler(e), s.set(sz, sz * (0.6 + rng() * 0.5), sz));
      litter.setMatrixAt(i, m);
      const t = LITTER_TINTS[Math.floor(rng() * LITTER_TINTS.length)], b = 0.85 + rng() * 0.3;
      litter.setColorAt(i, c.setRGB(t[0] * b, t[1] * b, t[2] * b));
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
    group.add(grit);
    chunk.disposables.push(grit);

    this.scene.add(group);
    for (const o of chunk.obstacles) this.rocks.push(o);
    this.chunks.set(keyOf(ci, cj), chunk);
    this.stats.built++;
    return chunk;
  }

  // Give one of a chunk's stones its climbing surface. Returns false when there was none left to do.
  solidifyOne(chunk) {
    const st = chunk.stones.find(x => !x.record);
    if (!st) return false;
    st.record = this.ground.add(this.stones[st.shape].grids, st.x, st.y, st.z);
    this.stats.solidBuilt++;
    return true;
  }

  unload(chunk) {
    this.scene.remove(chunk.group);
    for (const d of chunk.disposables) d.dispose();
    for (const o of chunk.obstacles) this.rocks.splice(this.rocks.indexOf(o), 1);
    for (const st of chunk.stones) if (st.record) this.ground.remove(st.record);
    this.chunks.delete(keyOf(chunk.ci, chunk.cj));
    this.stats.unloaded++;
  }

  // ---------- keeping the right ones around the focus ----------

  // Decide what should exist around (fx, fz): drop what is too far, queue what is missing.
  update(fx, fz) {
    const fi = Math.floor(fx / CHUNK), fj = Math.floor(fz / CHUNK);
    this.focus = { fi, fj };
    for (const chunk of [...this.chunks.values()]) {
      if (Math.abs(chunk.ci - fi) > VIEW + 1 || Math.abs(chunk.cj - fj) > VIEW + 1) this.unload(chunk);
    }
    this.queue = [];
    for (let di = -VIEW; di <= VIEW; di++) for (let dj = -VIEW; dj <= VIEW; dj++) {
      const ci = fi + di, cj = fj + dj, chunk = this.chunks.get(keyOf(ci, cj));
      const near = Math.max(Math.abs(di), Math.abs(dj));
      if (!chunk) this.queue.push({ ci, cj, near });
      else if (near <= SOLID && chunk.stones.some(st => !st.record)) this.queue.push({ ci, cj, near, solid: true });
    }
    // climbing surfaces near the centipede first, then the nearest missing chunks
    this.queue.sort((a, b) => a.near - b.near || (b.solid ? 1 : 0) - (a.solid ? 1 : 0));
  }

  // Do one piece of queued work: build a chunk, or one stone's climbing surface. Returns whether
  // anything was done.
  work() {
    while (this.queue.length) {
      const job = this.queue[0];
      const chunk = this.chunks.get(keyOf(job.ci, job.cj));
      const t0 = performance.now();
      if (!chunk) {
        this.build(job.ci, job.cj);
        const ms = performance.now() - t0;
        this.stats.buildMs = Math.max(this.stats.buildMs, ms);
        this.stats.buildMsTotal += ms;
        // a freshly built chunk near the centipede still needs its stones made climbable
        if (job.near <= SOLID) job.solid = true; else this.queue.shift();
        return true;
      }
      if (job.solid && this.solidifyOne(chunk)) {
        const ms = performance.now() - t0;
        this.stats.solidMs = Math.max(this.stats.solidMs, ms);
        this.stats.solidMsTotal += ms;
        return true;
      }
      this.queue.shift();
    }
    return false;
  }

  clear() {
    for (const chunk of [...this.chunks.values()]) this.unload(chunk);
    this.queue = [];
  }

  // Everything around (fx, fz) at once (at load, and in tests).
  fill(fx, fz) {
    this.update(fx, fz);
    while (this.work()) { /* until the queue is empty */ }
  }

  // The world wrapped round under the centipede: move every chunk, obstacle and stone by (dx, dz),
  // dx and dz whole multiples of WORLD_SIZE, so each chunk now sits at its twin's index.
  shift(dx, dz) {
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
    this.ground.shift(dx, dz);
    for (const job of this.queue) { job.ci += di; job.cj += dj; }
    this.stats.shifts++;
  }

  sway(t) { this.grass.sway(t); }

  // The grass tufts standing within `radius` of (x, z), nearest first.
  tuftsNear(x, z, radius) {
    const out = [];
    for (const chunk of this.chunks.values()) {
      for (const t of chunk.tufts) {
        const d = Math.hypot(t.x - x, t.z - z);
        if (d < radius) out.push({ tuft: t, d });
      }
    }
    return out.sort((a, b) => a.d - b.d).map(o => o.tuft);
  }

  // What presses the grass aside this frame: `fill` writes pressers into the array and returns the count.
  press(fill) { this.grass.pressed(fill(this.grass.pressers)); }
}

const UP = new THREE.Vector3(0, 1, 0);
