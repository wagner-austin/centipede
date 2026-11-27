/**
 * One package's modules as the effect rules see them (board task
 * c96e8791): every import and re-export binding, every named function,
 * the file a relative specifier names, and the module that finally
 * declares a re-exported name. Each case writes a real package to disk.
 */

import * as path from "path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import {
  descendants,
  functionName,
  isFunctionNode,
  isTestPath,
  moduleOf,
  nameChain,
  resolveCallee,
  resolveName,
  resolveSpecifier,
} from "../../src/guard/effect-modules.js";
import type { PackageIndex, TsModule } from "../../src/guard/effect-modules.js";

import { indexTree, removeTrees } from "./_effect-tree.js";

afterEach(removeTrees);

/**
 * The module of an index whose path ends with a suffix.
 *
 * Args:
 *   index: The package.
 *   suffix: The file's path under the root, with ``/``.
 *
 * Returns:
 *   The module.
 */
function moduleAt(index: PackageIndex, suffix: string): TsModule {
  const found = index.modules.find((module) => module.path.replace(/\\/g, "/").endsWith(suffix));
  if (found === undefined) {
    throw new Error(suffix);
  }
  return found;
}

/**
 * The first expression statement's expression in a module.
 *
 * Args:
 *   module: The module.
 *
 * Returns:
 *   The expression.
 */
function firstExpression(module: TsModule): ts.Expression {
  const statement = module.source.statements.find(ts.isExpressionStatement);
  if (statement === undefined) {
    throw new Error(module.path);
  }
  return statement.expression;
}

const LINKS = `
import fallback from "./dep.js";
import * as ns from "./dep.js";
import { spawn as run, exec } from "node:child_process";
import { readFile } from "fs/promises";
import "./side-effect.js";
import type { Shape } from "./dep";
export { exec as execute } from "node:child_process";
export { helper } from "./dep.js";
export * from "./nested";
export * from "lodash";
export * as everything from "./dep.js";
export { local };
import broken from missing;
const local = 1;
const { unpacked } = { unpacked: 2 };
`;

describe("buildIndex and its import tables", () => {
  it("records each import and re-export form with what it names", () => {
    const index = indexTree({
      "src/links.ts": LINKS,
      "src/dep.ts": "export function helper(): void {}\nexport interface Shape { a: number }\n",
      "src/nested/index.ts": "export const deep = 1;\n",
      "src/side-effect.ts": "",
    });
    const links = moduleAt(index, "src/links.ts");
    const dep = moduleAt(index, "src/dep.ts").path;

    expect(Object.fromEntries(links.imports)).toEqual({
      fallback: { target: dep, module: "..dep.js", imported: "default" },
      ns: { target: dep, module: "..dep.js", imported: "*" },
      run: { target: undefined, module: "child_process", imported: "spawn" },
      exec: { target: undefined, module: "child_process", imported: "exec" },
      readFile: { target: undefined, module: "fs.promises", imported: "readFile" },
      Shape: { target: dep, module: "..dep", imported: "Shape" },
    });
    expect(Object.fromEntries(links.reexports)).toEqual({
      execute: { target: undefined, module: "child_process", imported: "exec" },
      helper: { target: dep, module: "..dep.js", imported: "helper" },
      everything: { target: dep, module: "..dep.js", imported: "*" },
    });
    expect(links.starExports).toEqual([moduleAt(index, "src/nested/index.ts").path]);
    expect([...links.variables.keys()]).toEqual(["local"]);
  });

  it("indexes every scan directory that exists and nothing outside them", () => {
    const index = indexTree({
      "src/a.ts": "",
      "tests/a.test.ts": "",
      "scripts/tool.ts": "",
      "docs/ignored.ts": "",
    });

    expect(index.modules.map((module) => path.relative(index.root, module.path).replace(/\\/g, "/")).sort()).toEqual(
      ["scripts/tool.ts", "src/a.ts", "tests/a.test.ts"],
    );
    expect(index.byPath.get(moduleAt(index, "src/a.ts").path)?.path).toBe(moduleAt(index, "src/a.ts").path);
  });
});

describe("functions and their names", () => {
  it("names declarations, bound expressions and methods, first name winning", () => {
    const index = indexTree({
      "src/fns.ts": `
export function declared(): void {}
const bound = (): void => {};
const table = { member: function (): void {}, method(): void {}, "quoted": (): void => {} };
class Box { inside(): void {} ["computed"](): void {} }
function declared2(): void { function declared(): void {} }
[1].map((x) => x);
`,
    });
    const fns = moduleAt(index, "src/fns.ts");

    expect([...fns.functions.keys()].sort()).toEqual(
      ["bound", "declared", "declared2", "inside", "member", "method"].sort(),
    );
    const anonymous = descendants(fns.source).filter(isFunctionNode).filter((fn) => functionName(fn) === undefined);
    expect(anonymous).toHaveLength(3);
  });
});

