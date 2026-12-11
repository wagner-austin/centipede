/**
 * Butterfly models: a merged body and two hinged wing planes cut out of the species' painted canvas,
 * and the painted wings themselves (for the model and for the collection's thumbnails).
 */
import * as THREE from "three";
import { canvasTexture, paint } from "./canvas.js";
import type { Species, SpeciesId } from "./species.js";
import { mergePlaced, type Placed } from "./util.js";
import { H, OUTLINES, W, WingSurface, quadPath } from "./wing-paint.js";

export const WING = 0.19;            // one wing's reach from the body at size 1
export const BASE_SIZE = 1.9;        // a monarch's scale: a wingspan of about 0.72

/** One side of a species' wings, painted: each wing clipped to its outline, with its margin. */
export function wingCanvas(sp: Species, surface: WingSurface = WingSurface.Upper): HTMLCanvasElement {
  const { canvas, g } = paint(W, H);
  const pattern = surface === WingSurface.Upper ? sp : sp.underside;
  const o = OUTLINES[sp.outline];
  const paths = [[quadPath(o.hind), false], [quadPath(o.fore), true]] as const;
  for (const [path, isFore] of paths) {
    // Paint without a clip, then cut out once. Repeated clipped strokes accumulate coverage at
    // antialiased edges, making the silhouette depend on the surface's number of markings.
    const layer = paint(W, H), ink = layer.g;
    pattern.paint(ink, isFore);
    if (pattern.margin) { ink.strokeStyle = pattern.margin.color; ink.lineWidth = pattern.margin.width; ink.stroke(path); }
    const spots = pattern.margin?.spots;
    if (spots) {
      // Inset the row into the border. Stroking the untransformed outline clips each spot in half.
      const cx = W * 0.4, cy = H * (isFore ? 0.3 : 0.7);
      ink.translate(cx, cy); ink.scale(0.9, 0.9); ink.translate(-cx, -cy);
      ink.strokeStyle = spots; ink.lineWidth = 4; ink.setLineDash([1, 10]); ink.lineCap = "round";
      ink.stroke(path);
    }
    g.save(); g.clip(path); g.drawImage(layer.canvas, 0, 0); g.restore();
  }
  return canvas;
}

/** A pair of wings side by side, `size` tall, for the collection's list. */
export function wingThumb(sp: Species, size: number): HTMLCanvasElement {
  const { canvas, g } = paint(size * 2, size);
  const wing = wingCanvas(sp);
  const h = size, w = (W / H) * h;
  g.drawImage(wing, size, 0, w, h);
  g.save(); g.translate(size, 0); g.scale(-1, 1); g.drawImage(wing, 0, 0, w, h); g.restore();
  return canvas;
}

/** The body: thorax, head, abdomen and two clubbed antennae, merged. +z forward, +y up. */
function makeBodyGeometry(): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, 10, 8);
  const m = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
      new THREE.Vector3(sx, sy, sz));
  const parts: Placed[] = [
    { geo: sphere, matrix: m(0, 0.012, 0.004, 0.015, 0.015, 0.026) },          // thorax
    { geo: sphere, matrix: m(0, 0.014, 0.034, 0.011, 0.011, 0.011) },          // head
    { geo: sphere, matrix: m(0, 0.009, -0.052, 0.01, 0.01, 0.04) },            // abdomen
  ];
  const ant = new THREE.CylinderGeometry(0.0012, 0.0012, 0.07, 4).translate(0, 0.035, 0);
  for (const side of [-1, 1]) {
    const base = m(side * 0.004, 0.02, 0.04, 1, 1, 1, 1.0, 0, -side * 0.35);
    parts.push({ geo: ant, matrix: base });
    parts.push({ geo: sphere, matrix: base.clone().multiply(m(0, 0.07, 0, 0.0035, 0.0035, 0.0035)) });
  }
  return mergePlaced(parts);
}

