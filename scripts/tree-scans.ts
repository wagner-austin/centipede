/**
 * The scanned trees the game ships (docs/plans/trees.md, revision 4), pinned to the exact files Poly
 * Haven serves: each file's URL and the md5 its files API gives for it (api.polyhaven.com/files/<id>,
 * read 2026-11-28), so an import downloads exactly these bytes or stops. Both trees are CC0, scanned by
 * Rob Tuytel and cleaned up by Rico Cilliers. Only each glTF's trunk mesh and its own three textures
 * are taken; the branch and leaf meshes wait for climbing.
 */

/** One file of a source: where it is and its md5 as the files API gives it. */
export interface SourceFile { readonly url: string; readonly md5: string }

/** One scanned tree's source files, and the name of its trunk's material in the glTF. */
export interface TreeScanSource {
  readonly id: string;
  readonly trunkMaterial: string;
  readonly gltf: SourceFile;
  readonly bin: SourceFile;
  readonly diffuse: SourceFile;
  readonly normal: SourceFile;
  readonly arm: SourceFile;
}

/** A tiling bark texture laid over every scan at close range: its name, colour and normal map. */
export interface BarkDetailSource {
  readonly id: string;
  readonly diffuse: SourceFile;
  readonly normal: SourceFile;
}

const DL = "https://dl.polyhaven.org/file/ph-assets/Models";
const TEX = "https://dl.polyhaven.org/file/ph-assets/Textures";

/**
 * Bark Brown 02 (CC0, Rob Tuytel, who scanned both trees): furrowed brown bark with knots and a
 * little moss, photographed as a 1 m by 1 m patch (api.polyhaven.com/assets, "dimensions"), and
 * pinned like the scans (api.polyhaven.com/files/bark_brown_02, read 2026-11-28).
 */
export const BARK_DETAIL: BarkDetailSource = {
  id: "bark_brown_02",
  diffuse: { url: `${TEX}/jpg/2k/bark_brown_02/bark_brown_02_diff_2k.jpg`, md5: "11a2a6039bb5b93f12dcf1689838545b" },
  normal: { url: `${TEX}/jpg/2k/bark_brown_02/bark_brown_02_nor_gl_2k.jpg`, md5: "39db6c4574fb58de1ad164442e9d6287" },
};

export const TREE_SCANS: readonly TreeScanSource[] = [
  {
    id: "island_tree_01",
    trunkMaterial: "island_tree_01",
    gltf: { url: `${DL}/gltf/2k/island_tree_01/island_tree_01_2k.gltf`, md5: "5facbb0c10b6bce8956bba1c179bfdad" },
    bin: { url: `${DL}/gltf/8k/island_tree_01/island_tree_01.bin`, md5: "8271f2d12c2727bd647ce0c242acdcec" },
    diffuse: { url: `${DL}/jpg/2k/island_tree_01/island_tree_01_diff_2k.jpg`, md5: "06808aa5ccbfbc2a7e2f99a23f412c17" },
    normal: { url: `${DL}/jpg/2k/island_tree_01/island_tree_01_nor_gl_2k.jpg`, md5: "1a4aa5c3c599fa9e69d27636680d03f1" },
    arm: { url: `${DL}/jpg/2k/island_tree_01/island_tree_01_arm_2k.jpg`, md5: "d6429928be150750d4cb51ef2bc4232f" },
  },
  {
    id: "island_tree_02",
    trunkMaterial: "island_tree_02",
    gltf: { url: `${DL}/gltf/2k/island_tree_02/island_tree_02_2k.gltf`, md5: "8f26ebaa1648086a1958ce67a8154e64" },
    bin: { url: `${DL}/gltf/8k/island_tree_02/island_tree_02.bin`, md5: "7fa9d6ee752b670cabb65053a5c6395b" },
    diffuse: { url: `${DL}/jpg/2k/island_tree_02/island_tree_02_diff_2k.jpg`, md5: "1593cf55910abff0a418b2799870471a" },
    normal: { url: `${DL}/jpg/2k/island_tree_02/island_tree_02_nor_gl_2k.jpg`, md5: "e5e741ee0d2b5299893ddef2952e4c55" },
    arm: { url: `${DL}/jpg/2k/island_tree_02/island_tree_02_arm_2k.jpg`, md5: "661a0b08c23989c081904d53d1bb1433" },
  },
];
