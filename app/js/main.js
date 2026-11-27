// Wires the world, the centipede, the camera and the controls together and runs the frame loop.
// ?test exposes window.__sim and does not start the loop, so a harness can step it.
import * as THREE from "three";
import { OrbitCam } from "./camera.js";
import { CollectionUI } from "./collection.js";
import { Centipede } from "./centipede.js";
import {
  HeldKeys, Stick, haptic, layoutActions, screenPush, wireButton, wireFullscreen, wireKeys, wireStick, worldWish,
} from "./controls.js";
import { buildModel } from "./model.js";
import { Flock } from "./flock.js";
import { SPECIES } from "./wings.js";
import { CLEARANCE } from "./steering.js";
import { WORLD_HALF, WORLD_SIZE } from "./terrain.js";
import { buildWorld } from "./world.js";

const params = new URLSearchParams(location.search);
const testMode = params.has("test");

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: testMode });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.03, 160);
const world = buildWorld(scene, renderer, { clearance: CLEARANCE });
// the ground round the start, made before the centipede stands on it (its body lies along -z from the origin)
world.chunks.fill(0, -4);
const model = buildModel(scene);
const bug = new Centipede(model, world);
const collection = new CollectionUI(document.getElementById("collection"), document.getElementById("toast"));
// a test run starts every time with an empty collection, so the browser's stored one never changes it
const flock = new Flock(scene, bug, world, {
  onCatch: (sp, n, isNew) => { hideHint(); collection.caught(sp, n, isNew); }, persist: !testMode,
});
collection.show(flock.counts);
const cam = new OrbitCam(camera, renderer.domElement);

// ---------- controls ----------
const el = id => document.getElementById(id);
const hint = el("hint");
const hideHint = () => { hint.style.opacity = 0; };
cam.onTouch = hideHint;
setTimeout(hideHint, 7000);

const held = new HeldKeys();
wireKeys(window, held);
const stick = new Stick();
const press = { dash: false, rear: false };

wireStick(el("stick"), el("stick").querySelector(".stick"), stick, () => { hideHint(); haptic("tick"); });
wireButton(el("dash"), { press: () => { press.dash = true; }, release: () => { press.dash = false; } });
wireButton(el("rear"), { press: () => { press.rear = true; }, release: () => { press.rear = false; } });
// equal radius round DASH, as slime arranges its side actions round HOP: angles clockwise from up
layoutActions(el("dash"), [{ el: el("rear"), degrees: 290 }]);
wireFullscreen(el("fs-toggle"));

// The player drives; left alone for IDLE_TO_AUTO seconds the centipede wanders on its own, and any
// control hands it straight back.
const IDLE_TO_AUTO = 1.8;
let idle = 0;
bug.steer.auto = false;

// Read both control surfaces into the steering's wish, once per frame.
function readControls(dt) {
  const push = screenPush(stick, held);
  const dash = press.dash || held.has("shift"), rearing = press.rear || held.has(" ");
  idle = push || dash || rearing || stick.active ? 0 : idle + dt;
  bug.steer.auto = idle >= IDLE_TO_AUTO;
  bug.steer.drive = worldWish(push, cam.az);
  bug.steer.dash = dash;
  bug.steer.rearing = rearing;
}

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Carry everything by (dx, dz): the centipede, the butterfly, the camera and the ground they stand on.
function carry(dx, dz) {
  bug.shift(dx, dz);
  flock.shift(dx, dz);
  cam.target.x += dx; cam.target.z += dz;
}

// The world wraps: when the head walks off one side it comes in at the other. Every chunk is the
// twin of the one WORLD_SIZE away, so moving all of it back by WORLD_SIZE changes nothing on screen.
let wraps = 0;
function wrapRound() {
  const h = bug.trail.head;
  const dx = h.x >= WORLD_HALF ? -WORLD_SIZE : h.x < -WORLD_HALF ? WORLD_SIZE : 0;
  const dz = h.z >= WORLD_HALF ? -WORLD_SIZE : h.z < -WORLD_HALF ? WORLD_SIZE : 0;
  if (dx === 0 && dz === 0) return;
  carry(dx, dz);
  world.chunks.shift(dx, dz);
  wraps++;
}

const centre = new THREE.Vector3();
let pressOff = false;          // test only: draw the grass as if nothing pressed it
function tick(dt) {
  readControls(dt);
  bug.update(dt);
  flock.update(dt);
  wrapRound();
  // keep the chunks round the body's middle, and build one queued piece of them
  bug.centre(centre);
  world.chunks.update(centre.x, centre.z);
  world.chunks.work();
}

