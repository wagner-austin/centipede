/**
 * The trees' bark set (src/tree-bark.ts), loading the page's real static files in Chromium: it says
 * when every bark texture is in, so nothing is drawn or photographed with bark that still draws black,
 * and it fails by name when a file is missing rather than drawing black for good. A game's handling
 * of that fault is tests/browser/bark-fault.test.ts's.
 */
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { newOcclusionUniforms } from "../../src/occlusion.js";
import { barkSet } from "../../src/tree-bark.js";

/** Whether a texture's image is in: an image element with its pixels. */
const loaded = (t: THREE.Texture | null): boolean => t !== null && t.image instanceof HTMLImageElement && t.image.naturalWidth > 0;

/** The shipped scans by name (src/tree-layout.ts SCANS, public/trees/): their maps are what is loaded here, not their meshes. */
const IDS = ["island_tree_01", "quiver_tree_01", "island_tree_03", "island_tree_02"];

/**
 * How a texture is read: its colour space, whether its image is flipped, its wrap each way and its
 * anisotropy. glTF 2.0 (section 3.9, materials) stores a base colour in sRGB and normals and ARM data
 * linear, its texture coordinates from the image's top left, so a scan's maps are not flipped.
 */
const reading = (t: THREE.Texture | null): readonly (string | boolean | number)[] =>
  t === null ? [] : [t.colorSpace, t.flipY, t.wrapS, t.wrapT, t.anisotropy];

describe("the bark set", () => {
  test("is loaded once every scan's colour, normal and ARM maps are in, and not before, each read as glTF stores it", async () => {
    const set = barkSet(IDS, import.meta.env.BASE_URL, 4, new THREE.Texture(), newOcclusionUniforms());
    const materials = [...set.materials.values()];
    expect([...set.materials.keys()]).toStrictEqual(IDS);
    // just made, none of its maps is in yet
    expect(materials.flatMap(m => [m.map, m.normalMap, m.aoMap]).some(loaded)).toBe(false);
    expect(await set.loaded).toBe(null);
    expect(materials.flatMap(m => [m.map, m.normalMap, m.aoMap].map(loaded))).toStrictEqual(Array.from({ length: IDS.length * 3 }, () => true));
    // a scan's maps are its own atlas, clamped at its edges, not tiled; its ARM map is its occlusion,
    // roughness and metalness alike
    const clamp = THREE.ClampToEdgeWrapping;
    for (const m of materials) {
      expect([reading(m.map), reading(m.normalMap), reading(m.aoMap)]).toStrictEqual([
        [THREE.SRGBColorSpace, false, clamp, clamp, 4], [THREE.NoColorSpace, false, clamp, clamp, 4], [THREE.NoColorSpace, false, clamp, clamp, 4],
      ]);
      expect([m.roughnessMap, m.metalnessMap]).toStrictEqual([m.aoMap, m.aoMap]);
    }
  });

  test("settles naming every texture that is not there, sorted, once every one has", async () => {
    // asked for out of order, so the names are sorted rather than listed as they were asked for or failed
    const set = barkSet(["no_such_scan_b", "no_such_scan_a"], import.meta.env.BASE_URL, 1, new THREE.Texture(), newOcclusionUniforms());
    const fault = await set.loaded, m = [...set.materials.values()];
    // each one's colour, normal and ARM maps; the close-up bark they share with every scan is there
    const missing = ["a_arm", "a_diff", "a_nor", "b_arm", "b_diff", "b_nor"].map(f => `/trees/no_such_scan_${f}.jpg`);
    expect(fault).toBe(`BARK_TEXTURE_FAILED: ${missing.join(", ")}`);
    // none of the missing scans' own maps came in
    expect(m.flatMap(t => [t.map, t.normalMap, t.aoMap].map(loaded))).toStrictEqual([false, false, false, false, false, false]);
  });

  test("is dressed by the bark shader when the renderer compiles it, its close-up bark and the soil bound, front faces only", async () => {
    const soil = new THREE.Texture(), occlusion = newOcclusionUniforms(), set = barkSet(["island_tree_01"], import.meta.env.BASE_URL, 1, soil, occlusion);
    expect(await set.loaded).toBe(null);
    const bark = set.materials.get("island_tree_01");
    if (bark === undefined) throw new Error("no bark for island_tree_01");
    expect(bark.side).toBe(THREE.FrontSide);
    const renderer = new THREE.WebGLRenderer(), scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), bark));
    renderer.compile(scene, new THREE.PerspectiveCamera());
    // three.js keeps the uniforms a material's compile hook left, as the program it built was given them
    const kept: unknown = renderer.properties.get(bark);
    const uniforms: unknown = typeof kept === "object" && kept !== null && "uniforms" in kept ? kept.uniforms : null;
    const value = (name: string): unknown => {
      const u: unknown = typeof uniforms === "object" && uniforms !== null && name in uniforms ? Reflect.get(uniforms, name) : null;
      return typeof u === "object" && u !== null && "value" in u ? u.value : null;
    };
    const url = (t: unknown): string => t instanceof THREE.Texture && t.image instanceof HTMLImageElement ? new URL(t.image.src).pathname : "";
    expect([url(value("barkDetail")), url(value("barkDetailNormal")), value("barkSoil")]).toStrictEqual(["/trees/bark_brown_02_diff.jpg", "/trees/bark_brown_02_nor.jpg", soil]);
    // the close-up bark tiles: its colour sRGB, its normals linear, as the scans' are
    const texture = (t: unknown): THREE.Texture | null => t instanceof THREE.Texture ? t : null, repeat = THREE.RepeatWrapping;
    expect([reading(texture(value("barkDetail"))), reading(texture(value("barkDetailNormal")))]).toStrictEqual([
      [THREE.SRGBColorSpace, false, repeat, repeat, 1], [THREE.NoColorSpace, false, repeat, repeat, 1],
    ]);
    renderer.dispose();
  });
});
