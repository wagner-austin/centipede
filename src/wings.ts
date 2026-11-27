/**
 * Butterfly models: a merged body and two hinged wing planes cut out of the species' painted canvas,
 * and the painted wings themselves (for the model and for the collection's thumbnails).
 */
import * as THREE from "three";
import { paint } from "./canvas.ts";
import type { Species } from "./species.ts";
import { mergePlaced, type Placed } from "./util.ts";
import { H, OUTLINES, W, quadPath } from "./wing-paint.ts";

export const WING = 0.19;            // one wing's reach from the body at size 1
export const BASE_SIZE = 1.9;        // a monarch's scale: a wingspan of about 0.72

/** One side of a species' wings, painted: each wing clipped to its outline, with its margin. */
export function wingCanvas(sp: Species): HTMLCanvasElement {
  const { canvas, g } = paint(W, H);
  const o = OUTLINES[sp.outline];
  const paths = [[quadPath(o.hind), false], [quadPath(o.fore), true]] as const;
  for (const [path, isFore] of paths) {
    g.save();
    g.clip(path);
    sp.paint(g, isFore);
    if (sp.margin) { g.strokeStyle = sp.margin.color; g.lineWidth = sp.margin.width; g.stroke(path); }
    g.restore();
  }
  // a row of pale spots along each outer margin, inside the dark border
  const spots = sp.margin?.spots;
  if (spots) {
    for (const [path] of paths) {
      g.save(); g.clip(path);
      g.strokeStyle = spots; g.lineWidth = 3; g.setLineDash([2, 9]); g.lineCap = "round";
      g.stroke(path);
      g.restore();
    }
  }
  return canvas;
}

/** A pair of wings side by side, `size` tall, for the collection's list. */
export function wingThumb(sp: Species, size = 64): HTMLCanvasElement {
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
const wingMaterials = new Map<string, THREE.MeshStandardMaterial>();

/** The wing material of a species, made once and shared by every butterfly of it. */
function wingMaterial(sp: Species): THREE.MeshStandardMaterial {
  const made = wingMaterials.get(sp.id);
  if (made) return made;
  const tex = new THREE.CanvasTexture(wingCanvas(sp));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.5, side: THREE.DoubleSide,
    roughness: sp.shiny ? 0.32 : 0.72, metalness: sp.shiny ? 0.35 : 0, envMapIntensity: sp.shiny ? 1.6 : 1,
  });
  wingMaterials.set(sp.id, mat);
  return mat;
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
  const wingGeo = new THREE.PlaneGeometry(WING, WING * (H / W)).translate(WING / 2, 0, 0).rotateX(Math.PI / 2)
    .translate(0, 0, -WING * 0.06);
  const hinges = [-1, 1].map(side => {
    const mount = new THREE.Group();
    mount.position.set(side * 0.006, 0.016, 0);
    mount.scale.x = side;
    const hinge = new THREE.Group();
    const wing = new THREE.Mesh(wingGeo, wingMaterial(sp));
    wing.castShadow = true;
    hinge.add(wing);
    mount.add(hinge);
    root.add(mount);
    return hinge;
  });
  root.scale.setScalar(BASE_SIZE * sp.size);
  return { root, hinges };
}
