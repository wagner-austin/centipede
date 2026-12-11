/**
 * Permanent starlit moonlit night atmosphere: crisp moonlight and cool blue hemisphere fill keep
 * terrain, bark, and boulders legible while selective HDR bloom lets bioluminescent highlights pop.
 */
import * as THREE from "three";

/** Selective HDR bloom intensity for bioluminescent night highlights. */
export const NIGHT_BLOOM = 0.44;

/** Permanent starlit moonlit night palette. */
export const NIGHT_SKY = {
  zenith: 0x050918,
  horizon: 0x162444,
  ground: 0x0b101d,
  moon: 0xc8deff,
  moonDirection: new THREE.Vector3(-3.8, 6.2, -3.2).normalize(),
  keyLight: 0xb0caf5,
  keyIntensity: 1.35,
  hemiSky: 0x38548c,
  hemiGround: 0x141b2b,
  hemiIntensity: 0.5,
} as const;

const NIGHT_ZENITH = new THREE.Color(NIGHT_SKY.zenith);
const NIGHT_HORIZON = new THREE.Color(NIGHT_SKY.horizon);
const NIGHT_GROUND = new THREE.Color(NIGHT_SKY.ground);
const NIGHT_KEY = new THREE.Color(NIGHT_SKY.keyLight);
const NIGHT_HEMI_SKY = new THREE.Color(NIGHT_SKY.hemiSky);
const NIGHT_HEMI_GROUND = new THREE.Color(NIGHT_SKY.hemiGround);
const NIGHT_KEY_OFFSET = new THREE.Vector3(-4.2, 7.6, -3.6);

/** Live night atmosphere state written in place each frame. */
export interface SkyState {
  /** Always 1 (permanent starlit night). */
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

/** Allocate a reusable SkyState initialized to permanent starlit night. */
export function newSkyState(): SkyState {
  return sampleSky(0, {
    night: 1,
    zenith: new THREE.Color(),
    horizon: new THREE.Color(),
    ground: new THREE.Color(),
    keyColor: new THREE.Color(),
    keyIntensity: NIGHT_SKY.keyIntensity,
    keyOffset: new THREE.Vector3(),
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiIntensity: NIGHT_SKY.hemiIntensity,
    bloomStrength: NIGHT_BLOOM,
  });
}

/** Permanent night fraction: always 1 regardless of wall time. */
export function nightFactor(_t = 0): number {
  return 1;
}

/** Write the permanent starlit moonlit night state into `out` without allocating. */
export function sampleSky(_t: number, out: SkyState): SkyState {
  out.night = 1;
  out.zenith.copy(NIGHT_ZENITH);
  out.horizon.copy(NIGHT_HORIZON);
  out.ground.copy(NIGHT_GROUND);
  out.keyColor.copy(NIGHT_KEY);
  out.keyIntensity = NIGHT_SKY.keyIntensity;
  out.keyOffset.copy(NIGHT_KEY_OFFSET);
  out.hemiSky.copy(NIGHT_HEMI_SKY);
  out.hemiGround.copy(NIGHT_HEMI_GROUND);
  out.hemiIntensity = NIGHT_SKY.hemiIntensity;
  out.bloomStrength = NIGHT_BLOOM;
  return out;
}
