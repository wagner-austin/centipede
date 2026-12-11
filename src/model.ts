/**
 * The centipede's meshes, modelled on the house centipede after a photograph of a live one: a
 * slate-blue back with pale cream marks on each plate, legs ringed cream and navy ending in long
 * amber feet, amber antennae, a rounded head with big compound eyes and small pale forcipules.
 * The photograph is the operator's choice, from Mary Reid Barrow, "Who would have thought a
 * centipede could be so beautiful?", Lynnhaven River NOW Nature Notes, 2023-06-14
 * (https://www.lynnhavenrivernow.org/naturenotes/who-would-have-thought-a-centipede-could-be-so-beautiful/):
 * a house centipede found on a porch in Virginia Beach, its body about an inch long and 2 to 3
 * inches with its legs and antennae.
 * Everything repeated (plates, leg articles, antenna articles) is one InstancedMesh per part.
 */
import * as THREE from "three";
import { canvasTexture, paint, rgba } from "./canvas.js";
import { ANTENNA_ARTICLES, BUG_SCALE, PLATES, SEGMENTS, TAIL_S, TARSUS_BONES, ULTIMATE_ARTICLES, WALKING, segS } from "./dimensions.js";
import { articleGeometry, boneGeometry, held, lerp, plateGeometry, smoothstep, taperedTube } from "./util.js";
import { LEG_SPINES, spinedBone } from "./leg-parts.js";
import { seededRandom } from "./world/random.js";

/**
 * The back's tones, set against the photograph (docs/plans/body-antennae.md, "The back's colour"):
 * the plates' ground, the sheen down their middle, the shade at their sides, their blots and their
 * pale punctation. All but the ground are r,g,b, to take an alpha, as CREAM and NAVY are.
 */
const SLATE = "#4a5a60", SHEEN = "100,124,134", SHADE = "16,20,26", BLOT = "12,14,20", GLINT = "160,180,200";
const CREAM = "226,214,176", NAVY = "38,40,72";
const AMBER = 0xa8784a;
/** The belly plates and leg bases: a dull cream that keeps its shading in full sun. */
const PALE = 0xa3966f;
/** How steeply the cuticle's relief tilts its normals: the slope of a unit of height across one texel. */
const CUTICLE_RELIEF = 2.5;
/** A full turn, the plate's discs' sweep: a sum, so that no larger sweep (the same circle) can stand in for it. */
const TURN = Math.PI + Math.PI;

/** The plate's bioluminescent glow colours: ice-cyan on dorsal bars and leg rings, warm amber on tips. */
const GLOW_CYAN = 0x62ecff, GLOW_AMBER = 0xffb34d;

/**
 * Emissive mask matching plateCanvas's cream markings on pure black so the slate-blue cuticle keeps
 * its exact colour while the pale bars, front spots, side accents and dorsal line glow selectively.
 */
function plateEmissiveCanvas(): HTMLCanvasElement {
  const n = 256, { canvas, g } = paint(n, n);
  g.fillStyle = "#000000"; g.fillRect(0, 0, n, n);
  const glow = (u: number, v: number, ru: number, rv: number, a: number, rot: number): void => {
    g.save();
    g.translate(n * u, n * v); g.rotate(rot); g.scale(ru / rv, 1);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, n * rv);
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(0.5, `rgba(255,255,255,${a * 0.7})`);
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.beginPath(); g.arc(0, 0, n * rv, 0, TURN); g.fill();
    g.restore();
  };
  for (const s of [-1, 1]) {
    glow(0.5 + s * 0.27, 0.85, 0.11, 0.048, 1, s * 0.25);
    glow(0.5 + s * 0.09, 0.9, 0.032, 0.026, 0.85, 0);
    glow(0.5 + s * 0.43, 0.55, 0.018, 0.18, 0.55, 0);
  }
  g.fillStyle = "rgba(255,255,255,0.45)"; g.fillRect(n * 0.492, n * 0.16, n * 0.016, n * 0.72);
  return canvas;
}

/** Emissive mask for the head capsule's paired cream spots and midline. */
function headEmissiveCanvas(): HTMLCanvasElement {
  const n = 128, { canvas, g } = paint(n, n);
  g.fillStyle = "#000000"; g.fillRect(0, 0, n, n);
  g.fillStyle = "rgba(255,255,255,0.9)";
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(n * (0.5 + s * 0.14), n * 0.5, n * 0.045, n * 0.065, 0, 0, TURN); g.fill(); }
  g.fillStyle = "rgba(255,255,255,0.5)"; g.fillRect(n * 0.485, 0, n * 0.03, n * 0.68);
  return canvas;
}

