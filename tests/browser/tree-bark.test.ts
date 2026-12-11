import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { barkSet, barkTextureSize } from "../../src/tree-bark.js";

const IDS = ["island_tree_01", "quiver_tree_01", "island_tree_03", "island_tree_02"];
const reading = (t: THREE.Texture | null): readonly (string | boolean | number)[] =>
  t === null ? [] : [t.colorSpace, t.flipY, t.wrapS, t.wrapT, t.anisotropy];

describe("compressed bark", () => {
  test("selects a viewport tier without charging phones for device pixel ratio", () => {
    expect([barkTextureSize(412, 860), barkTextureSize(860, 412), barkTextureSize(768, 1024), barkTextureSize(1200, 900)])
      .toStrictEqual([1024, 1024, 1024, 2048]);
  });

  test("transcodes real maps, uploads one per step, and drawing cannot upload queued maps", async () => {
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(412, 860);
    const soil = new THREE.DataTexture(Uint8Array.of(128, 128, 128, 255), 1, 1);
    soil.needsUpdate = true;
    renderer.initTexture(soil);
    const set = barkSet(IDS, import.meta.env.BASE_URL, renderer, soil);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    camera.position.z = 4;
    for (const material of set.materials.values()) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    set.uploadOne();
    expect([...set.materials.values()].map(m => m.map)).toStrictEqual(IDS.map(() => null));
    expect(await set.loaded).toBe(null);
    expect([...set.materials.keys()]).toStrictEqual(IDS);
    const count = IDS.length * 3 + 2;
    for (let i = 0; i < count; i++) {
      const before = renderer.info.memory.textures;
      set.uploadOne();
      expect(renderer.info.memory.textures).toBe(before + 1);
      renderer.render(scene, camera);
      expect(renderer.info.memory.textures).toBe(before + 1);
    }
    set.uploadOne();
    const clamp = THREE.ClampToEdgeWrapping, anisotropy = renderer.capabilities.getMaxAnisotropy();
    for (const material of set.materials.values()) {
      expect([reading(material.map), reading(material.normalMap), reading(material.aoMap)]).toStrictEqual([
        [THREE.SRGBColorSpace, false, clamp, clamp, anisotropy], [THREE.NoColorSpace, false, clamp, clamp, anisotropy], [THREE.NoColorSpace, false, clamp, clamp, anisotropy],
      ]);
      expect([material.roughnessMap, material.metalnessMap, material.side]).toStrictEqual([material.aoMap, material.aoMap, THREE.FrontSide]);
      for (const map of [material.map, material.normalMap, material.aoMap]) {
        if (!(map instanceof THREE.CompressedTexture)) throw new Error("expected compressed texture");
        expect([map.image.width, map.image.height, map.mipmaps.length, map.generateMipmaps]).toStrictEqual([1024, 1024, 11, false]);
        expect(map.format).not.toBe(THREE.RGBAFormat);
      }
      const kept: unknown = renderer.properties.get(material);
      const uniforms: unknown = typeof kept === "object" && kept !== null && "uniforms" in kept ? kept.uniforms : null;
      const value = (name: string): unknown => {
        const u: unknown = typeof uniforms === "object" && uniforms !== null ? Reflect.get(uniforms, name) : null;
        return typeof u === "object" && u !== null && "value" in u ? u.value : null;
      };
      const detail = value("barkDetail"), normal = value("barkDetailNormal");
      if (!(detail instanceof THREE.Texture) || !(normal instanceof THREE.Texture)) throw new Error("missing detail maps");
      expect([detail.name, normal.name, value("barkSoil")]).toStrictEqual(["bark_brown_02_diff", "bark_brown_02_nor", soil]);
      expect([detail.wrapS, normal.wrapT]).toStrictEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
      // Independent source-map mean measured in linear Rec.709: bark-shader.ts documents 0.10872.
      // A one-pixel draw selects the last mip; sRGB sampling must decode to linear before shading.
      const target = new THREE.WebGLRenderTarget(1, 1), sample = new THREE.Scene();
      const sampleMaterial = new THREE.MeshBasicMaterial({ map: detail, toneMapped: false });
      const quad = new THREE.PlaneGeometry(2, 2);
      sample.add(new THREE.Mesh(quad, sampleMaterial));
      renderer.setRenderTarget(target);
      renderer.render(sample, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
      const pixel = new Uint8Array(4);
      renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel);
      const [r = 0, g = 0, b = 0] = pixel;
      expect(Math.abs((r * 0.2126 + g * 0.7152 + b * 0.0722) / 255 - 0.10872)).toBeLessThan(0.02);
      renderer.setRenderTarget(null);
      target.dispose(); sampleMaterial.dispose(); quad.dispose();
    }
    set.dispose();
    set.dispose();
    set.uploadOne();
    expect(renderer.info.memory.textures).toBe(1);
    soil.dispose(); renderer.dispose(); renderer.forceContextLoss();
  });

  test("reports every missing asset and can dispose before decoding finishes", async () => {
    const renderer = new THREE.WebGLRenderer();
    renderer.setSize(1200, 900);
    const set = barkSet(["no_such_scan_b", "no_such_scan_a"], import.meta.env.BASE_URL, renderer, new THREE.Texture());
    const missing = ["a_arm", "a_diff", "a_nor", "b_arm", "b_diff", "b_nor"].map(f => `/trees/2048/no_such_scan_${f}.ktx2`);
    set.dispose();
    expect(await set.loaded).toBe(`BARK_TEXTURE_FAILED: ${missing.join(", ")}`);
    set.uploadOne();
    expect(renderer.info.memory.textures).toBe(0);
    expect([...set.materials.values()].flatMap(m => [m.map, m.normalMap, m.aoMap])).toStrictEqual([null, null, null, null, null, null]);
    renderer.dispose(); renderer.forceContextLoss();
  });

  test("activates only complete materials for any arrival order", async () => {
    const renderer = new THREE.WebGLRenderer(), soil = new THREE.Texture();
    const arrivals = new Map<string, (texture: THREE.Texture) => void>();
    let closed = 0;
    const set = barkSet(["a", "b"], "/", renderer, soil, {
      loadAsync: url => new Promise(resolve => { arrivals.set(url, resolve); }),
      dispose: (): void => { closed++; },
    });
    const arrive = async (name: string): Promise<void> => {
      const resolve = arrivals.get(`/trees/1024/${name}.ktx2`);
      if (resolve === undefined) throw new Error(`missing request ${name}`);
      const texture = new THREE.DataTexture(Uint8Array.of(128, 128, 255, 255), 1, 1);
      texture.needsUpdate = true;
      resolve(texture);
      await Promise.resolve();
      set.uploadOne();
    };
    for (const name of ["a_diff", "bark_brown_02_diff", "bark_brown_02_nor", "a_nor"]) await arrive(name);
    expect([...set.materials.values()].map(m => m.map)).toStrictEqual([null, null]);
    await arrive("a_arm");
    expect(set.materials.get("a")?.map?.name).toBe("a_diff");
    for (const name of ["b_arm", "b_diff", "b_nor"]) await arrive(name);
    expect(await set.loaded).toBe(null);
    expect([...set.materials.values()].map(m => m.map?.name)).toStrictEqual(["a_diff", "b_diff"]);
    expect(closed).toBe(1);
    set.dispose(); renderer.dispose(); renderer.forceContextLoss();
  });
});