describe("resolveSpecifier", () => {
  it("maps .js to .ts, a bare path to a file or an index, and nothing else", () => {
    const root = path.resolve("/pkg");
    const files = new Set([path.join(root, "a.ts"), path.join(root, "b", "index.ts")]);
    const importer = path.join(root, "main.ts");

    expect(resolveSpecifier(importer, "./a.js", files)).toBe(path.join(root, "a.ts"));
    expect(resolveSpecifier(importer, "./a", files)).toBe(path.join(root, "a.ts"));
    expect(resolveSpecifier(importer, "./b", files)).toBe(path.join(root, "b", "index.ts"));
    expect(resolveSpecifier(importer, "./c", files)).toBeUndefined();
    expect(resolveSpecifier(importer, "pg", files)).toBeUndefined();
    expect(moduleOf("node:fs/promises")).toBe("fs.promises");
  });
});

describe("resolveName", () => {
  it("chases named and star re-exports to the declaring module", () => {
    const index = indexTree({
      "src/index.ts": 'export { run as start } from "./barrel.js";\nexport * from "./star.js";\n',
      "src/barrel.ts": 'export { run } from "./impl.js";\n',
      "src/impl.ts": "export function run(): void {}\n",
      "src/star.ts": 'export * from "./types.js";\nexport * from "./index.js";\n',
      "src/types.ts": "export interface Hooks { a: number }\nexport class Box {}\nexport default class {}\n",
      "src/main.ts": `
import { start, Hooks, Box, Missing } from "./index.js";
import * as all from "./index.js";
import { readFile } from "fs";
`,
    });
    const main = moduleAt(index, "src/main.ts");
    const resolved = (local: string): string | undefined => {
      const binding = main.imports.get(local);
      const found = binding === undefined ? undefined : resolveName(index, binding);
      return found === undefined ? undefined : `${path.basename(found[0].path)}#${found[1]}`;
    };

    expect(resolved("start")).toBe("impl.ts#run");
    expect(resolved("Hooks")).toBe("types.ts#Hooks");
    expect(resolved("Box")).toBe("types.ts#Box");
    expect(resolved("Missing")).toBeUndefined();
    expect(resolved("all")).toBeUndefined();
    expect(resolved("readFile")).toBeUndefined();
  });
});

describe("name chains and callees", () => {
  it("spells a chain that ends at an identifier, and only that", () => {
    const index = indexTree({ "src/a.ts": "a.b.c;\n", "src/b.ts": "f().c;\n" });

    expect(nameChain(firstExpression(moduleAt(index, "src/a.ts")))).toEqual(["a", "b", "c"]);
    expect(nameChain(firstExpression(moduleAt(index, "src/b.ts")))).toBeUndefined();
  });

  it("resolves a callee through package imports and reads globals as written", () => {
    const index = indexTree({
      "src/callees.ts": `
import { spawn } from "node:child_process";
import * as cp from "child_process";
import fs from "fs";
import { local } from "./local.js";
spawn;
cp.exec;
fs.rmSync;
local;
globalThis.fetch;
globalThis;
fetch;
make().x;
`,
      "src/local.ts": "export function local(): void {}\n",
    });
    const callees = moduleAt(index, "src/callees.ts");
    const spelled = callees.source.statements
      .filter(ts.isExpressionStatement)
      .map((statement) => resolveCallee(statement.expression, callees));

    expect(spelled).toEqual([
      "child_process.spawn",
      "child_process.exec",
      "fs.rmSync",
      undefined,
      "fetch",
      "",
      "fetch",
      undefined,
    ]);
  });
});

describe("isTestPath", () => {
  it("names tests/, *.test.ts and *.spec.ts as test code", () => {
    const root = path.resolve("/pkg");

    expect(isTestPath(path.join(root, "tests", "helpers.ts"), root)).toBe(true);
    expect(isTestPath(path.join(root, "src", "a.test.ts"), root)).toBe(true);
    expect(isTestPath(path.join(root, "src", "a.spec.ts"), root)).toBe(true);
    expect(isTestPath(path.join(root, "src", "a.ts"), root)).toBe(false);
  });
});
