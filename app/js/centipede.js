// The animal: moves the head, plants and swings 28 feet in a retrograde metachronal wave
// (each leg steps a little after the one in front, left and right in antiphase), solves each
// leg by two-bone IK onto its planted foot, and poses plates, flank, legs and feelers.
// Feet stand on the real surface (soil or stone); the body rides the ground's smoothed body
// surface, so it climbs over low stones. Holding the threat posture raises the front of the body
// with its first legs off the ground, opens the forcipules and lifts the ultimate legs.
import * as THREE from "three";
import {
  BODY, BODY_H, CORE_RADIAL, CORE_RINGS, LEG, PLATES, SEGMENTS, TAIL_S, TARSUS_BONES, WALKING,
  legScale, plateHalfLength, plateS, plateWidth, segS, segWidth,
} from "./model.js";
import { ANTENNA_POINTS, writeAntennae, writeUltimate } from "./feelers.js";
import { rockTopAt } from "./rocks.js";
import { Steering } from "./steering.js";
import { Trail, newPose, poseMatrix } from "./trail.js";
import { clamp, fract, lerp, setBone, setPoint, smoothstep, wrapHalf } from "./util.js";

const LAG = 1 / 6.5;             // phase lag per segment: about 6.5 segments per leg wave
const MIN_SWING_TIME = 0.22;      // a swing always finishes this fast, so a stopped animal stands on all feet
const UP = new THREE.Vector3(0, 1, 0);
const KNEE_UP = [1.2, 2.5, 5];    // how far up the knee bends, tried in turn until the leg clears the ground
// The tarsus runs from the ankle down and out to the foothold at this slope (outward per unit up);
// its share of height and of horizontal reach follow from it.
const TARSUS_SLOPE = 0.9;
const TARSUS_UP = 1 / Math.hypot(TARSUS_SLOPE, 1), TARSUS_IN = TARSUS_SLOPE / Math.hypot(TARSUS_SLOPE, 1);

// long strides, as long legs allow: each leg is seen to swing forward, plant and push
const stride = v => 0.78 + 0.42 * clamp((v - 0.8) / 4, 0, 1);
const duty = v => lerp(0.66, 0.4, clamp((v - 0.4) / 4.4, 0, 1));
// A foot touches down ahead of its neutral spot by more than it lifts off behind it, so each leg
// visibly reaches forward, plants, and then drives the body past it.
const REACH_BIAS = 0.14;
const STRAIN_REACH = 0.995;       // a planted foot this far out of its reach steps early
const LAND_REACH = 0.96;          // a step lands no farther out than this, inside the strain
// Swing: the foot is thrown forward fast, slightly past its foothold, and pulled back onto it
// (protraction then a claw strike), rising early and coming down steeply.
const swingAlong = t => 1 - Math.pow(1 - t, 2.2) + 0.08 * Math.sin(Math.PI * t) * t;
const swingUp = t => Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8);

export class Centipede {
  constructor(model, world) {
    this.m = model;
    this.rocks = world.rocks;
    this.ground = world.ground;
    this.trail = new Trail(0, 0, 0, world.ground);
    this.steer = new Steering(world.rocks);
    this.t = 0;
    this.phi = 0;
    this.segPoses = Array.from({ length: SEGMENTS }, newPose);
    this.segMats = Array.from({ length: SEGMENTS }, () => new THREE.Matrix4());
    this.segQuats = Array.from({ length: SEGMENTS }, () => new THREE.Quaternion());
    this.platePoses = Array.from({ length: PLATES }, newPose);
    this.plateMats = Array.from({ length: PLATES }, () => new THREE.Matrix4());
    this.plateQuats = Array.from({ length: PLATES }, () => new THREE.Quaternion());
    this.headPose = newPose();
    this.headMat = new THREE.Matrix4();
    this.headQuat = new THREE.Quaternion();
    this.antennaTips = [new THREE.Vector3(), new THREE.Vector3()];
    // points spaced out along both antennae, what touches a butterfly
    this.antennaPoints = Array.from({ length: ANTENNA_POINTS }, () => new THREE.Vector3());
    this.nearRocks = [];
    this.scan = 0;
    this.legs = [];
    this.stats = { minFootRock: Infinity, minBodyRock: Infinity, kneeInRock: 0, minFootGround: Infinity,
      maxStretch: 0, stretchOver: 0, kneeOverPlate: 0, legFrames: 0, forcedSteps: 0, forcedBy: {}, forcedLog: [], minSelf: Infinity, nonFinite: 0,
      frames: 0, pauses: 0, hugFrames: 0, headOnStone: 0, stonesClimbed: 0, bellyClip: 0, maxBellyDepth: 0,
      legInSurface: 0, aerialFrames: 0 };
    this.lastStone = null;
    this.refreshPoses();
    const v = 0, S = stride(v), D = duty(v);
    for (let i = 0; i < WALKING; i++) for (const side of [-1, 1]) {
      const p = fract(-i * LAG + (side < 0 ? 0.5 : 0)) * D * 0.999;   // start standing, wave-ordered
      const foot = new THREE.Vector3();
      this.neutralFoot(i, side, segS(i) - S * D * (0.5 + REACH_BIAS) + S * p, foot);
      this.legs.push({ i, side, p, planted: true, aerial: false, plantCycle: 0, foot, lift: new THREE.Vector3(),
        swingStart: 0, swingEnd: 0, knee: new THREE.Vector3(), hip: new THREE.Vector3(), ankle: new THREE.Vector3() });
    }
  }