function render(dt) {
  cam.update(dt, bug.centre(centre));
  world.place(camera, cam.target);
  world.sun.position.set(cam.target.x + 4.5, cam.target.y + 7, cam.target.z + 3.5);
  world.sun.target.position.copy(cam.target);
  world.chunks.sway(bug.t);
  world.chunks.press(out => (pressOff ? 0 : bug.pressers(out)));
  renderer.render(scene, camera);
}

bug.centre(cam.target);
if (testMode) {
  window.__sim = {
    step(n, dt = 1 / 60) { for (let k = 0; k < n; k++) tick(dt); },
    render() { render(1); },
    view(az, el, dist) { cam.follow = true; cam.az = az; cam.el = el; cam.dist = dist; },
    // the controls as a thumb would drive them: stick offset (right, down) in -1..1, buttons held or not
    stick(x, y) { if (x === null) stick.release(); else stick.update(x, y); },
    hold(name, down) { press[name] = down; },
    // start the idle clock over (false) or run it out (true)
    auto(on) { idle = on ? IDLE_TO_AUTO : 0; },
    camAz() { return cam.az; },
    // aim the camera at a body part: "head" or a trunk segment index; az is relative to that part's heading
    lookAtPart(part, az, el, dist) {
      const p = part === "head" ? bug.headPose : bug.segPoses[part];
      cam.follow = false;
      cam.target.set(p.x, p.y, p.z);
      cam.az = p.yaw + az; cam.el = el; cam.dist = dist;
      render(1); render(1);
    },
    lookAt(x, y, z, az, el, dist) {
      cam.follow = false;
      cam.target.set(x, y, z); cam.az = az; cam.el = el; cam.dist = dist;
      render(1); render(1);
    },
    // which: "c<k>" for the k-th companion, "w<k>" for the k-th wild one
    pickButterfly(which = "c0") { return (which[0] === "w" ? flock.wild : flock.companions)[+which.slice(1)]; },
    lookAtButterfly(az, el, dist, which = "c0") {
      const b = this.pickButterfly(which);
      cam.follow = false;
      cam.target.copy(b.pos); cam.az = az; cam.el = el; cam.dist = dist;
      render(1); render(1);
    },
    butterfly(which = "c0") {
      const b = this.pickButterfly(which);
      return { species: b.species.id, state: b.state, plate: b.plate, pos: b.pos.toArray().map(v => +v.toFixed(3)), stats: b.stats };
    },
    flock() { return flock.summary(); },
    // every butterfly's stats summed, for a soak
    flockStats() {
      const sum = {};
      for (const b of flock.all) for (const [k, v] of Object.entries(b.stats)) {
        sum[k] = k === "minBodyGap" ? Math.min(sum[k] ?? Infinity, v) : k === "maxDist" ? Math.max(sum[k] ?? 0, v) : (sum[k] ?? 0) + v;
      }
      return sum;
    },
    // move the nearest wild butterfly to rest on the ground `gap` ahead of the head, and turn the
    // camera to look along the heading, so pushing the stick up drives straight at it
    // `side` puts it off the path to the right (negative: left); a `height` above 0 has it hovering
    // there instead of resting
    approachWild(gap = 3, side = 0, height = 0) {
      const tr = bug.trail, h = tr.head, fx = Math.sin(tr.heading), fz = Math.cos(tr.heading);
      const b = flock.wild.slice().sort((a, c) => a.pos.distanceTo(h) - c.pos.distanceTo(h))[0];
      const x = h.x + fx * gap - fz * side, z = h.z + fz * gap + fx * side;
      b.home.set(x, 0, z);
      b.restSpot.set(x, world.ground.surface(x, z) + 0.02, z);
      b.pos.copy(b.restSpot);
      b.vel.set(0, 0, 0);
      if (height > 0) { b.pos.y += height; b.goal.copy(b.pos); b.goalTimer = 30; b.state = "roam"; b.timer = 30; }
      else { b.state = "rest"; b.timer = 30; }
      cam.follow = true; cam.az = tr.heading + Math.PI;
      return b.species.id;
    },
    collectionOpen(on) { collection.toggle(on); },
    // one wild butterfly of every species resting in a row across the head's path, `ahead` in front
    lineup(ahead = 2.5) {
      const tr = bug.trail, h = tr.head, fx = Math.sin(tr.heading), fz = Math.cos(tr.heading);
      for (const b of flock.wild) b.dispose();
      flock.wild = SPECIES.map((sp, k) => {
        const side = (k - (SPECIES.length - 1) / 2) * 1.3;
        const x = h.x + fx * ahead + fz * side, z = h.z + fz * ahead - fx * side;
        const b = flock.spawnAt(x, z, sp);
        b.restSpot.set(x, world.ground.surface(x, z) + 0.02, z);
        b.pos.copy(b.restSpot); b.state = "rest"; b.timer = 1e9; b.bask = 1e9; b.perchYaw = tr.heading + Math.PI;
        return b;
      });
      flock.update(0);
      return [+(h.x + fx * ahead).toFixed(2), +(h.z + fz * ahead).toFixed(2)];
    },
    follow() { cam.follow = true; },
    // pick the centipede up and set its head down at (x, z), the world rebuilt round it there
    pressOff(on) { pressOff = on; },
    // the nearest tuft to the body's middle, a little way ahead of the head along its heading
    tuftAhead() {
      const tr = bug.trail, ax = tr.head.x + Math.sin(tr.heading) * 1.5, az = tr.head.z + Math.cos(tr.heading) * 1.5;
      const t = world.chunks.tuftsNear(ax, az, 8)[0];
      return t ? [+t.x.toFixed(2), +t.z.toFixed(2), +t.h.toFixed(2)] : null;
    },
    jump(x, z) {
      const h = bug.trail.head;
      carry(x - h.x, z - h.z);
      world.chunks.clear();
      bug.centre(centre);
      world.chunks.fill(centre.x, centre.z);
      bug.refreshPoses();
    },
    world() {
      const h = bug.trail.head;
      return { wraps, head: [+h.x.toFixed(2), +h.z.toFixed(2)], chunks: world.chunks.chunks.size, obstacles: world.rocks.length,
        stones: world.ground.stones.length, queue: world.chunks.queue.length, ...world.chunks.stats };
    },
    rocks() { return world.rocks.map(r => [r.kind, +r.x.toFixed(2), +r.z.toFixed(2), +r.r.toFixed(2)]); },
    stones() { return world.ground.stones.map(s => [+s.x.toFixed(2), +s.z.toFixed(2), +s.r.toFixed(2), +s.peak.toFixed(3)]); },
    probe() {
      const tr = bug.trail;
      return { x: +tr.head.x.toFixed(2), z: +tr.head.z.toFixed(2), h: +tr.heading.toFixed(2), state: bug.steer.state,
        v: +bug.steer.v.toFixed(2), auto: bug.steer.auto, rear: +tr.rear.toFixed(2), y: +bug.headPose.y.toFixed(3) };
    },
    // the path's turning, chord to chord every 0.1 m over the front 4 m: [s, degrees] at each sharp bend
    bends() {
      const tr = bug.trail, a = { x: 0, z: 0 }, b = { x: 0, z: 0 }, c = { x: 0, z: 0 }, out = [];
      for (let s = 0.1; s < 4; s += 0.1) {
        tr.point(s - 0.1, a); tr.point(s, b); tr.point(s + 0.1, c);
        const h1 = Math.atan2(b.x - a.x, b.z - a.z), h2 = Math.atan2(c.x - b.x, c.z - b.z);
        const d = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))) * 180 / Math.PI;
        if (d > 4) out.push([+s.toFixed(1), +d.toFixed(1)]);
      }
      return { pts: tr.pts.length, bends: out };
    },
    stats() {
      return { ...bug.stats, rockContacts: bug.steer.contacts, contactsBy: bug.steer.contactsBy,
        selfContacts: bug.steer.selfContacts, escapes: bug.steer.escapes,
        obstacles: world.rocks.length, stones: world.ground.stones.length, state: bug.steer.state, v: bug.steer.v, wraps };
    },
  };
} else {
  const clock = new THREE.Clock();
  // ?fps shows the measured frame rate, averaged over each second
  const fpsEl = params.has("fps") ? document.body.appendChild(document.createElement("div")) : null;
  if (fpsEl) fpsEl.style.cssText = "position:fixed;top:40px;left:12px;font:13px monospace;color:#fff;text-shadow:0 1px 2px #000;z-index:4";
  let frames = 0, since = performance.now();
  const frame = () => {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    tick(dt);
    render(dt);
    if (fpsEl) {
      frames++;
      const now = performance.now();
      if (now - since >= 1000) { fpsEl.textContent = `${Math.round((frames * 1000) / (now - since))} fps`; frames = 0; since = now; }
    }
    requestAnimationFrame(frame);
  };
  frame();
}
