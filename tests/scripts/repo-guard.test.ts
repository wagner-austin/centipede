/**
 * The guard runner, over real files: trees written for each test with
 * violations planted in them, and this repo itself.
 *
 * The planted patterns are assembled from pieces so this file does not
 * contain them, since the guard scans the tests too.
 */

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  afterEach,
  describe,
  expect,
  it,
} from "vitest";

import { SCAN_DIRS, main, nodeGuardIO, runRepoGuard } from "../../scripts/repo-guard.js";
import { RecordingWriter } from "./_recording-writer.js";

/** A banned escape hatch, assembled. */
const TS_IGNORE = "// @ts-" + "ignore";

/** A catch arm that discards what it caught. */
const SILENT_CATCH = "export function f(): void {\n  try {\n    JSON.parse(\"x\");\n  } catch {\n    const n = 1;\n    void n;\n  }\n}\n";

const made: string[] = [];

afterEach(async () => {
  for (const dir of made.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

/** A fresh tree holding files. */
async function tree(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "idle-guard-"));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

describe("runRepoGuard", () => {
  it("passes a clean tree and says which directories it scanned", async () => {
    const root = await tree({ "src/ok.ts": "export const ok = 1;\n" });
    const writer = new RecordingWriter();
    expect(runRepoGuard(root, ["src", "tests"], writer)).toBe(0);
    expect(writer.outLines).toStrictEqual(["guard: src, tests clean"]);
    expect(writer.errLines).toStrictEqual([]);
  });

  it("reports a banned escape hatch by file, line and rule, and exits 1", async () => {
    const root = await tree({ "src/bad.ts": `export const a = 1;\n${TS_IGNORE}\nexport const b = 2;\n` });
    const writer = new RecordingWriter();
    expect(runRepoGuard(root, ["src"], writer)).toBe(1);
    expect(writer.errLines).toStrictEqual([
      "src/bad.ts:2 [no-ts-ignore] Do not use @ts-" + "ignore",
      "guard: 1 violation(s)",
    ]);
  });

  it("reports a silent catch arm in source", async () => {
    const root = await tree({ "src/swallow.ts": SILENT_CATCH });
    const writer = new RecordingWriter();
    expect(runRepoGuard(root, ["src"], writer)).toBe(1);
    expect(writer.errLines[0]).toMatch(/^src\/swallow\.ts:4 \[no-silent-catch\] /);
  });

  it("scans every directory it is given, and only those", async () => {
    const root = await tree({
      "tests/bad.test.ts": `${TS_IGNORE}\n`,
      "elsewhere/bad.ts": `${TS_IGNORE}\n`,
    });
    const writer = new RecordingWriter();
    expect(runRepoGuard(root, ["src", "tests"], writer)).toBe(1);
    expect(writer.errLines).toStrictEqual([
      "tests/bad.test.ts:1 [no-ts-ignore] Do not use @ts-" + "ignore",
      "guard: 1 violation(s)",
    ]);
  });
});

describe("nodeGuardIO", () => {
  it("reads the real filesystem", async () => {
    const root = await tree({ "src/a.ts": "export const a = 1;\n" });
    expect(nodeGuardIO.existsSync(join(root, "src"))).toBe(true);
    expect(nodeGuardIO.existsSync(join(root, "nope"))).toBe(false);
    expect(nodeGuardIO.readdirSync(join(root, "src"), { withFileTypes: true }).map((entry) => entry.name)).toStrictEqual(["a.ts"]);
    expect(nodeGuardIO.readFileSync(join(root, "src/a.ts"), "utf8")).toBe("export const a = 1;\n");
  });
});

describe("this repo", () => {
  it("scans the directories holding every line of TypeScript it owns", () => {
    expect(SCAN_DIRS).toStrictEqual(["src", "tests", "scripts"]);
  });

  // main over a planted tree, not this repo: the whole repo is make lint's
  // own guard run (the Makefile's repo-guard step), and the same scan again
  // here took 8.7 s of vitest's 5 s once the lifted guard gained the effect
  // rules (MCPs board task 4a78c916), as slime's did (MCPs board task 3d71a8e1).
  it("scans those directories under a root and exits 0 when they are clean", async () => {
    const root = await tree({
      "src/ok.ts": "export const ok = 1;\n",
      "tests/ok.test.ts": "export const tested = 1;\n",
      "scripts/ok.ts": "export const scripted = 1;\n",
    });
    expect(main(root)).toBe(0);
  });
});
