// Butterfly species and their models. Each species paints one side of its wings onto a canvas
// (fore and hind wing, root at the left edge, leading edge at the top) and is drawn as a merged body
// and two hinged wing planes cut out of that canvas.
import * as THREE from "three";
import { mergePlaced } from "./util.js";

export const WING = 0.19;            // one wing's reach from the body at size 1
export const BASE_SIZE = 1.9;        // a monarch's scale: a wingspan of about 0.72
const W = 256, H = 296;
const P = (u, v) => [u * W, v * H];

// ---------- wing outlines ----------
function quadPath(points) {
  const p = new Path2D();
  p.moveTo(...P(...points[0]));
  for (let k = 1; k < points.length; k += 2) p.quadraticCurveTo(...P(...points[k]), ...P(...points[k + 1]));
  p.closePath();
  return p;
}
const OUTLINES = {
  // a broad nymphalid wing: rounded forewing with a squared tip, scalloped round hindwing
  round: {
    fore: [[0, 0.36], [0.45, 0.1], [0.97, 0.05], [1.0, 0.3], [0.72, 0.5], [0.35, 0.5], [0.03, 0.47]],
    hind: [[0.02, 0.44], [0.55, 0.36], [0.76, 0.56], [0.82, 0.86], [0.42, 0.97], [0.1, 0.93], [0.02, 0.6]],
  },
  // a white's wing: softly rounded all round
  soft: {
    fore: [[0, 0.38], [0.4, 0.08], [0.9, 0.1], [1.0, 0.32], [0.7, 0.52], [0.35, 0.52], [0.03, 0.48]],
    hind: [[0.02, 0.46], [0.5, 0.4], [0.72, 0.6], [0.78, 0.86], [0.42, 0.92], [0.12, 0.88], [0.02, 0.62]],
  },
  // a swallowtail's: a long pointed forewing, a hindwing drawn out into a tail
  tailed: {
    fore: [[0, 0.33], [0.5, 0.04], [1.0, 0.04], [0.92, 0.3], [0.7, 0.46], [0.35, 0.47], [0.03, 0.44]],
    hind: [[0.02, 0.42], [0.5, 0.38], [0.7, 0.52], [0.76, 0.7], [0.62, 0.78], [0.66, 0.99], [0.55, 0.98],
      [0.5, 0.82], [0.4, 0.84], [0.1, 0.8], [0.02, 0.56]],
  },
  // a longwing's: both wings long and narrow
  long: {
    fore: [[0, 0.36], [0.5, 0.14], [1.0, 0.16], [1.0, 0.3], [0.75, 0.38], [0.4, 0.44], [0.03, 0.46]],
    hind: [[0.02, 0.45], [0.4, 0.42], [0.72, 0.5], [0.8, 0.64], [0.55, 0.72], [0.25, 0.74], [0.02, 0.6]],
  },
};

// ---------- painting helpers ----------
function veins(g, root, tips, color = "#140c06", width = 3) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round";
  for (const [u, v, bu, bv] of tips) {
    g.beginPath(); g.moveTo(...P(...root)); g.quadraticCurveTo(...P(bu, bv), ...P(u, v)); g.stroke();
  }
}
function dots(g, pts, r, color) {
  g.fillStyle = color;
  for (const [u, v] of pts) { g.beginPath(); g.arc(...P(u, v), r, 0, Math.PI * 2); g.fill(); }
}
function eyespot(g, u, v, r) {
  for (const [k, c] of [[1, "#141010"], [0.78, "#e8b440"], [0.6, "#141010"], [0.42, "#5c4aa8"], [0.18, "#f0e8e0"]]) {
    g.fillStyle = c; g.beginPath(); g.arc(...P(u, v), r * k, 0, Math.PI * 2); g.fill();
  }
}
function band(g, pts, width, color) {
  g.strokeStyle = color; g.lineWidth = width; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo(...P(...pts[0]));
  for (let k = 1; k < pts.length; k++) g.lineTo(...P(...pts[k]));
  g.stroke();
}
function fill(g, color0, color1) {
  const grad = g.createRadialGradient(...P(0.05, 0.45), 8, ...P(0.3, 0.5), 240);
  grad.addColorStop(0, color0); grad.addColorStop(1, color1);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
}

