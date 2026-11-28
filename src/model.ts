/**
 * The centipede's meshes, modelled on the house centipede after a photograph of a live one: a
 * slate-blue back with pale cream marks on each plate, legs ringed cream and navy ending in long
 * amber feet, amber antennae, a rounded head with big compound eyes and small pale forcipules.
 * Everything repeated (plates, leg articles, antenna articles) is one InstancedMesh per part.
 */
import * as THREE from "three";
import { canvasTexture, paint, rgba } from "./canvas.js";
import { ANTENNA_ARTICLES, PLATES, SEGMENTS, TAIL_S, TARSUS_BONES, ULTIMATE_ARTICLES, WALKING, segS } from "./dimensions.js";
import { articleGeometry, boneGeometry, lerp, plateGeometry, smoothstep, taperedTube } from "./util.js";
import { seededRandom } from "./world/random.js";

const SLATE = "#34445e", CREAM = "226,214,176", NAVY = "38,40,72"; // CREAM and NAVY as r,g,b, to take an alpha
const AMBER = 0xa8784a;

/**
 * Plate texture: slate blue, mottled darker; with marks, a pair of pale cream bars at the front
 * corners and a smaller pair beside the middle, a dark posterior margin with the slit of the dorsal
 * breathing hole at its middle, and fine punctation. u runs across the plate, v along it (v = 0 at
 * the back). Without marks it is the bump map's grain alone.
 */
