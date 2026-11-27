/**
 * The scripts' production writer, against real Node streams.
 */

import { PassThrough } from "node:stream";

import {
  describe,
  expect,
  it,
} from "vitest";

import { streamWriter } from "../../scripts/report-writer.js";

/** Everything written to a stream so far, as text. */
function drained(stream: PassThrough): string {
  const chunks: Buffer[] = [];
  for (let chunk: unknown = stream.read(); chunk !== null; chunk = stream.read()) {
    if (!(chunk instanceof Buffer)) {
      throw new Error("expected the stream to hold bytes");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

describe("streamWriter", () => {
  it("writes output and failures as separate lines to their own streams", () => {
    const out = new PassThrough();
    const err = new PassThrough();
    const writer = streamWriter(out, err);
    writer.out("built into dist");
    writer.err("guard: 1 violation(s)");
    writer.out("  bundle main-ABCDEFGH.js");
    expect(drained(out)).toBe("built into dist\n  bundle main-ABCDEFGH.js\n");
    expect(drained(err)).toBe("guard: 1 violation(s)\n");
  });
});