  refreshPoses() {
    for (let i = 0; i < SEGMENTS; i++) {
      this.trail.pose(segS(i), this.segPoses[i]);
      poseMatrix(this.segPoses[i], this.segMats[i], this.segQuats[i]);
    }
    for (let k = 0; k < PLATES; k++) {
      this.trail.pose(plateS(k), this.platePoses[k]);
      poseMatrix(this.platePoses[k], this.plateMats[k], this.plateQuats[k]);
    }
  }

  // Carry the whole animal by (dx, dz): the world wrapped round, and everything under it moved too.
  shift(dx, dz) {
    const tr = this.trail;
    tr.head.x += dx; tr.head.z += dz;
    for (const p of tr.pts) { p.x += dx; p.z += dz; }
    for (const leg of this.legs) {
      for (const v of [leg.foot, leg.lift, leg.knee, leg.hip, leg.ankle]) { v.x += dx; v.z += dz; }
    }
    this.steer.check.x += dx; this.steer.check.z += dz;
    this.refreshPoses();
  }

  // Where a foot rests relative to a body pose at arc length s, kept off any rock's footprint.
  neutralFoot(i, side, s, out) {
    const pose = this.trail.pose(s, _pose);
    const ls = legScale(i);
    // the longer rear legs spend their extra length reaching back more than out
    const lat = side * (segWidth(i) + LEG.lateral * Math.pow(ls, 0.75));
    // splayed all round like a spider's: the front legs reach forward, the rear ones far back
    const fwd = lerp(0.55, -0.65, i / (WALKING - 1)) * ls;
    const rx = Math.cos(pose.yaw), rz = -Math.sin(pose.yaw), fx = Math.sin(pose.yaw), fz = Math.cos(pose.yaw);
    out.x = pose.x + rx * lat + fx * fwd;
    out.z = pose.z + rz * lat + fz * fwd;
    this.offRocks(out);
    out.y = this.ground.surface(out.x, out.z) + 0.004;
    return out;
  }

  // Farthest a foot can sit horizontally from its hip with the femur and tibia at 97% of full extension.
  // Returns how far out `foot` is (1 = at the limit); given a limit, first pulls it back to that share
  // of the radius.
  reach(leg, foot, limit = 0) {
    const i = leg.i, ls = legScale(i);
    _hip.set(leg.side * segWidth(i) * 0.9, BODY.hipY, 0).applyMatrix4(this.segMats[i]);
    const T = LEG.tarsus * ls, ab = 0.97 * (LEG.femur + LEG.tibia) * ls;
    const dy = foot.y + 0.02 + TARSUS_UP * T - _hip.y;
    const max = Math.sqrt(Math.max(ab * ab - dy * dy, 0)) + TARSUS_IN * T;
    const hx = foot.x - _hip.x, hz = foot.z - _hip.z, h = Math.hypot(hx, hz);
    if (limit > 0 && h > max * limit) {
      foot.x = _hip.x + (hx / h) * max * limit;
      foot.z = _hip.z + (hz / h) * max * limit;
      this.offRocks(foot);
      return Math.hypot(foot.x - _hip.x, foot.z - _hip.z) / max;
    }
    return h / max;
  }

