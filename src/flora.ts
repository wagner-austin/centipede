/**
 * Plants on the forest floor: tree seedlings and grass tufts, both lifted from the slime game.
 *
 * SEEDLINGS come from slime's tree generator (itself the operator's Luau TreeGen): a Box-Muller trunk
 * height truncated to its range, so most are middling and a tall one is an event; a trunk leaning by
 * a wobble that grows with height, so it bends rather than shearing at the base; branches rolled per
 * eligible row, each running out from the trunk and rising; and the umbral dome canopy, a top dome
 * plus two underside bowls, every leaf placed by blue-noise rejection against a spatial hash. Slime
 * builds blocks; this builds a smooth stem, twigs and real leaves, so the cardinal branch directions
 * are turned by a per-tree angle and jittered, and each twig ends in a small leaf cluster.
 *
 * GRASS uses slime's blade: a five-triangle strip, one unit tall and one wide, tapering to a point
 * and curving forward with height squared, placed by instance matrix and swayed in the vertex shader
 * by a wind that grows with height squared and travels across the ground as a wave.
 */
import * as THREE from "three";
import { paint } from "./canvas.ts";
import { glslFloat, wrapK } from "./terrain.ts";
import { at, mergePlaced, mulberry32, taperedTube, type Placed, type Rng } from "./util.ts";

/** A normal sample; the clamp keeps log(0) out of a zero draw. */
export function gaussian(rng: Rng, mean: number, sd: number): number {
  const u1 = Math.max(rng(), 1e-7), u2 = rng();
  return mean + Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * sd;
}
const range = (rng: Rng, a: number, b: number): number => a + (b - a) * rng();
const integer = (rng: Rng, a: number, b: number): number => a + Math.floor(rng() * (b - a + 1));

interface XZ { readonly x: number; readonly z: number }
interface XYZ { readonly x: number; readonly y: number; readonly z: number }

/**
 * The blue-noise grid leaves are placed against: a cell the size of the least distance wanted, so a
 * candidate is compared only with the nine cells around it.
 */
export class LeafGrid {
  private readonly d: number;
  private readonly cells = new Map<string, XZ[]>();

  constructor(minDist: number) { this.d = minDist; }

  /** Whether (x, z) is at least the least distance from every point added. */
  accepts(x: number, z: number): boolean {
    const ix = Math.floor(x / this.d), iz = Math.floor(z / this.d), least = this.d * this.d;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const p of this.cells.get(`${ix + dx}:${iz + dz}`) ?? []) {
        if ((x - p.x) ** 2 + (z - p.z) ** 2 < least) return false;
      }
    }
    return true;
  }

  add(x: number, z: number): void {
    const key = `${Math.floor(x / this.d)}:${Math.floor(z / this.d)}`;
    const cell = this.cells.get(key);
    if (cell) cell.push({ x, z }); else this.cells.set(key, [{ x, z }]);
  }
}

/** A seedling's shape, in blocks, read by the same generator slime grows its broadleaf from. */
export interface SeedlingShape {
  readonly minTrunkHeight: number; readonly maxTrunkHeight: number;
  readonly trunkThickness: number; readonly trunkVariation: number; readonly trunkLean: number;
  readonly branchChance: number; readonly branchStartHeight: number;
  readonly minBranchLength: number; readonly maxBranchLength: number;
  readonly minCanopyRadius: number; readonly maxCanopyRadius: number;
}

export const SEEDLING: SeedlingShape = {
  minTrunkHeight: 6, maxTrunkHeight: 12,
  trunkThickness: 0.5, trunkVariation: 0.08, trunkLean: 1.3,
  branchChance: 0.5, branchStartHeight: 0.45, minBranchLength: 2, maxBranchLength: 4,
  minCanopyRadius: 2, maxCanopyRadius: 3,
};

/** One leaf's placement. */
export interface LeafSpot {
  readonly x: number; readonly y: number; readonly z: number;
  readonly size: number;
  readonly accent: boolean;
  /** The twig tip or crown it grows from. */
  readonly from: XYZ;
}

interface LayerRule {
  readonly radiusJitter: readonly [number, number];
  readonly heightJitter: number;
  readonly spacing: number;
  readonly height: (cy: number, x: number, z: number, ratio: number) => number;
}

/**
 * One disc of leaves: walk a square of cells, keep those inside a radius re-jittered per cell so the
 * outline is ragged, and offer each jittered centre to the blue-noise grid.
 */
