/**
 * The flank tube as writeBody leaves it, on a real game's walked centipede in Chromium (board task
 * a77014ca). Its texture coordinates depend only on where each ring lies along the spine and where each
 * point lies round it, so the model writes them once and a frame does not touch them; its normals are
 * worked each frame from the tube's own grid instead of three's pass over every triangle.
 *
 * The rings lie evenly along the spine from 0.1 ahead of the head (s = -0.1) to 0.02 behind the tail,
 * which ends 0.14 behind the last segment, with one texture tile a segment pitch long, centred on the
 * first segment; that is worked here from dimensions.ts's segment places. The normals are judged against three's
 * computeVertexNormals on the same positions, an independent average of the faces round each point,
 * taken over both ways of cutting each quad of the grid into triangles and summed. One cut alone leans
 * every point's average toward the diagonal it was cut along, by up to half a step round the ring (ten
 * degrees of the twenty between its eighteen points) where a ring is drawn in to close the tube's end;
 * measured on this walk on 2026-12-06 that lean alone read 6.26 degrees on the open tube and 11.23 on
 * the closed one, against 0.75 and 3.83 with both cuts. The two are held within five degrees at any
 * point and a fifth of one on average. Each must also be of unit length and face out from the spine.
 */
import * as THREE from "three";
import { expect, test } from "vitest";
import { BUG_SCALE, TAIL_S, segS } from "../../src/dimensions.js";
import { CORE_RADIAL, CORE_RINGS, buildModel } from "../../src/model.js";
import { ROUTES } from "../../src/routes.js";
import { writeBody } from "../../src/skeleton.js";
import { newPose } from "../../src/trail.js";
import { makeGame } from "./page.js";

/** Where along the spine ring r lies: evenly from -0.1 * BUG_SCALE to 0.02 * BUG_SCALE behind TAIL_S. */
const ringS = (r: number): number => -0.1 * BUG_SCALE + ((TAIL_S + 0.12 * BUG_SCALE) * r) / (CORE_RINGS - 1);

/** The tube's attribute by name, which the model builds as a plain buffer attribute. */
function attribute(geo: THREE.BufferGeometry, name: string): THREE.BufferAttribute {
  const a = geo.getAttribute(name);
  if (!(a instanceof THREE.BufferAttribute)) throw new Error(`CORE_TUBE_ATTRIBUTE: ${name} is not a buffer attribute`);
  return a;
}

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
  const g = makeGame(undefined, ROUTES.get("open"));
  g.stick.updatePosition(0.6, -1);
  for (let k = 0; k < 600; k++) g.tick(1 / 60);
  const model = buildModel(new THREE.Scene()), geo = model.core.geometry, normal = attribute(geo, "normal");
  const version = normal.version;
  writeBody(model, g.bug.body);
  expect(normal.version).toBeGreaterThan(version);
  const mine = normal.clone(), pos = geo.getAttribute("position");
  geo.deleteAttribute("normal");
  geo.computeVertexNormals();
  const ref = attribute(geo, "normal").clone(), n = new THREE.Vector3(), m = new THREE.Vector3(), p = new THREE.Vector3();
  // the same quads cut along their other diagonal, and the two face averages summed
  const other: number[] = [];
  for (let r = 0; r < CORE_RINGS - 1; r++) for (let k = 0; k < CORE_RADIAL; k++) {
    const a = r * CORE_RADIAL + k, b = r * CORE_RADIAL + (k + 1) % CORE_RADIAL, c = a + CORE_RADIAL, d = b + CORE_RADIAL;
    other.push(a, c, d, a, d, b);
  }
  geo.setIndex(other);
  geo.computeVertexNormals();
  const second = attribute(geo, "normal");
  for (let i = 0; i < ref.count; i++) {
    n.fromBufferAttribute(ref, i).add(m.fromBufferAttribute(second, i)).normalize();
    ref.setXYZ(i, n.x, n.y, n.z);
  }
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
  // measured on this walk in Chromium on 2026-12-06: 3.83 degrees at worst, at a cap's second ring, and 0.104 on average
  expect(worst).toBeLessThan(5);
  expect(sum / (CORE_RINGS * CORE_RADIAL)).toBeLessThan(0.2);
});