const FORE_VEINS = [[0.6, 0.08, 0.3, 0.25], [0.8, 0.07, 0.45, 0.22], [0.95, 0.2, 0.55, 0.28], [0.92, 0.33, 0.55, 0.36],
  [0.82, 0.44, 0.5, 0.42], [0.62, 0.5, 0.4, 0.47]];
const HIND_VEINS = [[0.7, 0.5, 0.4, 0.45], [0.78, 0.66, 0.45, 0.55], [0.72, 0.8, 0.42, 0.62], [0.6, 0.9, 0.35, 0.68],
  [0.45, 0.96, 0.25, 0.72], [0.28, 0.95, 0.15, 0.75], [0.12, 0.88, 0.06, 0.7]];

// Each painter draws inside one wing (clipped to it): isFore says which.
export const SPECIES = [
  {
    id: "monarch", name: "Monarch", outline: "round", size: 1, weight: 3,
    paint(g, isFore) {
      fill(g, "#c8561a", "#e8801f");
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS, "#140c06", 3.2);
      if (isFore) {
        g.fillStyle = "#140c06";
        g.beginPath(); g.moveTo(...P(0.55, 0)); g.lineTo(...P(1, 0)); g.lineTo(...P(1, 0.36)); g.quadraticCurveTo(...P(0.8, 0.26), ...P(0.62, 0.2)); g.closePath(); g.fill();
        dots(g, [[0.72, 0.13], [0.79, 0.15], [0.86, 0.18]], 4.2, "#f6b04a");
        dots(g, [[0.66, 0.09], [0.74, 0.08], [0.82, 0.09], [0.89, 0.11]], 2.6, "#f4efe2");
      }
    },
    margin: { color: "#140c06", width: 26, spots: "#f4efe2" },
  },
  {
    id: "white", name: "Cabbage White", outline: "soft", size: 0.82, weight: 5,
    paint(g, isFore) {
      fill(g, "#f4f1e6", "#ebe6d4");
      if (isFore) {
        g.fillStyle = "rgba(60,60,64,0.9)";
        g.beginPath(); g.moveTo(...P(0.62, 0.05)); g.quadraticCurveTo(...P(0.95, 0.05), ...P(1, 0.3)); g.quadraticCurveTo(...P(0.82, 0.2), ...P(0.62, 0.05)); g.fill();
        dots(g, [[0.62, 0.32]], 9, "#38383c");
        dots(g, [[0.52, 0.42]], 7, "#38383c");
      } else {
        dots(g, [[0.32, 0.48]], 7, "rgba(60,60,64,0.8)");
      }
      const base = g.createRadialGradient(...P(0, 0.45), 2, ...P(0, 0.45), 70);
      base.addColorStop(0, "rgba(90,90,96,0.6)"); base.addColorStop(1, "rgba(90,90,96,0)");
      g.fillStyle = base; g.fillRect(0, 0, W, H);
    },
    margin: null,
  },
  {
    id: "painted", name: "Painted Lady", outline: "round", size: 0.95, weight: 4,
    paint(g, isFore) {
      fill(g, "#d9733a", "#eda15e");
      if (isFore) {
        g.fillStyle = "#1a1210";
        g.beginPath(); g.moveTo(...P(0.5, 0)); g.lineTo(...P(1, 0)); g.lineTo(...P(1, 0.4)); g.quadraticCurveTo(...P(0.75, 0.32), ...P(0.5, 0.18)); g.closePath(); g.fill();
        band(g, [[0.35, 0.3], [0.5, 0.38], [0.66, 0.44]], 12, "#1a1210");
        dots(g, [[0.7, 0.1], [0.82, 0.14], [0.9, 0.22], [0.78, 0.22]], 5, "#f6efe4");
      } else {
        dots(g, [[0.6, 0.7], [0.52, 0.8], [0.4, 0.86], [0.27, 0.86]], 6, "#1a1210");
        dots(g, [[0.6, 0.7], [0.52, 0.8], [0.4, 0.86], [0.27, 0.86]], 2.5, "#7a8ac8");
        band(g, [[0.2, 0.56], [0.45, 0.6], [0.65, 0.58]], 7, "rgba(26,18,16,0.7)");
      }
    },
    margin: { color: "#1a1210", width: 14, spots: null },
  },
  {
    id: "admiral", name: "Red Admiral", outline: "round", size: 0.95, weight: 3,
    paint(g, isFore) {
      fill(g, "#1c1614", "#2a201c");
      if (isFore) {
        band(g, [[0.3, 0.42], [0.52, 0.26], [0.62, 0.14]], 18, "#e0441c");
        dots(g, [[0.78, 0.1], [0.86, 0.16], [0.92, 0.24], [0.72, 0.2]], 5, "#f4f0ea");
      } else {
        band(g, [[0.12, 0.88], [0.45, 0.94], [0.74, 0.78]], 16, "#e0441c");
        dots(g, [[0.32, 0.88], [0.5, 0.88], [0.64, 0.8]], 2.5, "#1c1614");
      }
    },
    margin: { color: "#120e0c", width: 8, spots: null },
  },
  {
    id: "swallowtail", name: "Tiger Swallowtail", outline: "tailed", size: 1.25, weight: 2,
    paint(g, isFore) {
      fill(g, "#f2cf3a", "#f6dc5a");
      g.fillStyle = "#16120c";
      if (isFore) {
        for (const [u0, u1] of [[0.1, 0.16], [0.28, 0.35], [0.48, 0.54], [0.66, 0.7]]) {
          g.beginPath(); g.moveTo(...P(u0, 0)); g.lineTo(...P(u1, 0)); g.lineTo(...P(u1 - 0.04, 0.3)); g.lineTo(...P(u0 - 0.05, 0.3)); g.closePath(); g.fill();
        }
      } else {
        g.beginPath(); g.moveTo(...P(0.02, 0.42)); g.lineTo(...P(0.18, 0.42)); g.lineTo(...P(0.12, 0.62)); g.lineTo(...P(0.02, 0.6)); g.closePath(); g.fill();
        band(g, [[0.15, 0.74], [0.45, 0.78], [0.66, 0.66]], 16, "#16120c");
        dots(g, [[0.3, 0.76], [0.42, 0.78], [0.54, 0.74]], 4, "#5a7ae0");
        dots(g, [[0.6, 0.74]], 5, "#e8862a");
      }
      veins(g, isFore ? [0.02, 0.4] : [0.02, 0.48], isFore ? FORE_VEINS : HIND_VEINS.slice(0, 4), "rgba(22,18,12,0.7)", 1.6);
    },
    margin: { color: "#16120c", width: 18, spots: "#f2cf3a" },
  },
  {
    id: "buckeye", name: "Common Buckeye", outline: "round", size: 0.85, weight: 3,
    paint(g, isFore) {
      fill(g, "#6e4e32", "#84603e");
      if (isFore) {
        band(g, [[0.55, 0.12], [0.62, 0.28], [0.62, 0.38]], 14, "#ece2cc");
        eyespot(g, 0.78, 0.3, 14);
        band(g, [[0.25, 0.22], [0.32, 0.3]], 7, "#e07a2a");
        band(g, [[0.38, 0.2], [0.45, 0.28]], 7, "#e07a2a");
      } else {
        eyespot(g, 0.45, 0.72, 17);
        eyespot(g, 0.66, 0.66, 10);
        band(g, [[0.12, 0.88], [0.45, 0.92], [0.74, 0.78]], 8, "#d27a32");
      }
    },
    margin: { color: "#3a2a1c", width: 8, spots: null },
  },
  {
    id: "zebra", name: "Zebra Longwing", outline: "long", size: 1.05, weight: 1.5,
    paint(g, isFore) {
      fill(g, "#141210", "#1c1a16");
      if (isFore) {
        band(g, [[0.05, 0.36], [0.55, 0.22], [0.9, 0.2]], 9, "#f0e070");
        band(g, [[0.12, 0.42], [0.6, 0.34], [0.86, 0.3]], 8, "#f0e070");
        dots(g, [[0.74, 0.26], [0.82, 0.25]], 3.5, "#f0e070");
      } else {
        band(g, [[0.06, 0.5], [0.4, 0.5], [0.7, 0.56]], 9, "#f0e070");
        band(g, [[0.15, 0.62], [0.45, 0.64], [0.62, 0.66]], 6, "#f0e070");
      }
    },
    margin: null,
  },
  {
    id: "morpho", name: "Blue Morpho", outline: "round", size: 1.35, weight: 0.8, shiny: true,
    paint(g, isFore) {
      const grad = g.createRadialGradient(...P(0.1, 0.45), 8, ...P(0.35, 0.5), 220);
      grad.addColorStop(0, "#1a5ae8"); grad.addColorStop(0.55, "#2ea0ff"); grad.addColorStop(1, "#1446c0");
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS, "rgba(10,30,90,0.5)", 1.5);
      if (isFore) {
        g.fillStyle = "#0e0c14";
        g.beginPath(); g.moveTo(...P(0.4, 0)); g.lineTo(...P(1, 0)); g.lineTo(...P(1, 0.42)); g.quadraticCurveTo(...P(0.78, 0.22), ...P(0.4, 0.12)); g.closePath(); g.fill();
        dots(g, [[0.7, 0.1], [0.8, 0.14], [0.88, 0.22]], 3.5, "#e8eef8");
      }
    },
    margin: { color: "#0e0c14", width: 18, spots: "#e8eef8" },
  },
  {
    id: "sulphur", name: "Clouded Sulphur", outline: "soft", size: 0.85, weight: 4,
    paint(g, isFore) {
      fill(g, "#f2dc4a", "#f6e878");
      if (isFore) dots(g, [[0.5, 0.3]], 7, "#2a2010");
      else { dots(g, [[0.4, 0.66]], 8, "#e8902a"); dots(g, [[0.4, 0.66]], 4, "#f8c860"); }
      const base = g.createRadialGradient(...P(0, 0.45), 2, ...P(0, 0.45), 60);
      base.addColorStop(0, "rgba(120,140,60,0.5)"); base.addColorStop(1, "rgba(120,140,60,0)");
      g.fillStyle = base; g.fillRect(0, 0, W, H);
    },
    margin: { color: "#2a2010", width: 14, spots: "#f2dc4a" },
  },
  {
    id: "gulf", name: "Gulf Fritillary", outline: "long", size: 1.0, weight: 3,
    paint(g, isFore) {
      fill(g, "#e85a14", "#f47a24");
      veins(g, isFore ? [0.02, 0.42] : [0.02, 0.5], isFore ? FORE_VEINS : HIND_VEINS.slice(0, 5), "rgba(40,16,6,0.7)", 1.6);
      if (isFore) {
        dots(g, [[0.36, 0.3], [0.5, 0.26]], 6, "#1a0e08");
        dots(g, [[0.42, 0.37], [0.46, 0.33]], 4, "#f4f0e8");
        dots(g, [[0.34, 0.3], [0.48, 0.25]], 2.2, "#f4f0e8");
      } else {
        dots(g, [[0.3, 0.66], [0.45, 0.68], [0.6, 0.64], [0.7, 0.58]], 5, "#1a0e08");
      }
    },
    margin: { color: "#1a0e08", width: 9, spots: null },
  },
  {
    id: "cloak", name: "Mourning Cloak", outline: "round", size: 1.1, weight: 1.5,
    paint(g, isFore) {
      fill(g, "#4a1e1c", "#5e2a24");
      if (isFore) dots(g, [[0.84, 0.08], [0.94, 0.16]], 6, "#f2e4b4");
    },
    margin: { color: "#ecd894", width: 30, spots: "#3a5ae0" },
  },
  {
    id: "malachite", name: "Malachite", outline: "round", size: 1.05, weight: 1.5,
    paint(g, isFore) {
      fill(g, "#2a1c14", "#3a2618");
      g.fillStyle = "#7ee0a0";
      if (isFore) {
        for (const [u, v, rx, ry] of [[0.3, 0.3, 0.12, 0.08], [0.55, 0.36, 0.1, 0.07], [0.62, 0.18, 0.06, 0.05], [0.78, 0.2, 0.05, 0.04], [0.86, 0.12, 0.03, 0.03]]) {
          g.beginPath(); g.ellipse(...P(u, v), rx * W, ry * H, 0, 0, Math.PI * 2); g.fill();
        }
      } else {
        g.beginPath(); g.ellipse(...P(0.32, 0.62), 0.24 * W, 0.12 * H, 0.2, 0, Math.PI * 2); g.fill();
        dots(g, [[0.66, 0.74], [0.58, 0.84], [0.44, 0.9]], 6, "#7ee0a0");
      }
    },
    margin: { color: "#1c140e", width: 12, spots: null },
  },
  {
    id: "birdwing", name: "Rajah Brooke's Birdwing", outline: "long", size: 1.5, weight: 0.6, shiny: true,
    paint(g, isFore) {
      fill(g, "#0c0e0c", "#141614");
      g.fillStyle = "#28e070";
      const teeth = isFore ? [[0.22, 0.24], [0.34, 0.22], [0.46, 0.21], [0.58, 0.2], [0.7, 0.2], [0.82, 0.21], [0.92, 0.22]]
        : [[0.15, 0.52], [0.28, 0.52], [0.41, 0.53], [0.54, 0.56], [0.65, 0.6]];
      for (const [u, v] of teeth) {
        g.beginPath(); g.moveTo(...P(u - 0.05, v + 0.04)); g.lineTo(...P(u, v - 0.06)); g.lineTo(...P(u + 0.05, v + 0.04)); g.closePath(); g.fill();
      }
      if (!isFore) dots(g, [[0.35, 0.66], [0.5, 0.67]], 4, "#e8eef0");
    },
    margin: null,
  },
];

