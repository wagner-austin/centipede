/**
 * Plants on the forest floor: tree seedlings and grass tufts, both lifted from the slime game.
 *
 * SEEDLINGS are grown by slime's tree generator itself (world/tree-gen.ts and world/tree-canopy.ts,
 * lifted whole and pinned in lift-lock.json; itself the operator's Luau TreeGen), told a sapling's
 * numbers (SEEDLING): a Box-Muller trunk height truncated to its range, a trunk leaning by a wobble
 * that grows with height, branches rolled per eligible row, and the umbral dome canopy, every leaf
 * placed by blue-noise rejection. The generator describes a tree as blocks; this file only draws
 * them, reading the blocks back as a smooth stem through the trunk's rows, a twig along each branch
 * and a real leaf at each canopy block.
 *
 * GRASS uses slime's blade (client/grass-blade.ts, lifted whole): a five-triangle strip, one unit tall
 * and one wide, tapering to a point and curving forward with height squared, placed by instance matrix
 * and swayed in the vertex shader
 * by a wind that grows with height squared and travels across the ground as a wave.
 */
import * as THREE from "three";
import { canvasTexture, paint } from "./canvas.js";
import { bladeGeometry } from "./client/grass-blade.js";
import { glslFloat, wrapK } from "./terrain.js";
import { held, mergePlaced, type Placed, taperedTube, type Uniform } from "./util.js";
import { BlockMaterial, rgbOfHex, type Block, type Rgb } from "./world/prop-blocks.js";
import { rngFor } from "./world/random.js";
import { generateTree, type TreeLook } from "./world/tree-gen.js";
import { CanopyKind, TreeVariantId, type TreeShape } from "./world/tree-shapes.js";

/**
 * A seedling's shape, in blocks: slime's broadleaf generator told a sapling's numbers. Short and
 * slender, a single column (no nine-block base, no five-block cross), leaning, branching from under
 * half way up, crowned by the Luau's umbral dome at a radius of two or three blocks (tree-gen.ts floors
 * a draw between the minimum and maximum radius, so the maximum itself is never reached).
 */
export const SEEDLING: TreeShape = {
  variant: TreeVariantId.Broadleaf,
  minTrunkHeight: 6, maxTrunkHeight: 12,
  trunkThickness: 0.5, trunkVariation: 0.08, trunkLean: 1.3, trunkBleach: 0,
  wideBaseTo: 0, crossTo: 0,
  branchChance: 0.5, branchStartHeight: 0.45, minBranchLength: 2, maxBranchLength: 4,
  canopy: CanopyKind.Dome, minCanopyRadius: 2, maxCanopyRadius: 4,
};

/**
 * The colours a seedling's blocks are grown in. Only the accent is read back, to tell its lighter
 * leaves apart: the stem is drawn in its own woody-to-green gradient and each leaf in its own shade.
 */
export const SEEDLING_LOOK: TreeLook = { trunk: "#6b4a2e", leaves: "#5f8f34", leavesAccent: "#8db04a" };

/** One leaf of a seedling: where its canopy block sits, how big it is, and whether it is a lighter one. */
export interface LeafSpot {
  readonly at: THREE.Vector3;
  readonly size: number;
  readonly accent: boolean;
}

/** A seedling read back from the blocks it was grown as, in world units. */
export interface Seedling {
  /** Up from the foot through the middle of each trunk row to the crown. */
  readonly stem: THREE.Vector3[];
  readonly thickness: number;
  /** Each branch, from the trunk row it grows from out through each of its blocks. */
  readonly twigs: THREE.Vector3[][];
  readonly leaves: LeafSpot[];
  /** The crown: where the stem ends. */
  readonly top: THREE.Vector3;
}

