/**
 * Where a function's calls lead (board task c96e8791). A hooks
 * implementation is an EFFECT SEAM when its walk reaches a primitive, and
 * a lifecycle function is a STATE CHANGE when its walk reaches a primitive
 * or a hooks call to an effect seam. Each case writes a real package and
 * asks what a function reaches, and through which chain.
 */

import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import {
  callsUnder,
  followed,
  hooksCall,
  importedFunction,
  ownCalls,
  primitiveOf,
  reachable,
  reachEffect,
} from "../../src/guard/effect-graph.js";
import { functionName } from "../../src/guard/effect-modules.js";
import type { PackageIndex, TsModule } from "../../src/guard/effect-modules.js";

import { indexTree, removeTrees } from "./_effect-tree.js";

afterEach(removeTrees);

const RUN = `
import { spawn, execFile } from "node:child_process";
import * as io from "./io.js";
import { fetchIt } from "./io.js";
import { VALUE } from "./io.js";
import fs from "node:fs";

export function direct(): void { spawn("x"); }
export function aliased(): void { const go = execFile; go("x"); }
export function bound(): void { const get = fetch.bind(globalThis); get("u"); }
export function declaredOnly(): void { let later; const { a } = io; later = a; }
export function chained(): void { make()(); helper(); }
function helper(): void { fetchIt(); }
export function throughModule(): void { io.fetchIt(); }
export function notFunctions(): void { io.VALUE(); VALUE(); other.fetchIt(); make().fetchIt(); }
export function hooked(hooks: Hooks): void { hooks.readText("p"); hooks.run(["x"]); }
export function factoryHooked(): void { getHooks().run(["x"]); }
export function unhooked(runner: Runner, items: Runner[]): void {
  runner.run(["x"]); items[0].run(["x"]); getRunner().run(["x"]); (() => 1)();
}
export function loop(): void { loop(); }
export function factory(): Hooks {
  return { kill: (pid: number) => process.kill(pid), stop(): void { fs.rmSync("p"); } };
}
export function nested(): void { [1].forEach(() => spawn("x")); }
export const table = { "quoted": (): void => { spawn("x"); } };
`;

const IO = `
export function fetchIt(): void { fetch("u"); }
export const VALUE = 1;
`;

/**
 * The package every case reads, and its ``run.ts``.
 *
 * Returns:
 *   The index and the module.
 */
function run(): readonly [PackageIndex, TsModule] {
  const index = indexTree({ "src/run.ts": RUN, "src/io.ts": IO });
  const module = index.modules.find((each) => each.path.endsWith("run.ts"));
  if (module === undefined) {
    throw new Error("run.ts");
  }
  return [index, module];
}

/**
 * A named function of a module.
 *
 * Args:
 *   module: The module.
 *   name: The function's name.
 *
 * Returns:
 *   The function.
 */
function fn(module: TsModule, name: string): ts.FunctionLikeDeclaration {
  const found = module.functions.get(name);
  if (found === undefined) {
    throw new Error(name);
  }
  return found;
}

/**
 * The effect one function of ``run.ts`` reaches, spelled.
 *
 * Args:
 *   name: The function's name.
 *   names: Names a hooks call must name to count.
 *   throughModules: Whether ``ns.fn`` calls are followed.
 *
 * Returns:
 *   ``kind: chain``, or ``undefined``.
 */
function reach(name: string, names: readonly string[] = [], throughModules = false): string | undefined {
  const [index, module] = run();
  const effect = reachEffect(index, module, fn(module, name), new Set(names), throughModules);
  return effect === undefined ? undefined : `${effect.kind}: ${effect.chain.join(" -> ")}`;
}

describe("calls a walk reads", () => {
  it("lists every call and new under a node", () => {
    const [, module] = run();

    expect(callsUnder(fn(module, "direct"))).toHaveLength(1);
    expect(callsUnder(fn(module, "factory"))).toHaveLength(2);
  });

  it("leaves out object-literal member functions and reads other nested ones", () => {
    const [, module] = run();

    expect(ownCalls(fn(module, "factory"))).toHaveLength(0);
    expect(ownCalls(fn(module, "nested")).map((call) => call.expression.getText())).toEqual([
      "[1].forEach",
      "spawn",
    ]);
  });
});