// One side of a species' wings, painted.
export function wingCanvas(sp) {
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  const o = OUTLINES[sp.outline];
  const paths = [[quadPath(o.hind), false], [quadPath(o.fore), true]];
  for (const [path, isFore] of paths) {
    g.save();
    g.clip(path);
    sp.paint(g, isFore);
    if (sp.margin) { g.strokeStyle = sp.margin.color; g.lineWidth = sp.margin.width; g.stroke(path); }
    g.restore();
  }
  // a row of pale spots along each outer margin, inside the dark border
  if (sp.margin?.spots) {
    g.save();
    for (const [path] of paths) {
      g.save(); g.clip(path);
      g.strokeStyle = sp.margin.spots; g.lineWidth = 3; g.setLineDash([2, 9]); g.lineCap = "round";
      g.stroke(path);
      g.restore();
    }
    g.restore();
  }
  return c;
}

// A pair of wings side by side, for the collection's list.
export function wingThumb(sp, size = 64) {
  const c = document.createElement("canvas");
  c.width = size * 2; c.height = size;
  const g = c.getContext("2d");
  const wing = wingCanvas(sp);
  const h = size, w = (W / H) * h;
  g.drawImage(wing, size, 0, w, h);
  g.save(); g.translate(size, 0); g.scale(-1, 1); g.drawImage(wing, 0, 0, w, h); g.restore();
  return c;
}

