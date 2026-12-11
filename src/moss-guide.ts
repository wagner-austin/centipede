/**
 * Natural diegetic butterfly guide: a continuous, terrain-conforming textured glowing moss carpet
 * laid on the forest floor (steering smoothly around trunks and boulders, and climbing bark for
 * canopy butterflies) all the way from the centipede's start/home position to the butterfly. Built
 * once per tracked wild butterfly with zero per-tick recalculation.
 */
import * as THREE from "three";
import { newBarkHit } from "./bark-nearest.js";
import { canvasTexture, paint } from "./canvas.js";
import type { Ground } from "./ground.js";
import type { Pose } from "./trail.js";
import { newWallHit } from "./tree-shape.js";
import { held, lerp } from "./util.js";
import { seededRandom } from "./world/random.js";

/** Lengthwise ribbon subdivisions along the moss path from start/home to butterfly. */
export const MOSS_STEPS = 112;
/** Crosswise vertices across the ribbon width so the carpet drapes smoothly over terrain and stones. */
export const MOSS_CROSS = 5;
/** Total vertex count in the static terrain-draped moss ribbon mesh. */
const VERT_COUNT = (MOSS_STEPS + 1) * MOSS_CROSS;
/** World units per vertical repeat of the seamless 256x256 moss texture. */
const TILE_LEN = 1.8;
/** Minimum clearance kept around tree trunks and boulders while routing the ground centerline. */
const OBSTACLE_CLEAR = 1.15;

/** Minimal wild-butterfly shape consumed by MossGuide. */
export interface GuideTarget { readonly pos: THREE.Vector3 }

const _bark = newBarkHit();
const _wall = newWallHit();
const _n = new THREE.Vector3();
const _side = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

interface MossMaps {
  readonly albedo: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
  readonly emissive: THREE.CanvasTexture;
}

/** Draw one circular radial dab wrapped seamlessly across all 9 tile copies of an n x n canvas. */
function wrappedDab(
  g: CanvasRenderingContext2D, n: number, x: number, y: number, r: number, inner: string, outer: string,
): void {
  for (let oy = -n; oy <= n; oy += n) {
    for (let ox = -n; ox <= n; ox += n) {
      const cx = x + ox, cy = y + oy;
      if (cx + r < 0 || cx - r > n || cy + r < 0 || cy - r > n) continue;
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, inner);
      grad.addColorStop(1, outer);
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    }
  }
}

/** Paint seamless registered albedo, bump-relief, and bioluminescent emissive maps for lush forest moss. */
function createMossMaps(): MossMaps {
  const n = 256;
  const alb = paint(n, n), bmp = paint(n, n), emi = paint(n, n);
  const rng = seededRandom(47);

  alb.g.fillStyle = "#0e2919"; alb.g.fillRect(0, 0, n, n);
  bmp.g.fillStyle = "#181818"; bmp.g.fillRect(0, 0, n, n);
  emi.g.fillStyle = "#000000"; emi.g.fillRect(0, 0, n, n);

  // Layer 1: broad dark-emerald velvet cushions
  for (let i = 0; i < 90; i++) {
    const x = rng() * n, y = rng() * n, r = 14 + rng() * 24;
    wrappedDab(alb.g, n, x, y, r, "rgba(28,84,48,0.68)", "rgba(14,41,25,0)");
    wrappedDab(bmp.g, n, x, y, r, "rgba(145,145,145,0.55)", "rgba(24,24,24,0)");
  }
  // Layer 2: rich mid-green mossy mounds and dark organic crevices
  for (let i = 0; i < 240; i++) {
    const x = rng() * n, y = rng() * n, r = 5 + rng() * 12;
    const bright = rng() > 0.3;
    wrappedDab(alb.g, n, x, y, r, bright ? "rgba(56,142,76,0.72)" : "rgba(8,24,14,0.65)", "rgba(18,52,30,0)");
    wrappedDab(bmp.g, n, x, y, r, bright ? "rgba(215,215,215,0.6)" : "rgba(12,12,12,0.55)", "rgba(96,96,96,0)");
    if (bright && rng() < 0.45) {
      wrappedDab(emi.g, n, x, y, r * 0.85, "rgba(110,245,175,0.42)", "rgba(35,140,90,0)");
    }
  }
  // Layer 3: crisp chartreuse bryophyte micro-tufts & glowing nocturnal moss spore tips
  for (let i = 0; i < 420; i++) {
    const x = rng() * n, y = rng() * n, r = 1.6 + rng() * 3.8;
    wrappedDab(alb.g, n, x, y, r, "rgba(112,214,132,0.85)", "rgba(56,142,76,0)");
    wrappedDab(bmp.g, n, x, y, r, "rgba(255,255,255,0.8)", "rgba(150,150,150,0)");
    if (rng() < 0.32) {
      wrappedDab(emi.g, n, x, y, r * 1.35, "rgba(185,255,220,0.85)", "rgba(60,210,145,0)");
    }
  }

  const configure = (tex: THREE.CanvasTexture): THREE.CanvasTexture => {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  };
  return {
    albedo: configure(canvasTexture(alb.canvas, true)),
    bump: configure(canvasTexture(bmp.canvas, false)),
    emissive: configure(canvasTexture(emi.canvas, false)),
  };
}

