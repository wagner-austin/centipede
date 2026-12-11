/**
 * Fading glowing blue footprints left behind on each centipede foot plant: a single instanced ring
 * buffer aligned to soil, stone, boulder, or bark surface normals, fading out smoothly in a custom
 * shader with zero per-step heap allocations.
 */
import * as THREE from "three";
import { canvasTexture, paint } from "./canvas.js";
import { held } from "./util.js";

/** Fixed ring-buffer capacity for concurrent fading footprints (1 draw call total). */
export const MAX_FOOTPRINTS = 192;
/** Duration (game seconds) over which each freshly planted blue footprint fades to invisible. */
export const FOOTPRINT_LIFETIME = 5.5;

const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _mat = new THREE.Matrix4();

/** Soft glowing oval tarsus imprint painted once and shared across every footprint instance. */
function footprintCanvas(): HTMLCanvasElement {
  const n = 64, { canvas, g } = paint(n, n);
  const grad = g.createRadialGradient(n / 2, n * 0.52, 2, n / 2, n * 0.52, n * 0.44);
  grad.addColorStop(0, "rgba(210,245,255,0.95)");
  grad.addColorStop(0.35, "rgba(96,195,255,0.68)");
  grad.addColorStop(0.72, "rgba(42,125,255,0.22)");
  grad.addColorStop(1, "rgba(24,80,220,0)");
  g.fillStyle = grad;
  g.save();
  g.translate(n / 2, n / 2);
  g.scale(0.72, 1.0);
  g.beginPath(); g.arc(0, 0, n * 0.44, 0, Math.PI * 2); g.fill();
  g.restore();
  return canvas;
}

const VERT = [
  "attribute float aBirth;",
  "uniform float uTime;",
  "varying vec2 vUv;",
  "varying float vAge;",
  "void main() {",
  "  vUv = uv;",
  "  vAge = uTime - aBirth;",
  "  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);",
  "}",
].join("\n");

const FRAG = [
  "uniform sampler2D uMap;",
  "uniform float uLifetime;",
  "varying vec2 vUv;",
  "varying float vAge;",
  "void main() {",
  "  if (vAge < 0.0 || vAge >= uLifetime) discard;",
  "  float frac = vAge / uLifetime;",
  "  float life = 1.0 - frac;",
  "  float fade = life * life * smoothstep(0.0, 0.05, frac);",
  "  vec4 tex = texture2D(uMap, vUv);",
  "  float alpha = tex.a * fade * 0.78;",
  "  if (alpha < 0.004) discard;",
  "  vec3 glow = vec3(0.42, 0.88, 1.65) * (0.65 + 0.55 * life);",
  "  gl_FragColor = vec4(glow * tex.rgb, alpha);",
  "}",
].join("\n");

/** Single-draw-call instanced ring buffer of fading blue centipede footprints. */
export class FootprintTrail {
  readonly mesh: THREE.InstancedMesh;
  readonly births = new Float32Array(MAX_FOOTPRINTS);
  private readonly scene: THREE.Scene;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.ShaderMaterial;
  private readonly birthAttr: THREE.InstancedBufferAttribute;
  private readonly uTime = { value: 0 };
  private cursor = 0;
  /** Total footprints stamped since creation (wrapping across MAX_FOOTPRINTS slots). */
  stamped = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.births.fill(-999);
    const geo = new THREE.PlaneGeometry(0.18, 0.24).rotateX(-Math.PI / 2);
    this.birthAttr = new THREE.InstancedBufferAttribute(this.births, 1);
    this.birthAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("aBirth", this.birthAttr);
    this.tex = canvasTexture(footprintCanvas(), true);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.tex }, uTime: this.uTime, uLifetime: { value: FOOTPRINT_LIFETIME } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX_FOOTPRINTS);
    this.mesh.name = "footprints";
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    _mat.identity();
    for (let i = 0; i < MAX_FOOTPRINTS; i++) this.mesh.setMatrixAt(i, _mat);
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  /** Deposit one blue footprint at `pos`, aligned to surface `normal` and travel `forward`, born at `now`. */
  stamp(pos: THREE.Vector3, normal: THREE.Vector3, forward: THREE.Vector3, now: number): void {
    _n.copy(normal).normalize();
    _f.copy(forward).addScaledVector(_n, -forward.dot(_n));
    if (_f.lengthSq() < 1e-6) {
      if (Math.abs(_n.x) < 0.9) _f.set(1, 0, 0);
      else _f.set(0, 0, 1);
      _f.addScaledVector(_n, -_f.dot(_n));
    }
    _f.normalize();
    _r.crossVectors(_n, _f).normalize();
    _mat.makeBasis(_r, _n, _f);
    _pos.copy(pos).addScaledVector(_n, 0.016);
    _mat.setPosition(_pos);
    const slot = this.cursor;
    this.mesh.setMatrixAt(slot, _mat);
    this.births[slot] = now;
    this.cursor = (slot + 1) % MAX_FOOTPRINTS;
    this.stamped++;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.birthAttr.needsUpdate = true;
  }

  /** Advance the shader clock so older footprints smoothly fade out. */
  update(now: number): void {
    this.uTime.value = now;
  }

  /** Carry every stamped footprint across a world wrap. */
  shift(dx: number, dz: number): void {
    const arr = this.mesh.instanceMatrix.array, len = arr.length;
    for (let i = 0; i < MAX_FOOTPRINTS; i++) {
      const o = i * 16;
      arr[o + 12] = held(arr[o + 12], o + 12, len) + dx;
      arr[o + 14] = held(arr[o + 14], o + 14, len) + dz;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Expire all footprints immediately (used on Home reset). */
  clear(): void {
    this.births.fill(-999);
    this.birthAttr.needsUpdate = true;
  }

  /** Release GPU buffers, shader material, and footprint texture. */
  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.tex.dispose();
  }
}