/**
 * Emissive ring mask for a banded leg article: illuminates slender strips centred between the dark
 * navy bands so the cream segments shimmer cleanly in dusk and bloom at night.
 */
function bandEmissiveCanvas(bands: readonly Ring[]): HTMLCanvasElement {
  const w = 4, h = 256, { canvas, g } = paint(w, h);
  g.fillStyle = "#000000"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < bands.length; i++) {
    const cur = held(bands[i], i, bands.length);
    const nextV = i + 1 < bands.length ? held(bands[i + 1], i + 1, bands.length)[0] : 1;
    const mid = 0.5 * (cur[0] + nextV), half = 0.035;
    const grad = g.createLinearGradient(0, h * (mid - half), 0, h * (mid + half));
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.5, "rgba(255,255,255,0.95)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad; g.fillRect(0, h * (mid - half), w, h * 2 * half);
  }
  return canvas;
}

/**
 * Plate texture: slate blue, mottled darker, a pair of pale cream bars at the front corners and a
 * smaller pair beside the middle, a dark posterior margin with the slit of the dorsal breathing hole
 * at its middle, and fine punctation. u runs across the plate, v along it (v = 0 at the back).
 */
function plateCanvas(seed: number): HTMLCanvasElement {
  const rng = seededRandom(seed);
  const n = 256, { canvas, g } = paint(n, n);
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  // a sheen down the middle, darkening to the sides
  const across = g.createLinearGradient(0, 0, n, 0);
  across.addColorStop(0, rgba(SHADE, 0.55)); across.addColorStop(0.35, rgba(SHEEN, 0.25));
  across.addColorStop(0.65, rgba(SHEEN, 0.25)); across.addColorStop(1, rgba(SHADE, 0.55));
  g.fillStyle = across; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 18; i++) {
    const x = rng() * n, y = rng() * n, r = 14 + rng() * 26;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, rgba(BLOT, 0.12 + rng() * 0.14)); blot.addColorStop(1, rgba(BLOT, 0));
    g.fillStyle = blot; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const mark = (u: number, v: number, ru: number, rv: number, a: number, rot: number): void => {
    g.save();
    g.translate(n * u, n * v); g.rotate(rot); g.scale(ru / rv, 1);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, n * rv);
    grad.addColorStop(0, rgba(CREAM, a)); grad.addColorStop(0.55, rgba(CREAM, a * 0.85)); grad.addColorStop(1, rgba(CREAM, 0));
    g.fillStyle = grad; g.beginPath(); g.arc(0, 0, n * rv, 0, TURN); g.fill();
    g.restore();
  };
  // the left of each pair then the right, in the order they were first painted
  mark(0.5 - 0.27, 0.85, 0.12, 0.055, 0.95, -0.25);
  mark(0.5 - 0.09, 0.9, 0.035, 0.03, 0.7, 0);
  mark(0.5 - 0.43, 0.55, 0.02, 0.2, 0.3, 0);
  mark(0.5 + 0.27, 0.85, 0.12, 0.055, 0.95, 0.25);
  mark(0.5 + 0.09, 0.9, 0.035, 0.03, 0.7, 0);
  mark(0.5 + 0.43, 0.55, 0.02, 0.2, 0.3, 0);
  g.fillStyle = rgba(CREAM, 0.25); g.fillRect(n * 0.49, n * 0.15, n * 0.02, n * 0.75);
  // the dark margin fades out over its own depth, so one depth sets both its fade and its extent
  const margin = n * 0.16, rim = g.createLinearGradient(0, 0, 0, margin);
  rim.addColorStop(0, "rgba(10,12,24,0.75)"); rim.addColorStop(1, "rgba(10,12,24,0)");
  g.fillStyle = rim; g.fillRect(0, 0, n, margin);
  g.fillStyle = "#0c0e18";
  g.beginPath(); g.ellipse(n * 0.5, n * 0.07, n * 0.035, n * 0.014, 0, 0, TURN); g.fill();
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = rng() < 0.6 ? `rgba(10,12,22,${0.06 + rng() * 0.16})` : rgba(GLINT, 0.03 + rng() * 0.08);
    g.beginPath(); g.arc(rng() * n, rng() * n, 0.35 + rng() * 0.7, 0, TURN); g.fill();
  }
  return canvas;
}

