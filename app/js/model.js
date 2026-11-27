// The centipede's meshes, modelled on the house centipede, Scutigera coleoptrata: a short, pale
// greyish-yellow body under eight back plates (seven long ones each spanning two leg-bearing
// segments, and a small first one), three dark violet stripes running its length, a rounded head
// with big compound eyes, fifteen pairs of long banded legs that lengthen toward the rear (the last
// pair far longer again, trailing like a second pair of antennae), and antennae longer than the body.
// Everything repeated (plates, leg articles, antenna articles) is one InstancedMesh per part.
import * as THREE from "three";
import { articleGeometry, boneGeometry, mulberry32, plateGeometry, smoothstep, taperedTube } from "./util.js";

export const SEGMENTS = 15;          // leg-bearing segments; the last carries the ultimate legs
export const WALKING = 14;           // walking leg pairs
export const SPACING = 0.27;         // segment pitch along the body
export const HEAD_TO_SEG0 = 0.3;
export const BODY_H = 0.34;          // the body is carried high on its long legs
// The trunk's cross-section, relative to the core's centre line: a low domed back plate over a
// rounded flank, a flat belly plate, legs hinged low on the sides.
export const BODY = {
  coreHalfHeight: 0.07,
  tergiteY: 0.048, tergiteHalfThick: 0.038,
  sterniteY: -0.062, sterniteHalfThick: 0.016,
  hipY: -0.035, coxaY: -0.055,
};
export const ANTENNA_ARTICLES = 40;  // about 3.9 long, longer than the body
export const ULTIMATE_ARTICLES = 26; // the trailing last legs, about 3.4 long
export const TARSUS_BONES = 4;       // the whip-like tarsus: down to the ground, then along it
// A front leg's articles; legScale stretches them toward the rear. Long enough that a foot at rest
// leaves the leg well bent, the knee high over the body like a spider's.
export const LEG = { femur: 0.46, tibia: 0.52, tarsus: 0.34, tip: 0.1, lateral: 0.78 };

export function segWidth(i) {
  return 0.27 * (0.8 + 0.2 * smoothstep(0, 4, i)) * (1 - 0.28 * smoothstep(9, 14, i));
}
export function legScale(i) { return 1 + 0.75 * Math.pow(i / (WALKING - 1), 1.15); }
export function segS(i) { return HEAD_TO_SEG0 + i * SPACING; }
export const TAIL_S = segS(SEGMENTS - 1) + 0.14;

// The back plates: the first covers segment 0, each of the next seven covers a pair of segments.
export const PLATES = 8;
export function plateSegs(k) { return k === 0 ? [0, 0] : [2 * k - 1, 2 * k]; }
export function plateS(k) { const [a, b] = plateSegs(k); return (segS(a) + segS(b)) / 2; }
export function plateHalfLength(k) { return k === 0 ? 0.15 : 0.31; }
export function plateWidth(k) { const [a, b] = plateSegs(k); return Math.max(segWidth(a), segWidth(b)); }

// The animal's colours, after a photograph of a live one: a slate-blue back with pairs of pale cream
// spots on each plate, legs ringed cream and navy ending in long amber feet, amber antennae.
const SLATE = "#34445e", CREAM = "226,214,176", NAVY = "38,40,72"; // CREAM and NAVY as r,g,b, to take an alpha
const AMBER = 0xa8784a;
const rgba = (rgb, a) => `rgba(${rgb},${a})`;

