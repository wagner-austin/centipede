/**
 * The tests that run a seam's real implementation, and whether one fails
 * it (board task c96e8791). One package's test files reach its seams in
 * every form the rule credits, and in the forms it must not: a rebinding,
 * an accessor's bundle, a property named like an implementation, and a
 * setup callback that only hands the defaults back.
 */

import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";

import { seamCensus, seamEffect } from "../../src/guard/effect-seams.js";
import type { TsSeam } from "../../src/guard/effect-seam-shapes.js";
import { realTwins } from "../../src/guard/effect-twin.js";

import { indexTree, removeTrees } from "./_effect-tree.js";

afterEach(removeTrees);

const HOOKS = `
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { runProc } from "./proc.js";
export interface Hooks { spawn(): void; remove(): void; fetch(): void; kill(pid: number): void }
export function runReal(): void { spawn("x"); }
function removeTree(): void { rmSync("p"); }
function fetchUrl(): void { fetch("u"); }
export function createDefaultHooks(): Hooks {
  return {
    spawn: runProc,
    remove: removeTree,
    fetch: fetchUrl,
    kill: (pid: number) => process.kill(pid),
    popen: spawn,
    "quoted": () => spawn("q"),
  };
}
export function getHooks(): Hooks { return INSTALLED; }
export function setHooks(hooks: Hooks): void {}
`;

const ENTRY = `
import { setHooks } from "./_test_hooks.js";
import type { Hooks } from "./_test_hooks.js";
import { runProc } from "./proc.js";
export function installNodeDefaults(): void { setHooks({ spawn: runProc }); }
export const defaultHooks: Hooks = { fetch: entryFetch };
function entryFetch(): void { fetch("e"); }
`;

const TWINS = `
import { describe, expect, it, test } from "vitest";
import { createDefaultHooks, getHooks, runReal, setHooks } from "../src/_test_hooks.js";
import * as hooksNs from "../src/_test_hooks.js";
import { startProc } from "../src/index.js";
import { defaultHooks, installNodeDefaults } from "../src/entry.js";
import { makeOther } from "../src/other/_test_hooks.js";
import { callRunReal } from "./helpers.js";

describe("twins", () => {
  it("by name", () => { const result = runReal(); expect(result.exitCode).toBe(3); });
  it("through a namespace", () => { hooksNs.runReal(); hooksNs.nested.runReal(); });
  it("through a re-export", () => { startProc(); });
  it("a factory field", () => { createDefaultHooks().spawn(); });
  it("a local bundle", () => {
    const hooks = createDefaultHooks();
    const { remove } = createDefaultHooks();
    const count = 3;
    let later;
    hooks.fetch();
    expect(String(later)).toMatch(/fetch failed/);
  });
  it("a bundle variable", () => { defaultHooks.fetch(); });
  it("an accessor is no twin", () => { const hooks = getHooks(); hooks.fetch(); hooksNs.getHooks().spawn(); });
  it("a whole bundle", () => { const real = createDefaultHooks(); setHooks(real); setHooks(makeOther()); });
  it("a spread less its overrides", () => {
    setHooks({ ...createDefaultHooks(), remove: FAKE, "kill": FAKE, [KEY]: FAKE, ...OTHER });
  });
  it("a binder", () => { installNodeDefaults(); });
  it("a helper", () => { helper(); helper(); });
  it("an imported helper", () => { callRunReal(); });
  it("names that are not reads", () => {
    hooksNs.runReal = FAKE;
    const table = { runReal: FAKE };
    const shadow = (runReal: number) => 0;
  });
  it("a method read", () => { runReal.call; });
  it.each([1])("a table %s", () => { runReal(); });
  test(TITLE, () => { runReal(); });
  it("no callback");
});

function helper(): void {
  startProc();
  helper();
  expect(result.exitCode).toBe(1);
}
`;

const SETUP = `
import { afterAll, beforeEach, expect, it } from "vitest";
import { createDefaultHooks, runReal, setHooks } from "../src/_test_hooks.js";

beforeEach(() => { setHooks(createDefaultHooks()); });
afterAll(() => { runReal(); });
it("only the setup runs it", () => { expect(1).toBe(1); });
`;

/**
 * Each effect seam's real tests, by seam name.
 *
 * Returns:
 *   Seam name to ``<test title> [<failure kinds>]`` labels, sorted.
 */
function twins(): ReadonlyMap<string, readonly string[]> {
  const index = indexTree({
    "src/_test_hooks.ts": HOOKS,
    "src/entry.ts": ENTRY,
    "src/proc.ts": 'import { spawn } from "node:child_process";\nexport function runProc(): void { spawn("p"); }\n',
    "src/index.ts": 'export * from "./_test_hooks.js";\nexport { runProc as startProc } from "./proc.js";\n',
    "src/other/_test_hooks.ts": "export function makeOther(): unknown { return {}; }\n",
    "tests/helpers.ts": 'import { runReal } from "../src/_test_hooks.js";\nexport function callRunReal(): void { runReal(); }\n',
    "tests/twins.test.ts": TWINS,
    "tests/setup.test.ts": SETUP,
  });
  const census = seamCensus(index);
  const effects = census.seams.filter((seam): boolean => seamEffect(index, seam) !== undefined);
  return new Map(
    realTwins(
      index,
      census,
      effects.map((seam: TsSeam) => ({ seam })),
    ).map(([{ seam }, runs]) => [
      seam.name,
      runs
        .map((run) => {
          const [file, title] = run.test.split("::");
          return `${path.basename(file ?? "")}::${title ?? ""} [${[...run.failures].sort().join(",")}]`;
        })
        .sort(),
    ]),
  );
}

describe("realTwins", () => {
  it("credits each real form and no other", () => {
    expect(Object.fromEntries(twins())).toEqual({
      entryFetch: [
        "twins.test.ts::a bundle variable []",
        "twins.test.ts::a local bundle [network,ssh]",
        "twins.test.ts::a spread less its overrides []",
        "twins.test.ts::a whole bundle []",
      ],
      fetchUrl: [
        "twins.test.ts::a bundle variable []",
        "twins.test.ts::a local bundle [network,ssh]",
        "twins.test.ts::a spread less its overrides []",
        "twins.test.ts::a whole bundle []",
      ],
      kill: ["twins.test.ts::a whole bundle []"],
      popen: ["twins.test.ts::a spread less its overrides []", "twins.test.ts::a whole bundle []"],
      quoted: ["twins.test.ts::a spread less its overrides []", "twins.test.ts::a whole bundle []"],
      removeTree: ["twins.test.ts::a whole bundle []"],
      runProc: [
        "twins.test.ts::a binder []",
        "twins.test.ts::a factory field []",
        "twins.test.ts::a helper [process,ssh]",
        "twins.test.ts::a spread less its overrides []",
        "twins.test.ts::a whole bundle []",
        "twins.test.ts::through a re-export []",
      ],
      runReal: [
        "setup.test.ts::only the setup runs it []",
        "twins.test.ts::a method read []",
        "twins.test.ts::a table %s []",
        "twins.test.ts::an imported helper []",
        "twins.test.ts::by name [process,ssh]",
        "twins.test.ts::test []",
        "twins.test.ts::through a namespace []",
      ],
    });
  });
});
