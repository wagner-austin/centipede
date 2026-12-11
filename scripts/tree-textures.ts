import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const TEXTURE_SIZES = [1024, 2048] as const;
export const TEXTURE_KINDS = ["diff", "nor", "arm"] as const;

/** KTX-Software 4.4.2: retain RGB normals (normal-mode swizzles them), and glTF's top-left origin. */
export function textureArguments(kind: typeof TEXTURE_KINDS[number], size: number, input: string, output: string): string[] {
  return ["create", "--format", kind === "diff" ? "R8G8B8_SRGB" : "R8G8B8_UNORM",
    "--assign-tf", kind === "diff" ? "srgb" : "linear",
    "--assign-primaries", kind === "diff" ? "bt709" : "none",
    "--assign-texcoord-origin", "top-left", "--width", String(size), "--height", String(size),
    "--generate-mipmap", "--threads", "1",
    ...(kind === "diff" ? ["--encode", "basis-lz", "--qlevel", "200"]
      : ["--encode", "uastc", "--uastc-quality", "2", "--uastc-rdo", "--uastc-rdo-l", "0.25", "--uastc-rdo-m", "--zstd", "18"]),
    input, output];
}

/** Encode verified source pixels; native encoder failures propagate, and temporary images never ship. */
export async function runEncoder(args: readonly string[]): Promise<void> {
  await promisify(execFile)("ktx", args);
}

export async function encodeTexture(bytes: Uint8Array, kind: typeof TEXTURE_KINDS[number], size: number, run: typeof runEncoder = runEncoder): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), "centipede-texture-"));
  try {
    const input = join(dir, "source.jpg"), output = join(dir, "texture.ktx2");
    await writeFile(input, bytes);
    await run(textureArguments(kind, size, input, output));
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
