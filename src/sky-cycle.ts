/**
 * Continuous dusk-to-night cycle: warm golden-violet dusk stands in as the brightest phase (never
 * bright midday), cycling smoothly into a starlit moonlit night and back to dusk over CYCLE_SECONDS.
 */
import * as THREE from "three";
import { lerp } from "./util.js";

/** Full dusk -> starlit night -> dusk cycle duration in simulated wall seconds (3 minutes). */
export const CYCLE_SECONDS = 180;

/** Subtle bloom at dusk so cream accents catch a soft rim, deepening into vivid glow at starlit night. */
export const DUSK_BLOOM = 0.22;
export const NIGHT_BLOOM = 0.44;

/** Dusk sky, sun and lighting palette (the brightest phase of the cycle, t = 0). */
export const DUSK_SKY = {
  zenith: 0x243e7c,
  horizon: 0xd48a6a,
  ground: 0x36241d,
  sun: 0xffd8a8,
  sunDirection: new THREE.Vector3(4.5, 3.2, 3.5).normalize(),
  keyLight: 0xffe2be,
  keyIntensity: 2.55,
  hemiSky: 0x9cb4de,
  hemiGround: 0x423026,
  hemiIntensity: 0.58,
} as const;

/** Starlit moonlit night palette (peak night phase, t = CYCLE_SECONDS / 2). */
export const NIGHT_SKY = {
  zenith: 0x050918,
  horizon: 0x162444,
  ground: 0x0b101d,
  moon: 0xc8deff,
  moonDirection: new THREE.Vector3(-3.8, 6.2, -3.2).normalize(),
  keyLight: 0xb0caf5,
  keyIntensity: 1.2,
  hemiSky: 0x344d82,
  hemiGround: 0x121826,
  hemiIntensity: 0.44,
} as const;

const DUSK_ZENITH = new THREE.Color(DUSK_SKY.zenith);
const NIGHT_ZENITH = new THREE.Color(NIGHT_SKY.zenith);
const DUSK_HORIZON = new THREE.Color(DUSK_SKY.horizon);
const NIGHT_HORIZON = new THREE.Color(NIGHT_SKY.horizon);
const DUSK_GROUND = new THREE.Color(DUSK_SKY.ground);
const NIGHT_GROUND = new THREE.Color(NIGHT_SKY.ground);
const DUSK_KEY = new THREE.Color(DUSK_SKY.keyLight);
const NIGHT_KEY = new THREE.Color(NIGHT_SKY.keyLight);
const DUSK_HEMI_SKY = new THREE.Color(DUSK_SKY.hemiSky);
const NIGHT_HEMI_SKY = new THREE.Color(NIGHT_SKY.hemiSky);
const DUSK_HEMI_GROUND = new THREE.Color(DUSK_SKY.hemiGround);
const NIGHT_HEMI_GROUND = new THREE.Color(NIGHT_SKY.hemiGround);
const DUSK_KEY_OFFSET = new THREE.Vector3(4.5, 7, 3.5);
const NIGHT_KEY_OFFSET = new THREE.Vector3(-4.2, 7.6, -3.6);

/** Live interpolated dusk/night atmosphere state written in place each frame. */
export interface SkyState {
  /** 0 at golden/violet dusk, 1 at peak starlit night. */
  night: number;
  readonly zenith: THREE.Color;
  readonly horizon: THREE.Color;
  readonly ground: THREE.Color;
  readonly keyColor: THREE.Color;
  keyIntensity: number;
  readonly keyOffset: THREE.Vector3;
  readonly hemiSky: THREE.Color;
  readonly hemiGround: THREE.Color;
  hemiIntensity: number;
  bloomStrength: number;
}

/** Allocate a reusable SkyState initialized to dusk (t = 0). */
export function newSkyState(): SkyState {
  return sampleSky(0, {
    night: 0,
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    ground: new THREE.Color(),
    keyColor: new THREE.Color(),
    keyIntensity: DUSK_SKY.keyIntensity,
    keyOffset: new THREE.Vector3(),
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: DUSK_SKY.hemiIntensity,
    bloomStrength: DUSK_BLOOM,
  });
}

/**
 * Smooth periodic night fraction in [0, 1]: 0 at dusk (t = 0, CYCLE_SECONDS, ...), 1 at peak
 * starlit night (t = CYCLE_SECONDS / 2).
 */
export function nightFactor(t: number): number {
  return 0.5 - 0.5 * Math.cos((t / CYCLE_SECONDS) * Math.PI * 2);
}

/**
 * Sample the dusk-to-night cycle at wall time `t` seconds into `out` without allocating.
 *
 * Args:
 *   t (number): simulated wall seconds.
 *   out (SkyState): target buffer mutated in place.
 *
 * Returns:
 *   SkyState: `out`.
 */
export function sampleSky(t: number, out: SkyState): SkyState {
  const n = nightFactor(t);
  out.night = n;
  out.zenith.copy(DUSK_ZENITH).lerp(NIGHT_ZENITH, n);
  out.horizon.copy(DUSK_HORIZON).lerp(NIGHT_HORIZON, n);
  out.ground.copy(DUSK_GROUND).lerp(NIGHT_GROUND, n);
  out.keyColor.copy(DUSK_KEY).lerp(NIGHT_KEY, n);
  out.keyIntensity = lerp(DUSK_SKY.keyIntensity, NIGHT_SKY.keyIntensity, n);
  out.keyOffset.copy(DUSK_KEY_OFFSET).lerp(NIGHT_KEY_OFFSET, n);
  out.hemiSky.copy(DUSK_HEMI_SKY).lerp(NIGHT_HEMI_SKY, n);
  out.hemiGround.copy(DUSK_HEMI_GROUND).lerp(NIGHT_HEMI_GROUND, n);
  out.hemiIntensity = lerp(DUSK_SKY.hemiIntensity, NIGHT_SKY.hemiIntensity, n);
  out.bloomStrength = lerp(DUSK_BLOOM, NIGHT_BLOOM, n);
  return out;
}
