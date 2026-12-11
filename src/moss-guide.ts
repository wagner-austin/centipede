/**
 * Natural diegetic butterfly guide: one world-anchored organic path of dappled forest moss patches
 * laid once on the ground, stones, boulders, and tree bark toward a wild butterfly (never tethered
 * to the centipede and never recalculated every tick). Patches stay fixed on in-game surfaces and
 * softly illuminate in the shader as the centipede approaches them.
 */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import { canvasTexture, paint } from "./canvas.js";
import type { Ground } from "./ground.js";
import type { Pose } from "./trail.js";
import { held, lerp, smoothstep } from "./util.js";
import { seededRandom } from "./world/random.js";

/** Maximum instanced moss patches pooled in the single guide mesh. */
export const MOSS_PATCHES = 64;
/** Distance (world units) at which an anchored moss patch is fully illuminated near the centipede. */
export const MOSS_REVEAL_NEAR = 5.5;
/** Distance (world units) past which an anchored moss patch fades out until the centipede gets closer. */
export const MOSS_REVEAL_FAR = 15.5;
/** Start the initial moss path just ahead of the anchor so it does not sit under the centipede at spawn. */
const START_GAP = 2.0;
/** Maximum ground span (world units) laid for one initial path. */
const MAX_PATH_SPAN = 72;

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
  "varying vec3 vWorldPos;",
  "void main() {",
  "  vUv = uv;",
  "  vFade = aFade;",
  "  vAlong = aAlong;",
  "  vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);",
  "  vWorldPos = worldPos.xyz;",
  "  gl_Position = projectionMatrix * viewMatrix * worldPos;",
  "}",
].join("\n");

const FRAG = [
  "uniform sampler2D uMap;",
  "uniform float uTime;",
  "uniform float uOpacity;",
  "uniform vec3 uHeadPos;",
  "uniform float uRevealNear;",
  "uniform float uRevealFar;",
  "varying vec2 vUv;",
  "varying float vFade;",
  "varying float vAlong;",
  "varying vec3 vWorldPos;",
  "void main() {",
  "  float dist = length(vWorldPos - uHeadPos);",
  "  float reveal = 1.0 - smoothstep(uRevealNear, uRevealFar, dist);",
  "  if (reveal < 0.004) discard;",
  "  vec4 tex = texture2D(uMap, vUv);",
  "  float shimmer = 0.78 + 0.22 * sin(vAlong * 14.0 - uTime * 1.4);",
  "  float alpha = tex.a * vFade * reveal * uOpacity * shimmer;",
  "  if (alpha < 0.004) discard;",
  "  vec3 col = tex.rgb * vec3(0.55, 1.18, 0.88) * (0.9 + 0.25 * shimmer);",
  "  gl_FragColor = vec4(col, alpha);",
  "}",
].join("\n");