function leafLayer(out: LeafSpot[], rng: Rng, blockM: number, centre: XYZ, radius: number, rule: LayerRule): void {
  const span = Math.max(1, radius);
  const grid = new LeafGrid(rule.spacing * blockM);
  for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) {
    const d = Math.sqrt(x * x + z * z);
    if (d > radius + range(rng, rule.radiusJitter[0], rule.radiusJitter[1])) continue;
    const xw = centre.x + x * blockM + range(rng, -0.6, 0.6) * blockM;
    const zw = centre.z + z * blockM + range(rng, -0.6, 0.6) * blockM;
    if (!grid.accepts(xw, zw)) continue;
    grid.add(xw, zw);
    const y = rule.height(centre.y, x, z, d / span) + range(rng, -rule.heightJitter, rule.heightJitter) * blockM;
    out.push({ x: xw, y, z: zw, size: blockM * range(rng, 1.1, 1.35), accent: rng() > 0.8, from: centre });
  }
}

/** A grown seedling, in world units. */
export interface Seedling {
  readonly stem: THREE.Vector3[];
  readonly thickness: number;
  readonly twigs: { readonly pts: THREE.Vector3[]; readonly thickness: number; readonly row: number }[];
  readonly leaves: LeafSpot[];
  readonly top: THREE.Vector3;
  readonly height: number;
}

/**
 * Grow one seedling: a stem polyline, twig polylines and leaf placements.
 *
 * Args:
 *   rng (Rng): draws everything about it.
 *   base (THREE.Vector3): the foot of its stem.
 *   blockM (number): metres per block of the shape.
 *   shape (SeedlingShape): its proportions.
 *
 * Returns:
 *   Seedling: the seedling.
 */
export function growSeedling(rng: Rng, base: THREE.Vector3, blockM: number, shape: SeedlingShape = SEEDLING): Seedling {
  const mean = (shape.minTrunkHeight + shape.maxTrunkHeight) * 0.5;
  const spread = Math.max(1, (shape.maxTrunkHeight - shape.minTrunkHeight) / 6);
  const height = Math.max(1, Math.floor(Math.min(shape.maxTrunkHeight, Math.max(shape.minTrunkHeight, gaussian(rng, mean, spread))) + 0.5));
  const thickness = blockM * (shape.trunkThickness + range(rng, -shape.trunkVariation, shape.trunkVariation));
  const wobbleX = range(rng, -blockM * shape.trunkLean, blockM * shape.trunkLean);
  const wobbleZ = range(rng, -blockM * shape.trunkLean, blockM * shape.trunkLean);
  // the lean grows with a power of the height (slime's is linear), so the stem curves
  const stemAt = (i: number): THREE.Vector3 => {
    const lean = Math.pow(i / height, 1.6);
    return new THREE.Vector3(base.x + wobbleX * lean, base.y + i * blockM, base.z + wobbleZ * lean);
  };
  const stem: THREE.Vector3[] = [];
  for (let i = 0; i <= height; i++) stem.push(stemAt(i));

  const twigs: Seedling["twigs"] = [], leaves: LeafSpot[] = [];
  const turn = rng() * Math.PI * 2;
  for (let i = Math.floor(height * shape.branchStartHeight); i <= height - 2; i++) {
    if (rng() >= shape.branchChance) continue;
    const direction = integer(rng, 1, 4);
    const length = Math.max(1, integer(rng, shape.minBranchLength, shape.maxBranchLength));
    const a = turn + (direction - 1) * Math.PI / 2 + range(rng, -0.45, 0.45);
    const ox = Math.sin(a), oz = Math.cos(a);
    const root = stemAt(i);
    const pts = [root.clone()];
    for (let j = 0; j < length; j++) {
      const step = j + 1;
      // slime's branch rises a block every second block; here the same climb is a smooth curve
      const rise = (step / 2 + step * 0.25) * blockM * Math.pow(step / length, 0.35);
      pts.push(new THREE.Vector3(root.x + ox * step * blockM * 0.8, root.y + rise, root.z + oz * step * blockM * 0.8));
    }
    twigs.push({ pts, thickness: Math.max(thickness * 0.45, blockM * 0.16), row: i });
    leafLayer(leaves, rng, blockM, at(pts, pts.length - 1), 1, { radiusJitter: [-0.2, 0.3], heightJitter: 0.3, spacing: 1.4,
      height: c => c + blockM * 0.2 });
  }

  // the umbral canopy: a domed, slightly tilted top layer, then two narrower, lower bowls
  const top = stemAt(height);
  const radius = Math.floor(range(rng, shape.minCanopyRadius, shape.maxCanopyRadius + 0.999));
  const domeH = blockM * 0.5, slopeX = range(rng, -0.03, 0.03) * blockM, slopeZ = range(rng, -0.03, 0.03) * blockM;
  const span = Math.max(1, radius);
  leafLayer(leaves, rng, blockM, top, radius, { radiusJitter: [-0.2, 0.2], heightJitter: 0.15, spacing: 1.5,
    height: (cy, x, z, ratio) => cy + domeH * (1 - ratio ** 2) + (x * slopeX + z * slopeZ) / span });
  for (let layer = 1; layer <= 2; layer++) {
    const r = Math.max(1, radius - Math.floor((layer / 2) * (radius * 0.6)));
    const c = { x: top.x, y: top.y - blockM * layer * 0.6, z: top.z };
    leafLayer(leaves, rng, blockM, c, r, { radiusJitter: [-0.25, 0.15], heightJitter: 0.3, spacing: 1.7, height: cy => cy });
  }
  return { stem, thickness, twigs, leaves, top, height };
}