/**
 * Read a grown tree's blocks back as a stem, twigs and leaves.
 *
 * tree-gen.ts lists a tree's blocks trunk first, bottom up (the collidable wood: one core per row for
 * a shape with no base and no cross), then each branch in row order (the rest of the wood), then the
 * canopy (the leaves). A branch's first block sits level with the core of the row it grows from and
 * one block out from it, to the nearest whole block, which no later block of a branch does (the second
 * is two out, and the rest a row or more higher), so that is where each twig starts.
 *
 * Args:
 *   blocks (readonly Block[]): the tree, as generateTree returns it for a single-column shape.
 *   blockM (number): a block's side.
 *   accent (Rgb): the lighter leaves' colour.
 *
 * Returns:
 *   Seedling: the stem, twigs and leaves.
 *
 * Raises:
 *   Error: SEEDLING_NO_TRUNK when the blocks hold no trunk row; INDEX_OUT_OF_RANGE when a branch
 *     block comes before any branch has started, which tree-gen.ts never lists.
 */
export function readSeedling(blocks: readonly Block[], blockM: number, accent: Rgb): Seedling {
  const cores = blocks.filter(b => b.material === BlockMaterial.Wood && b.collidable);
  const crown = cores[cores.length - 1];
  if (crown === undefined) throw new Error("SEEDLING_NO_TRUNK: a seedling's blocks hold no trunk row");
  const foot = held(cores[0], 0, cores.length);
  const top = new THREE.Vector3(crown.position.x, crown.position.y + blockM / 2, crown.position.z);
  const stem = [
    new THREE.Vector3(foot.position.x, foot.position.y - blockM / 2, foot.position.z),
    ...cores.map(c => new THREE.Vector3(c.position.x, c.position.y, c.position.z)),
    top,
  ];
  const twigs: THREE.Vector3[][] = [];
  for (const b of blocks) {
    if (b.material !== BlockMaterial.Wood || b.collidable) continue;
    const here = new THREE.Vector3(b.position.x, b.position.y, b.position.z);
    const root = cores.find(c => c.position.y === b.position.y
      && Math.round(Math.hypot(b.position.x - c.position.x, b.position.z - c.position.z) / blockM) === 1);
    if (root) twigs.push([new THREE.Vector3(root.position.x, root.position.y, root.position.z), here]);
    else { const last = twigs.length - 1; held(twigs[last], last, twigs.length).push(here); }
  }
  const leaves = blocks.filter(b => b.material === BlockMaterial.SmoothPlastic).map((b): LeafSpot => ({
    at: new THREE.Vector3(b.position.x, b.position.y, b.position.z), size: b.size.x,
    accent: b.colour.r === accent.r && b.colour.g === accent.g && b.colour.b === accent.b,
  }));
  return { stem, thickness: foot.size.x, twigs, leaves, top };
}

/** An obovate leaf with a shallowly lobed margin, petiole at the bottom, a little insect damage. */
function leafCanvas(rng: Uniform): HTMLCanvasElement {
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

/** One leaf as drawn: the unit leaf's placement (petiole, heading, tilt, length) and its shade. */
export interface PlacedLeaf {
  readonly matrix: THREE.Matrix4;
  readonly color: THREE.Color;
}

/**
 * A seedling's leaves, posed. Each canopy leaf grows from its block and points out from the crown,
 * tipped down more the further out it is; each twig ends in a leaf carrying on the way its last block
 * went, as a shoot's tip does. Every leaf's heading is jittered within 0.45 either way, its tilt within
 * 0.2 and its roll within 0.25, from three draws taken in that order.
 *
 * Args:
 *   g (Seedling): the seedling, as readSeedling reads it.
 *   blockM (number): a block's side, which sizes the twig-tip leaves.
 *   jitter (Uniform): draws each leaf's three jitters.
 *
 * Returns:
 *   PlacedLeaf[]: the canopy's leaves in order, then one per twig in order.
 *
 * Raises:
 *   RangeError: INDEX_OUT_OF_RANGE for a twig of fewer than two points, which readSeedling never reads.
 */
export function seedlingLeaves(g: Seedling, blockM: number, jitter: Uniform): PlacedLeaf[] {
  const e = new THREE.Euler(0, 0, 0, "YXZ");
  const leaf = (at: THREE.Vector3, out: number, tilt: number, len: number, light: boolean): PlacedLeaf => {
    const heading = out + (jitter() - 0.5) * 0.9;
    e.set(tilt + (jitter() - 0.5) * 0.4, heading, (jitter() - 0.5) * 0.5);
    return {
      matrix: new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(len, len, len)),
      color: new THREE.Color().setHSL(light ? 0.24 : 0.27, light ? 0.45 : 0.35, light ? 0.62 : 0.5, THREE.SRGBColorSpace),
    };
  };
  const leaves = g.leaves.map(L => leaf(L.at, Math.atan2(L.at.x - g.top.x, L.at.z - g.top.z),
    0.15 + Math.hypot(L.at.x - g.top.x, L.at.z - g.top.z) * 0.6, L.size * 2.7, L.accent));
  for (const t of g.twigs) {
    const end = t.length - 1, prior = end - 1, tip = held(t[end], end, t.length), before = held(t[prior], prior, t.length);
    leaves.push(leaf(tip, Math.atan2(tip.x - before.x, tip.z - before.z), 0.3, blockM * 2.4, false));
  }
  return leaves;
}

