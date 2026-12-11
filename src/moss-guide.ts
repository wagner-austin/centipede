/**
 * Natural diegetic butterfly guide: a subtle, translucent, barely-glowing trail of dappled forest
 * moss patches hugging the terrain (and creeping smoothly onto tree bark when the nearest wild
 * butterfly flutters in a canopy) so players can find butterflies without UI chrome.
 */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import { canvasTexture, paint } from "./canvas.js";
import type { Ground } from "./ground.js";
import type { Pose } from "./trail.js";
import { held, lerp, smoothstep } from "./util.js";
import { seededRandom } from "./world/random.js";

/** Number of instanced mossy ground/bark patches pooled in the single guide mesh. */
export const MOSS_PATCHES = 44;
/** Start the moss path ahead of the centipede's head so it never crowds the antennae. */
const START_GAP = 1.8;
/** Maximum forward span (world units) painted ahead of the head along the trail. */
const MAX_GUIDE_SPAN = 26;

/** Minimal wild-butterfly shape consumed by MossGuide. */
export interface GuideTarget { readonly pos: THREE.Vector3 }

const _up = new THREE.Vector3(0, 1, 0);
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _bark = newBarkHit();

/** Dappled organic moss tuft alpha/tone map painted once and shared across every patch instance. */
function mossCanvas(): HTMLCanvasElement {
  const n = 128, { canvas, g } = paint(n, n);
  const rng = seededRandom(31);
  // Soft velvet core fading smoothly to transparent edges
  const base = g.createRadialGradient(n / 2, n / 2, n * 0.06, n / 2, n / 2, n * 0.48);
  base.addColorStop(0, "rgba(150,255,205,0.68)");
  base.addColorStop(0.5, "rgba(95,215,160,0.34)");
  base.addColorStop(1, "rgba(60,165,120,0)");
  g.fillStyle = base;
  g.fillRect(0, 0, n, n);
  // Organic clustered moss speckles so patches read like natural forest lichen rather than discs
  for (let k = 0; k < 26; k++) {
    const a = rng() * Math.PI * 2, rad = rng() * n * 0.32;
    const x = n * 0.5 + Math.cos(a) * rad, y = n * 0.5 + Math.sin(a) * rad;
    const r = 6 + rng() * 14;
    const speck = g.createRadialGradient(x, y, 0, x, y, r);
    speck.addColorStop(0, `rgba(190,255,220,${(0.35 + rng() * 0.35).toFixed(2)})`);
    speck.addColorStop(1, "rgba(90,200,150,0)");
    g.fillStyle = speck;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  return canvas;
}

const VERT = [
  "attribute float aFade;",
  "attribute float aAlong;",
  "varying vec2 vUv;",
  "varying float vFade;",
  "varying float vAlong;",
  "void main() {",
  "  vUv = uv;",
  "  vFade = aFade;",
  "  vAlong = aAlong;",
  "  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);",
  "}",
].join("\n");

const FRAG = [
  "uniform sampler2D uMap;",
  "uniform float uTime;",
  "uniform float uOpacity;",
  "varying vec2 vUv;",
  "varying float vFade;",
  "varying float vAlong;",
  "void main() {",
  "  vec4 tex = texture2D(uMap, vUv);",
  "  float shimmer = 0.76 + 0.24 * sin(vAlong * 10.0 - uTime * 1.45);",
  "  float alpha = tex.a * vFade * uOpacity * shimmer;",
  "  if (alpha < 0.004) discard;",
  "  vec3 col = tex.rgb * vec3(0.55, 1.18, 0.88) * (0.9 + 0.25 * shimmer);",
  "  gl_FragColor = vec4(col, alpha);",
  "}",
].join("\n");

/** Single-draw-call translucent glowing moss trail guiding the centipede toward wild butterflies. */
export class MossGuide {
  readonly mesh: THREE.InstancedMesh;
  readonly target = new THREE.Vector3();
  private readonly scene: THREE.Scene;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.ShaderMaterial;
  private readonly fades = new Float32Array(MOSS_PATCHES);
  private readonly fadeAttr: THREE.InstancedBufferAttribute;
  private readonly uTime = { value: 0 };
  private hasTarget = false;
  visibility = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const along = new Float32Array(MOSS_PATCHES);
    for (let i = 0; i < MOSS_PATCHES; i++) along[i] = i / (MOSS_PATCHES - 1);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fades, 1);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aFade", this.fadeAttr);
    geo.setAttribute("aAlong", new THREE.InstancedBufferAttribute(along, 1));
    this.tex = canvasTexture(mossCanvas(), true);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.tex }, uTime: this.uTime, uOpacity: { value: 0.34 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MOSS_PATCHES);
    this.mesh.name = "moss-guide";
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Smoothly track the nearest wild butterfly and lay mossy patches along the terrain/bark toward it. */
  update(head: Pose, wild: readonly GuideTarget[], ground: Ground, dt: number, time: number): void {
    this.uTime.value = time;
    let best: THREE.Vector3 | null = null, bestD2 = Infinity;
    for (const w of wild) {
      const dx = w.pos.x - head.x, dy = w.pos.y - head.y, dz = w.pos.z - head.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = w.pos; }
    }
    if (best === null) {
      this.visibility = Math.max(0, this.visibility - dt * 2);
      this.mesh.visible = this.visibility > 0.005;
      return;
    }
    if (!this.hasTarget) {
      this.target.copy(best);
      this.hasTarget = true;
    } else {
      this.target.lerp(best, Math.min(1, dt * 3.5));
    }
    const dx = this.target.x - head.x, dz = this.target.z - head.z;
    const flatDist = Math.hypot(dx, dz);
    const wantVis = smoothstep(1.6, 4.8, flatDist);
    this.visibility = lerp(this.visibility, wantVis, Math.min(1, dt * 3));
    this.mesh.visible = this.visibility > 0.005;
    if (!this.mesh.visible) return;

    const inv = 1 / Math.max(flatDist, 1e-4);
    const ux = dx * inv, uz = dz * inv;
    const px = -uz, pz = ux;
    const span = Math.min(Math.max(0, flatDist - 1.2), MAX_GUIDE_SPAN);
    const swayScale = Math.min(1, span / 8);
    const canopy = this.target.y > ground.surface(this.target.x, this.target.z) + 3.5;

    for (let i = 0; i < MOSS_PATCHES; i++) {
      const s = i / (MOSS_PATCHES - 1);
      const d = START_GAP + s * span;
      const sway = Math.sin(s * 6.0 + 0.7) * 0.55 * Math.sin(Math.PI * s) * swayScale;
      const x = head.x + ux * d + px * sway;
      const z = head.z + uz * d + pz * sway;
      const py = ground.surface(x, z) + 0.035;
      if (canopy && s > 0.65) {
        const climbT = (s - 0.65) / 0.35;
        const guessY = lerp(py, this.target.y - 0.8, climbT);
        const hit = ground.trees.woodNearest(x, guessY, z, 6, null, _bark);
        if (Number.isFinite(hit.gap)) {
          _n.set(hit.nx, hit.ny, hit.nz).normalize();
          _pos.set(hit.x + _n.x * 0.04, hit.y + _n.y * 0.04, hit.z + _n.z * 0.04);
        } else {
          _n.copy(_up);
          _pos.set(x, py, z);
        }
      } else {
        const eps = 0.25;
        const gx = ground.surface(x + eps, z) - ground.surface(x - eps, z);
        const gz = ground.surface(x, z + eps) - ground.surface(x, z - eps);
        _n.set(-gx, 2 * eps, -gz).normalize();
        _pos.set(x + _n.x * 0.01, py, z + _n.z * 0.01);
      }
      _q.setFromUnitVectors(_up, _n);
      _qSpin.setFromAxisAngle(_up, ((i * 1.6180339) % 1) * Math.PI * 2);
      _q.multiply(_qSpin);
      const size = 0.52 + 0.38 * (((i * 7) % 5) / 4);
      _scale.set(size, size, size);
      _mat.compose(_pos, _q, _scale);
      this.mesh.setMatrixAt(i, _mat);
      this.fades[i] = smoothstep(0, 0.16, s) * (1 - smoothstep(0.76, 1, s)) * this.visibility;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  /** Carry the smoothed guide target and placed patches across a world wrap. */
  shift(dx: number, dz: number): void {
    if (this.hasTarget) { this.target.x += dx; this.target.z += dz; }
    const arr = this.mesh.instanceMatrix.array, len = arr.length;
    for (let i = 0; i < MOSS_PATCHES; i++) {
      const o = i * 16;
      arr[o + 12] = held(arr[o + 12], o + 12, len) + dx;
      arr[o + 14] = held(arr[o + 14], o + 14, len) + dz;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Clear smoothed target tracking on Home reset so the path snaps cleanly at spawn. */
  reset(): void {
    this.hasTarget = false;
    this.visibility = 0;
    this.mesh.visible = false;
  }

  /** Release GPU buffers, shader material, and moss texture. */
  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