/** An obovate leaf with a shallowly lobed margin, petiole at the bottom, a little insect damage. */
function leafCanvas(rng: Rng): HTMLCanvasElement {
  const w = 192, h = 320, { canvas, g } = paint(w, h);
  const outline = (): void => {
    g.beginPath();
    const n = 44;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const along = 0.5 - 0.5 * Math.cos(a);                 // 0 at the base, 1 at the tip
      const width = Math.pow(Math.sin(Math.PI * Math.pow(along, 0.8)), 0.9) * (1 + 0.07 * Math.sin(along * 34));
      const side = Math.sin(a) >= 0 ? 1 : -1;
      g.lineTo(w / 2 + side * width * w * 0.46, h * (0.94 - along * 0.9));
    }
    g.closePath();
  };
  outline();
  const grad = g.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0, "#4f7a2c"); grad.addColorStop(0.6, "#5f8f34"); grad.addColorStop(1, "#6e9a3a");
  g.fillStyle = grad; g.fill();
  g.save(); outline(); g.clip();
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(${rng() < 0.6 ? "30,60,15" : "150,170,60"},${0.08 + rng() * 0.12})`;
    g.beginPath(); g.arc(rng() * w, rng() * h, 6 + rng() * 26, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = "rgba(200,220,140,0.6)"; g.lineWidth = 3;
  g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, h * 0.06); g.stroke();
  g.lineWidth = 1.3; g.strokeStyle = "rgba(190,215,130,0.45)";
  for (let k = 1; k < 8; k++) {
    const y = h * (0.86 - k * 0.1);
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(w / 2, y);
      g.quadraticCurveTo(w / 2 + s * w * 0.18, y - h * 0.04, w / 2 + s * w * 0.4, y - h * 0.1); g.stroke();
    }
  }
  g.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(rng() * w, h * (0.2 + rng() * 0.6), 2 + rng() * 6, 0, Math.PI * 2); g.fill(); }
  g.restore();
  return canvas;
}

/** A unit leaf lying along +z from its petiole at the origin, cupped across and arched along. */
function leafGeometry(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(0.6, 1, 6, 10);
  g.translate(0, 0.5, 0);
  g.rotateX(-Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = -p.getZ(i);
    p.setZ(i, z);
    p.setY(i, 0.5 * x * x + 0.12 * Math.sin(Math.PI * z) - 0.18 * z * z);
  }
  g.computeVertexNormals();
  return g;
}

/** One seedling model, in its own frame with its base at the origin. */
export interface SeedlingModel {
  /** The stem and twigs as one vertex-coloured geometry. */
  readonly wood: THREE.BufferGeometry;
  readonly leaves: readonly { readonly matrix: THREE.Matrix4; readonly color: THREE.Color }[];
  /** The crown's height. */
  readonly top: number;
}

/** A set of seedling models with their shared materials and leaf geometry. */
export interface SeedlingSet {
  readonly models: readonly SeedlingModel[];
  readonly woodMaterial: THREE.MeshStandardMaterial;
  readonly leafMaterial: THREE.MeshStandardMaterial;
  readonly leafGeometry: THREE.BufferGeometry;
}

/**
 * A set of seedlings grown once, to be placed about the world as often as wanted.
 *
 * Args:
 *   count (number): how many different ones.
 *   seed (number): seeds their growth.
 *
 * Returns:
 *   SeedlingSet: the models and what they are drawn with.
 */
export function seedlingModels(count: number, seed = 4242): SeedlingSet {
  const rng = mulberry32(seed);
  const blockM = 0.17;
  const twigColor = new THREE.Color(0x5e7a34);
  const leafTex = new THREE.CanvasTexture(leafCanvas(rng));
  leafTex.colorSpace = THREE.SRGBColorSpace;
  const woodMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const leafMaterial = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.62 });
  const identity = new THREE.Matrix4();
  const q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ");
  const models: SeedlingModel[] = [];
  for (let n = 0; n < count; n++) {
    const g = growSeedling(rng, new THREE.Vector3(0, -0.03, 0), blockM);
    // woody and brown at the foot, green and thin toward the tip
    const parts: Placed[] = [{ geo: taperedTube(g.stem, g.thickness * 0.5, g.thickness * 0.2, 28, 8,
      t => new THREE.Color().setRGB(0.42, 0.29 + 0.18 * t, 0.18 + 0.02 * t, THREE.SRGBColorSpace)), matrix: identity }];
    for (const t of g.twigs) {
      parts.push({ geo: taperedTube(t.pts, t.thickness * 0.5, t.thickness * 0.25, 12, 6), matrix: identity, color: twigColor });
    }
    const wood = mergePlaced(parts);
    const leaves = g.leaves.map(L => {
      // each leaf points out from the crown, tipped down more the further it is from what it grows on
      const out = Math.atan2(L.x - g.top.x, L.z - g.top.z) + (rng() - 0.5) * 0.9;
      const dist = Math.hypot(L.x - L.from.x, L.z - L.from.z);
      e.set(0.15 + dist * 0.6 + (rng() - 0.5) * 0.4, out, (rng() - 0.5) * 0.5);
      q.setFromEuler(e);
      const len = L.size * 2.7;
      return {
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(L.x, L.y, L.z), q, new THREE.Vector3(len, len, len)),
        color: new THREE.Color().setHSL(L.accent ? 0.24 : 0.27, L.accent ? 0.45 : 0.35, L.accent ? 0.62 : 0.5, THREE.SRGBColorSpace),
      };
    });
    models.push({ wood, leaves, top: g.top.y });
  }
  return { models, woodMaterial, leafMaterial, leafGeometry: leafGeometry() };
}

/** slime's blade: rows of [half-width, height], root to tip, curving forward along +z with height squared. */
function bladeGeometry(): THREE.BufferGeometry {
  const rows = [[0.5, 0], [0.4, 0.4], [0.25, 0.75], [0, 1]] as const;
  const positions: number[] = [];
  for (const [hw, h] of rows) {
    const lean = 0.18 * h * h;
    if (hw === 0) positions.push(0, h, lean); else positions.push(-hw, h, lean, hw, h, lean);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  return g;
}

/**
 * The grass is pressed aside by whatever moves through it: each presser is (x, bottom y, z, reach).
 * A blade within a presser's reach is bent over about its root, away from it, the more the closer,
 * unless the presser passes above the blade's tip; it springs back as the presser moves on.
 */
export const GRASS_PRESSERS = 48;
const PRESS_GLSL = `
vec3 bladeTip = ( modelMatrix * instanceMatrix * vec4( 0.0, 1.0, 0.18, 1.0 ) ).xyz;
float bladeH = max( bladeTip.y - bladeRoot.y, 0.01 );
vec2 bladeLean = bladeTip.xz - bladeRoot.xz;
vec2 push = vec2( 0.0 );
float press = 0.0;
for ( int i = 0; i < ${GRASS_PRESSERS}; i ++ ) {
  if ( i >= uPressN ) break;
  vec4 p = uPress[ i ];
  vec2 d = bladeRoot.xz - p.xz;
  float dist = length( d );
  float infl = 1.0 - smoothstep( p.w * 0.35, p.w, dist );
  infl *= 1.0 - smoothstep( bladeH * 0.7, bladeH * 1.1, p.y - bladeRoot.y );
  push += d / max( dist, 1e-3 ) * infl;
  press = max( press, infl );
}
if ( press > 0.001 ) {
  vec2 dn = normalize( push + normalize( bladeLean + vec2( 1e-4 ) ) * 0.3 * press + vec2( 1e-5 ) );
  float bend = press * 1.25, s = sin( bend ), c = cos( bend );
  vec2 off = bladeWorld.xz - bladeRoot.xz;
  float along = dot( off, dn ), up = bladeWorld.y - bladeRoot.y;
  vec2 across = off - dn * along;
  bladeWorld.xz = bladeRoot.xz + across + dn * ( along * c + up * s );
  bladeWorld.y = bladeRoot.y + max( up * c - along * s, 0.01 * up );
}
`;

/** The grass's shared material and blade, the pressers it reads, and its wind clock. */
export interface Grass {
  readonly material: THREE.MeshBasicMaterial;
  readonly geometry: THREE.BufferGeometry;
  readonly pressers: readonly THREE.Vector4[];
  /** Set the wind's clock. */
  sway(t: number): void;
  /** Say how many pressers (written into `pressers` first) are in use; more than there are counts as all. */
  pressed(n: number): void;
  /** The shader uniforms (read by tests). */
  readonly uniforms: { readonly uTime: { value: number }; readonly uPress: { value: THREE.Vector4[] }; readonly uPressN: { value: number } };
}

/**
 * The grass's material, shared by every tuft in the world. The wind's ripple across the ground has
 * whole cycles across the world, so it does not jump when the world wraps round.
 */
export function grassMaterial(): Grass {
  const pressers = Array.from({ length: GRASS_PRESSERS }, () => new THREE.Vector4());
  const uniforms = { uTime: { value: 0 }, uPress: { value: pressers }, uPressN: { value: 0 } };
  const kx = glslFloat(wrapK(0.35)), kz = glslFloat(wrapK(0.15)), kz2 = glslFloat(wrapK(0.3));
  const material = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nuniform vec4 uPress[ ${GRASS_PRESSERS} ];\nuniform int uPressN;\nvarying float vBladeHeight;`)
      .replace("#include <begin_vertex>", [
        "vec3 transformed = vec3( position );",
        "vBladeHeight = position.y;",
        "vec3 bladeRoot = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;",
      ].join("\n"))
      .replace("#include <project_vertex>", [
        "vec4 bladeWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );",
        PRESS_GLSL,
        "float sway = position.y * position.y * ( 1.0 - press );",
        `bladeWorld.x += sin( uTime * 1.6 + bladeRoot.x * ${kx} + bladeRoot.z * ${kz} ) * 0.06 * sway;`,
        `bladeWorld.z += cos( uTime * 1.2 + bladeRoot.z * ${kz2} ) * 0.04 * sway;`,
        "vec4 mvPosition = viewMatrix * bladeWorld;",
        "gl_Position = projectionMatrix * mvPosition;",
      ].join("\n"));
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vBladeHeight;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix( 0.35, 1.15, vBladeHeight );");
  };
  return {
    material, geometry: bladeGeometry(), pressers, uniforms,
    sway: (t): void => { uniforms.uTime.value = t; },
    pressed: (n): void => { uniforms.uPressN.value = Math.min(n, GRASS_PRESSERS); },
  };
}