// Plate texture: slate blue, mottled darker, with a pair of pale cream spots at each front corner and
// a smaller pair either side of the middle, a dark posterior margin with the slit of the dorsal
// breathing hole at its middle, and fine punctation. u runs across the plate, v along it (v = 0 at
// the back).
function plateCanvas(seed, marks) {
  const rng = mulberry32(seed);
  const n = 256, c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  // a blue sheen down the middle, darkening to the sides
  const across = g.createLinearGradient(0, 0, n, 0);
  across.addColorStop(0, "rgba(14,18,32,0.55)"); across.addColorStop(0.35, "rgba(70,100,150,0.25)");
  across.addColorStop(0.65, "rgba(70,100,150,0.25)"); across.addColorStop(1, "rgba(14,18,32,0.55)");
  g.fillStyle = across; g.fillRect(0, 0, n, n);
  // soft dark mottling
  for (let i = 0; i < 18; i++) {
    const x = rng() * n, y = rng() * n, r = 14 + rng() * 26;
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, `rgba(10,12,26,${0.12 + rng() * 0.14})`); blot.addColorStop(1, "rgba(10,12,26,0)");
    g.fillStyle = blot; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  if (marks) {
    // the pale marks, soft-edged: a yellowish bar across each front corner, a small pair beside the
    // midline, and a faint pale streak along each side margin
    const mark = (u, v, ru, rv, a, rot = 0) => {
      g.save();
      g.translate(n * u, n * v); g.rotate(rot); g.scale(ru / rv, 1);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, n * rv);
      grad.addColorStop(0, rgba(CREAM, a)); grad.addColorStop(0.55, rgba(CREAM, a * 0.85)); grad.addColorStop(1, rgba(CREAM, 0));
      g.fillStyle = grad; g.beginPath(); g.arc(0, 0, n * rv, 0, Math.PI * 2); g.fill();
      g.restore();
    };
    for (const s of [-1, 1]) {
      mark(0.5 + s * 0.27, 0.85, 0.12, 0.055, 0.95, s * 0.25);
      mark(0.5 + s * 0.09, 0.9, 0.035, 0.03, 0.7);
      mark(0.5 + s * 0.43, 0.55, 0.02, 0.2, 0.3);
    }
    // a thin pale line down the middle
    g.fillStyle = rgba(CREAM, 0.25); g.fillRect(n * 0.49, n * 0.15, n * 0.02, n * 0.75);
    // the posterior margin, and the breathing slit in the middle of it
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
  return c;
}

// The flank between plate and belly: dusky blue-grey and soft, with a cream band low along it where
// the white leg bases sit, and the fold between segments (one segment per tile, v = 0.5 at the joint).
function membraneCanvas(seed) {
  const rng = mulberry32(seed);
  const w = 128, h = 256, c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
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
  return c;
}

// Leg article colours along v (the article's length): a ground colour ringed with bands of another.
// The legs are cream ringed with navy; the base article is plain cream.
function bandCanvas(bands, ground = rgba(CREAM, 1), ring = NAVY) {
  const w = 4, h = 128, c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  g.fillStyle = ground; g.fillRect(0, 0, w, h);
  for (const [v, width] of bands) {
    const grad = g.createLinearGradient(0, h * (v - width), 0, h * (v + width));
    grad.addColorStop(0, rgba(ring, 0)); grad.addColorStop(0.2, rgba(ring, 0.95));
    grad.addColorStop(0.8, rgba(ring, 0.95)); grad.addColorStop(1, rgba(ring, 0));
    g.fillStyle = grad; g.fillRect(0, h * (v - width), w, h * 2 * width);
  }
  return c;
}
// evenly spaced rings, `count` of them, each `width` (as a fraction of the article) either side
const rings = (count, width, offset = 0) => Array.from({ length: count }, (_, k) => [(k + 0.5 + offset) / count, width]);

function canvasTexture(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function instanced(geo, mat, count) {
  const m = new THREE.InstancedMesh(geo, mat, count);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const chitin = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
  color, roughness: 0.42, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.35, envMapIntensity: 0.55, ...extra });

// The flank: one continuous flattened tube along the spine, rebuilt every frame so the body bends
// smoothly between the rigid plates.
export const CORE_RINGS = 96, CORE_RADIAL = 18;
function coreTube(mat) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(CORE_RINGS * CORE_RADIAL * 3);
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(CORE_RINGS * CORE_RADIAL * 2), 2).setUsage(THREE.DynamicDrawUsage));
  const idx = [];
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