describe("primitiveOf and importedFunction", () => {
  it("names a primitive bound directly, through bind, and nothing else", () => {
    const [, module] = run();
    const value = (source: string): ts.Expression => {
      const statement = ts.createSourceFile("v.ts", source, ts.ScriptTarget.Latest, true).statements[0];
      if (statement === undefined || !ts.isExpressionStatement(statement)) {
        throw new Error(source);
      }
      return statement.expression;
    };

    expect(primitiveOf(value("spawn"), module)).toEqual(["process", "child_process.spawn"]);
    expect(primitiveOf(value("globalThis.fetch.bind(globalThis)"), module)).toEqual(["network", "fetch"]);
    expect(primitiveOf(value("helper.call(null)"), module)).toBeUndefined();
    expect(primitiveOf(value("helper"), module)).toBeUndefined();
    expect(primitiveOf(value("make().x"), module)).toBeUndefined();
  });

  it("resolves an imported function and refuses a variable or no binding", () => {
    const [index, module] = run();

    const found = importedFunction(index, module.imports.get("fetchIt"));
    expect(found === undefined ? undefined : functionName(found[1])).toBe("fetchIt");
    expect(importedFunction(index, module.imports.get("VALUE"))).toBeUndefined();
    expect(importedFunction(index, module.imports.get("spawn"))).toBeUndefined();
    expect(importedFunction(index, undefined)).toBeUndefined();
  });
});

describe("followed", () => {
  it("follows bare names always and namespace members on request", () => {
    const [index, module] = run();
    const targets = (name: string, throughModules: boolean): readonly (string | undefined)[] =>
      ownCalls(fn(module, name)).map((call) => {
        const target = followed(index, module, call, throughModules);
        return target === undefined ? undefined : functionName(target[1]);
      });

    expect(targets("chained", false)).toEqual([undefined, undefined, "helper"]);
    expect(targets("helper", false)).toEqual(["fetchIt"]);
    expect(targets("throughModule", false)).toEqual([undefined]);
    expect(targets("throughModule", true)).toEqual(["fetchIt"]);
    expect(targets("notFunctions", true)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe("hooksCall", () => {
  it("counts a call through a hooks receiver only for an effect name", () => {
    const [, module] = run();

    expect(hooksCall(fn(module, "hooked"), new Set(["run"]))).toBe("hooks.run");
    expect(hooksCall(fn(module, "hooked"), new Set())).toBeUndefined();
    expect(hooksCall(fn(module, "factoryHooked"), new Set(["run"]))).toBe("getHooks.run");
    expect(hooksCall(fn(module, "unhooked"), new Set(["run"]))).toBeUndefined();
  });
});

describe("reachEffect", () => {
  it.each([
    ["direct", "process: direct -> child_process.spawn"],
    ["aliased", "process: aliased -> child_process.execFile"],
    ["bound", "network: bound -> fetch"],
    ["chained", "network: chained -> helper -> fetchIt -> fetch"],
    ["nested", "process: nested -> child_process.spawn"],
  ])("reaches the effect of %s", (name, spelled) => {
    expect(reach(name)).toBe(spelled);
  });

  it.each(["declaredOnly", "loop", "factory", "throughModule", "hooked"])("finds nothing in %s", (name) => {
    expect(reach(name)).toBeUndefined();
  });

  it("follows namespace calls and hooks calls when asked", () => {
    expect(reach("throughModule", [], true)).toBe("network: throughModule -> fetchIt -> fetch");
    expect(reach("hooked", ["run"])).toBe("hooks: hooked -> hooks.run");
  });

  it("labels an anonymous function by what it is", () => {
    const [index, module] = run();
    const quoted = module.source.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .map((declaration) => declaration.initializer)
      .find((value) => value !== undefined && ts.isObjectLiteralExpression(value));
    const member = quoted !== undefined && ts.isObjectLiteralExpression(quoted) ? quoted.properties[0] : undefined;
    const arrow = member !== undefined && ts.isPropertyAssignment(member) ? member.initializer : undefined;
    if (arrow === undefined || !ts.isArrowFunction(arrow)) {
      throw new Error("quoted");
    }

    expect(reachEffect(index, module, arrow, new Set(), false)?.chain).toEqual([
      "function",
      "child_process.spawn",
    ]);
  });
});

describe("reachable", () => {
  it("visits each function once, the start first, through namespace calls", () => {
    const [index, module] = run();

    expect(reachable(index, module, fn(module, "chained")).map(([, each]) => functionName(each))).toEqual([
      "chained",
      "helper",
      "fetchIt",
    ]);
    expect(reachable(index, module, fn(module, "loop"))).toHaveLength(1);
    expect(reachable(index, module, fn(module, "throughModule"))).toHaveLength(2);
  });
});
