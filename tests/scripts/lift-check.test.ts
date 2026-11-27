import { rm } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  BYTECODE_CACHE_DIR,
  checkLift,
  filesAt,
  gitCommittedTree,
  homePath,
  reportLift,
} from "../../scripts/lift-check.js";
import type { LiftReport } from "../../scripts/lift-check.js";
import {
  OUR_FILES,
  UPSTREAM_FILES,
  fixtureUpstream,
  removeMade,
  tree,
  workspace,
  writeTree,
} from "./_lift-fixtures.js";
import { RecordingWriter } from "./_recording-writer.js";

afterEach(removeMade);

const UPSTREAM = fixtureUpstream("home", "unused");

/** A committed upstream and our tree matching it exactly. */
async function matchingPair(): Promise<{ readonly home: string; readonly ours: string }> {
  return { home: await workspace(UPSTREAM_FILES), ours: await tree(OUR_FILES) };
}

describe("homePath", () => {
  it("prefixes a package's paths and leaves the root's alone", () => {
    expect(homePath("fiesta", "src/boot/fullscreen.ts")).toBe("fiesta/src/boot/fullscreen.ts");
    expect(homePath(".", "CODE_STANDARDS.md")).toBe("CODE_STANDARDS.md");
  });
});

describe("filesAt", () => {
  it("lists a directory's files sorted, a file as itself, and an absent path as nothing", async () => {
    const root = await tree({ "d/b.ts": "b", "d/a/x.ts": "x", "f.ts": "f" });
    expect(await filesAt(root, "d")).toStrictEqual(["d/a/x.ts", "d/b.ts"]);
    expect(await filesAt(root, "f.ts")).toStrictEqual(["f.ts"]);
    expect(await filesAt(root, "absent")).toStrictEqual([]);
  });
});

describe("gitCommittedTree", () => {
  it("refuses a directory that is not a git checkout rather than checking nothing", async () => {
    const plain = await tree({ "a.txt": "x" });
    expect(() => gitCommittedTree(plain, "HEAD")).toThrow(/^LIFT_NO_CHECKOUT: no git checkout at /);
  });

  it("answers from the named revision", async () => {
    const home = await workspace({ "pkg/a.txt": "committed\n" });
    const committed = gitCommittedTree(home, "HEAD");
    expect(committed.has("pkg/a.txt")).toBe(true);
    expect(committed.has("pkg/missing.txt")).toBe(false);
    expect(committed.read("pkg/a.txt")).toBe("committed\n");
    expect(() => committed.read("pkg/missing.txt")).toThrow(/pkg\/missing\.txt/);
  });
});

describe("checkLift", () => {
  it("passes a tree whose lifted files match, counting every file and excerpt", async () => {
    const { home, ours } = await matchingPair();
    expect(await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM)).toStrictEqual({ checked: 5, failures: [] });
  });

  it("fails a local edit to a lifted file", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(ours, { "src/lifted/deep/b.ts": "export const b = 3;\n" });
    const report = await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM);
    expect(report.failures).toStrictEqual([
      "src/lifted/deep/b.ts: differs from home's committed pkg/src/lifted/deep/b.ts; copy it again from there, or make the change there first",
    ]);
  });

  it("fails a file added to a lifted directory that its home does not have", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(ours, { "src/lifted/game.ts": "export const game = true;\n" });
    const report = await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM);
    expect(report.failures).toStrictEqual([
      "src/lifted/game.ts: lifted from home, which has no committed pkg/src/lifted/game.ts; code of this game's own belongs outside the lifted paths",
    ]);
  });

  it("leaves the interpreter's bytecode cache out of a lifted directory, at any depth, and only that", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(ours, {
      [`src/lifted/${BYTECODE_CACHE_DIR}/a.cpython-311.pyc`]: "bytecode",
      [`src/lifted/deep/${BYTECODE_CACHE_DIR}/b.cpython-311.pyc`]: "bytecode",
      "src/lifted/deep/pycache-notes.txt": "not a cache\n",
    });
    expect(await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM)).toStrictEqual({
      checked: 6,
      failures: [
        "src/lifted/deep/pycache-notes.txt: lifted from home, which has no committed pkg/src/lifted/deep/pycache-notes.txt; code of this game's own belongs outside the lifted paths",
      ],
    });
  });

  it("fails a declared lifted path that is absent here", async () => {
    const { home, ours } = await matchingPair();
    await rm(join(ours, "top.css"));
    const report = await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM);
    expect(report.failures).toStrictEqual(["top.css: declared as lifted from home pkg but absent here"]);
  });

  it("compares with the revision, ignoring the home's uncommitted edits", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(home, { "pkg/src/lifted/a.ts": "work in progress\n" });
    expect((await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM)).failures).toStrictEqual([]);
  });

  it("fails an excerpt whose first line is gone", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(ours, { "src/hooks.ts": "export const b = 2;\n" });
    const report = await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM);
    expect(report.failures).toStrictEqual(["src/hooks.ts: the lifted excerpt's first line was not found"]);
  });

  it("fails an excerpt that no longer matches its home", async () => {
    const { home, ours } = await matchingPair();
    await writeTree(ours, { "src/hooks.ts": "/**\n * Build it\n */\nexport const b = 99;\n" });
    const report = await checkLift(ours, gitCommittedTree(home, "HEAD"), UPSTREAM);
    expect(report.failures).toStrictEqual([
      "src/hooks.ts: the excerpt from its first line to the end is not verbatim in home's committed pkg/src/hooks.ts",
    ]);
  });
});

describe("reportLift", () => {
  it("reports how many files each upstream matched and exits 0", () => {
    const writer = new RecordingWriter();
    const reports = new Map<string, LiftReport>([
      ["mcps", { checked: 3, failures: [] }],
      ["slime", { checked: 2, failures: [] }],
    ]);
    expect(reportLift(reports, writer)).toBe(0);
    expect(writer.outLines).toStrictEqual(["lift check: 3 from mcps, 2 from slime lifted file(s) match their pinned upstream source"]);
    expect(writer.errLines).toStrictEqual([]);
  });

  it("reports every problem across upstreams and exits 1", () => {
    const writer = new RecordingWriter();
    const reports = new Map<string, LiftReport>([
      ["mcps", { checked: 3, failures: ["a: differs"] }],
      ["slime", { checked: 2, failures: ["b: absent"] }],
    ]);
    expect(reportLift(reports, writer)).toBe(1);
    expect(writer.errLines).toStrictEqual(["lift check: 2 problem(s) with lifted code:", "  a: differs", "  b: absent"]);
    expect(writer.outLines).toStrictEqual([]);
  });
});