/** Single-draw-call world-anchored moss path revealed by proximity as the centipede approaches. */
export class MossGuide {
  readonly mesh: THREE.InstancedMesh;
  readonly target = new THREE.Vector3();
  readonly headUniform = new THREE.Vector3();
  private readonly scene: THREE.Scene;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.ShaderMaterial;
  private readonly fades = new Float32Array(MOSS_PATCHES);
  private readonly along = new Float32Array(MOSS_PATCHES);
  private readonly fadeAttr: THREE.InstancedBufferAttribute;
  private readonly alongAttr: THREE.InstancedBufferAttribute;
  private readonly uTime = { value: 0 };
  private tracked: GuideTarget | null = null;
  /** Number of static paths built so far (increments once per target butterfly, never per tick). */
  builds = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fades, 1);
    this.alongAttr = new THREE.InstancedBufferAttribute(this.along, 1);
    geo.setAttribute("aFade", this.fadeAttr);
    geo.setAttribute("aAlong", this.alongAttr);
    this.tex = canvasTexture(mossCanvas(), true);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: this.tex },
        uTime: this.uTime,
        uOpacity: { value: 0.36 },
        uHeadPos: { value: this.headUniform },
        uRevealNear: { value: MOSS_REVEAL_NEAR },
        uRevealFar: { value: MOSS_REVEAL_FAR },
      },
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
    this.mesh.visible = false;
    _mat.identity();
    for (let i = 0; i < MOSS_PATCHES; i++) this.mesh.setMatrixAt(i, _mat);
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  /**
   * Update proximity shader uniforms every tick without rebuilding the path; only lays one fresh
   * ground-anchored path when no butterfly is tracked yet or the tracked butterfly was caught/left.
   */
  update(head: Pose, wild: readonly GuideTarget[], ground: Ground, time: number): void {
    this.uTime.value = time;
    this.headUniform.set(head.x, head.y, head.z);
    if (this.tracked !== null && wild.includes(this.tracked)) return;

    let best: GuideTarget | null = null, bestD2 = Infinity;
    for (const w of wild) {
      const dx = w.pos.x - head.x, dy = w.pos.y - head.y, dz = w.pos.z - head.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = w; }
    }
    this.tracked = best;
    if (best === null) {
      this.mesh.visible = false;
      return;
    }
    this.buildPath(head, best.pos, ground);
  }

  /** Anchor one static winding moss trail on terrain, boulders, and bark from `anchor` to `goal`. */
  private buildPath(anchor: Pose, goal: THREE.Vector3, ground: Ground): void {
    this.target.copy(goal);
    const dx = goal.x - anchor.x, dz = goal.z - anchor.z;
    const flatDist = Math.hypot(dx, dz);
    const inv = 1 / Math.max(flatDist, 1e-4);
    const ux = dx * inv, uz = dz * inv;
    const px = -uz, pz = ux;
    const span = Math.min(Math.max(2, flatDist - 1.2), MAX_PATH_SPAN);
    const count = Math.min(MOSS_PATCHES, Math.max(8, Math.round(span / 1.05)));
    const swayScale = Math.min(1.4, span / 10);
    const canopy = goal.y > ground.surface(goal.x, goal.z) + 3.5;

    for (let i = 0; i < count; i++) {
      const s = i / (count - 1);
      const d = START_GAP + s * span;
      const sway = Math.sin(s * 6.5 + 0.7) * 0.75 * Math.sin(Math.PI * s) * swayScale;
      const x = anchor.x + ux * d + px * sway;
      const z = anchor.z + uz * d + pz * sway;
      const py = ground.surface(x, z) + 0.032;
      if ((canopy && s > 0.72) || ground.trees.insideWood(x, py, z, 0.05)) {
        const climbT = Math.max(0, (s - 0.72) / 0.28);
        const guessY = canopy ? lerp(py, goal.y - 0.8, climbT) : py + 1.2;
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
      const size = 0.56 + 0.42 * (((i * 7) % 5) / 4);
      _scale.set(size, size, size);
      _mat.compose(_pos, _q, _scale);
      this.mesh.setMatrixAt(i, _mat);
      this.along[i] = s;
      this.fades[i] = smoothstep(0, 0.1, s) * (1 - smoothstep(0.84, 1, s));
    }
    this.mesh.count = count;
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
    this.alongAttr.needsUpdate = true;
    this.builds++;
  }

  /** Carry the anchored path and proximity reference across a world wrap. */
  shift(dx: number, dz: number): void {
    this.target.x += dx; this.target.z += dz;
    this.headUniform.x += dx; this.headUniform.z += dz;
    const arr = this.mesh.instanceMatrix.array, len = arr.length;
    for (let i = 0; i < MOSS_PATCHES; i++) {
      const o = i * 16;
      arr[o + 12] = held(arr[o + 12], o + 12, len) + dx;
      arr[o + 14] = held(arr[o + 14], o + 14, len) + dz;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Clear the anchored target on Home reset so one fresh initial path is laid from spawn. */
  reset(): void {
    this.tracked = null;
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