/** The plate cuticle's relief and its roughness, painted from one seed: what the normal and roughness maps are made of. */
export interface Cuticle {
  /** Height, 0 to 1, a texel at a time, rows from v = 0. */
  readonly height: Float32Array;
  /** Roughness, 0 to 1, a texel at a time. */
  readonly rough: Float32Array;
  readonly n: number;
}

/**
 * The plate cuticle's surface, a 256-texel tile, as docs/plans/body-antennae.md ("The cuticle") gives
 * it: a fine grain over the whole plate, shallow round pits scattered on it, and the raised sockets of
 * setae, each a small dome with the hair's pit at its top. The grain is polished on its high points,
 * the pits and sockets duller. Pits and sockets have Gaussian profiles, so none has an edge. Seeded,
 * so every plate and every game is the same.
 */
export function cuticle(seed: number): Cuticle {
  const rng = seededRandom(seed), n = 256, height = new Float32Array(n * n), rough = new Float32Array(n * n);
  // the grain: two octaves of a smoothed random lattice, wrapped round the tile
  for (const [cells, amp] of [[64, 0.3], [128, 0.15]] as const) {
    const lattice = Float32Array.from({ length: cells * cells }, () => rng());
    const cell = (i: number, j: number): number => {
      const k = ((j + cells) % cells) * cells + (i + cells) % cells;
      return held(lattice[k], k, lattice.length);
    };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v);
      const fu = smoothstep(0, 1, u - i), fv = smoothstep(0, 1, v - j);
      const top = cell(i, j) + (cell(i + 1, j) - cell(i, j)) * fu, bottom = cell(i, j + 1) + (cell(i + 1, j + 1) - cell(i, j + 1)) * fu;
      const k = y * n + x;
      height[k] = held(height[k], k, height.length) + amp * (top + (bottom - top) * fv);
    }
  }
  // the grain's high points are the polished ones (its heights run 0 to 0.45, the octaves' sum)
  height.forEach((h, k) => { rough[k] = 0.5 - 0.2 * h; });
  // a round feature of radius r centred at (cx, cy), wrapped, over the texels within 2 r of its centre:
  // its height added in by depth(q), q the distance over r, and its roughness drawn toward dull by
  // exp(-2 q²), all the way at its centre
  const feature = (cx: number, cy: number, r: number, depth: (q: number) => number, dull: number): void => {
    const reach = Math.ceil(2 * r), x0 = Math.round(cx), y0 = Math.round(cy);
    for (let y = y0 - reach; y <= y0 + reach; y++) for (let x = x0 - reach; x <= x0 + reach; x++) {
      const q = Math.hypot(x - cx, y - cy) / r, k = ((y + n) % n) * n + (x + n) % n, w = Math.exp(-2 * q * q);
      const was = held(rough[k], k, rough.length);
      height[k] = held(height[k], k, height.length) + depth(q);
      rough[k] = was + (dull - was) * w;
    }
  };
  for (let i = 0; i < 260; i++) feature(rng() * n, rng() * n, 1 + rng(), q => -0.25 * Math.exp(-2 * q * q), 0.75);
  for (let i = 0; i < 40; i++) {
    feature(rng() * n, rng() * n, 1.5 + rng(), q => 0.25 * Math.exp(-2 * q * q) - 0.2 * Math.exp(-16 * q * q), 0.65);
  }
  return { height, rough, n };
}

/**
 * A canvas of n by n texels, each packed from its texel of the tile by `texel(x, y)` as red, green and
 * blue bytes, opaque, row y of the tile drawn at row n - 1 - y, which three.js's flipped upload puts
 * back at v = y / n.
 */
