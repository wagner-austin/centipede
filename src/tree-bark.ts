/** GPU-compressed bark, uploaded before it can be bound by a visible material. */
import * as THREE from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import transcoder from "three/examples/jsm/libs/basis/basis_transcoder.js?url";
import wasm from "three/examples/jsm/libs/basis/basis_transcoder.wasm?url";
import { barkShader } from "./bark-shader.js";
import { isPhoneViewport } from "./render-budget.js";

export const DETAIL_ID = "bark_brown_02";

export interface BarkSet {
  readonly materials: ReadonlyMap<string, THREE.MeshStandardMaterial>;
  /** All downloads/transcodes settled; uploadOne activates their materials over subsequent frames. */
  readonly loaded: Promise<string | null>;
  /** Upload at most one map; a material sees its maps only after all are resident. */
  uploadOne(): void;
  dispose(): void;
}

/** Choose the smaller atlas on narrow viewports, independently of device pixel ratio. */
export function barkTextureSize(width: number, height: number): 1024 | 2048 {
  return isPhoneViewport(width, height) ? 1024 : 2048;
}

export interface BarkTextureSource {
  loadAsync(url: string): Promise<THREE.Texture>;
  dispose(): void;
}

function barkLoader(renderer: THREE.WebGLRenderer): KTX2Loader {
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => url === "basis_transcoder.js" ? transcoder : url === "basis_transcoder.wasm" ? wasm : url);
  return new KTX2Loader(manager).setWorkerLimit(2).detectSupport(renderer);
}

export function barkSet(ids: readonly string[], base: string, renderer: THREE.WebGLRenderer, soil: THREE.Texture,
  loader: BarkTextureSource = barkLoader(renderer)): BarkSet {
  const size = renderer.getSize(new THREE.Vector2());
  const root = `${base}trees/${barkTextureSize(size.x, size.y)}/`;
  const materials = new Map(ids.map(id => [id, new THREE.MeshStandardMaterial({ color: 0x776858, roughness: 1, side: THREE.FrontSide })]));
  const ready: THREE.Texture[] = [], resident = new Map<string, THREE.Texture>(), textures: THREE.Texture[] = [];
  const failed: string[] = [];
  let disposed = false;
  const requests = [
    ...["diff", "nor"].map(kind => ({ id: DETAIL_ID, kind, repeat: true })),
    ...ids.flatMap(id => ["arm", "diff", "nor"].map(kind => ({ id, kind, repeat: false }))),
  ];
  const loaded = Promise.all(requests.map(async ({ id, kind, repeat }) => {
    const name = `${id}_${kind}`, url = `${root}${name}.ktx2`;
    await loader.loadAsync(url).then(texture => {
      texture.name = name;
      texture.flipY = false;
      texture.colorSpace = kind === "diff" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      if (disposed) texture.dispose();
      else { textures.push(texture); ready.push(texture); }
    }, () => { failed.push(url); });
  })).then(() => {
    loader.dispose();
    return failed.length === 0 ? null : `BARK_TEXTURE_FAILED: ${failed.sort().join(", ")}`;
  });
  return {
    materials, loaded,
    uploadOne(): void {
      const texture = ready.shift();
      if (texture === undefined) return;
      renderer.initTexture(texture);
      resident.set(texture.name, texture);
      const detail = resident.get(`${DETAIL_ID}_diff`), detailNormal = resident.get(`${DETAIL_ID}_nor`);
      if (detail === undefined || detailNormal === undefined) return;
      for (const [id, material] of materials) {
        const map = resident.get(`${id}_diff`), normal = resident.get(`${id}_nor`), arm = resident.get(`${id}_arm`);
        if (material.map !== null || map === undefined || normal === undefined || arm === undefined) continue;
        material.color.set(0xffffff);
        material.map = map;
        material.normalMap = normal;
        material.aoMap = material.roughnessMap = material.metalnessMap = arm;
        material.metalness = 1;
        material.onBeforeCompile = (shader): void => { barkShader(shader, { detail, detailNormal, soil }); };
        material.needsUpdate = true;
      }
    },
    dispose(): void {
      disposed = true;
      ready.length = 0;
      resident.clear();
      for (const texture of textures.splice(0)) texture.dispose();
      for (const material of materials.values()) material.dispose();
    },
  };
}
