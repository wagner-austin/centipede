/** Euler poses used by the feeler baselines, expressed in the trail's surface frame. */
import * as THREE from "three";
import { newPose, type Pose } from "../src/trail.js";

/** Position with the pre-climbing yaw, pitch and roll convention (YXZ). */
export function eulerPose(x: number, y: number, z: number, yaw: number, pitch: number, roll: number): Pose {
  const p = newPose(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
  p.x = x; p.y = y; p.z = z;
  p.fwd.applyQuaternion(q); p.up.applyQuaternion(q); p.right.applyQuaternion(q);
  return p;
}

/** Heading on the ground's plan, as the earlier flat-world model stored it. */
export const heading = (p: Pose): number => Math.atan2(p.fwd.x, p.fwd.z);