// ---------- the model ----------
// Local frame: +z forward, +y up, +x to its right. Wings hinge along the body's long axis.
const bodyCache = new Map();
function bodyGeometry() {
  if (bodyCache.has("body")) return bodyCache.get("body");
  const sphere = new THREE.SphereGeometry(1, 10, 8);
  const m = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const parts = [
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
  const g = mergePlaced(parts);
  bodyCache.set("body", g);
  return g;
}

const materials = new Map();
function wingMaterial(sp) {
  if (!materials.has(sp.id)) {
    const tex = new THREE.CanvasTexture(wingCanvas(sp));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    materials.set(sp.id, new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.5, side: THREE.DoubleSide,
      roughness: sp.shiny ? 0.32 : 0.72, metalness: sp.shiny ? 0.35 : 0, envMapIntensity: sp.shiny ? 1.6 : 1,
    }));
  }
  return materials.get(sp.id);
}
const bodyMat = new THREE.MeshStandardMaterial({ color: 0x15100c, roughness: 0.55 });

export function buildButterfly(sp) {
  const root = new THREE.Group();
  const body = new THREE.Mesh(bodyGeometry(), bodyMat);
  root.add(body);
  const wingGeo = new THREE.PlaneGeometry(WING, WING * (H / W)).translate(WING / 2, 0, 0).rotateX(Math.PI / 2)
    .translate(0, 0, -WING * 0.06);
  const hinges = [];
  for (const side of [-1, 1]) {
    const mount = new THREE.Group();
    mount.position.set(side * 0.006, 0.016, 0);
    mount.scale.x = side;             // the left wing is the right one mirrored
    const hinge = new THREE.Group();
    const wing = new THREE.Mesh(wingGeo, wingMaterial(sp));
    wing.castShadow = true;
    hinge.add(wing);
    mount.add(hinge);
    root.add(mount);
    hinges.push(hinge);
  }
  root.scale.setScalar(BASE_SIZE * sp.size);
  return { root, hinges };
}

export const speciesById = id => SPECIES.find(s => s.id === id);