  // Where a swinging foot comes down, `remaining` step cycles before touchdown: ahead of its neutral
  // spot by what the body will cover meanwhile plus the reach bias, off the rocks, and a margin
  // inside the reach that makes a planted foot step again (or a still body whose landing spot is
  // out of reach would set the foot down and pick it straight back up).
  landingSpot(leg, remaining, S, D, out) {
    this.neutralFoot(leg.i, leg.side, segS(leg.i) - S * remaining - S * D * (0.5 + REACH_BIAS), out);
    this.reach(leg, out, LAND_REACH);
    out.y = this.ground.surface(out.x, out.z) + 0.004;
    return out;
  }

  // Slide a point horizontally out of any rock's footprint.
  offRocks(p) {
    for (const r of this.rocks) {
      const dx = p.x - r.x, dz = p.z - r.z, d = Math.hypot(dx, dz), min = r.r + 0.035;
      if (d < min) { p.x = r.x + (dx / d) * min; p.z = r.z + (dz / d) * min; }
    }
  }

  update(dt) {
    this.t += dt;
    const st = this.steer;
    const wasPaused = st.state === "pause";
    // The legs drive the body, not the other way round. The intended speed sets how fast the legs
    // step (the gait clock); the body then moves only as far as its planted legs push it, each
    // stroke strongest mid-stance and weak as a foot loads at touchdown and unloads at lift-off.
    const vWant = st.updateBehaviour(dt, this.t);
    if (!wasPaused && st.state === "pause") this.stats.pauses++;
    const S = stride(vWant), D = duty(vWant);
    const freq = vWant / S;                       // steps per second
    const v = vWant * this.propulsion(D);
    const tr = this.trail;
    // the threat posture rears up in under half a second and settles back a little slower
    const rearGoal = st.rearing ? 1 : 0;
    const rearRate = rearGoal > tr.rear ? 2.3 : 1.8;
    tr.rear += clamp(rearGoal - tr.rear, -rearRate * dt, rearRate * dt);
    let dHead = 0, stepRate = freq;
    if (v > 1e-4) {
      tr.heading += st.turnRate(tr.head.x, tr.head.z, tr.heading, this.t, this.segPoses) * dt;
      const np = { x: tr.head.x + Math.sin(tr.heading) * v * dt, z: tr.head.z + Math.cos(tr.heading) * v * dt };
      tr.heading = st.constrain(np, tr.heading, this.segPoses);
      dHead = Math.hypot(np.x - tr.head.x, np.z - tr.head.z);
      tr.advance(np.x, np.z);
      // held back (pressed against something): the legs step no faster than the body goes
      stepRate = freq * Math.min(1, dHead / (v * dt));
    }
    if (st.hugging > 0.2) this.stats.hugFrames++;
    this.phi += stepRate * dt;
    tr.undA = lerp(tr.undA, 0.045 * smoothstep(1.4, 3.2, v), Math.min(1, dt * 3));
    tr.undPhase = this.phi * Math.PI;
    this.refreshPoses();
    // the boulders and stems within a long leg's reach of the body, for the legs to clear
    const mid = this.segPoses[Math.floor(SEGMENTS / 2)];
    this.nearRocks.length = 0;
    for (const r of this.rocks) if (Math.hypot(r.x - mid.x, r.z - mid.z) - r.r < 4.5) this.nearRocks.push(r);

    this.updateLegs(dt, stepRate * dt, v, S, D);
    this.updateHead(dt, v);
    this.writeBody();
    this.writeLegs();
    writeAntennae(this);
    writeUltimate(this);
    this.measure();
  }

  // How hard the planted legs are pushing, relative to an even stroke: the mean over every foot on
  // the ground of its stroke profile, 1 + 0.5 cos(2 pi (x - 1/2)) for stance progress x in [0, 1).
  // Spread evenly round the wave it averages to 1; when few feet are down, or they are all loading
  // or unloading together (starting off, stopping, coming out of the threat posture), it is less.
  propulsion(D) {
    let sum = 0, n = 0;
    for (const leg of this.legs) {
      if (!leg.planted || leg.aerial) continue;
      const x = Math.min(fract(leg.p) / D, 1);
      sum += 1 + 0.5 * Math.cos(2 * Math.PI * (x - 0.5));
      n++;
    }
    return n === 0 ? 0 : clamp(sum / n, 0, 1.25) * Math.min(1, n / 8);
  }

