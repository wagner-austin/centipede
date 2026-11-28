/**
 * The flank tube as writeBody leaves it, on a real game's walked centipede in Chromium (board task
 * a77014ca). Its texture coordinates depend only on where each ring lies along the spine and where each
 * point lies round it, so the model writes them once and a frame does not touch them; its normals are
 * worked each frame from the tube's own grid instead of three's pass over every triangle.
 *
 * The rings lie evenly along the spine from 0.1 ahead of the head (s = -0.1) to 0.02 behind the tail,
 * which ends 0.14 behind the last segment, with one texture tile a segment pitch long, centred on the
 * first segment; that is worked here from dimensions.ts's segment places. The normals are judged against three's
 * computeVertexNormals on the same positions, an independent average of the faces round each point:
 * the two weigh a point's neighbours differently, and are held within what shading cannot tell apart,
 * ten degrees at any point and one on average. Each must also be of unit length and face out from the
 * spine.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { SEGMENTS, segS } from "../../src/dimensions.js";
import { CORE_RADIAL, CORE_RINGS, buildModel } from "../../src/model.js";
import { writeBody } from "../../src/skeleton.js";
import { newPose } from "../../src/trail.js";
import { makeGame } from "./page.js";

/** Where along the spine ring r lies: from -0.1 to 0.02 behind the tail, 0.14 behind the last segment. */
const ringS = (r: number): number => -0.1 + ((segS(SEGMENTS - 1) + 0.14 + 0.02 + 0.1) * r) / (CORE_RINGS - 1);

/** The tube's attribute by name, which the model builds as a plain buffer attribute. */
function attribute(geo: THREE.BufferGeometry, name: string): THREE.BufferAttribute {
  const a = geo.getAttribute(name);
  if (!(a instanceof THREE.BufferAttribute)) throw new Error(`CORE_TUBE_ATTRIBUTE: ${name} is not a buffer attribute`);
  return a;
}

test("the scene's mesh named core is the flank tube, which frame-time.timing.test.ts finds by that name", () => {
  const scene = new THREE.Scene(), model = buildModel(scene);
  expect(scene.getObjectByName("core")).toBe(model.core);
});

test("the texture coordinates are each point's share of the way round and its ring's place along the body in segment pitches, written once", () => {
  const model = buildModel(new THREE.Scene()), uv = attribute(model.core.geometry, "uv");
  expect(uv.count).toBe(CORE_RINGS * CORE_RADIAL);
  for (let r = 0; r < CORE_RINGS; r++) for (let k = 0; k < CORE_RADIAL; k++) {
    expect(uv.getX(r * CORE_RADIAL + k)).toBeCloseTo(k / CORE_RADIAL, 6);
    expect(uv.getY(r * CORE_RADIAL + k)).toBeCloseTo((ringS(r) - segS(0)) / (segS(1) - segS(0)), 5);
  }
  const g = makeGame();
  g.tick(1 / 60);
  const version = uv.version;
  writeBody(model, g.bug.body);
  expect(uv.version).toBe(version);
});

test("the normals of a walked, turning body are unit, face out from the spine, lie close to three's face average, and are sent each frame", () => {
  const g = makeGame();
  g.stick.updatePosition(0.6, -1);
  for (let k = 0; k < 600; k++) g.tick(1 / 60);
  const model = buildModel(new THREE.Scene()), geo = model.core.geometry, normal = attribute(geo, "normal");
  const version = normal.version;
  writeBody(model, g.bug.body);
  expect(normal.version).toBeGreaterThan(version);
  const mine = normal.clone(), pos = geo.getAttribute("position");
  geo.deleteAttribute("normal");
  geo.computeVertexNormals();
  const ref = geo.getAttribute("normal"), n = new THREE.Vector3(), m = new THREE.Vector3(), p = new THREE.Vector3();
  const centre = newPose();
  let sum = 0, worst = 0;
  for (let r = 0; r < CORE_RINGS; r++) {
    g.bug.body.trail.pose(ringS(r), centre);
    for (let k = 0; k < CORE_RADIAL; k++) {
      const i = r * CORE_RADIAL + k;
      n.fromBufferAttribute(mine, i);
      expect(n.length()).toBeCloseTo(1, 6);
      p.fromBufferAttribute(pos, i).sub(m.set(centre.x, centre.y, centre.z));
      expect(n.dot(p)).toBeGreaterThan(0);
      const degrees = (Math.acos(Math.min(1, n.dot(m.fromBufferAttribute(ref, i)))) * 180) / Math.PI;
      sum += degrees;
      worst = Math.max(worst, degrees);
    }
  }
  expect(worst).toBeLessThan(10);
  expect(sum / (CORE_RINGS * CORE_RADIAL)).toBeLessThan(1);
});