/** Continuous terrain-conforming textured glowing moss path from start/home all the way to a butterfly. */
export class MossGuide {
  readonly mesh: THREE.Mesh;
  readonly target = new THREE.Vector3();
  readonly origin = new THREE.Vector3();
  private readonly scene: THREE.Scene;
  private readonly maps: MossMaps;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly normAttr: THREE.BufferAttribute;
  private readonly uvAttr: THREE.BufferAttribute;
  private readonly alongAttr: THREE.BufferAttribute;
  private readonly crossAttr: THREE.BufferAttribute;
  private readonly tileVAttr: THREE.BufferAttribute;
  private readonly uMossTime = { value: 0 };
  private readonly cx = new Float64Array(MOSS_STEPS + 1);
  private readonly cz = new Float64Array(MOSS_STEPS + 1);
  private readonly sx = new Float64Array(MOSS_STEPS + 1);
  private readonly sz = new Float64Array(MOSS_STEPS + 1);
  private readonly arc = new Float64Array(MOSS_STEPS + 1);
  private tracked: GuideTarget | null = null;
  /** Number of static paths built so far (increments once per target butterfly, never per tick). */
  builds = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT * 3), 3);
    this.normAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT * 3), 3);
    this.uvAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT * 2), 2);
    this.alongAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT), 1);
    this.crossAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT), 1);
    this.tileVAttr = new THREE.BufferAttribute(new Float32Array(VERT_COUNT), 1);
    geo.setAttribute("position", this.posAttr);
    geo.setAttribute("normal", this.normAttr);
    geo.setAttribute("uv", this.uvAttr);
    geo.setAttribute("aAlong", this.alongAttr);
    geo.setAttribute("aCross", this.crossAttr);
    geo.setAttribute("aTileV", this.tileVAttr);

    const indices: number[] = [];
    for (let k = 0; k < MOSS_STEPS; k++) {
      const row0 = k * MOSS_CROSS, row1 = (k + 1) * MOSS_CROSS;
      for (let j = 0; j < MOSS_CROSS - 1; j++) {
        indices.push(row0 + j, row0 + j + 1, row1 + j, row0 + j + 1, row1 + j + 1, row1 + j);
      }
    }
    geo.setIndex(indices);

    this.maps = createMossMaps();
    this.mat = new THREE.MeshStandardMaterial({
      map: this.maps.albedo,
      bumpMap: this.maps.bump,
      bumpScale: 0.08,
      emissive: new THREE.Color(0x52f5a8),
      emissiveMap: this.maps.emissive,
      emissiveIntensity: 1.05,
      roughness: 0.88,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    this.mat.customProgramCacheKey = (): string => "moss-carpet-v1";
    this.mat.onBeforeCompile = (shader): void => {
      shader.uniforms.uMossTime = this.uMossTime;
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aAlong;\nattribute float aCross;\nattribute float aTileV;\nvarying float vAlong;\nvarying float vCross;\nvarying float vTileV;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAlong = aAlong;\nvCross = aCross;\nvTileV = aTileV;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uMossTime;\nvarying float vAlong;\nvarying float vCross;\nvarying float vTileV;")
        .replace("#include <map_fragment>", [
          "#include <map_fragment>",
          "float mWobble = 0.14 * sin(vTileV * 2.7 + 0.5) + 0.09 * sin(vTileV * 6.3 + 2.1) + 0.06 * cos(vTileV * 11.4 - 1.3);",
          "float mEdge = 1.0 - smoothstep(0.42 + mWobble, 0.96, abs(vCross));",
          "float mEnds = smoothstep(0.0, 0.025, vAlong) * (1.0 - smoothstep(0.95, 1.0, vAlong));",
          "diffuseColor.a *= mEdge * mEnds * 0.9;",
          "if (diffuseColor.a < 0.02) discard;",
        ].join("\n"))
        .replace("#include <emissivemap_fragment>", [
          "#include <emissivemap_fragment>",
          "float mPulse = 0.84 + 0.24 * sin(vTileV * 0.85 - uMossTime * 1.35);",
          "totalEmissiveRadiance *= mPulse;",
        ].join("\n"));
    };

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = "moss-guide";
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * Advance the subtle mossy glow wave without recalculating geometry; only lays one fresh static
   * terrain-draped moss path when no butterfly is tracked yet or the tracked butterfly leaves.
   */
  update(anchor: Pose, wild: readonly GuideTarget[], ground: Ground, time: number): void {
    this.uMossTime.value = time;
    if (this.tracked !== null && wild.includes(this.tracked)) return;

    let best: GuideTarget | null = null, bestD2 = Infinity;
    for (const w of wild) {
      const dx = w.pos.x - anchor.x, dy = w.pos.y - anchor.y, dz = w.pos.z - anchor.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; best = w; }
    }
    this.tracked = best;
    if (best === null) {
      this.mesh.visible = false;
      return;
    }
    this.buildPath(anchor, best.pos, ground);
  }

  /** Route a continuous organic moss carpet from `anchor` all the way to `goal` over terrain and bark. */
  private buildPath(anchor: Pose, goal: THREE.Vector3, ground: Ground): void {
    this.origin.set(anchor.x, anchor.y, anchor.z);
    this.target.copy(goal);
    const dx = goal.x - anchor.x, dz = goal.z - anchor.z;
    const flatDist = Math.hypot(dx, dz);
    const inv = 1 / Math.max(flatDist, 1e-4);
    const ux = dx * inv, uz = dz * inv;
    const px = -uz, pz = ux;
    const canopy = goal.y > ground.surface(goal.x, goal.z) + 3.5;
    const swayAmp = Math.min(2.4, flatDist * 0.08);

    // 1. Seed a gentle winding centerline from anchor (s=0) all the way to goal (s=1).
    for (let k = 0; k <= MOSS_STEPS; k++) {
      const s = k / MOSS_STEPS;
      const sway = Math.sin(s * Math.PI * 2.2 + 0.35) * swayAmp * Math.sin(Math.PI * s);
      this.cx[k] = anchor.x + dx * s + px * sway;
      this.cz[k] = anchor.z + dz * s + pz * sway;
    }

    // 2. Relax interior centerline stations smoothly around tree trunks and boulders.
    for (let pass = 0; pass < 4; pass++) {
      for (let k = 1; k < MOSS_STEPS; k++) {
        const s = k / MOSS_STEPS;
        const x = held(this.cx[k], k, this.cx.length), z = held(this.cz[k], k, this.cz.length);
        const w = ground.trees.wall(x, z, true, _wall);
        if (w.dist < OBSTACLE_CLEAR && !(canopy && s > 0.84)) {
          const push = OBSTACLE_CLEAR - w.dist;
          this.cx[k] = x + w.nx * push;
          this.cz[k] = z + w.nz * push;
        }
      }
      this.sx[0] = held(this.cx[0], 0, this.cx.length);
      this.sz[0] = held(this.cz[0], 0, this.cz.length);
      this.sx[MOSS_STEPS] = held(this.cx[MOSS_STEPS], MOSS_STEPS, this.cx.length);
      this.sz[MOSS_STEPS] = held(this.cz[MOSS_STEPS], MOSS_STEPS, this.cz.length);
      for (let k = 1; k < MOSS_STEPS; k++) {
        this.sx[k] = 0.25 * held(this.cx[k - 1], k - 1, this.cx.length)
          + 0.5 * held(this.cx[k], k, this.cx.length)
          + 0.25 * held(this.cx[k + 1], k + 1, this.cx.length);
        this.sz[k] = 0.25 * held(this.cz[k - 1], k - 1, this.cz.length)
          + 0.5 * held(this.cz[k], k, this.cz.length)
          + 0.25 * held(this.cz[k + 1], k + 1, this.cz.length);
      }
      this.cx.set(this.sx);
      this.cz.set(this.sz);
    }

    // 3. Cumulative arc length so seamless moss tiles evenly regardless of path length.
    this.arc[0] = 0;
    for (let k = 1; k <= MOSS_STEPS; k++) {
      const step = Math.hypot(
        held(this.cx[k], k, this.cx.length) - held(this.cx[k - 1], k - 1, this.cx.length),
        held(this.cz[k], k, this.cz.length) - held(this.cz[k - 1], k - 1, this.cz.length),
      );
      this.arc[k] = held(this.arc[k - 1], k - 1, this.arc.length) + step;
    }

    // 4. Drape the 5-wide moss carpet vertex-by-vertex onto terrain, stones, and elevated bark.
    for (let k = 0; k <= MOSS_STEPS; k++) {
      const s = k / MOSS_STEPS;
      const x = held(this.cx[k], k, this.cx.length), z = held(this.cz[k], k, this.cz.length);
      const k0 = Math.max(0, k - 1), k1 = Math.min(MOSS_STEPS, k + 1);
      const tx = held(this.cx[k1], k1, this.cx.length) - held(this.cx[k0], k0, this.cx.length);
      const tz = held(this.cz[k1], k1, this.cz.length) - held(this.cz[k0], k0, this.cz.length);
      const tLen = Math.hypot(tx, tz);
      const rx = tLen > 1e-5 ? -tz / tLen : -uz;
      const rz = tLen > 1e-5 ? tx / tLen : ux;
      const halfW = 0.64 + 0.14 * Math.sin(s * 10.5 + 0.4);
      const tileV = held(this.arc[k], k, this.arc.length);
      const climbingBark = canopy && s > 0.84;
      const barkHit = climbingBark
        ? ground.trees.woodNearest(x, lerp(ground.surface(x, z) + 0.03, goal.y - 0.6, (s - 0.84) / 0.16), z, 8, null, _bark)
        : null;
      const onBark = barkHit !== null && Number.isFinite(barkHit.gap);
      if (onBark) {
        _n.set(barkHit.nx, barkHit.ny, barkHit.nz).normalize();
        _fwd.copy(_up).addScaledVector(_n, -_up.dot(_n));
        if (_fwd.lengthSq() < 1e-5) _fwd.set(1, 0, 0);
        _fwd.normalize();
        _side.crossVectors(_fwd, _n).normalize();
      }
      for (let j = 0; j < MOSS_CROSS; j++) {
        const idx = k * MOSS_CROSS + j;
        const cross = (j / (MOSS_CROSS - 1)) * 2 - 1;
        const off = cross * halfW;
        if (onBark) {
          const vx = barkHit.x + _n.x * 0.035 + _side.x * off;
          const vy = barkHit.y + _n.y * 0.035 + _side.y * off;
          const vz = barkHit.z + _n.z * 0.035 + _side.z * off;
          this.posAttr.setXYZ(idx, vx, vy, vz);
          this.normAttr.setXYZ(idx, _n.x, _n.y, _n.z);
        } else {
          const vx = x + rx * off, vz = z + rz * off;
          const vy = ground.surface(vx, vz) + 0.026;
          const eps = 0.22;
          const gx = ground.surface(vx + eps, vz) - ground.surface(vx - eps, vz);
          const gz = ground.surface(vx, vz + eps) - ground.surface(vx, vz - eps);
          _n.set(-gx, 2 * eps, -gz).normalize();
          this.posAttr.setXYZ(idx, vx, vy, vz);
          this.normAttr.setXYZ(idx, _n.x, _n.y, _n.z);
        }
        this.uvAttr.setXY(idx, 0.5 + 0.5 * cross, tileV / TILE_LEN);
        this.alongAttr.setX(idx, s);
        this.crossAttr.setX(idx, cross);
        this.tileVAttr.setX(idx, tileV);
      }
    }

    this.posAttr.needsUpdate = true;
    this.normAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.alongAttr.needsUpdate = true;
    this.crossAttr.needsUpdate = true;
    this.tileVAttr.needsUpdate = true;
    this.mesh.visible = true;
    this.builds++;
  }

  /** Carry the draped moss carpet vertices across a world wrap. */
  shift(dx: number, dz: number): void {
    this.origin.x += dx; this.origin.z += dz;
    this.target.x += dx; this.target.z += dz;
    const arr = this.posAttr.array, len = arr.length;
    for (let i = 0; i < VERT_COUNT; i++) {
      const o = i * 3;
      arr[o] = held(arr[o], o, len) + dx;
      arr[o + 2] = held(arr[o + 2], o + 2, len) + dz;
    }
    this.posAttr.needsUpdate = true;
  }

  /** Clear the tracked target on Home reset so a fresh path is built from the home start pose. */
  reset(): void {
    this.tracked = null;
    this.mesh.visible = false;
  }

  /** Release GPU buffers, material, and moss textures. */
  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.maps.albedo.dispose();
    this.maps.bump.dispose();
    this.maps.emissive.dispose();
  }
}