function dataCanvas(n: number, texel: (x: number, y: number) => readonly [number, number, number]): HTMLCanvasElement {
  const { canvas, g } = paint(n, n), img = g.createImageData(n, n), words = new Uint32Array(img.data.buffer);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [r, gr, b] = texel(x, y);
    // little-endian: red is the low byte, alpha the high; the store takes the word modulo 2^32
    words[(n - 1 - y) * n + x] = 0xff000000 | (b << 16) | (gr << 8) | r;
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

/**
 * The cuticle's normal map: tangent-space normals from the relief's slopes (central differences,
 * wrapped), +x along u and +y along v, packed 0..255 the way three.js reads a normal map.
 */
function normalCanvas(c: Cuticle, strength: number): HTMLCanvasElement {
  const { n, height } = c, h = (x: number, y: number): number => {
    const k = ((y + n) % n) * n + (x + n) % n;
    return held(height[k], k, height.length);
  };
  const pack = (v: number): number => Math.round((v * 0.5 + 0.5) * 255);
  return dataCanvas(n, (x, y) => {
    const sx = (h(x + 1, y) - h(x - 1, y)) * strength, sy = (h(x, y + 1) - h(x, y - 1)) * strength, len = Math.hypot(sx, sy, 1);
    return [pack(-sx / len), pack(-sy / len), pack(1 / len)];
  });
}

/** The cuticle's roughness map, grey, so its green, where three.js reads roughness, is the roughness. */
function roughnessCanvas(c: Cuticle): HTMLCanvasElement {
  return dataCanvas(c.n, (x, y) => {
    const k = y * c.n + x, r = Math.round(held(c.rough[k], k, c.rough.length) * 255);
    return [r, r, r];
  });
}

/**
 * The flank between plate and belly: dusky blue-grey and soft, with a cream band low along it where
 * the pale leg bases sit, and the fold between segments (one segment per tile, v = 0.5 at the joint).
 */
function membraneCanvas(seed: number): HTMLCanvasElement {
  const rng = seededRandom(seed);
  const w = 128, h = 256, { canvas, g } = paint(w, h);
  g.fillStyle = "#4a5466"; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 80; i++) {
    g.fillStyle = rng() < 0.5 ? `rgba(14,16,30,${0.08 + rng() * 0.12})` : rgba(CREAM, 0.06 + rng() * 0.1);
    g.beginPath(); g.ellipse(rng() * w, rng() * h, 3 + rng() * 9, 6 + rng() * 18, 0, 0, Math.PI * 2); g.fill();
  }
  // u = 0 and 0.5 are the flanks (the core's radial index starts on the right side)
  for (const u of [0.02, 0.48, 0.52, 0.98]) {
    const grad = g.createLinearGradient(w * (u - 0.06), 0, w * (u + 0.06), 0);
    grad.addColorStop(0, rgba(CREAM, 0)); grad.addColorStop(0.5, rgba(CREAM, 0.6)); grad.addColorStop(1, rgba(CREAM, 0));
    g.fillStyle = grad; g.fillRect(w * (u - 0.06), 0, w * 0.12, h);
  }
  const fold = g.createLinearGradient(0, h * 0.4, 0, h * 0.6);
  fold.addColorStop(0, "rgba(10,12,22,0)"); fold.addColorStop(0.5, "rgba(10,12,22,0.45)"); fold.addColorStop(1, "rgba(10,12,22,0)");
  g.fillStyle = fold; g.fillRect(0, 0, w, h);
  return canvas;
}

/** A ring round a leg article: where along it (0..1) and how far either side. */
export interface Ring extends ReadonlyArray<number> { readonly 0: number; readonly 1: number; readonly length: 2 }

/** The tarsus's amber and the darker amber of the joints between its many short articles, as r,g,b. */
const TARSUS_AMBER = "168,120,74", TARSUS_JOINT = "96,64,38";

/**
 * A leg article's colours along its length: a ground colour ringed with bands of another (r,g,b each):
 * cream ringed with navy on femur and tibia, amber ringed at its joints on the tarsus.
 */
function bandCanvas(bands: readonly Ring[], ground: string, band: string): HTMLCanvasElement {
  const w = 4, h = 256, { canvas, g } = paint(w, h);
  g.fillStyle = rgba(ground, 1); g.fillRect(0, 0, w, h);
  for (const [v, width] of bands) {
    const grad = g.createLinearGradient(0, h * (v - width), 0, h * (v + width));
    grad.addColorStop(0, rgba(band, 0)); grad.addColorStop(0.08, rgba(band, 0.95));
    grad.addColorStop(0.92, rgba(band, 0.95)); grad.addColorStop(1, rgba(band, 0));
    g.fillStyle = grad; g.fillRect(0, h * (v - width), w, h * 2 * width);
  }
  return canvas;
}