const bodyGeometry = makeBodyGeometry();
const bodyMat = new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.55 });
interface WingMaterials {
  readonly upper: THREE.MeshStandardMaterial;
  readonly lower: THREE.MeshStandardMaterial;
  readonly halo: THREE.SpriteMaterial;
}
const wingMaterials = new Map<SpeciesId, WingMaterials>();
let haloTex: THREE.CanvasTexture | null = null;

/** Soft radial light-emission sprite texture shared by all glowing butterflies. */
function glowHaloTexture(): THREE.CanvasTexture {
  if (haloTex !== null) return haloTex;
  const n = 64, { canvas, g } = paint(n, n);
  const grad = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.32, "rgba(255,255,255,0.42)");
  grad.addColorStop(0.7, "rgba(255,255,255,0.1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, n, n);
  haloTex = canvasTexture(canvas, true);
  return haloTex;
}

/** The wing and glow-halo materials of a species, made once and shared by every butterfly of it. */
function wingMaterial(sp: Species): WingMaterials {
  const made = wingMaterials.get(sp.id);
  if (made) return made;
  const upperMap = canvasTexture(wingCanvas(sp), true);
  const lowerMap = canvasTexture(wingCanvas(sp, WingSurface.Lower), true);
  const upper = new THREE.MeshStandardMaterial({
    // PlaneGeometry rotated +pi/2 has its front normal pointing down (-y).
    map: upperMap, alphaTest: 0.5, side: THREE.BackSide,
    emissive: 0xffffff, emissiveMap: upperMap, emissiveIntensity: 1.35,
    roughness: sp.shiny ? 0.32 : 0.72, metalness: sp.shiny ? 0.35 : 0, envMapIntensity: sp.shiny ? 1.6 : 1,
  });
  const lower = new THREE.MeshStandardMaterial({
    map: lowerMap, alphaTest: 0.5, side: THREE.FrontSide,
    emissive: 0xffffff, emissiveMap: lowerMap, emissiveIntensity: 1.05,
    roughness: 0.72,
  });
  const halo = new THREE.SpriteMaterial({
    map: glowHaloTexture(),
    color: sp.shiny ? 0x8ceeff : 0xffe6a6,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const materials = { upper, lower, halo };
  wingMaterials.set(sp.id, materials);
  return materials;
}

/** A butterfly's scene graph: its root, and the two wing hinges it flaps (rotation.z). */
export interface ButterflyModel { readonly root: THREE.Group; readonly hinges: readonly THREE.Group[] }

/**
 * A butterfly of a species. Wings hinge along the body's long axis; the left is the right mirrored.
 *
 * Args:
 *   sp (Species): which.
 *
 * Returns:
 *   ButterflyModel: the model, scaled to the species' size.
 */
export function buildButterfly(sp: Species): ButterflyModel {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(bodyGeometry, bodyMat));
  const materials = wingMaterial(sp);
  const halo = new THREE.Sprite(materials.halo);
  halo.name = "halo";
  halo.position.set(0, 0.018, 0);
  halo.scale.setScalar(WING * 2.9);
  root.add(halo);
  const wingGeo = new THREE.PlaneGeometry(WING, WING * (H / W)).translate(WING / 2, 0, 0).rotateX(Math.PI / 2)
    .translate(0, 0, -WING * 0.06);
  const hinges = [-1, 1].map(side => {
    const mount = new THREE.Group();
    mount.position.set(side * 0.006, 0.016, 0);
    mount.scale.x = side;
    const hinge = new THREE.Group();
    // Opposite culled faces share the outline and UVs, with no offset or second hinge.
    for (const material of [materials.upper, materials.lower]) {
      const wing = new THREE.Mesh(wingGeo, material);
      wing.castShadow = true;
      hinge.add(wing);
    }
    mount.add(hinge);
    root.add(mount);
    return hinge;
  });
  root.scale.setScalar(BASE_SIZE * sp.size);
  return { root, hinges };
}