/** One seedling model, in its own frame with its base at the origin. */
export interface SeedlingModel {
  /** The stem and twigs as one vertex-coloured geometry. */
  readonly wood: THREE.BufferGeometry;
  readonly leaves: readonly PlacedLeaf[];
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
  const rng = rngFor(seed);
  const blockM = 0.17, accent = rgbOfHex(SEEDLING_LOOK.leavesAccent);
  const twigColor = new THREE.Color(0x5e7a34);
  const leafTex = canvasTexture(leafCanvas(rng.nextNumber), true, 1);
  const woodMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const leafMaterial = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.62 });
  const identity = new THREE.Matrix4();
  const models: SeedlingModel[] = [];
  for (let n = 0; n < count; n++) {
    const tree = generateTree(rng, { x: 0, y: -0.03, z: 0 }, { blockSizeM: blockM, scale: 1, look: SEEDLING_LOOK, shape: SEEDLING });
    const g = readSeedling(tree.blocks, blockM, accent);
    // woody and brown at the foot, green and thin toward the tip; twigs a third of the stem's girth
    const parts: Placed[] = [{ geo: taperedTube(g.stem, g.thickness * 0.5, g.thickness * 0.2, 28, 8,
      t => new THREE.Color().setRGB(0.42, 0.29 + 0.18 * t, 0.18 + 0.02 * t, THREE.SRGBColorSpace)), matrix: identity }];
    for (const t of g.twigs) {
      parts.push({ geo: taperedTube(t, g.thickness * 0.3, g.thickness * 0.12, 12, 6), matrix: identity, color: twigColor });
    }
    models.push({ wood: mergePlaced(parts), leaves: seedlingLeaves(g, blockM, rng.nextNumber), top: g.top.y });
  }
  return { models, woodMaterial, leafMaterial, leafGeometry: leafGeometry() };
}

/**
 * The grass is pressed aside by whatever moves through it: each presser is (x, bottom y, z, reach).
 * A blade within a presser's reach curves away from it, with the upper stem yielding most and its
 * root anchored, unless the presser passes above its tip; it straightens as the presser moves on.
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
  // Inside the contact's core the force tends smoothly to zero at the root.
  // A unit direction here would flip as a foot crosses the blade.
  push += d / max( dist, p.w * 0.35 ) * infl;
  press = max( press, infl );
}
if ( press > 0.001 ) {
  vec2 force = push + normalize( bladeLean + vec2( 1e-4 ) ) * 0.3 * press;
  float strength = length( force );
  vec2 dn = force / max( strength, 1e-3 );
  // Opposing contacts cancel the bend itself, not just its direction.
  // Increase deflection along the stem instead of hinging the whole blade at its root.
  float bend = min( strength, 1.0 ) * 1.25 * position.y, s = sin( bend ), c = cos( bend );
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
        "float sway = position.y * position.y * ( 1.0 - 0.75 * press );",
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
 *   rng (Uniform): draws each blade.
 *   height ((x: number, z: number) => number): the soil's height in the mesh's frame.
 *
 * Returns:
 *   THREE.InstancedMesh: one instance per blade, its bounds padded for the sway.
 */
export function grassMesh(grass: Grass, tufts: readonly Tuft[], rng: Uniform, height: (x: number, z: number) => number): THREE.InstancedMesh {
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
