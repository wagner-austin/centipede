import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadTreeScans } from "../../src/tree-loader.js";

// Load shipped pre-stood, cut-closed tree trunks from disk once per Node worker before suites evaluate.
await loadTreeScans("public/", {
  inline: true,
  fetchBytes: async (url: string): Promise<Uint8Array> => new Uint8Array(await readFile(join(process.cwd(), url))),
});