// Small pale forcipules under the head, dark at the tips.
function makeForcipule(side) {
  const pivot = new THREE.Group();
  pivot.position.set(side * 0.06, -0.045, 0.1);
  const pts = [[0, 0, 0], [0.035, 0.002, 0.04], [0.042, 0.003, 0.09], [0.026, 0.002, 0.13], [-0.008, -0.003, 0.15]]
    .map(([x, y, z]) => new THREE.Vector3(side * x, y, z));
  const pale = new THREE.Color(0xd9c79a), dark = new THREE.Color(0x2a1e24);
  const geo = taperedTube(pts, 0.024, 0.004, 24, 8, t => pale.clone().lerp(dark, smoothstep(0.55, 0.85, t)));
  const fang = new THREE.Mesh(geo, chitin(0xffffff, { vertexColors: true, clearcoat: 0.7 }));
  fang.castShadow = true;
  pivot.add(fang);
  return pivot;
}

function makeHead(headTex) {
  const head = new THREE.Group();
  head.matrixAutoUpdate = false;
  // rounded, a little wider than the front of the body
  const capsule = new THREE.Mesh(plateGeometry({ n: 2.2, rim: 0.4, dome: 0.6, under: 0.55 }),
    chitin(0xffffff, { map: headTex }));
  capsule.scale.set(0.19, 0.075, 0.18);
  capsule.position.set(0, 0.03, 0.06);
  capsule.castShadow = capsule.receiveShadow = true;
  head.add(capsule);
  const under = new THREE.Mesh(plateGeometry({ n: 2.6, rim: 0.4, dome: 0.6, under: 0.6 }), chitin(0xcfc2a0));
  under.scale.set(0.15, 0.03, 0.11);
  under.position.set(0, -0.04, 0.08);
  head.add(under);
  // the big compound eyes on the sides of the head: low faceted domes, set into it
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

// A compound eye: a dark mosaic of facets, each with a faint pale rim.
function eyeCanvas() {
  const n = 64, c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.fillStyle = "#1c1820"; g.fillRect(0, 0, n, n);
  g.strokeStyle = "rgba(150,140,130,0.45)"; g.lineWidth = 0.6;
  for (let row = 0; row < 12; row++) for (let col = 0; col < 12; col++) {
    const x = (col + (row % 2) * 0.5) * (n / 12), y = row * (n / 12);
    g.beginPath(); g.arc(x, y, n / 26, 0, Math.PI * 2); g.stroke();
  }
  return c;
}

// The head's top: slate blue with a bluer sheen, a pair of small cream spots between the eyes and a
// pale line down the middle.
function headCanvas() {
  const n = 128, c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d");
  g.fillStyle = SLATE; g.fillRect(0, 0, n, n);
  const grad = g.createRadialGradient(n * 0.5, n * 0.55, 4, n * 0.5, n * 0.55, n * 0.4);
  grad.addColorStop(0, "rgba(80,110,160,0.5)"); grad.addColorStop(1, "rgba(14,18,32,0.4)");
  g.fillStyle = grad; g.fillRect(0, 0, n, n);
  g.fillStyle = rgba(CREAM, 0.85);
  for (const s of [-1, 1]) { g.beginPath(); g.ellipse(n * (0.5 + s * 0.14), n * 0.5, n * 0.05, n * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = rgba(CREAM, 0.35); g.fillRect(n * 0.48, 0, n * 0.04, n * 0.7);
  return c;
}

export function buildModel(scene) {
  const legCount = WALKING * 2;
  const plateTex = canvasTexture(plateCanvas(11, true), true);
  const plateBump = canvasTexture(plateCanvas(11, false), false);

  // low and gently arched across, the margins coming down over the flanks
  const tergiteGeo = plateGeometry({ n: 3.0, rim: 0.3, dome: 0.7, under: 0.3, shear: 0.12, arch: 0.4 });
  const tergites = instanced(tergiteGeo, chitin(0xffffff, { map: plateTex, bumpMap: plateBump, bumpScale: 0.6,
    roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, envMapIntensity: 0.6 }), PLATES);
  // the plates alternate faintly in shade, and the hindmost pass into the brown of the tail end
  const shade = new THREE.Color();
  for (let k = 0; k < PLATES; k++) {
    if (k === PLATES - 1) shade.setRGB(1.3, 0.92, 0.62);
    else if (k === PLATES - 2) shade.setRGB(1.06, 0.97, 0.88);
    else shade.setScalar(0.96 + 0.04 * (k % 2));
    tergites.setColorAt(k, shade);
  }
  const sternites = instanced(plateGeometry({ n: 3, rim: 0.4, dome: 0.6, under: 0.6 }),
    new THREE.MeshStandardMaterial({ color: 0xcfc2a0, roughness: 0.6 }), SEGMENTS);

  const memTex = canvasTexture(membraneCanvas(5), true);
  memTex.wrapS = memTex.wrapT = THREE.RepeatWrapping;
  const core = coreTube(new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: memTex, roughness: 0.55,
    sheen: 0.4, sheenColor: new THREE.Color(0x8090a8), sheenRoughness: 0.5, envMapIntensity: 0.5 }));

  // legs: a plain cream base article, then cream closely ringed with navy, ending in a long thin
  // amber foot
  const legMat = (bands, ground) => new THREE.MeshStandardMaterial({ map: canvasTexture(bandCanvas(bands, ground), true), roughness: 0.5 });
  const coxa = instanced(articleGeometry(1, 0.85, 0.1, 8), legMat([]), legCount);
  const femur = instanced(boneGeometry(1, 0.85, 7), legMat(rings(4, 0.085)), legCount);
  const tibia = instanced(boneGeometry(1, 0.75, 7), legMat(rings(4, 0.085, 0.25)), legCount);
  const tarsus = instanced(boneGeometry(1, 0.8, 5),
    new THREE.MeshStandardMaterial({ color: AMBER, roughness: 0.45 }), legCount * TARSUS_BONES);
  const joints = instanced(new THREE.SphereGeometry(1, 8, 6), chitin(0xd8cba6, { clearcoat: 0.2 }), legCount * 2);

  // antennae: thin and amber, a few dark rings near the base
  const antennae = instanced(boneGeometry(1, 0.85, 5), chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5 }), ANTENNA_ARTICLES * 2);
  const amber = new THREE.Color(AMBER), antRing = new THREE.Color(0x2a2a44), antTip = new THREE.Color();
  for (let s = 0; s < 2; s++) for (let k = 0; k < ANTENNA_ARTICLES; k++) {
    const c = k < 8 && k % 2 === 1 ? antRing : antTip.copy(amber).multiplyScalar(1 + 0.25 * k / ANTENNA_ARTICLES);
    antennae.setColorAt(s * ANTENNA_ARTICLES + k, c);
  }
  antennae.castShadow = false;

  // the ultimate legs: ringed cream and navy near the body like the other legs, then long and amber
  const ultimate = instanced(boneGeometry(1, 0.88, 5), chitin(0xffffff, { clearcoat: 0.2, roughness: 0.5 }), ULTIMATE_ARTICLES * 2);
  const ultCream = new THREE.Color(0xd8cba6), ultNavy = new THREE.Color(0x262848);
  for (let s = 0; s < 2; s++) for (let k = 0; k < ULTIMATE_ARTICLES; k++) {
    ultimate.setColorAt(s * ULTIMATE_ARTICLES + k, k < 8 ? (k % 2 ? ultNavy : ultCream) : amber);
  }

  const { head, forcipules } = makeHead(canvasTexture(headCanvas(), true));
  scene.add(tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head);
  return { tergites, sternites, core, coxa, femur, tibia, tarsus, joints, antennae, ultimate, head, forcipules };
}
