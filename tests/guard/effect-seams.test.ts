/**
 * The seams a TypeScript package's hooks expose, and what each reaches
 * (board task c96e8791). A seam is found in the hooks module itself, in a
 * bundle the package's own code passes to a ``set...Hooks`` function, and
 * in a literal typed with a hooks-module interface. Each case writes one
 * real package with every form and reads its census.
 */

import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";

import type { PackageIndex } from "../../src/guard/effect-modules.js";
import type { TsSeam } from "../../src/guard/effect-seam-shapes.js";
import { seamCensus, seamEffect } from "../../src/guard/effect-seams.js";

import { indexTree, removeTrees } from "./_effect-tree.js";

afterEach(removeTrees);

const HOOKS = `
import { spawn } from "node:child_process";
import { makeGit, makeQuiet, makeLoud } from "./factories.js";
import { runProc } from "./proc.js";

export interface Hooks { spawn(args: string[]): void }
export function publicRun(): void { spawn("x"); }
function uncalled(): void { spawn("y"); }
function calledInside(): void { spawn("z"); }
function uses(): void { calledInside(); }
function quietly(): void {}
export const getHooks = (): Hooks => INSTALLED;
export function setProcessHooks(hooks: Hooks): void {}
export const direct = spawn;
export const runner = runProc;
export const moduleFactory = makeGit(runProc);
export const plain = 3;
let declaredOnly;
export function createDefaultHooks(): Hooks {
  return {
    spawn: runProc,
    popen: spawn,
    kill: (pid: number) => process.kill(pid),
    stop(): void { process.kill(1); },
    git: makeGit(runProc, "/repo"),
    quiet: makeQuiet(quietly, spawn),
    none: makeQuiet(quietly),
    loud: makeLoud(),
    timeout: 5,
    other: unknownFn(),
    ...extra,
  };
}
`;

const ENTRY = `
import { spawn } from "node:child_process";
import { setProcessHooks } from "./_test_hooks.js";
import * as hooksNs from "./_test_hooks.js";
import type { Hooks } from "./_test_hooks.js";
import type { Plain } from "./plain.js";
import { runProc } from "./proc.js";

function fetchLocal(): void { fetch("u"); }
function setLocalHooks(hooks: unknown): void {}
export function installDefaults(): void { setProcessHooks({ spawn: runProc }); }
function localSetup(): void { hooksNs.setProcessHooks({ spawn: runProc }); }
setProcessHooks({ spawn: runProc });
notASetter({ spawn: runProc });
setOtherHooks({ spawn: runProc });
other.setProcessHooks({ spawn: runProc });
registry().setProcessHooks({ spawn: runProc });
setLocalHooks({ local: spawn });
setProcessHooks(prebuilt);
export const defaults: Hooks = Object.freeze({ fetch: fetchLocal });
const untyped = { fetch: fetchLocal };
const built = new Map();
export function buildHooks(): Hooks {
  if (EARLY) { return; }
  return { fetch: fetchLocal };
}
export const arrowHooks = (): Hooks => ({ fetch: fetchLocal });
export function noLiteral(): Hooks { return make(); }
export function notHooks(): Plain { return { fetch: fetchLocal }; }
`;

const FACTORIES = `
import { spawn } from "node:child_process";
export function makeGit(runner: unknown, root = ""): unknown { return [runner, root]; }
export function makeQuiet(...parts: unknown[]): unknown { return parts; }
export function makeLoud(): unknown { spawn("loud"); return 1; }
`;

const PROC = 'import { spawn } from "node:child_process";\nexport function runProc(): void { spawn("p"); }\n';

const TEST = 'import { setProcessHooks } from "../src/_test_hooks.js";\nsetProcessHooks({ spawn: fake });\n';

/**
 * The package's census, by seam name, with its index.
 *
 * Returns:
 *   The index, every seam by name, and the bundle sources spelled
 *   ``<file>#<name>`` with the file's basename.
 */
function census(): readonly [PackageIndex, ReadonlyMap<string, TsSeam>, readonly string[]] {
  const index = indexTree({
    "src/_test_hooks.ts": HOOKS,
    "src/entry.ts": ENTRY,
    "src/factories.ts": FACTORIES,
    "src/proc.ts": PROC,
    "src/plain.ts": "export interface Plain { fetch(): void }\n",
    "tests/entry.test.ts": TEST,
  });
  const found = seamCensus(index);
  const sources = [...found.bundleSources.keys()].map((key) => path.basename(key)).sort();
  return [index, new Map(found.seams.map((seam) => [seam.name, seam])), sources];
}

