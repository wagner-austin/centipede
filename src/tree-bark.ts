/**
 * The trees' bark: each scanned trunk's own photographed textures (scripts/trees-import.ts writes
 * them under public/trees/), its colour, its normal map and its ARM map (ambient occlusion in red,
 * roughness in green, metalness in blue, as Poly Haven packs them), drawn by the bark's shader
 * (bark-shader.ts), which lays close-up bark over them, fades their foot into the soil and hazes
 * them by their own density. Every bark material draws front faces only (three.js's back-face
 * culling). The textures load while the game runs; the trunk they dress, and everything that touches
 * it, exists from the first frame.
 */
import * as THREE from "three";
import { barkShader, type BarkMaps } from "./bark-shader.js";

/** The close-up bark every scan shares, its maps trees/<DETAIL_ID>_diff.jpg and _nor.jpg. */
export const DETAIL_ID = "bark_brown_02";

/**
 * A texture from the page's static files.
 *
 * Args:
 *   loader (THREE.TextureLoader): loads it.
 *   url (string): where.
 *   colour (boolean): a colour map (sRGB), or data (normals, ARM).
 *   anisotropy (number): texture filtering at grazing angles, as the renderer allows.
 *   repeat (boolean): tiles (the close-up bark), or a scan's own atlas.
 */
function load(
  loader: THREE.TextureLoader, url: string, colour: boolean, anisotropy: number, repeat: boolean, ready: THREE.Texture[],
): THREE.Texture {
  const t = loader.load(url, loaded => { ready.push(loaded); });
  // glTF texture coordinates run from the image's top, so a scan's maps are not flipped
  t.flipY = false;
  t.anisotropy = anisotropy;
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * A scan's bark material from its textures.
 *
 * Args:
 *   loader (THREE.TextureLoader): loads each map.
 *   base (string): where the page's static files are served from (Vite's BASE_URL).
 *   id (string): the scan's name; its maps are trees/<id>_diff.jpg, _nor.jpg and _arm.jpg.
 *   anisotropy (number): texture filtering at grazing angles, as the renderer allows.
 *   maps (BarkMaps): the close-up bark and the soil, shared by every scan.
 *
 * Returns:
 *   THREE.MeshStandardMaterial: the bark.
 */
export function scanBark(
  loader: THREE.TextureLoader,
  base: string,
  id: string,
  anisotropy: number,
  maps: BarkMaps,
  ready: THREE.Texture[],
): THREE.MeshStandardMaterial {
  const map = (name: string, colour: boolean): THREE.Texture => load(loader, `${base}trees/${id}_${name}.jpg`, colour, anisotropy, false, ready);
  const arm = map("arm", false);
  const bark = new THREE.MeshStandardMaterial({ map: map("diff", true), normalMap: map("nor", false), aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    roughness: 1, metalness: 1, side: THREE.FrontSide });
  bark.onBeforeCompile = (shader): void => { barkShader(shader, maps); };
  return bark;
}

/** Every scan's bark, and when its textures are in: until then a bark map draws black. */
export interface BarkSet {
  readonly materials: ReadonlyMap<string, THREE.MeshStandardMaterial>;
  /** Decoded textures queued for 1-per-frame GPU pre-upload in world.place() (d766aab8). */
  readonly readyTextures: THREE.Texture[];
  /**
   * Settles once every bark texture has loaded or failed: null when all are in, else BARK_TEXTURE_FAILED
   * naming every file that did not, in sorted order. It never rejects, so a failed file is the fault its
   * reader names (Game.fault), not an error no one receives.
   */
  readonly loaded: Promise<string | null>;
}

/**
 * Every scan's bark, its textures loading through its own manager.
 *
 * Args:
 *   ids (readonly string[]): the scans.
 *   base (string): Vite's BASE_URL.
 *   anisotropy (number): as the renderer allows.
 *   soil (THREE.Texture): the ground's soil texture (world.ts), which each trunk's foot fades into.
 *
 * Returns:
 *   BarkSet: each scan's material by its name, and when their textures are in.
 */
export function barkSet(
  ids: readonly string[],
  base: string,
  anisotropy: number,
  soil: THREE.Texture,
): BarkSet {
  const failed: string[] = [], manager = new THREE.LoadingManager(undefined, undefined, url => { failed.push(url); });
  // a failed file ends its item too, so the manager's onLoad follows every onError, once all are done; it
  // is set before any file is asked for, the promise's executor running at once
  const loaded = new Promise<string | null>(resolve => {
    manager.onLoad = (): void => { resolve(failed.length === 0 ? null : `BARK_TEXTURE_FAILED: ${failed.sort().join(", ")}`); };
  });
  const loader = new THREE.TextureLoader(manager);
  const readyTextures: THREE.Texture[] = [];
  const detail = (name: string, colour: boolean): THREE.Texture => load(loader, `${base}trees/${DETAIL_ID}_${name}.jpg`, colour, anisotropy, true, readyTextures);
  const maps: BarkMaps = { detail: detail("diff", true), detailNormal: detail("nor", false), soil };
  return { materials: new Map(ids.map(id => [id, scanBark(loader, base, id, anisotropy, maps, readyTextures)])), readyTextures, loaded };
}