/** A tuft of grass: n blades within radius r of (x, z), about h tall. */
export interface Tuft { readonly x: number; readonly z: number; readonly r: number; readonly n: number; readonly h: number }

/**
 * One patch of grass as an instanced mesh.
 *
 * Args:
 *   grass (Grass): the shared material and blade.
 *   tufts (readonly Tuft[]): the tufts, in the mesh's own frame.
 *   rng (Rng): draws each blade.
 *   height ((x: number, z: number) => number): the soil's height in the mesh's frame.
 *
 * Returns:
 *   THREE.InstancedMesh: one instance per blade, its bounds padded for the sway.
 */
export function grassMesh(grass: Grass, tufts: readonly Tuft[], rng: Rng, height: (x: number, z: number) => number): THREE.InstancedMesh {
  const count = tufts.reduce((n, t) => n + t.n, 0);
  const mesh = new THREE.InstancedMesh(grass.geometry, grass.material, Math.max(count, 1));
  mesh.count = count;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, "YXZ");
  const s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let k = 0;
  for (const t of tufts) {
    for (let i = 0; i < t.n; i++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * t.r;
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      p.set(x, height(x, z) - 0.01, z);
      // blades lean outward from the tuft's centre, the outer ones more
      e.set(0.1 + 0.5 * (d / t.r) + rng() * 0.2, Math.atan2(x - t.x, z - t.z) + (rng() - 0.5) * 0.8, (rng() - 0.5) * 0.3);
      q.setFromEuler(e);
      const h = t.h * (0.55 + rng() * 0.6);
      s.set(0.035 + rng() * 0.03, h, h);
      m.compose(p, q, s);
      mesh.setMatrixAt(k, m);
      // dry tips on some: tan blades mixed into the green
      if (rng() < 0.18) c.setHSL(0.11 + rng() * 0.03, 0.35, 0.42 + rng() * 0.1, THREE.SRGBColorSpace);
      else c.setHSL(0.22 + rng() * 0.05, 0.42 + rng() * 0.15, 0.3 + rng() * 0.1, THREE.SRGBColorSpace);
      mesh.setColorAt(k, c);
      k++;
    }
  }
  // the blades sway a little past their rest positions; pad the bounds so culling never clips them
  const sphere = new THREE.Sphere();
  mesh.boundingSphere = sphere;
  mesh.computeBoundingSphere();
  sphere.radius += 0.3;
  return mesh;
}