  // Whether the femur (hip to knee) or tibia (knee to ankle) dips into soil, stone or a boulder.
  legInside(hip, knee, ankle) {
    const g = this.ground;
    const under = p => {
      if (p.y < g.surface(p.x, p.z) + 0.006) return true;
      for (const r of this.nearRocks) if (p.y < rockTopAt(r, p.x, p.z) + 0.006) return true;
      return false;
    };
    for (const f of [0.5, 1]) {
      if (under(_lv.lerpVectors(hip, knee, f))) return true;
      if (under(_lv.lerpVectors(knee, ankle, f * 0.7))) return true;
    }
    return false;
  }

  // A raised leg in the threat posture: held out and forward from its segment, pedalling slowly.
  holdAerial(leg, dt) {
    const i = leg.i, ls = legScale(i), w = segWidth(i);
    const k = this.t * 5.5 + i * 1.3 + (leg.side > 0 ? 1.6 : 0);
    _target.set(leg.side * (w + 0.3 * ls + 0.04 * Math.sin(k)), -0.07 + 0.05 * Math.sin(k + 1.2), 0.12 + 0.06 * Math.cos(k))
      .applyMatrix4(this.segMats[i]);
    _target.y = Math.max(_target.y, this.ground.surface(_target.x, _target.z) + 0.03);
    leg.foot.lerp(_target, Math.min(1, dt * 9));
    // while the body swings up the foot trails it; never let it trail past what the leg can reach
    // (the ankle placed as writeLegs places it, kept within 97% of femur plus tibia from the hip)
    _hip.set(leg.side * w * 0.9, BODY.hipY, 0).applyMatrix4(this.segMats[i]);
    _out.set(leg.foot.x - _hip.x, 0, leg.foot.z - _hip.z).normalize();
    _dirT.copy(_out).multiplyScalar(-TARSUS_SLOPE).add(UP).normalize();
    _ankle.copy(leg.foot).addScaledVector(UP, 0.02).addScaledVector(_out, 0.006).addScaledVector(_dirT, LEG.tarsus * ls);
    const max = 0.97 * (LEG.femur + LEG.tibia) * ls, d = _ankle.distanceTo(_hip);
    if (d > max) leg.foot.add(_d.subVectors(_hip, _ankle).multiplyScalar((d - max) / d));
  }

  // Height of the highest ground between a swinging foot's lift-off point and its target, above
  // the straight line joining them, so the arc clears the edge of a stone it steps onto or off.
  stepClearance(leg, target) {
    let m = 0;
    for (let k = 1; k < 5; k++) {
      const f = k / 5;
      const x = lerp(leg.lift.x, target.x, f), z = lerp(leg.lift.z, target.z, f);
      m = Math.max(m, this.ground.surface(x, z) + 0.01 - lerp(leg.lift.y, target.y, f));
    }
    return m;
  }

