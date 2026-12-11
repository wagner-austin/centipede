import { readFile, writeFile, access } from "node:fs/promises";
import { dirname } from "node:path";
import { describe, expect, test } from "vitest";
import { encodeTexture, runEncoder, textureArguments, TEXTURE_SIZES } from "../../scripts/tree-textures.js";
import { TREE_SCANS, BARK_DETAIL } from "../../scripts/tree-scans.js";

describe("the shipped KTX2 texture pipeline", () => {
  test("preserves transfer, RGB channels, orientation and complete offline mip chains", async () => {
    const images = [...TREE_SCANS.flatMap(s => ["diff", "nor", "arm"].map(kind => ({ id: s.id, kind }))),
      ...["diff", "nor"].map(kind => ({ id: BARK_DETAIL.id, kind }))];
    for (const size of TEXTURE_SIZES) {
      let bytes = 0;
      for (const { id, kind } of images) {
        const data = await readFile(`public/trees/${size}/${id}_${kind}.ktx2`);
        const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
        // KTX2 specification header: magic, dimensions, levelCount, supercompressionScheme, DFD offset.
        expect([...data.subarray(0, 12)]).toStrictEqual([171, 75, 84, 88, 32, 50, 48, 187, 13, 10, 26, 10]);
        expect([header.getUint32(12, true), header.getUint32(20, true), header.getUint32(24, true), header.getUint32(40, true), header.getUint32(44, true)])
          .toStrictEqual([0, size, size, Math.log2(size) + 1, kind === "diff" ? 1 : 2]);
        const dfd = header.getUint32(48, true);
        expect([data[dfd + 12], data[dfd + 14]]).toStrictEqual([kind === "diff" ? 163 : 166, kind === "diff" ? 2 : 1]);
        expect(data.includes(Buffer.from("KTXorientation\0rd\0"))).toBe(true);
        bytes += data.length;
      }
      // Phone tier must cut the independently inventoried 42,934,469 source JPEG bytes by at least 70%.
      if (size === 1024) expect(bytes).toBeLessThan(42_934_469 * 0.3);
    }
  });

  test("encodes in isolated temporary files and removes them on success and failure", async () => {
    const artifact = new Uint8Array(await readFile("public/trees/1024/island_tree_01_diff.ktx2"));
    let dir = "";
    const encode = async (args: readonly string[]): Promise<void> => {
      const input = args.at(-2), output = args.at(-1);
      if (input === undefined || output === undefined) throw new Error("missing encoder paths");
      dir = dirname(input);
      expect([...await readFile(input)]).toStrictEqual([1, 2, 3]);
      await writeFile(output, artifact);
    };
    expect(await encodeTexture(Uint8Array.of(1, 2, 3), "diff", 1024, encode)).toStrictEqual(artifact);
    await expect(access(dir)).rejects.toThrow();
    await expect(encodeTexture(Uint8Array.of(1), "nor", 1024, async args => {
      const input = args.at(-2);
      if (input === undefined) throw new Error("missing input");
      dir = dirname(input);
      throw new Error("ENCODER_FAILED");
    })).rejects.toThrow("ENCODER_FAILED");
    await expect(access(dir)).rejects.toThrow();
    // The actual subprocess boundary rejects invalid encoder invocations (including an absent executable).
    await expect(runEncoder(["not-a-ktx-command"])).rejects.toThrow();
    await expect(encodeTexture(Uint8Array.of(1), "diff", 1024)).rejects.toThrow();
  });

  test("uses linear RGB UASTC for data and sRGB BasisLZ for color, without normal channel swizzling", () => {
    for (const kind of ["diff", "nor", "arm"] as const) {
      const args = textureArguments(kind, 1024, "in.jpg", "out.ktx2");
      expect(args.slice(0, 7)).toStrictEqual(["create", "--format", kind === "diff" ? "R8G8B8_SRGB" : "R8G8B8_UNORM", "--assign-tf", kind === "diff" ? "srgb" : "linear", "--assign-primaries", kind === "diff" ? "bt709" : "none"]);
      expect(args.includes("--normal-mode")).toBe(false);
      expect(args.slice(-2)).toStrictEqual(["in.jpg", "out.ktx2"]);
    }
  });
});