function plateCanvas(seed: number, marks: boolean): HTMLCanvasElement {
  const rng = seededRandom(seed);
  const n = 256, { canvas, g } = paint(n, n);
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  // a blue sheen down the middle, darkening to the sides
  const across = g.createLinearGradient(0, 0, n, 0);
  across.addColorStop(0, "rgba(14,18,32,0.55)"); across.addColorStop(0.35, "rgba(70,100,150,0.25)");
  across.addColorStop(0.65, "rgba(70,100,150,0.25)"); across.addColorStop(1, "rgba(14,18,32,0.55)");
  g.fillStyle = across; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 18; i++) {
    const x = rng() * n, y = rng() * n, r = 14 + rng() * 26;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(10,12,26,${0.12 + rng() * 0.14})`); blot.addColorStop(1, "rgba(10,12,26,0)");
    g.fillStyle = blot; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  if (marks) {
    const mark = (u: number, v: number, ru: number, rv: number, a: number, rot: number): void => {
      g.save();
      g.translate(n * u, n * v); g.rotate(rot); g.scale(ru / rv, 1);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, n * rv);
      grad.addColorStop(0, rgba(CREAM, a)); grad.addColorStop(0.55, rgba(CREAM, a * 0.85)); grad.addColorStop(1, rgba(CREAM, 0));
      g.fillStyle = grad; g.beginPath(); g.arc(0, 0, n * rv, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    for (const s of [-1, 1]) {
      mark(0.5 + s * 0.27, 0.85, 0.12, 0.055, 0.95, s * 0.25);
      mark(0.5 + s * 0.09, 0.9, 0.035, 0.03, 0.7, 0);
      mark(0.5 + s * 0.43, 0.55, 0.02, 0.2, 0.3, 0);
    }
    g.fillStyle = rgba(CREAM, 0.25); g.fillRect(n * 0.49, n * 0.15, n * 0.02, n * 0.75);
    const rim = g.createLinearGradient(0, 0, 0, n * 0.16);
    rim.addColorStop(0, "rgba(10,12,24,0.75)"); rim.addColorStop(1, "rgba(10,12,24,0)");
    g.fillStyle = rim; g.fillRect(0, 0, n, n * 0.16);
    g.fillStyle = "#0c0e18";
    g.beginPath(); g.ellipse(n * 0.5, n * 0.07, n * 0.035, n * 0.014, 0, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = rng() < 0.6 ? `rgba(10,12,22,${0.06 + rng() * 0.16})` : `rgba(150,180,220,${0.03 + rng() * 0.08})`;
    g.beginPath(); g.arc(rng() * n, rng() * n, 0.35 + rng() * 0.7, 0, Math.PI * 2); g.fill();
  }
  return canvas;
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

/** Leg article colours along its length: cream ringed with bands of navy. */
function bandCanvas(bands: readonly Ring[]): HTMLCanvasElement {
  const w = 4, h = 128, { canvas, g } = paint(w, h);
  g.fillStyle = rgba(CREAM, 1); g.fillRect(0, 0, w, h);
  for (const [v, width] of bands) {
    const grad = g.createLinearGradient(0, h * (v - width), 0, h * (v + width));
    grad.addColorStop(0, rgba(NAVY, 0)); grad.addColorStop(0.2, rgba(NAVY, 0.95));
    grad.addColorStop(0.8, rgba(NAVY, 0.95)); grad.addColorStop(1, rgba(NAVY, 0));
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
export const CORE_RING_S: readonly number[] = Array.from({ length: CORE_RINGS }, (_, r) => lerp(-0.1, TAIL_S + 0.02, r / (CORE_RINGS - 1)));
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
  mesh.name = "core";
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** A small pale forcipule under the head, dark at the tip, on the given side (-1 left, 1 right). */
function makeForcipule(side: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(side * 0.06, -0.045, 0.1);
  const pts = [[0, 0, 0], [0.035, 0.002, 0.04], [0.042, 0.003, 0.09], [0.026, 0.002, 0.13], [-0.008, -0.003, 0.15]]
    .map(([x = 0, y = 0, z = 0]) => new THREE.Vector3(side * x, y, z));
  const pale = new THREE.Color(0xd9c79a), dark = new THREE.Color(0x2a1e24);
  const geo = taperedTube(pts, 0.024, 0.004, 24, 8, t => pale.clone().lerp(dark, smoothstep(0.55, 0.85, t)));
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

/** The head's top: slate blue with a bluer sheen, two small cream spots and a pale midline. */
function headCanvas(): HTMLCanvasElement {
  const n = 128, { canvas, g } = paint(n, n);
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  const grad = g.createRadialGradient(n * 0.5, n * 0.55, 4, n * 0.5, n * 0.55, n * 0.4);
  grad.addColorStop(0, "rgba(80,110,160,0.5)"); grad.addColorStop(1, "rgba(14,18,32,0.4)");
  g.fillStyle = grad; g.fillRect(0, 0, n, n);
  g.fillStyle = rgba(CREAM, 0.85);
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(n * (0.5 + s * 0.14), n * 0.5, n * 0.05, n * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = rgba(CREAM, 0.35); g.fillRect(n * 0.48, 0, n * 0.04, n * 0.7);
  return canvas;
}

function makeHead(): { head: THREE.Group; forcipules: THREE.Group[] } {
  const head = new THREE.Group();
  head.matrixAutoUpdate = false;
  const capsule = new THREE.Mesh(plateGeometry({ n: 2.2, rim: 0.4, dome: 0.6, under: 0.55, shear: 0, arch: 0 }),
    chitin(0xffffff, { map: canvasTexture(headCanvas(), true) }));
  capsule.scale.set(0.19, 0.075, 0.18);
  capsule.position.set(0, 0.03, 0.06);
  capsule.castShadow = capsule.receiveShadow = true;
  head.add(capsule);
  const under = new THREE.Mesh(plateGeometry({ n: 2.6, rim: 0.4, dome: 0.6, under: 0.6, shear: 0, arch: 0 }), chitin(0xcfc2a0));
  under.scale.set(0.15, 0.03, 0.11);
  under.position.set(0, -0.04, 0.08);
  head.add(under);
  const eyeMat = new THREE.MeshStandardMaterial({ map: canvasTexture(eyeCanvas(), true), roughness: 0.45, metalness: 0.1 });
  const eyeGeo = new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  for (const side of [-1, 1]) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    e.scale.set(0.05, 0.022, 0.06);
    e.position.set(side * 0.135, 0.06, 0.1);
    e.rotation.set(0, side * 0.35, -side * 0.9);
    e.castShadow = true;
    head.add(e);
  }
  const forcipules = [-1, 1].map(side => {
    const f = makeForcipule(side);
    head.add(f);
    return f;
  });
  return { head, forcipules };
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
  const plateTex = canvasTexture(plateCanvas(11, true), true);
  const plateBump = canvasTexture(plateCanvas(11, false), false);

  const tergiteGeo = plateGeometry({ n: 3.0, rim: 0.3, dome: 0.7, under: 0.3, shear: 0.12, arch: 0.4 });
  const tergites = instanced(tergiteGeo, chitin(0xffffff, { map: plateTex, bumpMap: plateBump, bumpScale: 0.6,
    roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.6 }), PLATES);
  const c = new THREE.Color();
  for (let k = 0; k < PLATES; k++) tergites.setColorAt(k, plateTint(k, c));
  const sternites = instanced(plateGeometry({ n: 3, rim: 0.4, dome: 0.6, under: 0.6, shear: 0, arch: 0 }),
    new THREE.MeshStandardMaterial({ color: 0xcfc2a0, roughness: 0.6 }), SEGMENTS);

  const memTex = canvasTexture(membraneCanvas(5), true);
  memTex.wrapS = memTex.wrapT = THREE.RepeatWrapping;
  const core = coreTube(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: memTex, roughness: 0.55,
    sheen: 0.4, sheenColor: new THREE.Color(0x8090a8), sheenRoughness: 0.5, envMapIntensity: 0.5 }));

  const legMat = (bands: readonly Ring[]): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ map: canvasTexture(bandCanvas(bands), true), roughness: 0.5 });
  const coxa = instanced(articleGeometry(1, 0.85, 0.1, 8), legMat([]), legCount);
  const femur = instanced(boneGeometry(1, 0.85, 7), legMat(rings(4, 0.085)), legCount);
  const tibia = instanced(boneGeometry(1, 0.75, 7), legMat(rings(4, 0.085, 0.25)), legCount);
  const tarsus = instanced(boneGeometry(1, 0.8, 5),
    new THREE.MeshStandardMaterial({ color: AMBER, roughness: 0.45 }), legCount * TARSUS_BONES);
  const joints = instanced(new THREE.SphereGeometry(1, 8, 6), chitin(0xd8cba6, { clearcoat: 0.2 }), legCount * 2);

  const antennae = instanced(boneGeometry(1, 0.85, 5), chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5 }), ANTENNA_ARTICLES * 2);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ANTENNA_ARTICLES; k++) antennae.setColorAt(s * ANTENNA_ARTICLES + k, antennaColor(k, c));
  antennae.castShadow = false;

  const ultimate = instanced(boneGeometry(1, 0.88, 5), chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5 }), ULTIMATE_ARTICLES * 2);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ULTIMATE_ARTICLES; k++) ultimate.setColorAt(s * ULTIMATE_ARTICLES + k, ultimateColor(k, c));

  const { head, forcipules } = makeHead();
  scene.add(tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head);
  return { tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head, forcipules };
}