  // dPhi: how far the gait clock advanced this frame, in step cycles.
  updateLegs(dt, dPhi, v, S, D) {
    const swingH = 0.06 + 0.03 * clamp(v / 3, 0, 1);
    for (const leg of this.legs) {
      // legs on the raised front of the body come off the ground, and go back down when it lowers
      const raised = this.trail.liftAt(segS(leg.i)) > 0.05;
      if (raised) {
        leg.aerial = true;
        leg.planted = false;
        this.holdAerial(leg, dt);
        continue;
      }
      if (leg.aerial) {
        leg.aerial = false;
        leg.planted = false;
        leg.lift.copy(leg.foot);
        leg.swingStart = leg.p;
        leg.swingEnd = leg.p + 0.35;
      }
      const ideal = this.phi - leg.i * LAG + (leg.side < 0 ? 0.5 : 0);
      // advance with the gait clock, nudged back into the wave but never brought to a halt
      let dp = dPhi * (1 + clamp(0.9 * wrapHalf(ideal - leg.p), -0.45, 0.45));
      if (!leg.planted) dp = Math.max(dp, (dt * (1 - D)) / MIN_SWING_TIME);
      leg.p += dp;
      if (leg.planted) {
        const skipped = Math.floor(leg.p) > leg.plantCycle;
        // a foot left too far behind (a sharp turn, a slide along a rock) steps early, as real legs do
        this.neutralFoot(leg.i, leg.side, segS(leg.i), _target);
        const lag = Math.hypot(leg.foot.x - _target.x, leg.foot.z - _target.z);
        // but only when a step would move it: beside a rock whose footprint covers the usual
        // foothold, the foot already stands where a step would put it down
        const left = lag > 0.75 * S + 0.06 &&
          leg.foot.distanceTo(this.landingSpot(leg, 0, S, D, _land)) > 0.3 * S;
        const strained = left || this.reach(leg, leg.foot) > STRAIN_REACH;
        if (fract(leg.p) >= D || skipped || strained) {
          leg.planted = false;
          leg.lift.copy(leg.foot);
          leg.swingStart = leg.p;
          leg.swingEnd = fract(leg.p) < D ? leg.p + (1 - D) : Math.floor(leg.p) + 1;
          if (strained && fract(leg.p) < D) {
            this.stats.forcedSteps++;
            // which leg, and whether it was left behind or stretched out of reach (diagnostic)
            const key = `${leg.i}${leg.side > 0 ? "R" : "L"}:${left ? "lag" : "reach"}`;
            this.stats.forcedBy[key] = (this.stats.forcedBy[key] ?? 0) + 1;
            // and the first few in full, with what the body was doing at the time
            if (this.stats.forcedLog.length < 30) {
              this.stats.forcedLog.push({ t: +this.t.toFixed(2), key, state: this.steer.state, auto: this.steer.auto,
                v: +v.toFixed(2), S: +S.toFixed(2), lag: +lag.toFixed(2), hugging: this.steer.hugging });
            }
          }
        }
      }
      if (!leg.planted) {
        this.landingSpot(leg, Math.max(leg.swingEnd - leg.p, 0), S, D, _target);
        if (leg.p >= leg.swingEnd) {
          leg.foot.copy(_target);
          leg.planted = true;
          leg.plantCycle = Math.floor(leg.swingEnd + 1e-9);
        } else {
          const t = clamp((leg.p - leg.swingStart) / (leg.swingEnd - leg.swingStart), 0, 1);
          const clear = this.stepClearance(leg, _target);
          leg.foot.lerpVectors(leg.lift, _target, swingAlong(t));
          this.offRocks(leg.foot);
          const arc = clear > 0.01 ? Math.pow(Math.sin(Math.PI * t), 0.5) : swingUp(t);
          const rise = (swingH * legScale(leg.i) + clear) * arc;
          leg.foot.y = Math.max(leg.foot.y, this.ground.surface(leg.foot.x, leg.foot.z) + 0.004) + rise;
          // the reach is judged at the lifted height, then the foot is kept off whatever it was pulled over
          this.reach(leg, leg.foot, 1);
          leg.foot.y = Math.max(leg.foot.y, this.ground.surface(leg.foot.x, leg.foot.z) + 0.004 + rise * 0.5);
        }
      }
    }
  }

  updateHead(dt, v) {
    const paused = v < 0.2;
    const target = paused ? 0.32 * Math.sin(this.t * 1.4) + 0.1 * Math.sin(this.t * 3.7) : 0.07 * Math.sin(this.t * 2.2);
    this.scan = lerp(this.scan, target, Math.min(1, dt * 4));
    const rear = this.trail.rear;
    const hp = this.trail.pose(0, this.headPose);
    hp.yaw += this.scan * (1 - 0.6 * rear);
    // the raised trunk points steeply up; the head bends back down off it, so the open forcipules face forward
    hp.pitch += -0.05 + 0.6 * rear * rear * (3 - 2 * rear);
    poseMatrix(hp, this.headMat, this.headQuat);
    this.m.head.matrix.copy(this.headMat);
    this.m.head.matrixWorldNeedsUpdate = true;
    // forcipules: a slow idle flex, spread wide open in the threat posture
    this.m.forcipules.forEach((f, k) => {
      const side = k === 0 ? -1 : 1;
      f.rotation.y = side * (0.05 + 0.06 * Math.sin(this.t * 0.9 + k) + 0.55 * rear * (0.9 + 0.1 * Math.sin(this.t * 9 + k)));
      f.rotation.x = -0.25 * rear;
    });
  }

