/**
 * The syntax readers the seam census takes a hooks module and its bundle
 * literals apart with (board task c96e8791): which hooks module a type
 * names, which object literal an initialiser builds, which field a member
 * fills, and which top-level functions a module declares.
 */

import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import { descendants } from "../../src/guard/effect-modules.js";
import type { TsModule } from "../../src/guard/effect-modules.js";
import {
  enclosingFunction,
  hooksOfType,
  isHooksModule,
  lineOf,
  literalOf,
  memberOf,
  topLevelFunctions,
} from "../../src/guard/effect-seam-shapes.js";

import { indexTree, removeTrees } from "./_effect-tree.js";

afterEach(removeTrees);

/**
 * The initialiser of a module's top-level ``const``.
 *
 * Args:
 *   module: The module.
 *   name: The variable.
 *
 * Returns:
 *   Its declaration.
 */
function declared(module: TsModule, name: string): ts.VariableDeclaration {
  const found = module.variables.get(name);
  if (found === undefined) {
    throw new Error(name);
  }
  return found;
}

/**
 * The module of a fresh package whose path ends with a suffix.
 *
 * Args:
 *   files: The package.
 *   suffix: The file to return.
 *
 * Returns:
 *   The module.
 */
function moduleOf(files: Readonly<Record<string, string>>, suffix: string): TsModule {
  const found = indexTree(files).modules.find((module) => module.path.replace(/\\/g, "/").endsWith(suffix));
  if (found === undefined) {
    throw new Error(suffix);
  }
  return found;
}

describe("isHooksModule, lineOf and enclosingFunction", () => {
  it("names the hooks file, the line a node starts on and the function around it", () => {
    const module = moduleOf(
      {
        "src/_test_hooks.ts": "\nexport function outer(): void {\n  [1].map(() => setHooks({}));\n}\nsetHooks({});\n",
      },
      "_test_hooks.ts",
    );
    const calls = descendants(module.source).filter(
      (node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === "setHooks",
    );

    expect(isHooksModule(module)).toBe(true);
    expect(calls.map(lineOf)).toEqual([3, 5]);
    expect(calls.map((call) => enclosingFunction(call, module.path))).toEqual([`${module.path}#outer`, undefined]);
  });
});

describe("hooksOfType", () => {
  it("finds the hooks module a type names, through Readonly and imports", () => {
    const files = {
      "src/_test_hooks.ts": "export interface Hooks { run(): void }\nconst own: Hooks = { run() {} };\n",
      "src/other.ts": "export interface Plain { a: number }\n",
      "src/main.ts": `
import type { Hooks } from "./_test_hooks.js";
import type { Plain } from "./other.js";
import type * as ns from "./_test_hooks.js";
import type { Nope } from "./_test_hooks.js";
const a: Hooks = { run() {} };
const b: Readonly<Hooks> = { run() {} };
const c: Plain = { a: 1 };
const d: string = "";
const e: ns.Hooks = { run() {} };
const f: Readonly = {};
const g = {};
const h: Missing = {};
const i: Nope = {};
`,
    };
    const index = indexTree(files);
    const main = index.modules.find((module) => module.path.endsWith("main.ts"));
    const hooks = index.modules.find((module) => module.path.endsWith("_test_hooks.ts"));
    if (main === undefined || hooks === undefined) {
      throw new Error("modules");
    }
    const of = (module: TsModule, name: string): string | undefined =>
      hooksOfType(index, module, declared(module, name).type)?.path;

    expect(["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((name) => of(main, name))).toEqual([
      hooks.path,
      hooks.path,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(of(hooks, "own")).toBe(hooks.path);
  });
});

describe("literalOf and memberOf", () => {
  it("unwraps parentheses and Object.freeze, and nothing else", () => {
    const module = moduleOf(
      {
        "src/a.ts": `
const a = { x: 1 };
const b = ({ x: 1 });
const c = Object.freeze({ x: 1 });
const d = Object.freeze(base);
const e = make({ x: 1 });
const f = 3;
let g;
`,
      },
      "a.ts",
    );
    const literal = (name: string): boolean => literalOf(declared(module, name).initializer) !== undefined;

    expect(["a", "b", "c", "d", "e", "f", "g"].map(literal)).toEqual([true, true, true, false, false, false, false]);
  });

  it("names the field each member fills and skips what fills none", () => {
    const module = moduleOf(
      {
        "src/a.ts": `
const bundle = {
  run: spawn,
  short,
  method() {},
  "quoted": fetch,
  ...rest,
  get lazy() { return 1; },
  [computed]: exec,
};
`,
      },
      "a.ts",
    );
    const literal = literalOf(declared(module, "bundle").initializer);
    if (literal === undefined) {
      throw new Error("bundle");
    }

    expect(literal.properties.map((property) => memberOf(property)?.[0])).toEqual([
      "run",
      "short",
      "method",
      "quoted",
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("topLevelFunctions", () => {
  it("lists declarations and function-valued consts with whether each is exported", () => {
    const module = moduleOf(
      {
        "src/a.ts": `
export function shown(): void {}
function hidden(): void {}
export const arrow = (): void => {};
const expression = function (): void {};
const value = 1;
const { unpacked } = source;
export default function (): void {}
class Box { method(): void {} }
`,
      },
      "a.ts",
    );

    expect(topLevelFunctions(module).map(([name, , exported]) => [name, exported])).toEqual([
      ["shown", true],
      ["hidden", false],
      ["arrow", true],
      ["expression", false],
    ]);
  });
});
