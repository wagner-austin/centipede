/**
 * Reading the feelers back from the instance matrices a frame delivered, and measuring how they move
 * relative to the head (or the tail, for the ultimate legs): their dominant angular frequency, peak
 * angular speed and angular amplitude. Every quantity is an angle of an article's direction in the
 * frame it is socketed in, never the travel of its end, which grows with distance from the socket.
 */
import * as THREE from "three";
import { held } from "../../src/util.js";

/** An article as drawn: where it starts, where it ends, and its unit direction. */
export interface Drawn { readonly start: THREE.Vector3; readonly end: THREE.Vector3; readonly dir: THREE.Vector3 }

/**
 * Article idx of mesh as its instance matrix draws it: setBone puts the article's base at the matrix's
 * translation and stretches its unit +y to the article, so the matrix's y column is the article itself.
 */
export function drawn(mesh: THREE.InstancedMesh, idx: number): Drawn {
  const e = mesh.instanceMatrix.array, o = 16 * idx;
  const start = new THREE.Vector3(held(e[o + 12], o + 12, e.length), held(e[o + 13], o + 13, e.length), held(e[o + 14], o + 14, e.length));
  const along = new THREE.Vector3(held(e[o + 4], o + 4, e.length), held(e[o + 5], o + 5, e.length), held(e[o + 6], o + 6, e.length));
  return { start, end: start.clone().add(along), dir: along.normalize() };
}

/**
 * The direction from the base of article `from` to the end of article `to` of mesh: one article's own
 * direction when they are the same, or the chord of a run of them, as a stretch of a feeler is seen
 * pointing whatever small kinks its short articles take where they rest on the ground.
 */
export function chord(mesh: THREE.InstancedMesh, from: number, to: number): THREE.Vector3 {
  return drawn(mesh, to).end.sub(drawn(mesh, from).start).normalize();
}

/** An article's direction in a frame: yaw about its up (0 straight along +z, or -z when back), pitch above level. */
export interface Angles { readonly yaw: number; readonly pitch: number; readonly local: THREE.Vector3 }

/**
 * A world direction in the frame q turns into the world.
 *
 * Args:
 *   dir (THREE.Vector3): the direction in the world.
 *   q (THREE.Quaternion): the frame's attitude.
 *   back (number): 1 for a frame looking along +z (the head's), -1 along -z (the tail's, for an ultimate leg).
 */
export function inFrame(dir: THREE.Vector3, q: THREE.Quaternion, back: number): Angles {
  const local = dir.clone().applyQuaternion(q.clone().invert());
  return { yaw: Math.atan2(local.x, back * local.z), pitch: Math.asin(Math.max(-1, Math.min(1, local.y))), local };
}

/** How one article moved over a run sampled every dt. */
export interface Motion {
  /** The frequency (rad/s) carrying the most power of its yaw and pitch together, the mean taken out. */
  readonly dominant: number;
  /** The largest angle (rad/s) its direction turned through between two samples, per second. */
  readonly peakSpeed: number;
  /** The root of the summed variances of its yaw and pitch (rad). */
  readonly amplitude: number;
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
const variance = (xs: readonly number[]): number => { const m = mean(xs); return mean(xs.map(x => (x - m) * (x - m))); };

/**
 * The power spectrum's peak over the bins from the lowest whole cycle of the run to the Nyquist rate,
 * by a direct Fourier sum.
 */
function dominant(series: readonly (readonly number[])[], dt: number): number {
  const n = held(series[0], 0, series.length).length, span = n * dt;
  let best = 0, bestPower = -1;
  for (let j = 1; j < n / 2; j++) {
    const w = (2 * Math.PI * j) / span;
    let power = 0;
    for (const xs of series) {
      const m = mean(xs);
      let re = 0, im = 0;
      xs.forEach((x, k) => { re += (x - m) * Math.cos(w * k * dt); im += (x - m) * Math.sin(w * k * dt); });
      power += re * re + im * im;
    }
    if (power > bestPower) { bestPower = power; best = w; }
  }
  return best;
}

/**
 * How an article's direction in its frame moved, from samples taken every dt.
 *
 * Args:
 *   samples (readonly Angles[]): the article in its frame, one a sample.
 *   dt (number): seconds between samples.
 *
 * Returns:
 *   Motion: its dominant frequency, peak angular speed and amplitude.
 */
export function motion(samples: readonly Angles[], dt: number): Motion {
  const yaw = samples.map(s => s.yaw), pitch = samples.map(s => s.pitch);
  let peak = 0;
  for (let k = 1; k < samples.length; k++) peak = Math.max(peak, held(samples[k], k, samples.length).local.angleTo(held(samples[k - 1], k - 1, samples.length).local) / dt);
  return { dominant: dominant([yaw, pitch], dt), peakSpeed: peak, amplitude: Math.sqrt(variance(yaw) + variance(pitch)) };
}