  writeBody() {
    const { tergites, sternites, core } = this.m;
    // eight back plates, each over its pair of segments, overlapping the next a little
    for (let k = 0; k < PLATES; k++) {
      _m.makeTranslation(0, BODY.tergiteY, 0.01).multiply(_s.makeScale(plateWidth(k), BODY.tergiteHalfThick, plateHalfLength(k)));
      tergites.setMatrixAt(k, _m2.multiplyMatrices(this.plateMats[k], _m));
    }
    for (let i = 0; i < SEGMENTS; i++) {
      _m.makeTranslation(0, BODY.sterniteY, 0).multiply(_s.makeScale(segWidth(i) * 0.7, BODY.sterniteHalfThick, 0.12));
      sternites.setMatrixAt(i, _m2.multiplyMatrices(this.segMats[i], _m));
    }
    tergites.instanceMatrix.needsUpdate = true;
    sternites.instanceMatrix.needsUpdate = true;

    const pos = core.geometry.attributes.position, uv = core.geometry.attributes.uv;
    const s0 = -0.1, s1 = TAIL_S + 0.02;
    for (let r = 0; r < CORE_RINGS; r++) {
      const s = lerp(s0, s1, r / (CORE_RINGS - 1));
      // one texture tile per segment, centred on it; the membrane is drawn in a little at each joint
      const along = (s - segS(0)) / (segS(1) - segS(0));
      const pinch = 1 - 0.07 * Math.pow(Math.cos(Math.PI * along), 2) * smoothstep(segS(0) - 0.2, segS(0), s);
      const pose = this.trail.pose(s, _pose);
      poseMatrix(pose, _m3, _q);
      _right.set(1, 0, 0).applyQuaternion(_q);
      _up.set(0, 1, 0).applyQuaternion(_q);
      _c.set(pose.x, pose.y, pose.z);
      const fi = (s - segS(0)) / (segS(1) - segS(0));
      let hw = 0.82 * segWidth(clamp(fi, 0, SEGMENTS - 1));
      hw *= lerp(0.7, 1, smoothstep(s0, segS(0), s)) * lerp(1, 0.45, smoothstep(segS(SEGMENTS - 1), s1, s));
      const hh = BODY.coreHalfHeight * lerp(0.8, 1, smoothstep(s0, segS(0), s)) * lerp(1, 0.55, smoothstep(segS(SEGMENTS - 1), s1, s));
      for (let k = 0; k < CORE_RADIAL; k++) {
        const a = (k / CORE_RADIAL) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const cx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.7) * hw * pinch, cy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.8) * hh * pinch;
        _v.copy(_c).addScaledVector(_right, cx).addScaledVector(_up, cy);
        pos.setXYZ(r * CORE_RADIAL + k, _v.x, _v.y, _v.z);
        uv.setXY(r * CORE_RADIAL + k, k / CORE_RADIAL, along);
      }
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    core.geometry.computeVertexNormals();
  }

  writeLegs() {
    const { coxa, femur, tibia, tarsus, joints } = this.m;
    let idx = 0;
    for (const leg of this.legs) {
      const i = leg.i, ls = legScale(i), w = segWidth(i), M = this.segMats[i];
      _a.set(leg.side * w * 0.42, BODY.coxaY, 0).applyMatrix4(M);
      leg.hip.set(leg.side * w * 0.9, BODY.hipY, 0).applyMatrix4(M);
      const foot = leg.foot;
      _out.set(foot.x - leg.hip.x, 0, foot.z - leg.hip.z).normalize();
      _tipEnd.copy(foot).addScaledVector(UP, 0.02).addScaledVector(_out, 0.006);
      // the tarsus slopes down and outward to the claw, so the ankle sits inboard of the foot
      _dirT.copy(_out).multiplyScalar(-TARSUS_SLOPE).add(UP).normalize();
      _ankle.copy(_tipEnd).addScaledVector(_dirT, LEG.tarsus * ls);
      const a = LEG.femur * ls, b = LEG.tibia * ls;
      _d.subVectors(_ankle, leg.hip);
      const dist = _d.length();
      if (dist / (a + b) > this.stats.maxStretch) {
        this.stats.maxStretch = dist / (a + b);
        this.stats.worst = { t: +this.t.toFixed(2), i, side: leg.side, planted: leg.planted, p: +fract(leg.p).toFixed(3),
          v: +this.steer.v.toFixed(2), hug: +this.steer.hugging.toFixed(2), state: this.steer.state,
          footToHip: +Math.hypot(foot.x - leg.hip.x, foot.z - leg.hip.z).toFixed(3),
          bend: +(this.trail.pose(segS(i) - 0.3, newPose()).yaw - this.trail.pose(segS(i) + 0.3, newPose()).yaw).toFixed(3),
          footToSpine: +Math.hypot(foot.x - this.segPoses[i].x, foot.z - this.segPoses[i].z).toFixed(3),
          lift: +Math.hypot(leg.lift.x - leg.hip.x, leg.lift.z - leg.hip.z).toFixed(3),
          swing: [+leg.swingStart.toFixed(3), +leg.swingEnd.toFixed(3), +leg.p.toFixed(3)] };
      }
      this.stats.legFrames++;
      if (dist > a + b) this.stats.stretchOver++;
      const dc = clamp(dist, Math.abs(a - b) + 1e-3, a + b - 1e-3);
      _d.divideScalar(dist);
      const cosA = (a * a + dc * dc - b * b) / (2 * a * dc);
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      // knees high over the body, a spider's stance; where that would still put the femur or tibia
      // into a stone or boulder the leg is reaching over, the knee is lifted higher yet
      for (const upward of KNEE_UP) {
        _pole.copy(UP).multiplyScalar(upward).add(_out);
        _pole.addScaledVector(_d, -_pole.dot(_d)).normalize();
        leg.knee.copy(leg.hip).addScaledVector(_d, a * cosA).addScaledVector(_pole, a * sinA);
        if (!this.legInside(leg.hip, leg.knee, _ankle)) break;
      }
      if (dist > a + b) _ankle.copy(leg.hip).addScaledVector(_d, a + b);
      leg.ankle.copy(_ankle);
      setBone(coxa, idx, _a, leg.hip, 0.02 * ls);
      setBone(femur, idx, leg.hip, leg.knee, 0.0115 * ls);
      setBone(tibia, idx, leg.knee, _ankle, 0.0095 * ls);
      // the long, whip-like tarsus: bowed out from the ankle down to its foothold, then lying on
      // along the ground beyond it with the tip curling up
      const tip = LEG.tip * ls;
      _tp[0].copy(_ankle);
      _tp[1].lerpVectors(_ankle, _tipEnd, 0.5).addScaledVector(_out, 0.05 * ls);
      _tp[2].copy(_tipEnd);
      _tp[3].copy(foot).addScaledVector(_out, tip * 0.55);
      _tp[4].copy(foot).addScaledVector(_out, tip).addScaledVector(UP, 0.03 * ls);
      for (const k of [3, 4]) _tp[k].y = Math.max(_tp[k].y, this.ground.surface(_tp[k].x, _tp[k].z) + 0.008 + (k - 3) * 0.02);
      for (let k = 0; k < TARSUS_BONES; k++) {
        setBone(tarsus, idx * TARSUS_BONES + k, _tp[k], _tp[k + 1], (0.0075 - 0.0012 * k) * ls);
      }
      setPoint(joints, idx * 2, leg.knee, 0.0125 * ls);
      setPoint(joints, idx * 2 + 1, _ankle, 0.0095 * ls);
      idx++;
    }
    for (const m of [coxa, femur, tibia, tarsus, joints]) m.instanceMatrix.needsUpdate = true;
  }

  measure() {
    const s = this.stats;
    s.frames++;
    const tr = this.trail;
    if (!Number.isFinite(tr.head.x) || !Number.isFinite(tr.head.z) || !Number.isFinite(tr.heading)) s.nonFinite++;
    for (const leg of this.legs) {
      if (!Number.isFinite(leg.foot.x + leg.foot.y + leg.foot.z + leg.knee.x)) s.nonFinite++;
      // a knee lying over a neighbouring segment's back plate means the leg crossed the body
      for (const j of [leg.i - 1, leg.i + 1]) {
        if (j < 0 || j >= SEGMENTS) continue;
        const p = this.segPoses[j], dx = leg.knee.x - p.x, dz = leg.knee.z - p.z;
        const lx = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw), lz = dx * Math.sin(p.yaw) + dz * Math.cos(p.yaw);
        if (Math.abs(lx) < segWidth(j) * 0.95 && Math.abs(lz) < 0.2) s.kneeOverPlate++;
      }
      const g = this.ground;
      if (leg.aerial) s.aerialFrames++;
      else s.minFootGround = Math.min(s.minFootGround, leg.foot.y - g.surface(leg.foot.x, leg.foot.z));
      for (const r of this.rocks) {
        s.minFootRock = Math.min(s.minFootRock, Math.hypot(leg.foot.x - r.x, leg.foot.z - r.z) - r.r);
        if (leg.knee.y < rockTopAt(r, leg.knee.x, leg.knee.z)) s.kneeInRock++;
      }
      // femur and tibia sampled along their length: none of it may be inside soil or stone
      let inside = false;
      for (const f of [0.35, 0.7, 1]) {
        _v.lerpVectors(leg.hip, leg.knee, f);
        if (_v.y < g.surface(_v.x, _v.z) - 0.005) inside = true;
        _v.lerpVectors(leg.knee, leg.ankle, f);
        if (_v.y < g.surface(_v.x, _v.z) - 0.005) inside = true;
      }
      if (inside) s.legInSurface++;
    }
    for (const p of this.segPoses) for (const r of this.rocks) {
      s.minBodyRock = Math.min(s.minBodyRock, Math.hypot(p.x - r.x, p.z - r.z) - r.r - 0.28);
    }
    // the belly (sternites) and the sides of the plates must stay above soil and stone
    let depth = 0;
    for (let i = 0; i < SEGMENTS; i++) {
      const w = segWidth(i);
      const belly = BODY.sterniteY - BODY.sterniteHalfThick * 0.6;
      for (const [lx, ly, lz] of [[0, belly, 0], [0, belly, 0.15], [0, belly, -0.15], [0.65 * w, belly + 0.015, 0], [-0.65 * w, belly + 0.015, 0]]) {
        _v.set(lx, ly, lz).applyMatrix4(this.segMats[i]);
        depth = Math.max(depth, this.ground.surface(_v.x, _v.z) - _v.y);
      }
    }
    s.maxBellyDepth = Math.max(s.maxBellyDepth, depth);
    if (depth > 0.01) s.bellyClip++;
    const stone = this.ground.stoneAt(tr.head.x, tr.head.z);
    if (stone) {
      s.headOnStone++;
      if (stone !== this.lastStone) s.stonesClimbed++;
    }
    this.lastStone = stone;
    for (let i = 6; i < SEGMENTS; i++) {
      s.minSelf = Math.min(s.minSelf, Math.hypot(this.segPoses[i].x - tr.head.x, this.segPoses[i].z - tr.head.z));
    }
  }

  // What of the animal presses grass aside, as (x, bottom y, z, reach) into `out`; returns how many.
  // The body pushes a swath as wide as its legs are close to it, each foot flattens a little round
  // its foothold, and the antennae tips brush what they touch.
  pressers(out) {
    let n = 0;
    for (let i = 0; i < SEGMENTS && n < out.length; i++) {
      const p = this.segPoses[i];
      out[n++].set(p.x, p.y - BODY.coreHalfHeight - 0.02, p.z, segWidth(i) + 0.22);
    }
    for (const leg of this.legs) {
      if (n >= out.length) break;
      out[n++].set(leg.foot.x, leg.foot.y, leg.foot.z, 0.1 + 0.05 * legScale(leg.i));
    }
    for (const tip of this.antennaTips) if (n < out.length) out[n++].set(tip.x, tip.y - 0.02, tip.z, 0.12);
    return n;
  }

  centre(out) {
    const p = this.segPoses[Math.floor(SEGMENTS / 2)];   // the middle, so the whole body stays in view
    return out.set(p.x, p.y - BODY_H, p.z);
  }
}

const _pose = newPose();
const _target = new THREE.Vector3(), _land = new THREE.Vector3(), _hip = new THREE.Vector3();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _s = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _right = new THREE.Vector3(), _up = new THREE.Vector3(), _c = new THREE.Vector3(), _v = new THREE.Vector3();
const _a = new THREE.Vector3(), _out = new THREE.Vector3(), _tipEnd = new THREE.Vector3(), _dirT = new THREE.Vector3();
const _ankle = new THREE.Vector3(), _d = new THREE.Vector3(), _pole = new THREE.Vector3(), _lv = new THREE.Vector3();
const _tp = Array.from({ length: TARSUS_BONES + 1 }, () => new THREE.Vector3());