/**
 * A seam's handles, spelled for comparison.
 *
 * Args:
 *   seam: The seam.
 *
 * Returns:
 *   Its implementation kind, its module's basename, and its sorted names.
 */
function handles(seam: TsSeam | undefined): Readonly<Record<string, unknown>> | undefined {
  return seam === undefined
    ? undefined
    : {
        kind: seam.implementation.kind,
        hooks: path.basename(seam.hooks.path),
        module: path.basename(seam.module.path),
        callNames: [...seam.callNames].sort(),
        fields: [...seam.fields].sort(),
        hookNames: [...seam.hookNames].sort(),
        binders: [...seam.binders].map((binder) => path.basename(binder)).sort(),
      };
}

describe("seamCensus", () => {
  it("finds a seam in every exposing form and nowhere else", () => {
    const [, seams] = census();

    expect([...seams.keys()].sort()).toEqual(
      [
        "createDefaultHooks",
        "direct",
        "fetchLocal",
        "getHooks",
        "git",
        "kill",
        "local",
        "loud",
        "moduleFactory",
        "none",
        "popen",
        "publicRun",
        "quiet",
        "quietly",
        "runProc",
        "setProcessHooks",
        "stop",
        "uncalled",
        "uses",
      ].sort(),
    );
  });

  it("gives a hooks-module function its own name and a binding only a hook name", () => {
    const [, seams] = census();

    expect(handles(seams.get("publicRun"))).toMatchObject({ kind: "function", callNames: ["publicRun"] });
    expect(handles(seams.get("direct"))).toMatchObject({ kind: "primitive", callNames: [], hookNames: ["direct"] });
    expect(handles(seams.get("moduleFactory"))).toMatchObject({ kind: "factory", hookNames: ["moduleFactory"] });
  });

  it("collects every field, hook name and binder of one implementation", () => {
    const [, seams] = census();

    expect(handles(seams.get("runProc"))).toEqual({
      kind: "function",
      hooks: "_test_hooks.ts",
      module: "proc.ts",
      callNames: [],
      fields: ["spawn"],
      hookNames: ["runner"],
      binders: ["entry.ts#installDefaults", "entry.ts#localSetup"],
    });
    expect(handles(seams.get("fetchLocal"))).toMatchObject({ hooks: "_test_hooks.ts", fields: ["fetch"] });
    expect(handles(seams.get("local"))).toMatchObject({ kind: "primitive", hooks: "entry.ts", fields: ["local"] });
  });

  it("records the functions and variables that build a real bundle, accessors aside", () => {
    const [, , sources] = census();

    expect(sources).toEqual([
      "_test_hooks.ts#calledInside",
      "_test_hooks.ts#createDefaultHooks",
      "_test_hooks.ts#publicRun",
      "_test_hooks.ts#quietly",
      "_test_hooks.ts#uncalled",
      "_test_hooks.ts#uses",
      "entry.ts#arrowHooks",
      "entry.ts#buildHooks",
      "entry.ts#defaults",
      "entry.ts#noLiteral",
    ]);
  });
});

describe("seamEffect", () => {
  it("reads each implementation kind", () => {
    const [index, seams] = census();
    const spelled = (name: string): string | undefined => {
      const seam = seams.get(name);
      const effect = seam === undefined ? undefined : seamEffect(index, seam);
      return effect === undefined ? undefined : `${effect.kind}: ${effect.chain.join(" -> ")}`;
    };

    expect(spelled("publicRun")).toBe("process: publicRun -> child_process.spawn");
    expect(spelled("direct")).toBe("process: direct -> child_process.spawn");
    expect(spelled("kill")).toBe("process: kill -> process.kill");
    expect(spelled("loud")).toBe("process: loud -> makeLoud -> child_process.spawn");
    expect(spelled("git")).toBe("process: git -> runProc -> child_process.spawn");
    expect(spelled("quiet")).toBe("process: quiet -> child_process.spawn");
    expect(spelled("none")).toBeUndefined();
    expect(spelled("quietly")).toBeUndefined();
  });
});