/** `count` evenly spaced rings, each `width` either side, moved `offset` of a spacing along. */
export const rings = (count: number, width: number, offset = 0): Ring[] =>
  Array.from({ length: count }, (_, k): Ring => [(k + 0.5 + offset) / count, width]);

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, count: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const chitin = (color: THREE.ColorRepresentation, extra: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial =>
  new THREE.MeshPhysicalMaterial({
    color, roughness: 0.42, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.35, envMapIntensity: 0.55, ...extra });

/** The flank: one continuous flattened tube along the spine, its rings and normals rebuilt every frame. */
export const CORE_RINGS = 96, CORE_RADIAL = 18;
/** Where along the spine each ring of the flank lies, from just ahead of the first segment to just behind the tail. */
export const CORE_RING_S: readonly number[] = Array.from({ length: CORE_RINGS }, (_, r) => lerp(-0.1 * BUG_SCALE, TAIL_S + 0.02 * BUG_SCALE, r / (CORE_RINGS - 1)));
/** Each ring's place along the body in segment pitches from the first segment: one texture tile per segment, centred on it. */
export const CORE_RING_ALONG: readonly number[] = CORE_RING_S.map(s => (s - segS(0)) / (segS(1) - segS(0)));

/** The four points of the flank's grid a point's normal is worked from, by their index in the tube. */
export interface CoreNeighbours {
  /** The same point of the ring behind, or of its own ring at the head end. */
  readonly behind: number;
  /** The same point of the ring ahead, or of its own ring at the tail end. */
  readonly ahead: number;
  /** The point before it round its ring. */
  readonly before: number;
  /** The point after it round its ring. */
  readonly after: number;
}

/**
 * Each point of the flank's neighbours, in the tube's order (ring by ring, CORE_RADIAL points round
 * each): the tube's grid never changes, so skeleton.ts's writeCoreNormals walks this table each frame.
 */
export const CORE_NEIGHBOURS: readonly CoreNeighbours[] = Array.from({ length: CORE_RINGS * CORE_RADIAL }, (_, i) => {
  const r = Math.floor(i / CORE_RADIAL), k = i % CORE_RADIAL, ring = r * CORE_RADIAL;
  return {
    behind: Math.max(r - 1, 0) * CORE_RADIAL + k,
    ahead: Math.min(r + 1, CORE_RINGS - 1) * CORE_RADIAL + k,
    before: ring + (k + CORE_RADIAL - 1) % CORE_RADIAL,
    after: ring + (k + 1) % CORE_RADIAL,
  };
});

/**
 * The flank tube: its index and its texture coordinates, which depend only on where each ring lies
 * along the spine and where each point lies round it, so are written once here; its positions and
 * normals are written each frame (skeleton.ts's writeBody).
 */
function coreTube(mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.BufferGeometry(), n = CORE_RINGS * CORE_RADIAL;
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
  const uv = new Float32Array(n * 2);
  CORE_RING_ALONG.forEach((along, r) => {
    for (let k = 0; k < CORE_RADIAL; k++) uv.set([k / CORE_RADIAL, along], (r * CORE_RADIAL + k) * 2);
  });
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const idx: number[] = [];
  for (let r = 0; r < CORE_RINGS - 1; r++) for (let k = 0; k < CORE_RADIAL; k++) {
    const a = r * CORE_RADIAL + k, b = r * CORE_RADIAL + (k + 1) % CORE_RADIAL;
    const c = a + CORE_RADIAL, d = b + CORE_RADIAL;
    idx.push(a, c, b, b, c, d);
  }
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A small pale forcipule under the head, dark at the tip, on the given side (-1 left, 1 right). */
function makeForcipule(side: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(side * 0.06 * BUG_SCALE, -0.045 * BUG_SCALE, 0.1 * BUG_SCALE);
  const shape: readonly (readonly [number, number, number])[] = [[0, 0, 0], [0.035, 0.002, 0.04], [0.042, 0.003, 0.09], [0.026, 0.002, 0.13], [-0.008, -0.003, 0.15]];
  const pts = shape.map(([x, y, z]) => new THREE.Vector3(side * x * BUG_SCALE, y * BUG_SCALE, z * BUG_SCALE));
  const pale = new THREE.Color(0xd9c79a), dark = new THREE.Color(0x2a1e24);
  const geo = taperedTube(pts, 0.024 * BUG_SCALE, 0.004 * BUG_SCALE, 24, 8, t => pale.clone().lerp(dark, smoothstep(0.55, 0.85, t)));
  const fang = new THREE.Mesh(geo, chitin(0xffffff, { vertexColors: true, clearcoat: 0.7 }));
  fang.castShadow = true;
  pivot.add(fang);
  return pivot;
}

/** A compound eye: a dark mosaic of facets, each with a faint pale rim. */
function eyeCanvas(): HTMLCanvasElement {
  const n = 64, { canvas, g } = paint(n, n);
  g.fillStyle = "#1c1820"; g.fillRect(0, 0, n, n);
  g.strokeStyle = "rgba(150,140,130,0.45)"; g.lineWidth = 0.6;
  for (let row = 0; row < 12; row++) for (let col = 0; col < 12; col++) {
    const x = (col + (row % 2) * 0.5) * (n / 12), y = row * (n / 12);
    g.beginPath(); g.arc(x, y, n / 26, 0, Math.PI * 2); g.stroke();
  }
  return canvas;
}

/** The head's top: the plates' slate with a paler sheen, two small cream spots and a pale midline. */
function headCanvas(): HTMLCanvasElement {
  const n = 128, { canvas, g } = paint(n, n);
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  const grad = g.createRadialGradient(n * 0.5, n * 0.55, 4, n * 0.5, n * 0.55, n * 0.4);
  grad.addColorStop(0, "rgba(108,130,140,0.5)"); grad.addColorStop(1, rgba(SHADE, 0.4));
  g.fillStyle = grad; g.fillRect(0, 0, n, n);
  g.fillStyle = rgba(CREAM, 0.85);
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(n * (0.5 + s * 0.14), n * 0.5, n * 0.05, n * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = rgba(CREAM, 0.35); g.fillRect(n * 0.48, 0, n * 0.04, n * 0.7);
  return canvas;
}

function makeHead(): { head: THREE.Group; forcipules: THREE.Group[]; capsuleMat: THREE.MeshPhysicalMaterial } {
  const head = new THREE.Group();
  head.name = "head";
  head.matrixAutoUpdate = false;
  const capsuleMat = chitin(0xffffff, {
    map: canvasTexture(headCanvas(), true),
    emissive: GLOW_CYAN,
    emissiveMap: canvasTexture(headEmissiveCanvas(), false),
    emissiveIntensity: 0.75,
  });
  const capsule = new THREE.Mesh(plateGeometry({ n: 2.2, rim: 0.4, dome: 0.6, under: 0.55, shear: 0, arch: 0 }), capsuleMat);
  capsule.scale.set(0.19 * BUG_SCALE, 0.075 * BUG_SCALE, 0.18 * BUG_SCALE);
  capsule.position.set(0, 0.03 * BUG_SCALE, 0.06 * BUG_SCALE);
  capsule.castShadow = capsule.receiveShadow = true;
  head.add(capsule);
  const under = new THREE.Mesh(plateGeometry({ n: 2.6, rim: 0.4, dome: 0.6, under: 0.6, shear: 0, arch: 0 }), chitin(0xcfc2a0));
  under.scale.set(0.15 * BUG_SCALE, 0.03 * BUG_SCALE, 0.11 * BUG_SCALE);
  under.position.set(0, -0.04 * BUG_SCALE, 0.08 * BUG_SCALE);
  head.add(under);
  const eyeMat = new THREE.MeshStandardMaterial({ map: canvasTexture(eyeCanvas(), true), roughness: 0.45, metalness: 0.1 });
  const eyeGeo = new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  for (const side of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.scale.set(0.05 * BUG_SCALE, 0.022 * BUG_SCALE, 0.06 * BUG_SCALE);
    e.position.set(side * 0.135 * BUG_SCALE, 0.06 * BUG_SCALE, 0.1 * BUG_SCALE);
    e.rotation.set(0, side * 0.35, -side * 0.9);
    e.castShadow = true;
    head.add(e);
  }
  const forcipules = [-1, 1].map(side => {
    const f = makeForcipule(side);
    head.add(f);
    return f;
  });
  return { head, forcipules, capsuleMat };
}

/** Every mesh of the centipede, posed each frame by the simulation. */
export interface Model {
  readonly tergites: THREE.InstancedMesh;
  readonly sternites: THREE.InstancedMesh;
  readonly core: THREE.Mesh;
  readonly coxa: THREE.InstancedMesh;
  readonly femur: THREE.InstancedMesh;
  readonly tibia: THREE.InstancedMesh;
  readonly tarsus: THREE.InstancedMesh;
  readonly joints: THREE.InstancedMesh;
  readonly antennae: THREE.InstancedMesh;
  readonly ultimate: THREE.InstancedMesh;
  readonly head: THREE.Group;
  readonly forcipules: readonly THREE.Group[];
  /** Scale body/leg emissive radiance for `night` in [0, 1] and advance traveling antenna circlets at `time` (s). */
  setGlow(night: number, time: number): void;
}

/** The colour of antenna article k: dark rings among the first eight, amber brightening toward the tip. */
export function antennaColor(k: number, out: THREE.Color): THREE.Color {
  return k < 8 && k % 2 === 1 ? out.set(0x2a2a44) : out.set(AMBER).multiplyScalar(1 + 0.25 * k / ANTENNA_ARTICLES);
}

/** The colour of ultimate-leg article k: cream and navy alternating for the first eight, then amber. */
export function ultimateColor(k: number, out: THREE.Color): THREE.Color {
  return out.set(k < 8 ? (k % 2 === 1 ? 0x262848 : 0xd8cba6) : AMBER);
}

/** The tint of back plate k: alternating faintly, the hindmost two passing into the tail's brown. */
export function plateTint(k: number, out: THREE.Color): THREE.Color {
  if (k === PLATES - 1) return out.setRGB(1.3, 0.92, 0.62);
  if (k === PLATES - 2) return out.setRGB(1.06, 0.97, 0.88);
  return out.setScalar(0.96 + 0.04 * (k % 2));
}

/**
 * Build the centipede's meshes and add them to the scene.
 *
 * Args:
 *   scene (THREE.Scene): where they go.
 *
 * Returns:
 *   Model: the meshes.
 */
export function buildModel(scene: THREE.Scene): Model {
  const legCount = WALKING * 2;
  const plateTex = canvasTexture(plateCanvas(11), true);
  const plate = cuticle(12);

  const tergiteGeo = plateGeometry({ n: 3.0, rim: 0.3, dome: 0.7, under: 0.3, shear: 0.12, arch: 0.4 });
  // the roughness map's green, 0.41 to 0.5 on the grain and toward 0.75 in the pits, scales the material's
  // 1: the grain about the old plates' 0.42 and polished on its high points, the pits and sockets duller
  const tergiteMat = chitin(0xffffff, { map: plateTex,
    normalMap: canvasTexture(normalCanvas(plate, CUTICLE_RELIEF), false), normalScale: new THREE.Vector2(1, 1),
    roughnessMap: canvasTexture(roughnessCanvas(plate), false), roughness: 1,
    emissive: GLOW_CYAN, emissiveMap: canvasTexture(plateEmissiveCanvas(), false), emissiveIntensity: 0.75,
    clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.6 });
  const tergites = instanced(tergiteGeo, tergiteMat, PLATES);
  tergites.name = "tergites";
  const c = new THREE.Color();
  for (let k = 0; k < PLATES; k++) tergites.setColorAt(k, plateTint(k, c));
  const sternites = instanced(plateGeometry({ n: 3, rim: 0.4, dome: 0.6, under: 0.6, shear: 0, arch: 0 }),
    new THREE.MeshStandardMaterial({ color: PALE, roughness: 0.6 }), SEGMENTS);

  const memTex = canvasTexture(membraneCanvas(5), true);
  memTex.wrapS = memTex.wrapT = THREE.RepeatWrapping;
  const core = coreTube(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: memTex, roughness: 0.55,
    sheen: 0.4, sheenColor: new THREE.Color(0x8090a8), sheenRoughness: 0.5, envMapIntensity: 0.5 }));

  const legMat = (bands: readonly Ring[]): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color: 0xd6d0c4,
      map: canvasTexture(bandCanvas(bands, CREAM, NAVY), true),
      emissive: GLOW_CYAN,
      emissiveMap: canvasTexture(bandEmissiveCanvas(bands), false),
      emissiveIntensity: 0.55,
      roughness: 0.5,
    });
  const coxa = instanced(articleGeometry(1, 0.8, 0.12, 14), new THREE.MeshStandardMaterial({ color: PALE, roughness: 0.55 }), legCount);
  const femurMat = legMat(rings(4, 0.085));
  const tibiaMat = legMat(rings(4, 0.085, 0.25));
  const femur = instanced(spinedBone(1, 0.82, 8, LEG_SPINES), femurMat, legCount);
  const tibia = instanced(spinedBone(1, 0.75, 8, LEG_SPINES), tibiaMat, legCount);
  const tarsusMat = new THREE.MeshStandardMaterial({
    map: canvasTexture(bandCanvas(rings(3, 0.05), TARSUS_AMBER, TARSUS_JOINT), true),
    emissive: GLOW_AMBER,
    emissiveIntensity: 0.35,
    roughness: 0.45,
  });
  const tarsus = instanced(boneGeometry(1, 0.86, 6), tarsusMat, legCount * TARSUS_BONES);
  const jointMat = chitin(0xd8cba6, { clearcoat: 0.2, emissive: GLOW_CYAN, emissiveIntensity: 0.65 });
  const joints = instanced(new THREE.SphereGeometry(1, 8, 6), jointMat, legCount * 2);

  const antennaPulse = { uPulseTime: { value: 0 }, uPulseGlow: { value: 1 } };
  const antennaMat = chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5, emissive: GLOW_AMBER, emissiveIntensity: 0.35 });
  antennaMat.customProgramCacheKey = (): string => "antenna-circlets-v1";
  antennaMat.onBeforeCompile = (shader): void => {
    shader.uniforms.uPulseTime = antennaPulse.uPulseTime;
    shader.uniforms.uPulseGlow = antennaPulse.uPulseGlow;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aAlong;\nvarying float vAlong;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvAlong = aAlong + position.y / ${String(ANTENNA_ARTICLES)}.0;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uPulseTime;\nuniform float uPulseGlow;\nvarying float vAlong;")
      .replace("#include <emissivemap_fragment>", [
        "#include <emissivemap_fragment>",
        "float cPhase = fract(vAlong * 3.0 - uPulseTime * 0.55);",
        "float cDist = min(cPhase, 1.0 - cPhase);",
        "float cRing = exp(-cDist * cDist * 140.0) * smoothstep(0.0, 0.08, vAlong) * (1.0 - 0.15 * vAlong);",
        "totalEmissiveRadiance += vec3(0.45, 0.96, 1.0) * (cRing * 2.6 * uPulseGlow);",
      ].join("\n"));
  };
  const antennaGeo = boneGeometry(1, 0.85, 5);
  const antennaAlong = new Float32Array(ANTENNA_ARTICLES * 2);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ANTENNA_ARTICLES; k++) antennaAlong[s * ANTENNA_ARTICLES + k] = k / ANTENNA_ARTICLES;
  antennaGeo.setAttribute("aAlong", new THREE.InstancedBufferAttribute(antennaAlong, 1));
  const antennae = instanced(antennaGeo, antennaMat, ANTENNA_ARTICLES * 2);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ANTENNA_ARTICLES; k++) antennae.setColorAt(s * ANTENNA_ARTICLES + k, antennaColor(k, c));
  antennae.castShadow = false;
  antennae.name = "antennae";

  const ultimateMat = chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5, emissive: GLOW_AMBER, emissiveIntensity: 0.35 });
  const ultimate = instanced(boneGeometry(1, 0.88, 5), ultimateMat, ULTIMATE_ARTICLES * 2);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ULTIMATE_ARTICLES; k++) ultimate.setColorAt(s * ULTIMATE_ARTICLES + k, ultimateColor(k, c));
  ultimate.name = "ultimate";

  const { head, forcipules, capsuleMat } = makeHead();
  const setGlow = (night: number, time: number): void => {
    const dorsal = lerp(0.75, 2.25, night);
    const ringsGlow = lerp(0.55, 1.9, night);
    const jointGlow = lerp(0.65, 2.0, night);
    const tipGlow = lerp(0.35, 1.45, night);
    tergiteMat.emissiveIntensity = dorsal;
    capsuleMat.emissiveIntensity = dorsal;
    femurMat.emissiveIntensity = ringsGlow;
    tibiaMat.emissiveIntensity = ringsGlow;
    jointMat.emissiveIntensity = jointGlow;
    tarsusMat.emissiveIntensity = tipGlow;
    antennaMat.emissiveIntensity = tipGlow;
    ultimateMat.emissiveIntensity = tipGlow;
    antennaPulse.uPulseTime.value = time;
    antennaPulse.uPulseGlow.value = lerp(0, 1, night);
  };
  scene.add(tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head);
  return { tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head, forcipules, setGlow };
}
